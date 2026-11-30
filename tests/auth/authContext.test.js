import React from 'react';
import { act, renderHook, waitFor } from '@testing-library/react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  AuthProvider,
  isNormalAuthenticatedSession,
  isPasswordRecoveryUrl,
  useAuth,
} from '../../src/auth/AuthContext';
import { emitAuthEvent, supabase } from '../../src/lib/supabase';
import { GOOGLE_AUTH_PENDING_KEY } from '../../src/auth/googleAuth';

jest.mock('../../src/lib/supabase', () => {
  let listener;
  return {
    SUPABASE_AUTH_FLOW_TYPE: 'implicit',
    supabase: {
      auth: {
        getSession: jest.fn(),
        onAuthStateChange: jest.fn((callback) => {
          listener = callback;
          return { data: { subscription: { unsubscribe: jest.fn() } } };
        }),
        signInWithPassword: jest.fn(),
        signUp: jest.fn(),
        signOut: jest.fn(),
        resetPasswordForEmail: jest.fn(),
        updateUser: jest.fn(),
        exchangeCodeForSession: jest.fn(),
        setSession: jest.fn(),
        verifyOtp: jest.fn(),
      },
    },
    emitAuthEvent: (event, session) => listener?.(event, session),
  };
});

describe('AuthProvider session state', () => {
  beforeEach(async () => {
    await AsyncStorage.clear();
    supabase.auth.getSession.mockResolvedValue({ data: { session: null } });
    supabase.auth.signInWithPassword.mockResolvedValue({ data: {}, error: null });
    supabase.auth.signUp.mockResolvedValue({ data: {}, error: null });
    supabase.auth.signOut.mockResolvedValue({ error: null });
    supabase.auth.resetPasswordForEmail.mockResolvedValue({ error: null });
    supabase.auth.exchangeCodeForSession.mockResolvedValue({ data: { session: null }, error: null });
    supabase.auth.setSession.mockResolvedValue({ data: { session: null }, error: null });
    supabase.auth.verifyOtp.mockReset();
    supabase.auth.updateUser.mockResolvedValue({ data: {}, error: null });
  });

  test('matches only the exact password recovery scheme, host and path', () => {
    expect(isPasswordRecoveryUrl('usgcorso://reset-password')).toBe(true);
    expect(isPasswordRecoveryUrl('usgcorso://reset-password/')).toBe(true);
    for (const url of [
      'https://example.com/reset-password',
      'usgcorso://other/reset-password',
      'usgcorso://reset-password/extra',
      'usgcorso://reset-password.evil.example',
      'usgcorso://user@reset-password',
      'usgcorso://reset-password:8080',
      'usgcorso:/reset-password',
      'not a URL',
    ]) expect(isPasswordRecoveryUrl(url)).toBe(false);
  });

  test('allows user background work only for a normal authenticated session', () => {
    const session = { user: { id: 'user-1' } };
    expect(isNormalAuthenticatedSession({ session, loading: false })).toBe(true);
    for (const state of [
      { session, loading: true },
      { session, loading: false, recoveryIdentity: { userId: 'user-1' } },
      { session, loading: false, recoveryVerificationPending: true },
      { session, loading: false, recoveryInterrupted: true },
      { session, loading: false, recoveryStorageUnavailable: true },
      { session: null, loading: false },
    ]) expect(isNormalAuthenticatedSession(state)).toBe(false);
  });

  test('disabled Google Auth ignores pending storage and cannot exchange callback codes', async () => {
    const originalGetItem = AsyncStorage.getItem;
    await AsyncStorage.setItem(GOOGLE_AUTH_PENDING_KEY, '{invalid-json');
    AsyncStorage.getItem = jest.fn((key) => key === GOOGLE_AUTH_PENDING_KEY
      ? Promise.reject(new Error('Google storage unavailable'))
      : originalGetItem(key));
    const wrapper = ({ children }) => <AuthProvider>{children}</AuthProvider>;
    const { result } = await renderHook(() => useAuth(), { wrapper });
    await waitFor(() => expect(result.current.loading).toBe(false));

    let callback;
    await act(async () => {
      callback = await result.current.handleGoogleAuthCallback(
        'usgcorso://auth/callback?attempt=aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa&code=must-not-exchange'
      );
    });
    expect(callback).toMatchObject({ data: null, error: null, ignored: true });
    expect(supabase.auth.exchangeCodeForSession).not.toHaveBeenCalled();
    expect(AsyncStorage.getItem).not.toHaveBeenCalledWith(GOOGLE_AUTH_PENDING_KEY);
    expect(result.current.googleAuthStorageUnavailable).toBe(false);

    await act(async () => {
      expect((await result.current.signIn('person@example.com', 'Password1!')).error).toBeNull();
      expect((await result.current.signUp('new@example.com', 'Password1!')).error).toBeNull();
      expect((await result.current.requestPasswordReset('person@example.com')).error).toBeNull();
      expect((await result.current.signOut()).error).toBeNull();
    });
    expect(supabase.auth.signInWithPassword).toHaveBeenCalledTimes(1);
    expect(supabase.auth.signUp).toHaveBeenCalledTimes(1);
    expect(supabase.auth.resetPasswordForEmail).toHaveBeenCalledTimes(1);
    AsyncStorage.getItem = originalGetItem;
  });

  test('loads an existing session', async () => {
    const session = { user: { id: 'user-1' }, access_token: 'token' };
    supabase.auth.getSession.mockResolvedValue({ data: { session } });
    const wrapper = ({ children }) => <AuthProvider>{children}</AuthProvider>;
    const { result } = await renderHook(() => useAuth(), { wrapper });

    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.session).toEqual(session);
    expect(result.current.user).toEqual(session.user);
  });

  test('reflects sign-in and sign-out session events', async () => {
    const wrapper = ({ children }) => <AuthProvider>{children}</AuthProvider>;
    const { result } = await renderHook(() => useAuth(), { wrapper });
    const session = { user: { id: 'user-2' }, access_token: 'token-2' };

    await waitFor(() => expect(result.current.loading).toBe(false));
    await act(async () => emitAuthEvent('SIGNED_IN', session));
    expect(result.current.session).toEqual(session);
    await act(async () => emitAuthEvent('SIGNED_OUT', null));
    expect(result.current.session).toBeNull();
    expect(result.current.user).toBeNull();
  });

  test('finishes initialization safely when getSession rejects', async () => {
    supabase.auth.getSession.mockRejectedValue(new Error('storage unavailable'));
    const wrapper = ({ children }) => <AuthProvider>{children}</AuthProvider>;
    const { result } = await renderHook(() => useAuth(), { wrapper });

    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.session).toBeNull();
    expect(result.current.user).toBeNull();
  });

  test('does not overwrite a session event with an older getSession result', async () => {
    let resolveSession;
    supabase.auth.getSession.mockReturnValue(new Promise((resolve) => { resolveSession = resolve; }));
    const wrapper = ({ children }) => <AuthProvider>{children}</AuthProvider>;
    const { result } = await renderHook(() => useAuth(), { wrapper });
    const eventSession = { user: { id: 'event-user' }, access_token: 'event-token' };

    await act(async () => emitAuthEvent('SIGNED_IN', eventSession));
    await act(async () => resolveSession({ data: { session: null } }));
    expect(result.current.session).toEqual(eventSession);
    expect(result.current.loading).toBe(false);
  });

  test('verifies a recovery code with the supported recovery OTP type and binds the session identity', async () => {
    const user = { id: 'recovery-user', email: 'person@example.com' };
    supabase.auth.verifyOtp.mockResolvedValue({ data: { user, session: { user } }, error: null });
    supabase.auth.getSession.mockResolvedValue({ data: { session: { user } } });
    const wrapper = ({ children }) => <AuthProvider>{children}</AuthProvider>;
    const { result } = await renderHook(() => useAuth(), { wrapper });

    await act(async () => {
      const response = await result.current.verifyPasswordRecoveryCode(' PERSON@example.com ', '123 456');
      expect(response).toEqual({ data: { user: { id: user.id, email: user.email } }, error: null });
    });

    expect(supabase.auth.verifyOtp).toHaveBeenCalledWith({
      email: 'person@example.com',
      token: '123456',
      type: 'recovery',
    });
    expect(result.current.recoveryIdentity).toMatchObject({ userId: user.id, email: user.email });
    expect(await result.current.hasVerifiedRecoveryIdentity(user.id, user.email)).toBe(true);
  });

  test('rejects recovery password updates before verification or for another identity', async () => {
    const wrapper = ({ children }) => <AuthProvider>{children}</AuthProvider>;
    const { result } = await renderHook(() => useAuth(), { wrapper });

    let response;
    await act(async () => { response = await result.current.updatePassword('Aa1!aa', 'other-user'); });
    expect(response.error).toBeTruthy();
    expect(supabase.auth.updateUser).not.toHaveBeenCalled();

    const user = { id: 'recovery-user', email: 'person@example.com' };
    supabase.auth.verifyOtp.mockResolvedValue({ data: { user, session: { user } }, error: null });
    supabase.auth.getSession.mockResolvedValue({ data: { session: { user } } });
    await act(async () => result.current.verifyPasswordRecoveryCode(user.email, '123456'));
    await act(async () => { response = await result.current.updatePassword('Aa1!aa', 'other-user'); });
    expect(response.error).toBeTruthy();
    expect(supabase.auth.updateUser).not.toHaveBeenCalled();

    await act(async () => { response = await result.current.updatePassword('Aa1!aa', user.id); });
    expect(response.error).toBeNull();
    expect(supabase.auth.updateUser).toHaveBeenCalledWith({ password: 'Aa1!aa' });
    expect(result.current.recoveryIdentity.passwordUpdated).toBe(true);
    expect(await result.current.hasVerifiedRecoveryIdentity(user.id, user.email)).toBe(true);
    await act(async () => { response = await result.current.updatePassword('Bb2@bb', user.id); });
    expect(response.error).toBeTruthy();
    expect(result.current.recoveryIdentity.passwordUpdated).toBe(true);
    expect(supabase.auth.updateUser).toHaveBeenCalledTimes(1);
  });

  test('rejects unrelated, malformed, incomplete and non-recovery links without using an existing session', async () => {
    const wrapper = ({ children }) => <AuthProvider>{children}</AuthProvider>;
    const { result } = await renderHook(() => useAuth(), { wrapper });
    const legacyTokens = 'usgcorso://reset-password#access_token=a&refresh_token=b&type=recovery';

    for (const url of [
      'https://example.com/reset-password#access_token=a&refresh_token=b&type=recovery',
      'usgcorso://other-route#access_token=a&refresh_token=b&type=recovery',
      'usgcorso://reset-password#access_token=a&type=recovery',
      'usgcorso://reset-password#access_token=a&refresh_token=b&type=signup',
      'usgcorso://reset-password#access_token=a&access_token=b&refresh_token=c&type=recovery',
      'usgcorso://reset-password',
    ]) {
      let response;
      await act(async () => { response = await result.current.recoverSessionFromUrl(url); });
      expect(response.error).toBeTruthy();
    }

    expect(supabase.auth.getSession).toHaveBeenCalledTimes(1);
    expect(supabase.auth.setSession).not.toHaveBeenCalled();
    expect(supabase.auth.exchangeCodeForSession).not.toHaveBeenCalled();

    let response;
    await act(async () => { response = await result.current.recoverSessionFromUrl(legacyTokens); });
    expect(response.error.name).toBe('LegacyRecoveryCodeRequiredError');
    expect(supabase.auth.setSession).not.toHaveBeenCalled();
    expect(supabase.auth.exchangeCodeForSession).not.toHaveBeenCalled();
    expect(result.current.recoveryIdentity).toBeNull();
  });

  test('authorizes a recovery URL code only when the installed SDK identifies its verifier as recovery', async () => {
    const user = { id: 'linked-user', email: 'person@example.com' };
    const session = { user, access_token: 'linked-token' };
    supabase.auth.exchangeCodeForSession.mockResolvedValue({
      data: { user, session, redirectType: 'recovery' },
      error: null,
    });
    supabase.auth.getSession.mockResolvedValue({ data: { session } });
    const wrapper = ({ children }) => <AuthProvider>{children}</AuthProvider>;
    const { result } = await renderHook(() => useAuth(), { wrapper });
    await waitFor(() => expect(result.current.loading).toBe(false));
    let response;
    await act(async () => {
      response = await result.current.recoverSessionFromUrl('usgcorso://reset-password?code=one-time&sb_flow_id=flow-1&type=other');
    });
    expect(response.error).toBeNull();
    expect(supabase.auth.exchangeCodeForSession).toHaveBeenCalledWith('one-time', { flowId: 'flow-1' });
    expect(result.current.recoveryIdentity).toMatchObject({ userId: user.id, email: user.email });
  });

  test('does not infer recovery origin from URL type when SDK verifier metadata is not recovery', async () => {
    const user = { id: 'regular-user', email: 'person@example.com' };
    const session = { user, access_token: 'regular-token' };
    supabase.auth.exchangeCodeForSession.mockResolvedValue({
      data: { user, session, redirectType: null },
      error: null,
    });
    supabase.auth.getSession.mockResolvedValue({ data: { session } });
    const wrapper = ({ children }) => <AuthProvider>{children}</AuthProvider>;
    const { result } = await renderHook(() => useAuth(), { wrapper });
    await waitFor(() => expect(result.current.loading).toBe(false));
    let response;
    await act(async () => {
      response = await result.current.recoverSessionFromUrl('usgcorso://reset-password?code=code&type=recovery');
    });
    expect(response.error).toBeTruthy();
    expect(supabase.auth.signOut).toHaveBeenCalledWith({ scope: 'local' });
    expect(result.current.recoveryIdentity).toBeNull();
  });

  test('rejects an OTP response whose authenticated user does not match the submitted email', async () => {
    supabase.auth.verifyOtp.mockResolvedValue({
      data: {
        user: { id: 'user-a', email: 'other@example.com' },
        session: { user: { id: 'user-a', email: 'other@example.com' } },
      },
      error: null,
    });
    const wrapper = ({ children }) => <AuthProvider>{children}</AuthProvider>;
    const { result } = await renderHook(() => useAuth(), { wrapper });
    let response;
    await act(async () => {
      response = await result.current.verifyPasswordRecoveryCode('person@example.com', '123456');
    });
    expect(response.error).toBeTruthy();
    expect(result.current.recoveryIdentity).toBeNull();
    expect(supabase.auth.updateUser).not.toHaveBeenCalled();
  });

  test.each([
    ['invalid code', 'bad_code'],
    ['expired code', 'otp_expired'],
    ['reused code', 'otp_already_used'],
    ['wrong email and code pair', 'invalid_credentials'],
  ])('maps %s to a generic verification failure', async (_caseName, code) => {
    supabase.auth.verifyOtp.mockResolvedValue({
      data: { user: null, session: null },
      error: Object.assign(new Error(code), { name: 'AuthApiError', status: 400 }),
    });
    const wrapper = ({ children }) => <AuthProvider>{children}</AuthProvider>;
    const { result } = await renderHook(() => useAuth(), { wrapper });
    let response;
    await act(async () => {
      response = await result.current.verifyPasswordRecoveryCode('person@example.com', '123456');
    });
    expect(response.error.message).toBe('Password recovery could not be verified');
    expect(result.current.recoveryIdentity).toBeNull();
  });

  test('prevents overlapping recovery code verifications', async () => {
    let resolveVerification;
    supabase.auth.verifyOtp.mockReturnValue(new Promise((resolve) => { resolveVerification = resolve; }));
    const wrapper = ({ children }) => <AuthProvider>{children}</AuthProvider>;
    const { result } = await renderHook(() => useAuth(), { wrapper });
    let first;
    await act(async () => {
      first = result.current.verifyPasswordRecoveryCode('person@example.com', '123456');
      const second = await result.current.verifyPasswordRecoveryCode('person@example.com', '654321');
      expect(second.error).toBeTruthy();
    });
    expect(supabase.auth.verifyOtp).toHaveBeenCalledTimes(1);
    await act(async () => resolveVerification({
      data: { user: { id: 'u', email: 'person@example.com' }, session: { user: { id: 'u', email: 'person@example.com' } } },
      error: null,
    }));
    await act(async () => first);
  });

  test('holds initialization until recovery storage is restored even after INITIAL_SESSION', async () => {
    let resolveRecoveryStorage;
    const originalGetItem = AsyncStorage.getItem;
    AsyncStorage.getItem = jest.fn((key) => key === 'usgcorso.password-recovery.pending.v1'
      ? new Promise((resolve) => { resolveRecoveryStorage = resolve; })
      : Promise.resolve(null));
    const wrapper = ({ children }) => <AuthProvider>{children}</AuthProvider>;
    const { result } = await renderHook(() => useAuth(), { wrapper });
    await act(async () => emitAuthEvent('INITIAL_SESSION', null));
    expect(result.current.loading).toBe(true);
    await act(async () => resolveRecoveryStorage(JSON.stringify({ startedAt: Date.now() })));
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.recoveryInterrupted).toBe(true);
    expect(result.current.recoveryIdentity).toBeNull();
    AsyncStorage.getItem = originalGetItem;
  });

  test('keeps a session event gated when it arrives while recovery storage is still loading', async () => {
    let resolveRecoveryStorage;
    const originalGetItem = AsyncStorage.getItem;
    AsyncStorage.getItem = jest.fn((key) => key === 'usgcorso.password-recovery.pending.v1'
      ? new Promise((resolve) => { resolveRecoveryStorage = resolve; })
      : Promise.resolve(null));
    const wrapper = ({ children }) => <AuthProvider>{children}</AuthProvider>;
    const { result } = await renderHook(() => useAuth(), { wrapper });
    const session = { user: { id: 'event-user', email: 'person@example.com' }, access_token: 'event-token' };
    await act(async () => emitAuthEvent('SIGNED_IN', session));
    await act(async () => resolveRecoveryStorage(JSON.stringify({ startedAt: Date.now() })));
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.session).toEqual(session);
    expect(result.current.recoveryInterrupted).toBe(true);
    AsyncStorage.getItem = originalGetItem;
  });

  test('does not restore recovery authorization after process restart and safely closes the uncertain session on cancel', async () => {
    const user = { id: 'recovery-user', email: 'person@example.com' };
    const session = { user, access_token: 'recovery-token' };
    await AsyncStorage.setItem('usgcorso.password-recovery.pending.v1', JSON.stringify({ startedAt: Date.now() - 60 * 60 * 1000 }));
    supabase.auth.getSession.mockResolvedValue({ data: { session } });
    const wrapper = ({ children }) => <AuthProvider>{children}</AuthProvider>;
    const { result } = await renderHook(() => useAuth(), { wrapper });
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.recoveryInterrupted).toBe(true);
    expect(result.current.recoveryIdentity).toBeNull();
    let response;
    await act(async () => { response = await result.current.cancelInterruptedRecovery(); });
    expect(response.error).toBeNull();
    expect(supabase.auth.signOut).toHaveBeenCalledWith({ scope: 'local' });
    expect(result.current.recoveryInterrupted).toBe(false);
  });

  test('preserves an earlier unresolved quarantine when a fresh recovery code is invalid', async () => {
    const marker = JSON.stringify({ startedAt: Date.now() });
    await AsyncStorage.setItem('usgcorso.password-recovery.pending.v1', marker);
    supabase.auth.verifyOtp.mockResolvedValue({
      data: { user: null, session: null },
      error: Object.assign(new Error('invalid'), { status: 400 }),
    });
    const wrapper = ({ children }) => <AuthProvider>{children}</AuthProvider>;
    const { result } = await renderHook(() => useAuth(), { wrapper });
    await waitFor(() => expect(result.current.loading).toBe(false));
    await act(async () => result.current.verifyPasswordRecoveryCode('person@example.com', '123456'));
    expect(result.current.recoveryInterrupted).toBe(true);
    expect(await AsyncStorage.getItem('usgcorso.password-recovery.pending.v1')).toBe(marker);
  });

  test('blocks a sign-in while recovery verification is in flight', async () => {
    let resolveVerification;
    supabase.auth.verifyOtp.mockReturnValue(new Promise((resolve) => { resolveVerification = resolve; }));
    const wrapper = ({ children }) => <AuthProvider>{children}</AuthProvider>;
    const { result } = await renderHook(() => useAuth(), { wrapper });
    let verification;
    await act(async () => {
      verification = result.current.verifyPasswordRecoveryCode('person@example.com', '123456');
      const signIn = await result.current.signIn('person@example.com', 'Aa1!aa');
      expect(signIn.error).toBeTruthy();
      expect(supabase.auth.signInWithPassword).not.toHaveBeenCalled();
    });
    await act(async () => resolveVerification({
      data: { user: { id: 'u', email: 'person@example.com' }, session: { user: { id: 'u', email: 'person@example.com' } } },
      error: null,
    }));
    await act(async () => verification);
  });

  test('rejects a password update after the verified session changes', async () => {
    const user = { id: 'recovery-user', email: 'person@example.com' };
    const verifiedSession = { user, access_token: 'verified-token' };
    supabase.auth.verifyOtp.mockResolvedValue({ data: { user, session: verifiedSession }, error: null });
    supabase.auth.getSession.mockResolvedValue({ data: { session: verifiedSession } });
    const wrapper = ({ children }) => <AuthProvider>{children}</AuthProvider>;
    const { result } = await renderHook(() => useAuth(), { wrapper });
    await waitFor(() => expect(result.current.loading).toBe(false));
    await act(async () => result.current.verifyPasswordRecoveryCode(user.email, '123456'));
    supabase.auth.getSession.mockResolvedValueOnce({ data: { session: { user: { id: 'other-user', email: 'other@example.com' }, access_token: 'new-token' } } });
    let response;
    await act(async () => { response = await result.current.updatePassword('Aa1!aa', user.id); });
    expect(response.error).toBeTruthy();
    expect(supabase.auth.updateUser).not.toHaveBeenCalled();
  });

  test('prevents duplicate password updates from concurrently consuming recovery authorization', async () => {
    const user = { id: 'recovery-user', email: 'person@example.com' };
    const session = { user, access_token: 'verified-token' };
    supabase.auth.verifyOtp.mockResolvedValue({ data: { user, session }, error: null });
    supabase.auth.getSession.mockResolvedValue({ data: { session } });
    let resolveUpdate;
    supabase.auth.updateUser.mockReturnValue(new Promise((resolve) => { resolveUpdate = resolve; }));
    const wrapper = ({ children }) => <AuthProvider>{children}</AuthProvider>;
    const { result } = await renderHook(() => useAuth(), { wrapper });
    await act(async () => result.current.verifyPasswordRecoveryCode(user.email, '123456'));
    let first;
    await act(async () => {
      first = result.current.updatePassword('Aa1!aa', user.id);
      const second = await result.current.updatePassword('Bb2@bb', user.id);
      expect(second.error).toBeTruthy();
    });
    expect(supabase.auth.updateUser).toHaveBeenCalledTimes(1);
    await act(async () => resolveUpdate({ data: {}, error: null }));
    await act(async () => first);
    let duplicate;
    await act(async () => { duplicate = await result.current.updatePassword('Cc3#cc', user.id); });
    expect(duplicate.error).toBeTruthy();
    expect(supabase.auth.updateUser).toHaveBeenCalledTimes(1);
  });

  test('keeps recovery quarantined when local sign-out fails during cancellation', async () => {
    await AsyncStorage.setItem('usgcorso.password-recovery.pending.v1', JSON.stringify({ startedAt: Date.now() }));
    supabase.auth.getSession.mockResolvedValue({ data: { session: { user: { id: 'u' }, access_token: 'token' } } });
    supabase.auth.signOut.mockResolvedValue({ error: new Error('failed') });
    const wrapper = ({ children }) => <AuthProvider>{children}</AuthProvider>;
    const { result } = await renderHook(() => useAuth(), { wrapper });
    await waitFor(() => expect(result.current.recoveryInterrupted).toBe(true));
    let response;
    await act(async () => { response = await result.current.cancelInterruptedRecovery(); });
    expect(response.error).toBeTruthy();
    expect(result.current.recoveryInterrupted).toBe(true);
  });

  test('fails closed when recovery quarantine storage cannot be read or written', async () => {
    const originalGetItem = AsyncStorage.getItem;
    const originalSetItem = AsyncStorage.setItem;
    AsyncStorage.getItem = jest.fn().mockRejectedValue(new Error('storage unavailable'));
    AsyncStorage.setItem = jest.fn().mockRejectedValue(new Error('storage unavailable'));
    const wrapper = ({ children }) => <AuthProvider>{children}</AuthProvider>;
    const { result } = await renderHook(() => useAuth(), { wrapper });
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.recoveryInterrupted).toBe(true);
    expect(result.current.recoveryStorageUnavailable).toBe(true);
    let response;
    await act(async () => { response = await result.current.verifyPasswordRecoveryCode('person@example.com', '123456'); });
    expect(response.error).toBeTruthy();
    expect(supabase.auth.verifyOtp).not.toHaveBeenCalled();
    AsyncStorage.getItem = originalGetItem;
    AsyncStorage.setItem = originalSetItem;
  });

  test('does not sign out an unrelated newer session after a stale recovery response', async () => {
    const oldUser = { id: 'recovery-user', email: 'person@example.com' };
    const oldSession = { user: oldUser, access_token: 'old-token' };
    const newerSession = { user: { id: 'newer-user', email: 'newer@example.com' }, access_token: 'newer-token' };
    supabase.auth.getSession.mockResolvedValue({ data: { session: newerSession } });
    supabase.auth.verifyOtp.mockResolvedValue({ data: { user: oldUser, session: oldSession }, error: null });
    const wrapper = ({ children }) => <AuthProvider>{children}</AuthProvider>;
    const { result } = await renderHook(() => useAuth(), { wrapper });
    await waitFor(() => expect(result.current.loading).toBe(false));
    let response;
    await act(async () => { response = await result.current.verifyPasswordRecoveryCode(oldUser.email, '123456'); });
    expect(response.error).toBeTruthy();
    expect(supabase.auth.signOut).not.toHaveBeenCalled();
    expect(result.current.recoveryIdentity).toBeNull();
  });

  test('cleans up a recovery session established by a failed verification response', async () => {
    const user = { id: 'recovery-user', email: 'person@example.com' };
    const session = { user, access_token: 'unverified-token' };
    supabase.auth.getSession.mockResolvedValue({ data: { session } });
    supabase.auth.verifyOtp.mockImplementation(async () => {
      emitAuthEvent('PASSWORD_RECOVERY', session);
      return { data: { user: null, session: null }, error: Object.assign(new Error('failed'), { status: 400 }) };
    });
    const wrapper = ({ children }) => <AuthProvider>{children}</AuthProvider>;
    const { result } = await renderHook(() => useAuth(), { wrapper });
    await waitFor(() => expect(result.current.loading).toBe(false));
    let response;
    await act(async () => { response = await result.current.verifyPasswordRecoveryCode(user.email, '123456'); });
    expect(response.error).toBeTruthy();
    expect(supabase.auth.signOut).toHaveBeenCalledWith({ scope: 'local' });
    expect(result.current.recoveryIdentity).toBeNull();
  });

});
