export const CRYPTO_RUNTIME_INIT_TIMEOUT_MS = 5000;
const MAX_RANDOM_BYTES = 65536;
const MAX_DIGEST_BYTES = 16 * 1024 * 1024;
const readinessByTarget = new WeakMap();
const SHA256_ABC_HEX = 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad';
const SHA256_ABC_BASE64 = 'ungWv48Bz+pBQUDeXa4iI7ADYaOWF3qctBD/YfIAFa0=';
const INTEGER_TYPED_ARRAYS = new Set([
  'Int8Array', 'Uint8Array', 'Uint8ClampedArray', 'Int16Array', 'Uint16Array',
  'Int32Array', 'Uint32Array', 'BigInt64Array', 'BigUint64Array',
]);

function algorithmName(algorithm) {
  const name = typeof algorithm === 'string' ? algorithm : algorithm?.name;
  return typeof name === 'string' ? name.toUpperCase() : '';
}

function assertRandomView(value) {
  if (!ArrayBuffer.isView(value) || value instanceof DataView ||
      !INTEGER_TYPED_ARRAYS.has(value.constructor?.name)) {
    throw new TypeError('Expected an integer TypedArray');
  }
  if (value.byteLength > MAX_RANDOM_BYTES) throw new RangeError('Random request exceeds WebCrypto quota');
}

function bytesFromBufferSource(data) {
  let bytes;
  if (ArrayBuffer.isView(data)) {
    bytes = new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
  } else if (data && Object.prototype.toString.call(data) === '[object ArrayBuffer]') {
    bytes = new Uint8Array(data);
  } else {
    throw new TypeError('Expected BufferSource');
  }
  if (bytes.byteLength > MAX_DIGEST_BYTES) throw new RangeError('Digest input exceeds adapter limit');
  return bytes;
}

function toHex(bytes) {
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
}

function checkedSha256Result(result) {
  if (!result || Object.prototype.toString.call(result) !== '[object ArrayBuffer]' || result.byteLength !== 32) {
    throw new Error('Invalid SHA-256 result');
  }
  return result;
}

function buildCandidate(existingCrypto, cryptoProvider) {
  const existingSubtle = existingCrypto?.subtle;
  const existingRandom = typeof existingCrypto?.getRandomValues === 'function'
    ? existingCrypto.getRandomValues
    : null;
  const existingDigest = typeof existingSubtle?.digest === 'function' ? existingSubtle.digest : null;

  const getRandomValues = (typedArray) => {
    assertRandomView(typedArray);
    const result = existingRandom
      ? existingRandom.call(existingCrypto, typedArray)
      : cryptoProvider.getRandomValues(typedArray);
    if (result !== typedArray) throw new Error('Secure random provider returned an unexpected value');
    return typedArray;
  };

  // A working native digest is forwarded without narrowing its algorithm support.
  // The SHA-256-only restrictions apply only when this adapter supplies digest.
  const digest = existingDigest
    ? function digestWithExistingImplementation(...args) {
      return existingDigest.apply(existingSubtle, args);
    }
    : async function digestWithExpoCrypto(algorithm, data) {
      if (algorithmName(algorithm) !== 'SHA-256') {
        throw new TypeError('Only SHA-256 is supported by this adapter');
      }
      const bytes = bytesFromBufferSource(data);
      const result = await cryptoProvider.digest(cryptoProvider.CryptoDigestAlgorithm.SHA256, bytes);
      return checkedSha256Result(result);
    };

  const forwardingFacade = (original, overrides) => {
    const surface = Object.create(original || null);
    for (const [name, value] of Object.entries(overrides)) {
      Object.defineProperty(surface, name, {
        configurable: false,
        enumerable: true,
        writable: false,
        value,
      });
    }
    return new Proxy(surface, {
      get(current, property, receiver) {
        if (Object.prototype.hasOwnProperty.call(current, property)) {
          return Reflect.get(current, property, receiver);
        }
        if (!original) return undefined;
        const value = Reflect.get(original, property, original);
        return typeof value === 'function' ? value.bind(original) : value;
      },
      has(current, property) {
        return property in current || Boolean(original && property in original);
      },
    });
  };
  const subtle = forwardingFacade(existingSubtle, { digest });
  return forwardingFacade(existingCrypto, { getRandomValues, subtle });
}

function captureRuntime(target, cryptoApi = target.crypto) {
  const subtle = cryptoApi?.subtle;
  return {
    crypto: cryptoApi,
    getRandomValues: cryptoApi?.getRandomValues,
    subtle,
    digest: subtle?.digest,
    TextEncoder: target.TextEncoder,
    btoa: target.btoa,
  };
}

function runtimeMatches(target, fingerprint) {
  try {
    const current = captureRuntime(target);
    return current.crypto === fingerprint.crypto &&
      current.getRandomValues === fingerprint.getRandomValues &&
      current.subtle === fingerprint.subtle &&
      current.digest === fingerprint.digest &&
      current.TextEncoder === fingerprint.TextEncoder &&
      current.btoa === fingerprint.btoa;
  } catch {
    return false;
  }
}

function descriptorsEqual(left, right) {
  if (!left || !right) return left === right;
  return left.configurable === right.configurable &&
    left.enumerable === right.enumerable &&
    left.writable === right.writable &&
    left.value === right.value &&
    left.get === right.get &&
    left.set === right.set;
}

function restorePublication(target, publication) {
  if (!publication) return false;
  try {
    if (target.crypto !== publication.candidate) return false;
    if (publication.previousDescriptor) {
      Object.defineProperty(target, 'crypto', publication.previousDescriptor);
      const restored = Object.getOwnPropertyDescriptor(target, 'crypto');
      return descriptorsEqual(restored, publication.previousDescriptor) &&
        target.crypto === publication.previousCrypto;
    }
    if (!Reflect.deleteProperty(target, 'crypto')) return false;
    return !Object.prototype.hasOwnProperty.call(target, 'crypto') &&
      target.crypto === publication.previousCrypto;
  } catch {
    return false;
  }
}

function publishCandidate(target, previousCrypto, candidate) {
  const previousDescriptor = Object.getOwnPropertyDescriptor(target, 'crypto');
  if (previousDescriptor &&
      (!Object.prototype.hasOwnProperty.call(previousDescriptor, 'value') || !previousDescriptor.writable)) {
    throw new Error('Global crypto property cannot be safely replaced');
  }
  const publication = { candidate, previousCrypto, previousDescriptor };
  try {
    if (previousDescriptor) {
      Object.defineProperty(target, 'crypto', { ...previousDescriptor, value: candidate });
    } else {
      Object.defineProperty(target, 'crypto', {
        configurable: true,
        enumerable: true,
        writable: true,
        value: candidate,
      });
    }
    if (target.crypto !== candidate) throw new Error('Global crypto assignment was not retained');
  } catch (error) {
    restorePublication(target, publication);
    throw error;
  }
  if (target.crypto === previousCrypto) throw new Error('Global crypto was not replaced');
  return publication;
}

async function verifyCryptoRuntime(cryptoApi, target) {
  const Encoder = target.TextEncoder;
  if (typeof Encoder !== 'function') throw new Error('TextEncoder unavailable');
  const encoded = new Encoder().encode('abc');
  if (!(encoded instanceof Uint8Array) || encoded.length !== 3 || encoded[0] !== 97 || encoded[1] !== 98 || encoded[2] !== 99) {
    throw new Error('TextEncoder self-check failed');
  }

  if (typeof target.btoa !== 'function') throw new Error('Base64 encoder unavailable');
  const probe = new Uint8Array(16);
  const randomResult = cryptoApi.getRandomValues(probe);
  if (randomResult !== probe) throw new Error('Secure random self-check failed');
  probe.fill(0);

  const result = checkedSha256Result(await cryptoApi.subtle.digest('SHA-256', encoded));
  const bytes = new Uint8Array(result);
  if (toHex(bytes) !== SHA256_ABC_HEX) throw new Error('SHA-256 self-check failed');
  const binary = Array.from(bytes, (byte) => String.fromCharCode(byte)).join('');
  if (target.btoa.call(target, binary) !== SHA256_ABC_BASE64) throw new Error('Base64 self-check failed');
}

/** Installs a narrow Expo Crypto backed WebCrypto surface for SHA-256 PKCE only. */
export function initializeCryptoRuntimeAdapter({
  target = globalThis,
  cryptoProvider,
  timeoutMs = CRYPTO_RUNTIME_INIT_TIMEOUT_MS,
} = {}) {
  if (!target || (typeof target !== 'object' && typeof target !== 'function')) {
    return Promise.resolve(false);
  }
  const previous = readinessByTarget.get(target);
  if (previous) return previous.promise.then(() => isSecureCryptoRuntimeReady(target));

  const duration = Number.isFinite(timeoutMs) && timeoutMs > 0
    ? timeoutMs
    : CRYPTO_RUNTIME_INIT_TIMEOUT_MS;
  const state = {
    ready: false,
    cancelled: false,
    promise: null,
    validatedRuntime: null,
    publication: null,
  };
  readinessByTarget.set(target, state);

  const runInitialization = async () => {
    try {
      const originalCrypto = target.crypto;
      const initialFingerprint = captureRuntime(target, originalCrypto);
      const randomAvailable = typeof originalCrypto?.getRandomValues === 'function';
      const digestAvailable = typeof originalCrypto?.subtle?.digest === 'function';

      if (randomAvailable && digestAvailable) {
        await verifyCryptoRuntime(originalCrypto, target);
        if (state.cancelled || !runtimeMatches(target, initialFingerprint)) return false;
        state.validatedRuntime = initialFingerprint;
      } else {
        let provider = cryptoProvider;
        if (provider === undefined) {
          try {
            provider = require('expo-crypto');
          } catch {
            provider = null;
          }
        }
        if (!provider) throw new Error('Expo Crypto module unavailable');

        const candidate = buildCandidate(originalCrypto, provider);
        const targetDescriptor = Object.getOwnPropertyDescriptor(target, 'crypto');
        await verifyCryptoRuntime(candidate, target);
        if (state.cancelled || target.crypto !== originalCrypto ||
            !descriptorsEqual(Object.getOwnPropertyDescriptor(target, 'crypto'), targetDescriptor) ||
            target.TextEncoder !== initialFingerprint.TextEncoder || target.btoa !== initialFingerprint.btoa) {
          return false;
        }

        state.publication = publishCandidate(target, originalCrypto, candidate);
        const publishedFingerprint = captureRuntime(target);
        await verifyCryptoRuntime(target.crypto, target);
        if (state.cancelled) return false;
        if (!runtimeMatches(target, publishedFingerprint)) {
          state.ready = false;
          state.validatedRuntime = null;
          restorePublication(target, state.publication);
          return false;
        }
        state.validatedRuntime = publishedFingerprint;
      }

      if (state.cancelled) return false;
      state.ready = true;
      return true;
    } catch {
      state.ready = false;
      state.validatedRuntime = null;
      if (!state.cancelled && state.publication) restorePublication(target, state.publication);
      return false;
    }
  };

  const operation = runInitialization().catch(() => false);
  let timerId;
  const timeout = new Promise((resolve) => {
    timerId = setTimeout(() => {
      state.cancelled = true;
      state.ready = false;
      state.validatedRuntime = null;
      if (state.publication) restorePublication(target, state.publication);
      resolve(false);
    }, duration);
  });

  state.promise = Promise.race([operation, timeout]).then((result) => {
    clearTimeout(timerId);
    const ready = Boolean(result && !state.cancelled && state.ready &&
      state.validatedRuntime && runtimeMatches(target, state.validatedRuntime));
    if (!ready) {
      state.ready = false;
      state.validatedRuntime = null;
    }
    return ready;
  }, () => {
    clearTimeout(timerId);
    state.ready = false;
    state.validatedRuntime = null;
    return false;
  });
  return state.promise;
}

export function isSecureCryptoRuntimeReady(target = globalThis) {
  const state = readinessByTarget.get(target);
  if (!state?.ready || !state.validatedRuntime) return false;
  if (!runtimeMatches(target, state.validatedRuntime)) {
    state.ready = false;
    state.validatedRuntime = null;
    return false;
  }
  return true;
}