import ExpoCrypto from 'expo-crypto';
import {
  initializeCryptoRuntimeAdapter,
  isSecureCryptoRuntimeReady,
} from '../../src/lib/cryptoRuntimeAdapter';

const mockHash = Uint8Array.from(
  'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad'.match(/../g),
  (byte) => parseInt(byte, 16)
);

jest.mock('expo-crypto', () => ({
  CryptoDigestAlgorithm: { SHA256: 'SHA-256' },
  getRandomValues: jest.fn((typedArray) => {
    typedArray.fill(0x5a);
    return typedArray;
  }),
  digest: jest.fn(async (_algorithm, data) => {
    const bytes = new Uint8Array(data);
    if (bytes.length === 3 && bytes[0] === 97 && bytes[1] === 98 && bytes[2] === 99) return mockHash.slice().buffer;
    return new Uint8Array(32).buffer;
  }),
}));

function makeTarget(extra = {}) {
  return {
    TextEncoder,
    btoa: (binary) => Buffer.from(binary, 'binary').toString('base64'),
    crypto: undefined,
    ...extra,
  };
}

function nextTick() {
  return new Promise((resolve) => setImmediate(resolve));
}

describe('production crypto runtime adapter', () => {
  beforeEach(() => {
    ExpoCrypto.getRandomValues.mockClear();
    ExpoCrypto.digest.mockClear();
    ExpoCrypto.getRandomValues.mockImplementation((typedArray) => {
      typedArray.fill(0x5a);
      return typedArray;
    });
    ExpoCrypto.digest.mockImplementation(async (_algorithm, data) => {
      const bytes = new Uint8Array(data);
      if (bytes.length === 3 && bytes[0] === 97 && bytes[1] === 98 && bytes[2] === 99) return mockHash.slice().buffer;
      return new Uint8Array(32).buffer;
    });
  });

  test('installs Expo Crypto when neither required capability exists', async () => {
    const target = makeTarget();
    expect(await initializeCryptoRuntimeAdapter({ target })).toBe(true);
    expect(isSecureCryptoRuntimeReady(target)).toBe(true);
    expect(ExpoCrypto.getRandomValues).toHaveBeenCalled();
    expect(ExpoCrypto.digest).toHaveBeenCalled();
    const bytes = new Uint8Array(4);
    expect(target.crypto.getRandomValues(bytes)).toBe(bytes);
    const verifierWords = new Uint32Array(56);
    expect(target.crypto.getRandomValues(verifierWords)).toBe(verifierWords);
    await expect(target.crypto.subtle.digest('SHA-256', new TextEncoder().encode('abc')))
      .resolves.toBeInstanceOf(ArrayBuffer);
  });

  test('preserves existing random and supplies only the missing SHA-256 digest', async () => {
    const existingRandom = jest.fn(function fillRandom(view) {
      if (this.marker !== 'native-random') throw new Error('random receiver changed');
      view.fill(0x33);
      return view;
    });
    const existingCrypto = { marker: 'native-random', getRandomValues: existingRandom };
    const target = makeTarget({ crypto: existingCrypto });
    expect(await initializeCryptoRuntimeAdapter({ target })).toBe(true);
    expect(target.crypto).not.toBe(existingCrypto);
    expect(existingRandom).toHaveBeenCalled();
    expect(ExpoCrypto.getRandomValues).not.toHaveBeenCalled();
    await expect(target.crypto.subtle.digest('SHA-512', new Uint8Array())).rejects.toThrow('Only SHA-256');
    const result = await target.crypto.subtle.digest('SHA-256', new TextEncoder().encode('abc'));
    expect(Array.from(new Uint8Array(result))).toEqual(Array.from(mockHash));
  });

  test('preserves a full existing digest implementation when only random is missing', async () => {
    const existingSubtle = {
      marker: 'native-digest',
      async digest(algorithm, data) {
        if (this.marker !== 'native-digest') throw new Error('digest receiver changed');
        if (algorithm === 'SHA-256') {
          const bytes = new Uint8Array(data);
          if (bytes.length === 3 && bytes[0] === 97 && bytes[1] === 98 && bytes[2] === 99) return mockHash.slice().buffer;
          return new Uint8Array(32).buffer;
        }
        if (algorithm === 'SHA-512') return new Uint8Array(64).buffer;
        throw new Error('unexpected algorithm');
      },
    };
    const existingCrypto = { subtle: existingSubtle };
    const target = makeTarget({ crypto: existingCrypto });
    expect(await initializeCryptoRuntimeAdapter({ target })).toBe(true);
    expect(ExpoCrypto.getRandomValues).toHaveBeenCalled();
    expect(ExpoCrypto.digest).not.toHaveBeenCalled();
    const sha512 = await target.crypto.subtle.digest('SHA-512', new Uint8Array([1, 2, 3]));
    expect(sha512.byteLength).toBe(64);
  });

  test('preserves both available methods and their receivers without Expo fallbacks', async () => {
    const existing = {
      marker: 'existing',
      getRandomValues(typedArray) {
        if (this.marker !== 'existing') throw new Error('receiver changed');
        typedArray.fill(0x33);
        return typedArray;
      },
      subtle: {
        async digest(algorithm, data) {
          if (this !== existing.subtle || algorithm !== 'SHA-256') throw new Error('digest receiver changed');
          const bytes = new Uint8Array(data);
          if (bytes.length === 3 && bytes[0] === 97 && bytes[1] === 98 && bytes[2] === 99) return mockHash.slice().buffer;
          return new Uint8Array(32).buffer;
        },
      },
    };
    const target = makeTarget({ crypto: existing });
    expect(await initializeCryptoRuntimeAdapter({ target })).toBe(true);
    expect(target.crypto).toBe(existing);
    expect(ExpoCrypto.getRandomValues).not.toHaveBeenCalled();
    expect(ExpoCrypto.digest).not.toHaveBeenCalled();
  });

  test('handles ArrayBuffer and exact TypedArray byte offsets', async () => {
    const target = makeTarget();
    await initializeCryptoRuntimeAdapter({ target });
    const backing = new Uint8Array([9, 97, 98, 99, 8]);
    const offsetView = new Uint8Array(backing.buffer, 1, 3);
    const offsetHash = await target.crypto.subtle.digest({ name: 'sha-256' }, offsetView);
    const arrayBufferHash = await target.crypto.subtle.digest('SHA-256', new TextEncoder().encode('abc').buffer);
    expect(Array.from(new Uint8Array(offsetHash))).toEqual(Array.from(mockHash));
    expect(Array.from(new Uint8Array(arrayBufferHash))).toEqual(Array.from(mockHash));
  });

  test('rejects unsupported algorithms, inputs, random views, quotas, and oversized digests', async () => {
    const target = makeTarget();
    await initializeCryptoRuntimeAdapter({ target });
    await expect(target.crypto.subtle.digest('SHA-512', new Uint8Array())).rejects.toThrow('Only SHA-256');
    await expect(target.crypto.subtle.digest('SHA-256', 'abc')).rejects.toThrow('BufferSource');
    await expect(target.crypto.subtle.digest('SHA-256', new Uint8Array(16 * 1024 * 1024 + 1)))
      .rejects.toThrow('input exceeds adapter limit');
    expect(() => target.crypto.getRandomValues(new Float32Array(2))).toThrow('integer TypedArray');
    expect(() => target.crypto.getRandomValues(new DataView(new ArrayBuffer(4)))).toThrow('integer TypedArray');
    expect(() => target.crypto.getRandomValues(new Uint8Array(65537))).toThrow('WebCrypto quota');
  });

  test('fails closed without publishing a partial candidate after random failure or missing module', async () => {
    const randomTarget = makeTarget();
    ExpoCrypto.getRandomValues.mockImplementation(() => { throw new Error('random failed'); });
    expect(await initializeCryptoRuntimeAdapter({ target: randomTarget })).toBe(false);
    expect(Object.prototype.hasOwnProperty.call(randomTarget, 'crypto')).toBe(true);
    expect(randomTarget.crypto).toBeUndefined();
    expect(isSecureCryptoRuntimeReady(randomTarget)).toBe(false);

    const missingTarget = makeTarget();
    expect(await initializeCryptoRuntimeAdapter({ target: missingTarget, cryptoProvider: null })).toBe(false);
    expect(missingTarget.crypto).toBeUndefined();
    expect(isSecureCryptoRuntimeReady(missingTarget)).toBe(false);
  });

  test('restores the exact previous property descriptor after post-publication verification fails', async () => {
    const originalCrypto = {
      marker: 'previous',
      getRandomValues(view) { view.fill(0x44); return view; },
    };
    const target = makeTarget();
    Object.defineProperty(target, 'crypto', {
      configurable: true,
      enumerable: false,
      writable: true,
      value: originalCrypto,
    });
    const previousDescriptor = Object.getOwnPropertyDescriptor(target, 'crypto');
    let digestCalls = 0;
    ExpoCrypto.digest.mockImplementation(async () => {
      digestCalls += 1;
      return digestCalls === 1 ? mockHash.slice().buffer : new Uint8Array(32).buffer;
    });

    expect(await initializeCryptoRuntimeAdapter({ target })).toBe(false);
    expect(Object.getOwnPropertyDescriptor(target, 'crypto')).toEqual(previousDescriptor);
    expect(target.crypto).toBe(originalCrypto);
    expect(isSecureCryptoRuntimeReady(target)).toBe(false);
  });

  test('does not overwrite an unrelated newer crypto object during rollback', async () => {
    const target = makeTarget();
    let resolvePostDigest;
    let reachedPostDigest;
    const postDigestStarted = new Promise((resolve) => { reachedPostDigest = resolve; });
    let digestCalls = 0;
    ExpoCrypto.digest.mockImplementation(async () => {
      digestCalls += 1;
      if (digestCalls === 1) return mockHash.slice().buffer;
      reachedPostDigest();
      return new Promise((resolve) => { resolvePostDigest = resolve; });
    });

    const initializing = initializeCryptoRuntimeAdapter({ target });
    await postDigestStarted;
    expect(Object.prototype.hasOwnProperty.call(target, 'crypto')).toBe(true);
    const newerCrypto = { provider: 'unrelated' };
    target.crypto = newerCrypto;
    resolvePostDigest(new Uint8Array(32).buffer);
    expect(await initializing).toBe(false);
    expect(target.crypto).toBe(newerCrypto);
    expect(isSecureCryptoRuntimeReady(target)).toBe(false);
  });

  test('keeps PKCE unavailable if safe descriptor restoration itself fails', async () => {
    const target = makeTarget();
    let digestCalls = 0;
    ExpoCrypto.digest.mockImplementation(async () => {
      digestCalls += 1;
      if (digestCalls === 1) return mockHash.slice().buffer;
      Object.defineProperty(target, 'crypto', {
        configurable: false,
        enumerable: true,
        writable: false,
        value: target.crypto,
      });
      return new Uint8Array(32).buffer;
    });

    expect(await initializeCryptoRuntimeAdapter({ target })).toBe(false);
    expect(target.crypto).toBeTruthy();
    expect(isSecureCryptoRuntimeReady(target)).toBe(false);
  });

  test('rolls back publication when the post-verification runtime identity changes', async () => {
    const target = makeTarget();
    const previous = { marker: 'prior-provider' };
    Object.defineProperty(target, 'crypto', {
      configurable: true,
      enumerable: false,
      writable: true,
      value: previous,
    });
    const descriptor = Object.getOwnPropertyDescriptor(target, 'crypto');
    let digestCalls = 0;
    ExpoCrypto.digest.mockImplementation(async () => {
      digestCalls += 1;
      if (digestCalls === 2) target.btoa = (binary) => Buffer.from(binary, 'binary').toString('base64');
      return mockHash.slice().buffer;
    });

    expect(await initializeCryptoRuntimeAdapter({ target })).toBe(false);
    expect(Object.getOwnPropertyDescriptor(target, 'crypto')).toEqual(descriptor);
    expect(target.crypto).toBe(previous);
    expect(isSecureCryptoRuntimeReady(target)).toBe(false);
  });
  test('times out before publication and ignores late completion', async () => {
    const target = makeTarget();
    let resolveDigest;
    const cryptoProvider = {
      CryptoDigestAlgorithm: { SHA256: 'SHA-256' },
      getRandomValues: (typedArray) => typedArray,
      digest: () => new Promise((resolve) => { resolveDigest = resolve; }),
    };
    const initializing = initializeCryptoRuntimeAdapter({ target, cryptoProvider, timeoutMs: 10 });
    expect(await initializing).toBe(false);
    expect(Object.prototype.hasOwnProperty.call(target, 'crypto')).toBe(true);
    resolveDigest(mockHash.slice().buffer);
    await nextTick();
    expect(Object.prototype.hasOwnProperty.call(target, 'crypto')).toBe(true);
    expect(isSecureCryptoRuntimeReady(target)).toBe(false);
  });

  test('times out after publication, restores the prior state, and ignores late rejection', async () => {
    const target = makeTarget();
    let digestCalls = 0;
    let rejectPostDigest;
    let reachedPostDigest;
    const postDigestStarted = new Promise((resolve) => { reachedPostDigest = resolve; });
    const cryptoProvider = {
      CryptoDigestAlgorithm: { SHA256: 'SHA-256' },
      getRandomValues: (typedArray) => typedArray,
      digest: () => {
        digestCalls += 1;
        if (digestCalls === 1) return Promise.resolve(mockHash.slice().buffer);
        reachedPostDigest();
        return new Promise((_resolve, reject) => { rejectPostDigest = reject; });
      },
    };
    const initializing = initializeCryptoRuntimeAdapter({ target, cryptoProvider, timeoutMs: 20 });
    await postDigestStarted;
    expect(Object.prototype.hasOwnProperty.call(target, 'crypto')).toBe(true);
    expect(await initializing).toBe(false);
    expect(Object.prototype.hasOwnProperty.call(target, 'crypto')).toBe(true);
    rejectPostDigest(new Error('late native digest rejection'));
    await nextTick();
    expect(Object.prototype.hasOwnProperty.call(target, 'crypto')).toBe(true);
    expect(isSecureCryptoRuntimeReady(target)).toBe(false);
  });

  test('is idempotent and invalidates readiness after provider or method identity changes', async () => {
    const existing = {
      getRandomValues: (view) => view,
      subtle: { digest: async () => mockHash.slice().buffer },
    };
    const target = makeTarget({ crypto: existing });
    expect(await initializeCryptoRuntimeAdapter({ target })).toBe(true);
    expect(isSecureCryptoRuntimeReady(target)).toBe(true);
    expect(await initializeCryptoRuntimeAdapter({ target })).toBe(true);

    target.crypto = { provider: 'new provider' };
    expect(isSecureCryptoRuntimeReady(target)).toBe(false);
    expect(await initializeCryptoRuntimeAdapter({ target })).toBe(false);
    expect(target.crypto.provider).toBe('new provider');

    const methodTarget = makeTarget({ crypto: {
      getRandomValues: (view) => view,
      subtle: { digest: async () => mockHash.slice().buffer },
    } });
    expect(await initializeCryptoRuntimeAdapter({ target: methodTarget })).toBe(true);
    methodTarget.crypto.getRandomValues = (view) => view;
    expect(isSecureCryptoRuntimeReady(methodTarget)).toBe(false);
  });
});