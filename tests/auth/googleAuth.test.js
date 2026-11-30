import {
  GOOGLE_AUTH_ENABLED,
  GOOGLE_AUTH_REDIRECT,
  createGoogleAuthAttemptId,
  isGoogleAuthCallbackUrl,
  parseGoogleAuthCallback,
} from '../../src/auth/googleAuth';

describe('Google OAuth callback utilities', () => {
  test('remains unreleased until security and runtime gates pass', () => {
    expect(GOOGLE_AUTH_ENABLED).toBe(false);
  });

  test('creates a 128-bit attempt id only through secure random values', () => {
    const cryptoApi = {
      getRandomValues: jest.fn((bytes) => bytes.fill(0xab)),
      subtle: { digest: jest.fn() },
    };
    expect(createGoogleAuthAttemptId(cryptoApi, globalThis.TextEncoder)).toBe('ab'.repeat(16));
    expect(cryptoApi.getRandomValues).toHaveBeenCalledTimes(1);
    expect(() => createGoogleAuthAttemptId({ getRandomValues: jest.fn() }, globalThis.TextEncoder))
      .toThrow('Secure PKCE cryptography is unavailable');
  });

  test('accepts only the exact OAuth scheme, authority and callback path', () => {
    expect(GOOGLE_AUTH_REDIRECT).toBe('usgcorso://auth/callback');
    expect(isGoogleAuthCallbackUrl('usgcorso://auth/callback?attempt=aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa&code=abc')).toBe(true);
    for (const value of [
      'https://auth/callback?attempt=aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa&code=abc',
      'usgcorso://reset-password?attempt=aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa&code=abc',
      'usgcorso://evil/callback?attempt=aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa&code=abc',
      'usgcorso://auth/callback/extra?attempt=aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa&code=abc',
      'usgcorso://user@auth/callback?attempt=aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa&code=abc',
      'usgcorso://auth:443/callback?attempt=aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa&code=abc',
      'usgcorso:/callback?attempt=aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa&code=abc',
    ]) expect(isGoogleAuthCallbackUrl(value)).toBe(false);
  });

  test('rejects missing, duplicate, malformed and unexpected callback parameters', () => {
    const root = 'usgcorso://auth/callback';
    const attempt = 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa';
    expect(parseGoogleAuthCallback(`${root}?code=abc`)).toBeNull();
    expect(parseGoogleAuthCallback(`${root}?attempt=${attempt}`)).toBeNull();
    expect(parseGoogleAuthCallback(`${root}?attempt=${attempt}&attempt=${attempt}&code=abc`)).toBeNull();
    expect(parseGoogleAuthCallback(`${root}?attempt=short&code=abc`)).toBeNull();
    expect(parseGoogleAuthCallback(`${root}?attempt=${attempt}&code=abc&access_token=secret`)).toBeNull();
    expect(parseGoogleAuthCallback(`${root}?attempt=${attempt}&code=abc#fragment`)).toBeNull();
  });

  test('recognizes provider cancellation without exposing provider data', () => {
    const callback = parseGoogleAuthCallback(
      'usgcorso://auth/callback?attempt=aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa&error=access_denied&error_description=cancelled'
    );
    expect(callback).toEqual({
      attemptId: 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
      code: null,
      failed: true,
    });
    expect(parseGoogleAuthCallback(
      'usgcorso://auth/callback?attempt=aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa&code=abc&error=access_denied'
    )).toBeNull();
    expect(parseGoogleAuthCallback(
      'usgcorso://auth/callback?attempt=aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa#error_code=access_denied&error_description=cancelled'
    )).toEqual({
      attemptId: 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
      code: null,
      failed: true,
    });
  });
});
