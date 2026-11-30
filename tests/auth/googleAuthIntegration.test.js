import React from 'react';
import { act, renderHook, waitFor } from '@testing-library/react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Linking } from 'react-native';
import { AuthProvider, isNormalAuthenticatedSession, useAuth } from '../../src/auth/AuthContext';
import { supabase } from '../../src/lib/supabase';
import { createGoogleAuthAttemptId, GOOGLE_AUTH_PENDING_KEY } from '../../src/auth/googleAuth';
import { createOAuthSessionGuard, guardWithSessionIdentity, GOOGLE_AUTH_SESSION_GUARD_KEY } from '../../src/auth/oauthSessionGuard';
import { authCopy } from '../../src/auth/authCopy';

jest.mock('../../src/lib/supabase', () => {
  let listener;
  let session = null;
  return {
    SUPABASE_AUTH_FLOW_TYPE: 'pkce',
    supabase: {
      auth: {
        getSession: jest.fn(async () => ({ data: { session } })),
        onAuthStateChange: jest.fn((callback) => {
          listener = callback;
          return { data: { subscription: { unsubscribe: jest.fn() } } };
        }),
        signInWithPassword: jest.fn(),
        signUp: jest.fn(),
        signOut: jest.fn(),
        resetPasswordForEmail: jest.fn(),
        updateUser: jest.fn(),
        verifyOtp: jest.fn(),
        signInWithOAuth: jest.fn(),
        exchangeCodeForSession: jest.fn(),
      },
    },
    setMockSession: (value) => { session = value; },
    emitAuthEvent: (event, value) => listener?.(event, value),
    verifySupabaseAccessToken: jest.fn(async (token) => {
      try {
        const payload = JSON.parse(Buffer.from(token.split('.')[1], 'base64url').toString('utf8'));
        return { id: payload.sub, email: payload.email };
      } catch { return null; }
    }),
  };
});

jest.mock('../../src/lib/cryptoRuntimeAdapter', () => ({
  isSecureCryptoRuntimeReady: jest.fn(() => true),
}));

import { isSecureCryptoRuntimeReady } from '../../src/lib/cryptoRuntimeAdapter';

jest.mock('../../src/auth/googleAuth', () => ({
  ...jest.requireActual('../../src/auth/googleAuth'),
  GOOGLE_AUTH_ENABLED: true,
  createGoogleAuthAttemptId: jest.fn(),
}));

const { emitAuthEvent, setMockSession, verifySupabaseAccessToken } = jest.requireMock('../../src/lib/supabase');
let attemptCounter = 0;

function makeSession(id = 'google-user', sessionId, tokenVersion = '0') {
  const suffix = Buffer.from(id).toString('hex').padEnd(12, '0').slice(0, 12);
  const binding = sessionId || `00000000-0000-4000-8000-${suffix}`;
  const payload = Buffer.from(JSON.stringify({ sub: id, email: `${id}@example.test`, session_id: binding, token_version: tokenVersion })).toString('base64url');
  return {
    access_token: `header.${payload}.signature`,
    refresh_token: `${id}-refresh`,
    user: { id, email: `${id}@example.test` },
  };
}

function callbackFor(attemptId, code = 'oauth-code') {
  return `usgcorso://auth/callback?attempt=${attemptId}&code=${code}`;
}

async function renderAuth() {
  const wrapper = ({ children }) => <AuthProvider>{children}</AuthProvider>;
  const rendered = await renderHook(() => useAuth(), { wrapper });
  await waitFor(() => expect(rendered.result.current.loading).toBe(false));
  return rendered;
}

describe('Google OAuth lifecycle through AuthProvider', () => {
  beforeEach(async () => {
    attemptCounter = 0;
    isSecureCryptoRuntimeReady.mockReturnValue(true);
    let authSession = null;
    await AsyncStorage.clear();
    setMockSession(authSession);
    supabase.auth.getSession.mockImplementation(async () => ({ data: { session: authSession } }));
    verifySupabaseAccessToken.mockReset().mockImplementation(async (token) => {
      try {
        const payload = JSON.parse(Buffer.from(token.split('.')[1], 'base64url').toString('utf8'));
        return { id: payload.sub, email: payload.email };
      } catch { return null; }
    });
    supabase.auth.signInWithOAuth.mockReset();
    supabase.auth.exchangeCodeForSession.mockReset();
    supabase.auth.signInWithPassword.mockClear();
    supabase.auth.signUp.mockClear();
    supabase.auth.resetPasswordForEmail.mockClear();
    jest.spyOn(Linking, 'openURL').mockReset().mockResolvedValue(undefined);
    createGoogleAuthAttemptId.mockImplementation(() => (++attemptCounter).toString(16).padStart(32, '0'));
    supabase.auth.signInWithOAuth.mockResolvedValue({
      data: { url: 'https://auth.example.test/authorize', flowId: 'flow-12345678' },
      error: null,
    });
    supabase.auth.exchangeCodeForSession.mockImplementation(async () => {
      authSession = makeSession();
      setMockSession(authSession);
      emitAuthEvent('SIGNED_IN', authSession);
      return { data: { session: authSession, user: authSession.user }, error: null };
    });
  });

  afterEach(() => jest.restoreAllMocks());

  test('denies OAuth when functional crypto readiness has failed', async () => {
    isSecureCryptoRuntimeReady.mockReturnValue(false);
    const { result } = await renderAuth();
    let started;
    await act(async () => { started = await result.current.startGoogleSignIn(); });

    expect(started.error).toEqual(expect.objectContaining({ message: 'Secure PKCE cryptography is unavailable' }));
    expect(supabase.auth.signInWithOAuth).not.toHaveBeenCalled();
    expect(await AsyncStorage.getItem(GOOGLE_AUTH_PENDING_KEY)).toBeNull();
  });

  test('denies PKCE signup and password reset when crypto readiness fails', async () => {
    isSecureCryptoRuntimeReady.mockReturnValue(false);
    const { result } = await renderAuth();
    let signup;
    let reset;
    await act(async () => {
      signup = await result.current.signUp('person@example.test', 'Password1!');
      reset = await result.current.requestPasswordReset('person@example.test');
    });

    expect(signup.error.message).toBe('Secure PKCE cryptography is unavailable');
    expect(reset.error.message).toBe('Secure PKCE cryptography is unavailable');
    expect(supabase.auth.signUp).not.toHaveBeenCalled();
    expect(supabase.auth.resetPasswordForEmail).not.toHaveBeenCalled();
  });

  test('starts a persistent PKCE attempt, opens the URL, and accepts its exact callback once', async () => {
    const { result } = await renderAuth();
    let started;
    await act(async () => { started = await result.current.startGoogleSignIn(); });

    expect(started.error).toBeNull();
    expect(supabase.auth.signInWithOAuth).toHaveBeenCalledWith({
      provider: 'google',
      options: {
        redirectTo: expect.stringMatching(/^usgcorso:\/\/auth\/callback\?attempt=[a-f0-9]{32}$/),
        skipBrowserRedirect: true,
      },
    });
    expect(Linking.openURL).toHaveBeenCalledWith('https://auth.example.test/authorize');
    const pending = JSON.parse(await AsyncStorage.getItem(GOOGLE_AUTH_PENDING_KEY));
    expect(pending).toMatchObject({ flowId: 'flow-12345678' });
    expect(result.current.googleAuthPending).toEqual(pending);

    let callbackResult;
    await act(async () => { callbackResult = await result.current.handleGoogleAuthCallback(callbackFor(pending.attemptId)); });
    expect(callbackResult.error).toBeNull();
    expect(supabase.auth.exchangeCodeForSession).toHaveBeenCalledWith('oauth-code', { flowId: 'flow-12345678' });
    expect(result.current.session.user.id).toBe('google-user');
    expect(await AsyncStorage.getItem(GOOGLE_AUTH_PENDING_KEY)).toBeNull();

    let duplicate;
    await act(async () => { duplicate = await result.current.handleGoogleAuthCallback(callbackFor(pending.attemptId)); });
    expect(duplicate.error).toBeTruthy();
    expect(supabase.auth.exchangeCodeForSession).toHaveBeenCalledTimes(1);
  });

  test('rejects malformed, unsolicited and mismatched callback attempts without exchange', async () => {
    const { result } = await renderAuth();
    for (const callback of [
      'usgcorso://reset-password?attempt=00000000000000000000000000000001&code=abc',
      'usgcorso://auth/callback?attempt=00000000000000000000000000000001',
      'usgcorso://auth/callback?attempt=00000000000000000000000000000001&code=abc',
    ]) {
      await act(async () => {
        const response = await result.current.handleGoogleAuthCallback(callback);
        expect(response.error).toBeTruthy();
      });
    }
    expect(supabase.auth.exchangeCodeForSession).not.toHaveBeenCalled();
  });

  test('rejects a late callback from a cancelled attempt after a newer retry starts', async () => {
    const { result } = await renderAuth();
    await act(async () => { await result.current.startGoogleSignIn(); });
    const oldAttempt = JSON.parse(await AsyncStorage.getItem(GOOGLE_AUTH_PENDING_KEY));
    await act(async () => { expect((await result.current.cancelGoogleSignIn()).error).toBeNull(); });
    await act(async () => { await result.current.startGoogleSignIn(); });
    const newAttempt = JSON.parse(await AsyncStorage.getItem(GOOGLE_AUTH_PENDING_KEY));
    expect(newAttempt.attemptId).not.toBe(oldAttempt.attemptId);

    await act(async () => {
      expect((await result.current.handleGoogleAuthCallback(callbackFor(oldAttempt.attemptId))).error).toBeTruthy();
    });
    expect(await AsyncStorage.getItem(GOOGLE_AUTH_PENDING_KEY)).toContain(newAttempt.attemptId);
    expect(supabase.auth.exchangeCodeForSession).not.toHaveBeenCalled();
  });

  test('clears a provider cancellation and allows an explicit safe retry', async () => {
    const { result } = await renderAuth();
    await act(async () => { await result.current.startGoogleSignIn(); });
    const pending = JSON.parse(await AsyncStorage.getItem(GOOGLE_AUTH_PENDING_KEY));
    await act(async () => {
      const response = await result.current.handleGoogleAuthCallback(
        `usgcorso://auth/callback?attempt=${pending.attemptId}&error=access_denied`
      );
      expect(response.error).toBeTruthy();
    });
    expect(await AsyncStorage.getItem(GOOGLE_AUTH_PENDING_KEY)).toBeNull();
    await act(async () => { expect((await result.current.startGoogleSignIn()).error).toBeNull(); });
    expect(supabase.auth.signInWithOAuth).toHaveBeenCalledTimes(2);
    expect(supabase.auth.exchangeCodeForSession).not.toHaveBeenCalled();
  });

  test('rejects an expired pending attempt and never exchanges its code', async () => {
    const attempt = {
      attemptId: '000000000000000000000000000000aa',
      flowId: 'flow-expired123',
      createdAt: Date.now() - 11 * 60 * 1000,
    };
    await AsyncStorage.setItem(GOOGLE_AUTH_PENDING_KEY, JSON.stringify(attempt));
    const { result } = await renderAuth();
    await act(async () => {
      expect((await result.current.handleGoogleAuthCallback(callbackFor(attempt.attemptId))).error).toBeTruthy();
    });
    expect(supabase.auth.exchangeCodeForSession).not.toHaveBeenCalled();
    expect(await AsyncStorage.getItem(GOOGLE_AUTH_PENDING_KEY)).toBeNull();
  });

  test('holds the auth guard while expired-attempt storage cleanup is unresolved', async () => {
    let finishRead;
    try {
      const { result } = await renderAuth();
      jest.useFakeTimers();
      AsyncStorage.getItem = jest.fn((key) => {
        if (key === GOOGLE_AUTH_PENDING_KEY) {
          return new Promise((resolve) => { finishRead = resolve; });
        }
        return AsyncStorage.multiGet([key]).then(([entry]) => entry?.[1] ?? null);
      });
      await act(async () => { await result.current.startGoogleSignIn(); });
      const expired = JSON.parse((await AsyncStorage.multiGet([GOOGLE_AUTH_PENDING_KEY]))[0][1]);
      await act(async () => {
        jest.advanceTimersByTime(10 * 60 * 1000);
        await Promise.resolve();
      });
      expect(finishRead).toBeDefined();

      let blocked;
      await act(async () => { blocked = await result.current.startGoogleSignIn(); });
      expect(blocked.error).toBeTruthy();
      jest.useRealTimers();
      finishRead(JSON.stringify(expired));
      await waitFor(() => expect(result.current.googleAuthPending).toBeNull());

      let retry;
      await act(async () => { retry = await result.current.startGoogleSignIn(); });
      expect(retry.error).toBeNull();
      const newer = JSON.parse((await AsyncStorage.multiGet([GOOGLE_AUTH_PENDING_KEY]))[0][1]);
      expect(newer.attemptId).not.toBe(expired.attemptId);
      expect(result.current.googleAuthPending.attemptId).toBe(newer.attemptId);
    } finally {
      AsyncStorage.getItem = jest.fn(async (key, callback) => {
        const [entry] = await AsyncStorage.multiGet([key]);
        const value = entry?.[1] ?? null;
        callback?.(null, value);
        return value;
      });
      jest.useRealTimers();
    }
  });

  test('recovers a pending attempt after process restart and handles a cold-start callback', async () => {
    const attempt = {
      attemptId: '000000000000000000000000000000bb',
      flowId: 'flow-cold-start',
      createdAt: Date.now(),
    };
    await AsyncStorage.setItem(GOOGLE_AUTH_PENDING_KEY, JSON.stringify(attempt));
    const { result } = await renderAuth();
    expect(result.current.googleAuthPending).toEqual(attempt);
    await act(async () => {
      expect((await result.current.handleGoogleAuthCallback(callbackFor(attempt.attemptId))).error).toBeNull();
    });
    expect(result.current.session.user.id).toBe('google-user');
  });

  test('clears pending state if the system browser cannot open', async () => {
    Linking.openURL.mockRejectedValueOnce(new Error('cannot open'));
    const { result } = await renderAuth();
    await act(async () => {
      expect((await result.current.startGoogleSignIn()).error).toBeTruthy();
    });
    expect(result.current.googleAuthPending).toBeNull();
    expect(await AsyncStorage.getItem(GOOGLE_AUTH_PENDING_KEY)).toBeNull();
  });

  test('blocks concurrent email/password operations while OAuth initiation is in flight', async () => {
    let resolveOAuth;
    supabase.auth.signInWithOAuth.mockImplementation(() => new Promise((resolve) => { resolveOAuth = resolve; }));
    const { result } = await renderAuth();
    let start;
    await act(async () => {
      start = result.current.startGoogleSignIn();
      await Promise.resolve();
      const emailLogin = await result.current.signIn('person@example.test', 'Password1!');
      expect(emailLogin.error).toBeTruthy();
    });
    await act(async () => {
      resolveOAuth({ data: { url: 'https://auth.example.test/authorize', flowId: 'flow-12345678' }, error: null });
      expect((await start).error).toBeNull();
    });
  });

  test('does not cancel a pending flow merely because the app regains focus', async () => {
    const { result } = await renderAuth();
    await act(async () => { await result.current.startGoogleSignIn(); });
    const pending = JSON.parse(await AsyncStorage.getItem(GOOGLE_AUTH_PENDING_KEY));
    expect(result.current.googleAuthPending).toEqual(pending);
    expect(await AsyncStorage.getItem(GOOGLE_AUTH_PENDING_KEY)).not.toBeNull();
  });

  test('blocks login, registration and recovery requests while OAuth is pending', async () => {
    const { result } = await renderAuth();
    await act(async () => { await result.current.startGoogleSignIn(); });
    await act(async () => {
      expect((await result.current.signIn('person@example.test', 'Password1!')).error).toBeTruthy();
      expect((await result.current.signUp('person@example.test', 'Password1!')).error).toBeTruthy();
      expect((await result.current.requestPasswordReset('person@example.test')).error).toBeTruthy();
    });
    expect(supabase.auth.signInWithPassword).not.toHaveBeenCalled();
    expect(supabase.auth.signUp).not.toHaveBeenCalled();
    expect(supabase.auth.resetPasswordForEmail).not.toHaveBeenCalled();
  });

  test('rejects a callback after an unrelated sign-in changes the pending authentication state', async () => {
    const { result } = await renderAuth();
    await act(async () => { await result.current.startGoogleSignIn(); });
    const pending = JSON.parse(await AsyncStorage.getItem(GOOGLE_AUTH_PENDING_KEY));
    const unrelated = makeSession('unrelated-user');
    await act(async () => { emitAuthEvent('SIGNED_IN', unrelated); });
    await waitFor(() => expect(result.current.googleAuthPending).toBeNull());

    await act(async () => {
      expect((await result.current.handleGoogleAuthCallback(callbackFor(pending.attemptId))).error).toBeTruthy();
    });
    expect(result.current.session.user.id).toBe('unrelated-user');
    expect(supabase.auth.exchangeCodeForSession).not.toHaveBeenCalled();
    expect(supabase.auth.signOut).not.toHaveBeenCalled();
  });

  test('does not exchange a callback while recovery quarantine is unresolved', async () => {
    const attempt = {
      attemptId: '000000000000000000000000000000cc',
      flowId: 'flow-quarantine',
      createdAt: Date.now(),
    };
    await AsyncStorage.setItem(GOOGLE_AUTH_PENDING_KEY, JSON.stringify(attempt));
    await AsyncStorage.setItem('usgcorso.password-recovery.pending.v1', JSON.stringify({ startedAt: Date.now() }));
    const { result } = await renderAuth();
    expect(result.current.googleAuthPending).toBeNull();
    expect(result.current.recoveryInterrupted).toBe(true);
    await act(async () => {
      expect((await result.current.handleGoogleAuthCallback(callbackFor(attempt.attemptId))).error).toBeTruthy();
    });
    expect(supabase.auth.exchangeCodeForSession).not.toHaveBeenCalled();
  });

  test('rejects an exchange whose returned identity differs from AuthContext and quarantines unknown provenance', async () => {
    const { result } = await renderAuth();
    await act(async () => { await result.current.startGoogleSignIn(); });
    const pending = JSON.parse(await AsyncStorage.getItem(GOOGLE_AUTH_PENDING_KEY));
    const returned = makeSession('oauth-returned-user');
    const authoritative = makeSession('newer-authoritative-user');
    supabase.auth.getSession
      .mockResolvedValueOnce({ data: { session: null } })
      .mockResolvedValue({ data: { session: authoritative } });
    supabase.auth.exchangeCodeForSession.mockImplementationOnce(async () => {
      setMockSession(authoritative);
      emitAuthEvent('SIGNED_IN', authoritative);
      return { data: { session: returned, user: returned.user }, error: null };
    });

    await act(async () => {
      expect((await result.current.handleGoogleAuthCallback(callbackFor(pending.attemptId))).error).toBeTruthy();
    });
    expect(result.current.session).toBeNull();
    expect(result.current.googleOAuthRecoveryRequired).toBe(true);
    expect(supabase.auth.signOut).not.toHaveBeenCalled();
  });

  test('keeps the exchanged session unavailable until authoritative verification finishes', async () => {
    const { result } = await renderAuth();
    await act(async () => { await result.current.startGoogleSignIn(); });
    const pending = JSON.parse(await AsyncStorage.getItem(GOOGLE_AUTH_PENDING_KEY));
    const candidate = makeSession();
    supabase.auth.getSession
      .mockResolvedValueOnce({ data: { session: null } })
      .mockResolvedValue({ data: { session: candidate } });
    let resolveExchange;
    supabase.auth.exchangeCodeForSession.mockImplementationOnce(() => new Promise((resolve) => {
      resolveExchange = () => {
        setMockSession(candidate);
        emitAuthEvent('SIGNED_IN', candidate);
        resolve({ data: { session: candidate, user: candidate.user }, error: null });
      };
    }));
    let callback;
    await act(async () => {
      callback = result.current.handleGoogleAuthCallback(callbackFor(pending.attemptId));
      await Promise.resolve();
    });
    expect(result.current.googleAuthVerificationPending).toBe(true);
    expect(result.current.session).toBeNull();
    expect(result.current.user).toBeNull();
    expect(isNormalAuthenticatedSession({
      session: candidate,
      loading: false,
      googleAuthVerificationPending: result.current.googleAuthVerificationPending,
    })).toBe(false);
    let completion;
    await act(async () => { resolveExchange(); completion = await callback; });
    expect(completion.error).toBeNull();
    expect(result.current.googleAuthVerificationPending).toBe(false);
    expect(result.current.googleOAuthRecoveryRequired).toBe(false);
    expect(result.current.session).toEqual(candidate);
  });




  test('session replacement before local signOut prevents cleanup', async () => {
    const candidate = makeSession('guarded-user');
    const replacement = makeSession('replacement-user');
    const guard = guardWithSessionIdentity(
      createOAuthSessionGuard('000000000000000000000000000000aa', Date.now()),
      candidate
    );
    await AsyncStorage.setItem(GOOGLE_AUTH_SESSION_GUARD_KEY, JSON.stringify(guard));
    setMockSession(candidate);
    supabase.auth.getSession.mockResolvedValue({ data: { session: candidate } });
    const { result } = await renderAuth();
    const previousVerify = verifySupabaseAccessToken.getMockImplementation();
    let enterVerify;
    let releaseVerify;
    const verificationStarted = new Promise((resolve) => { enterVerify = resolve; });
    const verificationRelease = new Promise((resolve) => { releaseVerify = resolve; });
    verifySupabaseAccessToken.mockImplementationOnce(async (token) => {
      enterVerify();
      await verificationRelease;
      const payload = JSON.parse(Buffer.from(token.split('.')[1], 'base64url').toString('utf8'));
      return { id: payload.sub, email: payload.email };
    });
    let response;
    await act(async () => {
      const cancel = result.current.cancelGoogleSignIn();
      await verificationStarted;
      setMockSession(replacement);
      emitAuthEvent('SIGNED_IN', replacement);
      releaseVerify();
      response = await cancel;
    });
    verifySupabaseAccessToken.mockImplementation(previousVerify);
    expect(response.error).toBeTruthy();
    expect(supabase.auth.signOut).not.toHaveBeenCalled();
    expect(result.current.session).toBeNull();
    expect(result.current.googleOAuthRecoveryRequired).toBe(true);
    expect(await AsyncStorage.getItem(GOOGLE_AUTH_SESSION_GUARD_KEY)).toBe(JSON.stringify(guard));
  });

  test('session replacement during Auth server verification keeps the candidate quarantined', async () => {
    const { result } = await renderAuth();
    await act(async () => { await result.current.startGoogleSignIn(); });
    const pending = JSON.parse(await AsyncStorage.getItem(GOOGLE_AUTH_PENDING_KEY));
    const candidate = makeSession('verified-candidate');
    const replacement = makeSession('new-session');
    supabase.auth.getSession
      .mockResolvedValueOnce({ data: { session: null } })
      .mockResolvedValue({ data: { session: replacement } });
    supabase.auth.exchangeCodeForSession.mockImplementationOnce(async () => {
      setMockSession(candidate);
      emitAuthEvent('SIGNED_IN', candidate);
      return { data: { session: candidate, user: candidate.user }, error: null };
    });
    const previousVerify = verifySupabaseAccessToken.getMockImplementation();
    let enterVerify;
    let releaseVerify;
    const verificationStarted = new Promise((resolve) => { enterVerify = resolve; });
    const verificationRelease = new Promise((resolve) => { releaseVerify = resolve; });
    let first = true;
    verifySupabaseAccessToken.mockImplementation(async (token) => {
      if (first && token === candidate.access_token) {
        first = false;
        enterVerify();
        await verificationRelease;
      }
      try {
        const payload = JSON.parse(Buffer.from(token.split('.')[1], 'base64url').toString('utf8'));
        return { id: payload.sub, email: payload.email };
      } catch { return null; }
    });
    let completion;
    await act(async () => {
      const callback = result.current.handleGoogleAuthCallback(callbackFor(pending.attemptId));
      await verificationStarted;
      setMockSession(replacement);
      emitAuthEvent('SIGNED_IN', replacement);
      releaseVerify();
      completion = await callback;
    });
    verifySupabaseAccessToken.mockImplementation(previousVerify);
    expect(completion.error).toBeTruthy();
    expect(result.current.session).toBeNull();
    expect(result.current.googleOAuthRecoveryRequired).toBe(true);
    expect(supabase.auth.signOut).not.toHaveBeenCalled();
    expect(await AsyncStorage.getItem('usgcorso.google-auth.session-guard.v1')).not.toBeNull();
  });

  test('session replacement during verified marker persistence keeps quarantine', async () => {
    const { result } = await renderAuth();
    await act(async () => { await result.current.startGoogleSignIn(); });
    const pending = JSON.parse(await AsyncStorage.getItem(GOOGLE_AUTH_PENDING_KEY));
    const candidate = makeSession('bound-user');
    const replacement = makeSession('replacement-user');
    supabase.auth.getSession
      .mockResolvedValueOnce({ data: { session: null } })
      .mockResolvedValue({ data: { session: candidate } });
    const originalSetItem = AsyncStorage.setItem;
    let replaced = false;
    AsyncStorage.setItem = async (key, value) => {
      if (key === 'usgcorso.google-auth.session-guard.v1' && JSON.parse(value).phase === 'verified' && !replaced) {
        replaced = true;
        setMockSession(replacement);
        emitAuthEvent('SIGNED_IN', replacement);
      }
      return originalSetItem(key, value);
    };
    supabase.auth.exchangeCodeForSession.mockImplementationOnce(async () => {
      setMockSession(candidate);
      emitAuthEvent('SIGNED_IN', candidate);
      return { data: { session: candidate, user: candidate.user }, error: null };
    });
    let completion;
    await act(async () => { completion = await result.current.handleGoogleAuthCallback(callbackFor(pending.attemptId)); });
    expect(completion.error).toBeTruthy();
    expect(result.current.session).toBeNull();
    expect(result.current.googleOAuthRecoveryRequired).toBe(true);
    expect(JSON.parse(await AsyncStorage.getItem('usgcorso.google-auth.session-guard.v1')).phase).toBe('verified');
    AsyncStorage.setItem = originalSetItem;
  });

  test('session replacement during verified guard removal restores the marker and quarantine', async () => {
    const { result } = await renderAuth();
    await act(async () => { await result.current.startGoogleSignIn(); });
    const pending = JSON.parse(await AsyncStorage.getItem(GOOGLE_AUTH_PENDING_KEY));
    const candidate = makeSession('bound-user');
    const replacement = makeSession('replacement-user');
    supabase.auth.getSession
      .mockResolvedValueOnce({ data: { session: null } })
      .mockResolvedValue({ data: { session: candidate } });
    const originalRemove = AsyncStorage.removeItem;
    let replaced = false;
    AsyncStorage.removeItem = async (key) => {
      if (key === 'usgcorso.google-auth.session-guard.v1' && !replaced) {
        replaced = true;
        setMockSession(replacement);
        emitAuthEvent('SIGNED_IN', replacement);
      }
      return originalRemove(key);
    };
    supabase.auth.exchangeCodeForSession.mockImplementationOnce(async () => {
      setMockSession(candidate);
      emitAuthEvent('SIGNED_IN', candidate);
      return { data: { session: candidate, user: candidate.user }, error: null };
    });
    let completion;
    await act(async () => { completion = await result.current.handleGoogleAuthCallback(callbackFor(pending.attemptId)); });
    expect(completion.error).toBeTruthy();
    expect(result.current.session).toBeNull();
    expect(result.current.googleOAuthRecoveryRequired).toBe(true);
    expect(JSON.parse(await AsyncStorage.getItem('usgcorso.google-auth.session-guard.v1')).phase).toBe('verified');
    AsyncStorage.removeItem = originalRemove;
  });


  test('guard removal failure after verified exchange leaves the durable marker quarantined', async () => {
    const { result } = await renderAuth();
    await act(async () => { await result.current.startGoogleSignIn(); });
    const pending = JSON.parse(await AsyncStorage.getItem(GOOGLE_AUTH_PENDING_KEY));
    const candidate = makeSession('verified-user');
    supabase.auth.getSession
      .mockResolvedValueOnce({ data: { session: null } })
      .mockResolvedValue({ data: { session: candidate } });
    supabase.auth.exchangeCodeForSession.mockImplementationOnce(async () => {
      setMockSession(candidate);
      emitAuthEvent('SIGNED_IN', candidate);
      return { data: { session: candidate, user: candidate.user }, error: null };
    });
    const originalRemove = AsyncStorage.removeItem;
    let failGuardRemoval = true;
    AsyncStorage.removeItem = async (key) => {
      if (key === GOOGLE_AUTH_SESSION_GUARD_KEY && failGuardRemoval) {
        failGuardRemoval = false;
        throw new Error('storage removal failed');
      }
      return originalRemove(key);
    };
    let completion;
    try {
      await act(async () => { completion = await result.current.handleGoogleAuthCallback(callbackFor(pending.attemptId)); });
    } finally {
      AsyncStorage.removeItem = originalRemove;
    }
    const storedGuard = JSON.parse(await AsyncStorage.getItem(GOOGLE_AUTH_SESSION_GUARD_KEY));
    expect(completion.error).toBeTruthy();
    expect(storedGuard.phase).toBe('verified');
    expect(result.current.session).toBeNull();
    expect(result.current.googleOAuthRecoveryRequired).toBe(true);
  });

  test('accepts a legitimate token refresh that retains the bound session_id', async () => {
    const { result } = await renderAuth();
    await act(async () => { await result.current.startGoogleSignIn(); });
    const pending = JSON.parse(await AsyncStorage.getItem(GOOGLE_AUTH_PENDING_KEY));
    const original = makeSession('google-user', '44444444-4444-4444-8444-444444444444', 'exchange');
    const refreshed = makeSession('google-user', '44444444-4444-4444-8444-444444444444', 'refreshed');
    supabase.auth.getSession
      .mockResolvedValueOnce({ data: { session: null } })
      .mockResolvedValue({ data: { session: refreshed } });
    supabase.auth.exchangeCodeForSession.mockImplementationOnce(async () => {
      setMockSession(refreshed);
      emitAuthEvent('SIGNED_IN', refreshed);
      return { data: { session: original, user: original.user }, error: null };
    });
    let response;
    await act(async () => { response = await result.current.handleGoogleAuthCallback(callbackFor(pending.attemptId)); });
    expect(response.error).toBeNull();
    expect(result.current.session).toEqual(refreshed);
    expect(await AsyncStorage.getItem('usgcorso.google-auth.session-guard.v1')).toBeNull();
  });

  test('keeps an ambiguous candidate quarantined when session_id cannot be verified', async () => {
    const { result } = await renderAuth();
    await act(async () => { await result.current.startGoogleSignIn(); });
    const pending = JSON.parse(await AsyncStorage.getItem(GOOGLE_AUTH_PENDING_KEY));
    const ambiguous = { access_token: 'not-a-jwt', refresh_token: 'opaque', user: { id: 'ambiguous', email: 'ambiguous@example.test' } };
    supabase.auth.getSession
      .mockResolvedValueOnce({ data: { session: null } })
      .mockResolvedValue({ data: { session: ambiguous } });
    supabase.auth.exchangeCodeForSession.mockImplementationOnce(async () => {
      setMockSession(ambiguous);
      emitAuthEvent('SIGNED_IN', ambiguous);
      return { data: { session: ambiguous, user: ambiguous.user }, error: null };
    });
    await act(async () => {
      expect((await result.current.handleGoogleAuthCallback(callbackFor(pending.attemptId))).error).toBeTruthy();
    });
    expect(result.current.session).toBeNull();
    expect(result.current.googleOAuthRecoveryRequired).toBe(true);
    expect(supabase.auth.signOut).not.toHaveBeenCalled();
    expect(await AsyncStorage.getItem('usgcorso.google-auth.session-guard.v1')).not.toBeNull();
  });

  test('retains quarantine after candidate cleanup fails and allows a safe retry', async () => {
    const { result } = await renderAuth();
    await act(async () => { await result.current.startGoogleSignIn(); });
    const pending = JSON.parse(await AsyncStorage.getItem(GOOGLE_AUTH_PENDING_KEY));
    const candidate = makeSession();
    supabase.auth.getSession
      .mockResolvedValueOnce({ data: { session: null } })
      .mockResolvedValue({ data: { session: candidate } });
    supabase.auth.exchangeCodeForSession.mockImplementationOnce(async () => {
      setMockSession(candidate);
      return { data: { session: candidate, user: candidate.user }, error: null };
    });
    supabase.auth.signOut
      .mockResolvedValueOnce({ error: new Error('session cleanup failed') })
      .mockResolvedValueOnce({ error: null });
    await act(async () => {
      expect((await result.current.handleGoogleAuthCallback(callbackFor(pending.attemptId))).error).toBeTruthy();
    });
    expect(result.current.googleAuthVerificationPending).toBe(true);
    expect(result.current.session).toBeNull();
    expect(result.current.googleAuthCallbackError).toBe('cleanup');
    supabase.auth.getSession
      .mockResolvedValueOnce({ data: { session: candidate } })
      .mockResolvedValueOnce({ data: { session: candidate } })
      .mockResolvedValueOnce({ data: { session: null } })
      .mockResolvedValueOnce({ data: { session: null } });
    await act(async () => { expect((await result.current.cancelGoogleSignIn()).error).toBeNull(); });
    expect(result.current.googleAuthVerificationPending).toBe(false);
    expect(await AsyncStorage.getItem(GOOGLE_AUTH_PENDING_KEY)).toBeNull();
  });

  test('reports failed pending cleanup and permits an explicit retry', async () => {
    let failRemoval = true;
    const removeSpy = jest.spyOn(AsyncStorage, 'removeItem').mockImplementation(async (key) => {
      if (key === GOOGLE_AUTH_PENDING_KEY && failRemoval) {
        failRemoval = false;
        throw new Error('storage unavailable');
      }
      return AsyncStorage.multiRemove([key]);
    });
    const { result } = await renderAuth();
    await act(async () => { await result.current.startGoogleSignIn(); });
    const pending = JSON.parse(await AsyncStorage.getItem(GOOGLE_AUTH_PENDING_KEY));
    await act(async () => {
      const response = await result.current.handleGoogleAuthCallback(callbackFor(pending.attemptId));
      expect(response.error?.name).toBe('GoogleAuthCleanupError');
    });
    expect(result.current.googleAuthStorageUnavailable).toBe(true);
    expect(await AsyncStorage.getItem(GOOGLE_AUTH_PENDING_KEY)).not.toBeNull();

    await act(async () => { expect((await result.current.cancelGoogleSignIn()).error).toBeNull(); });
    expect(await AsyncStorage.getItem(GOOGLE_AUTH_PENDING_KEY)).toBeNull();
    expect(result.current.googleAuthPending).toBeNull();
    expect(result.current.googleAuthStorageUnavailable).toBe(false);
    removeSpy.mockRestore();
  });

  test('maps callback failures to localized authentication feedback', async () => {
    const { result } = await renderAuth();
    for (const [kind, key] of [
      ['cancelled', 'googleSignInCancelled'],
      ['cleanup', 'googleSignInCleanupError'],
      ['error', 'googleSignInError'],
    ]) {
      await act(async () => result.current.reportGoogleAuthCallbackFailure(kind));
      expect(result.current.googleAuthCallbackError).toBe(kind);
      expect(authCopy.bg[key]).toBeTruthy();
      expect(authCopy.en[key]).toBeTruthy();
      expect(authCopy.it[key]).toBeTruthy();
    }
  });

  test('refuses to replace an existing authenticated or quarantined identity', async () => {
    const existingSession = makeSession('existing-user');
    supabase.auth.getSession.mockResolvedValue({ data: { session: existingSession } });
    const signedIn = await renderAuth();
    await act(async () => {
      expect((await signedIn.result.current.startGoogleSignIn()).error).toBeTruthy();
    });
    expect(supabase.auth.signInWithOAuth).not.toHaveBeenCalled();

    signedIn.unmount();
    await AsyncStorage.clear();
    await AsyncStorage.setItem('usgcorso.password-recovery.pending.v1', JSON.stringify({ startedAt: Date.now() }));
    supabase.auth.getSession.mockResolvedValue({ data: { session: null } });
    const quarantined = await renderAuth();
    await act(async () => {
      expect((await quarantined.result.current.startGoogleSignIn()).error).toBeTruthy();
    });
    expect(supabase.auth.signInWithOAuth).not.toHaveBeenCalled();
  });
});
