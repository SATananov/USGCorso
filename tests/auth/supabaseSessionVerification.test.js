describe('Supabase access-token verification transport', () => {
  const originalUrl = process.env.EXPO_PUBLIC_SUPABASE_URL;
  const originalKey = process.env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  const originalFetch = global.fetch;

  afterEach(() => {
    if (originalUrl === undefined) delete process.env.EXPO_PUBLIC_SUPABASE_URL;
    else process.env.EXPO_PUBLIC_SUPABASE_URL = originalUrl;
    if (originalKey === undefined) delete process.env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
    else process.env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY = originalKey;
    global.fetch = originalFetch;
    jest.resetModules();
  });

  test('validates a specific token with the Auth user endpoint without SDK session mutation', async () => {
    process.env.EXPO_PUBLIC_SUPABASE_URL = 'https://auth.example.test/';
    process.env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY = 'publishable-placeholder';
    const user = { id: 'server-user', email: 'server@example.test' };
    const fetchMock = jest.fn(async () => ({ ok: true, json: async () => user }));
    global.fetch = fetchMock;
    let verify;
    jest.isolateModules(() => { verify = require('../../src/lib/supabase').verifySupabaseAccessToken; });

    await expect(verify('private-access-token')).resolves.toEqual(user);
    expect(fetchMock).toHaveBeenCalledWith('https://auth.example.test/auth/v1/user', {
      method: 'GET',
      headers: {
        apikey: 'publishable-placeholder',
        Authorization: 'Bearer private-access-token',
      },
    });
  });

  test('fails closed for rejected JWTs and network errors', async () => {
    process.env.EXPO_PUBLIC_SUPABASE_URL = 'https://auth.example.test';
    process.env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY = 'publishable-placeholder';
    const fetchMock = jest.fn(async () => ({ ok: false, status: 401 }));
    global.fetch = fetchMock;
    let verify;
    jest.isolateModules(() => { verify = require('../../src/lib/supabase').verifySupabaseAccessToken; });
    await expect(verify('rejected-token')).resolves.toBeNull();
    fetchMock.mockRejectedValueOnce(new Error('offline'));
    await expect(verify('offline-token')).resolves.toBeNull();
  });
});
