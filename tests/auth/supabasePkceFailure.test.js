import { createClient } from '@supabase/supabase-js';

const mockHash = Uint8Array.from(
  'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad'.match(/../g),
  (byte) => parseInt(byte, 16)
);

function makeStorage() {
  const values = new Map();
  return {
    values,
    getItem: async (key) => values.has(key) ? values.get(key) : null,
    setItem: async (key, value) => values.set(key, value),
    removeItem: async (key) => values.delete(key),
  };
}

test('auth-js PKCE digest failure leaves an isolated orphan and retry uses a new flow slot', async () => {
  const cryptoDescriptor = Object.getOwnPropertyDescriptor(globalThis, 'crypto');
  let randomSequence = 1;
  let failNextDigest = true;
  const runtimeCrypto = {
    getRandomValues(typedArray) {
      typedArray.fill(randomSequence++);
      return typedArray;
    },
    subtle: {
      async digest(_algorithm, input) {
        if (failNextDigest) {
          failNextDigest = false;
          throw new Error('injected SHA-256 failure');
        }
        const bytes = new Uint8Array(input);
        return bytes.length ? mockHash.slice().buffer : new Uint8Array(32).buffer;
      },
    },
  };
  Object.defineProperty(globalThis, 'crypto', {
    configurable: true,
    enumerable: true,
    writable: true,
    value: runtimeCrypto,
  });

  const storage = makeStorage();
  let slotKeysAtRequest = [];
  const fetch = jest.fn(async (_url, init) => {
    slotKeysAtRequest = [...storage.values.keys()].filter((key) => /-flow-.+-code-verifier$/.test(key));
    const requestBody = JSON.parse(init.body);
    expect(requestBody.code_challenge_method).toBe('s256');
    throw new Error('network unavailable after challenge creation');
  });
  const client = createClient('https://auth.example.test', 'public-test-key', {
    auth: {
      storage,
      flowType: 'pkce',
      autoRefreshToken: false,
      detectSessionInUrl: false,
    },
    global: { fetch },
  });

  try {
    await client.auth.getSession();
    await expect(client.auth.signUp({ email: 'user@example.test', password: 'Password1!' }))
      .rejects.toThrow('injected SHA-256 failure');
    expect(fetch).not.toHaveBeenCalled();
    const orphanSlots = [...storage.values.keys()].filter((key) => /-flow-.+-code-verifier$/.test(key));
    expect(orphanSlots).toHaveLength(1);
    expect([...storage.values.keys()].some((key) => key.endsWith('-code-verifier') && !key.includes('-flow-') && !key.endsWith('-flows-code-verifier'))).toBe(false);

    const retry = await client.auth.signUp({ email: 'user@example.test', password: 'Password1!' });
    expect(retry.error).toBeTruthy();
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(slotKeysAtRequest).toHaveLength(2);
    expect(slotKeysAtRequest[0]).not.toBe(slotKeysAtRequest[1]);
  } finally {
    await client.auth.dispose();
    if (cryptoDescriptor) Object.defineProperty(globalThis, 'crypto', cryptoDescriptor);
    else delete globalThis.crypto;
  }
});
test('auth-js password reset PKCE digest failure preserves observable storage semantics and retry uses a new flow slot', async () => {
  const cryptoDescriptor = Object.getOwnPropertyDescriptor(globalThis, 'crypto');
  let randomSequence = 21;
  let failNextDigest = true;
  const runtimeCrypto = {
    getRandomValues(typedArray) {
      typedArray.fill(randomSequence++);
      return typedArray;
    },
    subtle: {
      async digest(_algorithm, input) {
        if (failNextDigest) {
          failNextDigest = false;
          throw new Error('injected SHA-256 failure');
        }
        const bytes = new Uint8Array(input);
        return bytes.length ? mockHash.slice().buffer : new Uint8Array(32).buffer;
      },
    },
  };
  Object.defineProperty(globalThis, 'crypto', {
    configurable: true,
    enumerable: true,
    writable: true,
    value: runtimeCrypto,
  });

  const storage = makeStorage();
  let flowSlotsAtRequest = [];
  const fetch = jest.fn(async (_url, init) => {
    flowSlotsAtRequest = [...storage.values.keys()].filter((key) => /-flow-.+-code-verifier$/.test(key));
    const requestBody = JSON.parse(init.body);
    expect(requestBody.code_challenge_method).toBe('s256');
    throw new Error('network unavailable after challenge creation');
  });
  const client = createClient('https://auth.example.test', 'public-test-key', {
    auth: {
      storage,
      flowType: 'pkce',
      autoRefreshToken: false,
      detectSessionInUrl: false,
    },
    global: { fetch },
  });

  try {
    await client.auth.getSession();
    await expect(client.auth.resetPasswordForEmail('user@example.test'))
      .rejects.toThrow('injected SHA-256 failure');
    expect(fetch).not.toHaveBeenCalled();
    const keysAfterDigestFailure = [...storage.values.keys()];
    const orphanSlots = keysAfterDigestFailure.filter((key) => /-flow-.+-code-verifier$/.test(key));
    const legacyKeys = keysAfterDigestFailure.filter((key) => key.endsWith('-code-verifier') && !key.includes('-flow-') && !key.endsWith('-flows-code-verifier'));
    const flowIndexes = keysAfterDigestFailure.filter((key) => key.endsWith('-flows-code-verifier'));
    expect(orphanSlots).toHaveLength(1);
    expect(legacyKeys).toHaveLength(1);
    expect(flowIndexes).toHaveLength(1);

    const retry = await client.auth.resetPasswordForEmail('user@example.test');
    expect(retry.error).toBeTruthy();
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(flowSlotsAtRequest).toHaveLength(2);
    expect(flowSlotsAtRequest[0]).not.toBe(flowSlotsAtRequest[1]);
    expect([...storage.values.keys()].filter((key) => /-flow-.+-code-verifier$/.test(key))).toContain(orphanSlots[0]);
  } finally {
    await client.auth.dispose();
    if (cryptoDescriptor) Object.defineProperty(globalThis, 'crypto', cryptoDescriptor);
    else delete globalThis.crypto;
  }
});