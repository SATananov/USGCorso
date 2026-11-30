import React from 'react';
import { act, renderHook, waitFor } from '@testing-library/react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { AuthProvider, useAuth } from '../../src/auth/AuthContext';
import { GOOGLE_AUTH_PENDING_KEY } from '../../src/auth/googleAuth';
import {
  GOOGLE_AUTH_SESSION_GUARD_KEY,
  createOAuthSessionGuard,
  guardWithSessionIdentity,
} from '../../src/auth/oauthSessionGuard';
import { supabase } from '../../src/lib/supabase';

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
        signOut: jest.fn(async () => {
          session = null;
          listener?.('SIGNED_OUT', null);
          return { error: null };
        }),
        resetPasswordForEmail: jest.fn(),
        updateUser: jest.fn(),
        exchangeCodeForSession: jest.fn(),
        setSession: jest.fn(),
        verifyOtp: jest.fn(),
        signInWithOAuth: jest.fn(),
      },
    },
    setSession: (value) => { session = value; },
    emit: (event, value) => { session = value; listener?.(event, value); },
    verifySupabaseAccessToken: jest.fn(async (token) => {
      try {
        const payload = JSON.parse(Buffer.from(token.split('.')[1], 'base64url').toString('utf8'));
        return { id: payload.sub, email: `${payload.sub}@example.test` };
      } catch { return null; }
    }),
  };
});

jest.mock('../../src/lib/cryptoRuntimeAdapter', () => ({
  isSecureCryptoRuntimeReady: jest.fn(() => true),
}));

jest.mock('../../src/auth/googleAuth', () => ({
  ...jest.requireActual('../../src/auth/googleAuth'),
  GOOGLE_AUTH_ENABLED: true,
  createGoogleAuthAttemptId: jest.fn(),
}));

const { emit, setSession, verifySupabaseAccessToken } = jest.requireMock('../../src/lib/supabase');
const { createGoogleAuthAttemptId } = jest.requireMock('../../src/auth/googleAuth');
globalThis.IS_REACT_ACT_ENVIRONMENT = true;
let attemptCounter = 0;

function makeSession(id = 'oauth-user', customSessionId, tokenVersion = '0') {
  const suffix = Buffer.from(id).toString('hex').padEnd(12, '0').slice(0, 12);
  const sessionId = customSessionId || `00000000-0000-4000-8000-${suffix}`;
  const payload = Buffer.from(JSON.stringify({ sub: id, session_id: sessionId, email: `${id}@example.test`, token_version: tokenVersion })).toString('base64url');
  return {
    access_token: `header.${payload}.signature`,
    refresh_token: `${id}-refresh`,
    user: { id, email: `${id}@example.test` },
  };
}

function callbackFor(attemptId) {
  return `usgcorso://auth/callback?attempt=${attemptId}&code=one-time-code`;
}

async function renderAuth() {
  const wrapper = ({ children }) => <AuthProvider>{children}</AuthProvider>;
  const rendered = await renderHook(() => useAuth(), { wrapper });
  await waitFor(() => expect(rendered.result.current?.loading).toBe(false));
  return rendered;
}

describe('persistent OAuth quarantine across restarts', () => {
  beforeEach(async () => {
    attemptCounter = 0;
    await AsyncStorage.clear();
    setSession(null);
    createGoogleAuthAttemptId.mockImplementation(() => (++attemptCounter).toString(16).padStart(32, '0'));
    supabase.auth.getSession.mockReset().mockImplementation(async () => ({ data: { session: null } }));
    verifySupabaseAccessToken.mockReset().mockImplementation(async (token) => {
      try {
        const payload = JSON.parse(Buffer.from(token.split('.')[1], 'base64url').toString('utf8'));
        return { id: payload.sub, email: `${payload.sub}@example.test` };
      } catch { return null; }
    });
    supabase.auth.exchangeCodeForSession.mockReset().mockImplementation(async () => ({ data: {}, error: null }));
    supabase.auth.signInWithOAuth.mockReset().mockResolvedValue({
      data: { url: 'https://auth.example.test/authorize', flowId: 'flow-12345678' }, error: null,
    });
    supabase.auth.signOut.mockReset().mockImplementation(async () => {
      setSession(null);
      emit('SIGNED_OUT', null);
      return { error: null };
    });
    supabase.auth.signInWithPassword.mockReset();
  });

  test('ordinary restart with no OAuth guard restores a normal session', async () => {
    const session = makeSession('ordinary');
    setSession(session);
    supabase.auth.getSession.mockResolvedValue({ data: { session } });
    const { result } = await renderAuth();
    expect(result.current.session).toEqual(session);
    expect(result.current.googleOAuthRecoveryRequired).toBe(false);
  });

  test('pre-exchange guard with no persisted session is safely cleared on restart', async () => {
    const attemptId = '00000000000000000000000000000001';
    const guard = createOAuthSessionGuard(attemptId, Date.now() - 60_000);
    await AsyncStorage.setItem(GOOGLE_AUTH_SESSION_GUARD_KEY, JSON.stringify(guard));
    const { result } = await renderAuth();
    expect(result.current.session).toBeNull();
    expect(result.current.googleOAuthRecoveryRequired).toBe(false);
    expect(await AsyncStorage.getItem(GOOGLE_AUTH_SESSION_GUARD_KEY)).toBeNull();
    expect(supabase.auth.exchangeCodeForSession).not.toHaveBeenCalled();
  });

  test('expired attempt timestamps do not release a persisted unresolved session', async () => {
    const session = makeSession('unresolved');
    const guard = guardWithSessionIdentity(
      createOAuthSessionGuard('00000000000000000000000000000002', Date.now() - 24 * 60 * 60 * 1000),
      session
    );
    await AsyncStorage.setItem(GOOGLE_AUTH_SESSION_GUARD_KEY, JSON.stringify(guard));
    setSession(session);
    supabase.auth.getSession.mockResolvedValue({ data: { session } });
    const { result } = await renderAuth();
    expect(result.current.googleOAuthRecoveryRequired).toBe(true);
    expect(result.current.session).toBeNull();
    expect(await AsyncStorage.getItem(GOOGLE_AUTH_SESSION_GUARD_KEY)).toBe(JSON.stringify(guard));
    await act(async () => { expect((await result.current.signIn('x@example.test', 'pw')).error).toBeTruthy(); });
    expect(supabase.auth.signInWithPassword).not.toHaveBeenCalled();
  });

  test('a session persisted during an in-flight exchange is quarantined after restart', async () => {
    const { result, unmount } = await renderAuth();
    await act(async () => { await result.current.startGoogleSignIn(); });
    const pending = JSON.parse(await AsyncStorage.getItem(GOOGLE_AUTH_PENDING_KEY));
    const session = makeSession();
    let enteredExchange;
    let finishExchange;
    const atExchange = new Promise((resolve) => { enteredExchange = resolve; });
    supabase.auth.exchangeCodeForSession.mockImplementation(() => {
      setSession(session);
      emit('SIGNED_IN', session);
      enteredExchange();
      return new Promise((resolve) => { finishExchange = () => resolve({ data: { session }, error: null }); });
    });
    let callback;
    await act(async () => {
      callback = result.current.handleGoogleAuthCallback(callbackFor(pending.attemptId));
      await atExchange;
    });
    const rawGuard = await AsyncStorage.getItem(GOOGLE_AUTH_SESSION_GUARD_KEY);
    expect(JSON.parse(rawGuard).phase).toBe('exchanging');
    expect(result.current.session).toBeNull();
    await unmount();

    supabase.auth.getSession.mockResolvedValue({ data: { session } });
    const restarted = await renderAuth();
    expect(restarted.result.current.googleOAuthRecoveryRequired).toBe(true);
    expect(restarted.result.current.session).toBeNull();
    expect(await AsyncStorage.getItem(GOOGLE_AUTH_SESSION_GUARD_KEY)).toBe(rawGuard);
    await act(async () => { finishExchange(); await callback; });
  });

  test('different valid session with unknown provenance remains quarantined', async () => {
    const guard = guardWithSessionIdentity(
      createOAuthSessionGuard('00000000000000000000000000000003', Date.now()),
      makeSession('oauth-candidate')
    );
    const unrelated = makeSession('unrelated');
    await AsyncStorage.setItem(GOOGLE_AUTH_SESSION_GUARD_KEY, JSON.stringify(guard));
    setSession(unrelated);
    supabase.auth.getSession.mockResolvedValue({ data: { session: unrelated } });
    const { result } = await renderAuth();
    expect(result.current.session).toBeNull();
    expect(result.current.googleOAuthRecoveryRequired).toBe(true);
    expect(supabase.auth.signOut).not.toHaveBeenCalled();
    expect(await AsyncStorage.getItem(GOOGLE_AUTH_SESSION_GUARD_KEY)).toBe(JSON.stringify(guard));
  });

  test('verified guard left before removal restores only the bound session', async () => {
    const session = makeSession('verified');
    const verified = guardWithSessionIdentity(
      createOAuthSessionGuard('00000000000000000000000000000004', Date.now() - 5000),
      session,
      'verified',
      Date.now()
    );
    await AsyncStorage.setItem(GOOGLE_AUTH_SESSION_GUARD_KEY, JSON.stringify(verified));
    setSession(session);
    supabase.auth.getSession.mockResolvedValue({ data: { session } });
    const { result } = await renderAuth();
    expect(result.current.session).toEqual(session);
    expect(result.current.googleOAuthRecoveryRequired).toBe(false);
    expect(await AsyncStorage.getItem(GOOGLE_AUTH_SESSION_GUARD_KEY)).toBeNull();
  });

  test('verified guard tolerates access-token rotation for the same session_id', async () => {
    const original = makeSession('stable-user', '11111111-1111-4111-8111-111111111111', 'old');
    const rotated = makeSession('stable-user', '11111111-1111-4111-8111-111111111111', 'rotated');
    const verified = guardWithSessionIdentity(
      createOAuthSessionGuard('00000000000000000000000000000005', Date.now() - 5000),
      original,
      'verified',
      Date.now()
    );
    await AsyncStorage.setItem(GOOGLE_AUTH_SESSION_GUARD_KEY, JSON.stringify(verified));
    setSession(rotated);
    supabase.auth.getSession.mockResolvedValue({ data: { session: rotated } });
    const { result } = await renderAuth();
    expect(result.current.session).toEqual(rotated);
    expect(result.current.googleOAuthRecoveryRequired).toBe(false);
    expect(verifySupabaseAccessToken).toHaveBeenCalledWith(rotated.access_token);
    expect(await AsyncStorage.getItem(GOOGLE_AUTH_SESSION_GUARD_KEY)).toBeNull();
  });

  test.each([
    ['same account, different session', 'same-user', '22222222-2222-4222-8222-222222222222'],
    ['different account', 'different-user', '33333333-3333-4333-8333-333333333333'],
  ])('does not treat a verified marker as authorization for a later %s', async (_label, currentUser, currentSessionId) => {
    const original = makeSession('same-user', '11111111-1111-4111-8111-111111111111');
    const later = makeSession(currentUser, currentSessionId);
    const verified = guardWithSessionIdentity(
      createOAuthSessionGuard('00000000000000000000000000000006', Date.now() - 5000),
      original,
      'verified',
      Date.now()
    );
    await AsyncStorage.setItem(GOOGLE_AUTH_SESSION_GUARD_KEY, JSON.stringify(verified));
    setSession(later);
    supabase.auth.getSession.mockResolvedValue({ data: { session: later } });
    const { result } = await renderAuth();
    expect(result.current.session).toBeNull();
    expect(result.current.googleOAuthRecoveryRequired).toBe(true);
    expect(verifySupabaseAccessToken).toHaveBeenCalledWith(later.access_token);
    expect(await AsyncStorage.getItem(GOOGLE_AUTH_SESSION_GUARD_KEY)).toBe(JSON.stringify(verified));
  });

  test('a verified marker without a session binding remains quarantined', async () => {
    const session = makeSession('missing-binding');
    const malformed = JSON.stringify({
      version: 2,
      attemptId: '00000000000000000000000000000007',
      createdAt: Date.now() - 1000,
      phase: 'verified',
      sessionIdentity: null,
      verifiedAt: Date.now(),
    });
    await AsyncStorage.setItem(GOOGLE_AUTH_SESSION_GUARD_KEY, malformed);
    setSession(session);
    supabase.auth.getSession.mockResolvedValue({ data: { session } });
    const { result } = await renderAuth();
    expect(result.current.googleOAuthRecoveryRequired).toBe(true);
    expect(result.current.session).toBeNull();
    expect(await AsyncStorage.getItem(GOOGLE_AUTH_SESSION_GUARD_KEY)).toBe(malformed);
  });

  test('a Supabase session retrieval failure keeps verified state quarantined', async () => {
    const session = makeSession('read-error');
    const verified = guardWithSessionIdentity(
      createOAuthSessionGuard('00000000000000000000000000000008', Date.now() - 5000),
      session,
      'verified',
      Date.now()
    );
    await AsyncStorage.setItem(GOOGLE_AUTH_SESSION_GUARD_KEY, JSON.stringify(verified));
    supabase.auth.getSession.mockRejectedValue(new Error('offline'));
    const { result } = await renderAuth();
    expect(result.current.googleOAuthRecoveryRequired).toBe(true);
    expect(result.current.session).toBeNull();
    expect(await AsyncStorage.getItem(GOOGLE_AUTH_SESSION_GUARD_KEY)).toBe(JSON.stringify(verified));
  });

  test('guard removal failure never releases a verified restored session', async () => {
    const session = makeSession('remove-failure');
    const verified = guardWithSessionIdentity(
      createOAuthSessionGuard('00000000000000000000000000000009', Date.now() - 5000),
      session,
      'verified',
      Date.now()
    );
    await AsyncStorage.setItem(GOOGLE_AUTH_SESSION_GUARD_KEY, JSON.stringify(verified));
    setSession(session);
    supabase.auth.getSession.mockResolvedValue({ data: { session } });
    const remove = AsyncStorage.removeItem;
    AsyncStorage.removeItem = jest.fn((key) => key === GOOGLE_AUTH_SESSION_GUARD_KEY
      ? Promise.reject(new Error('remove failed'))
      : remove(key));
    try {
      const { result } = await renderAuth();
      expect(result.current.googleOAuthRecoveryRequired).toBe(true);
      expect(result.current.session).toBeNull();
      expect(await AsyncStorage.getItem(GOOGLE_AUTH_SESSION_GUARD_KEY)).toBe(JSON.stringify(verified));
    } finally { AsyncStorage.removeItem = remove; }
  });

  test('session replacement during guard cleanup restores quarantine and hides the new session', async () => {
    const guard = createOAuthSessionGuard('0000000000000000000000000000000a', Date.now() - 5000);
    await AsyncStorage.setItem(GOOGLE_AUTH_SESSION_GUARD_KEY, JSON.stringify(guard));
    let enterRemove;
    let finishRemove;
    const removing = new Promise((resolve) => { enterRemove = resolve; });
    const release = new Promise((resolve) => { finishRemove = resolve; });
    const remove = AsyncStorage.removeItem;
    AsyncStorage.removeItem = async (key) => {
      if (key === GOOGLE_AUTH_SESSION_GUARD_KEY) { enterRemove(); await release; }
      return remove(key);
    };
    try {
      const renderedPromise = renderAuth();
      await removing;
      const replacement = makeSession('replacement');
      emit('SIGNED_IN', replacement);
      finishRemove();
      const { result } = await renderedPromise;
      expect(result.current.googleOAuthRecoveryRequired).toBe(true);
      expect(result.current.session).toBeNull();
      expect(await AsyncStorage.getItem(GOOGLE_AUTH_SESSION_GUARD_KEY)).toBe(JSON.stringify(guard));
    } finally { AsyncStorage.removeItem = remove; }
  });

  test('unmount during guard removal restores the persisted quarantine', async () => {
    const guard = createOAuthSessionGuard('0000000000000000000000000000000c', Date.now() - 5000);
    await AsyncStorage.setItem(GOOGLE_AUTH_SESSION_GUARD_KEY, JSON.stringify(guard));
    let enterRemove;
    let finishRemove;
    const removing = new Promise((resolve) => { enterRemove = resolve; });
    const release = new Promise((resolve) => { finishRemove = resolve; });
    const remove = AsyncStorage.removeItem;
    AsyncStorage.removeItem = async (key) => {
      if (key === GOOGLE_AUTH_SESSION_GUARD_KEY) { enterRemove(); await release; }
      return remove(key);
    };
    try {
      const wrapper = ({ children }) => <AuthProvider>{children}</AuthProvider>;
      const rendered = await renderHook(() => useAuth(), { wrapper });
      await removing;
      await rendered.unmount();
      finishRemove();
      await new Promise((resolve) => setImmediate(resolve));
      await new Promise((resolve) => setImmediate(resolve));
      expect(await AsyncStorage.getItem(GOOGLE_AUTH_SESSION_GUARD_KEY)).toBe(JSON.stringify(guard));
    } finally { AsyncStorage.removeItem = remove; }
  });

  test('recovery and OAuth quarantine remain independently active', async () => {
    const session = makeSession('both-quarantines');
    const guard = guardWithSessionIdentity(
      createOAuthSessionGuard('0000000000000000000000000000000b', Date.now() - 5000),
      session
    );
    await AsyncStorage.setItem(GOOGLE_AUTH_SESSION_GUARD_KEY, JSON.stringify(guard));
    await AsyncStorage.setItem('usgcorso.password-recovery.pending.v1', JSON.stringify({ startedAt: Date.now() }));
    setSession(session);
    supabase.auth.getSession.mockResolvedValue({ data: { session } });
    const { result } = await renderAuth();
    expect(result.current.recoveryInterrupted).toBe(true);
    expect(result.current.googleOAuthRecoveryRequired).toBe(true);
    expect(result.current.session).toBeNull();
    expect(await AsyncStorage.getItem(GOOGLE_AUTH_SESSION_GUARD_KEY)).toBe(JSON.stringify(guard));
    expect(await AsyncStorage.getItem('usgcorso.password-recovery.pending.v1')).not.toBeNull();
  });

  test('guard inspection storage failure blocks a restored session', async () => {
    const session = makeSession('read-failure');
    setSession(session);
    supabase.auth.getSession.mockResolvedValue({ data: { session } });
    const originalGet = AsyncStorage.getItem;
    AsyncStorage.getItem = jest.fn((key) => key === GOOGLE_AUTH_SESSION_GUARD_KEY
      ? Promise.reject(new Error('read failed'))
      : originalGet(key));
    try {
      const { result } = await renderAuth();
      expect(result.current.googleOAuthRecoveryRequired).toBe(true);
      expect(result.current.googleOAuthStorageUnavailable).toBe(true);
      expect(result.current.session).toBeNull();
    } finally {
      AsyncStorage.getItem = originalGet;
    }
  });

  test('malformed guard is retained and a valid local session remains hidden', async () => {
    const session = makeSession('malformed-guard');
    await AsyncStorage.setItem(GOOGLE_AUTH_SESSION_GUARD_KEY, '{invalid');
    setSession(session);
    supabase.auth.getSession.mockResolvedValue({ data: { session } });
    const { result } = await renderAuth();
    expect(result.current.googleOAuthRecoveryRequired).toBe(true);
    expect(result.current.session).toBeNull();
    expect(await AsyncStorage.getItem(GOOGLE_AUTH_SESSION_GUARD_KEY)).toBe('{invalid');
  });

  test('guard creation failure prevents exchange and leaves a cancellation state', async () => {
    const { result } = await renderAuth();
    await act(async () => { await result.current.startGoogleSignIn(); });
    const pending = JSON.parse(await AsyncStorage.getItem(GOOGLE_AUTH_PENDING_KEY));
    const originalSet = AsyncStorage.setItem;
    AsyncStorage.setItem = jest.fn((key, value) => key === GOOGLE_AUTH_SESSION_GUARD_KEY
      ? Promise.reject(new Error('write failed'))
      : originalSet(key, value));
    let response;
    try {
      await act(async () => { response = await result.current.handleGoogleAuthCallback(callbackFor(pending.attemptId)); });
    } finally {
      AsyncStorage.setItem = originalSet;
    }
    expect(response.error).toBeTruthy();
    expect(supabase.auth.exchangeCodeForSession).not.toHaveBeenCalled();
    expect(result.current.googleOAuthRecoveryRequired).toBe(true);
    expect(result.current.session).toBeNull();
  });
});
