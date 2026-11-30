import { createContext, useContext, useEffect, useRef, useState } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Linking } from 'react-native';

import { supabase, SUPABASE_AUTH_FLOW_TYPE, verifySupabaseAccessToken } from '../lib/supabase';
import { isSecureCryptoRuntimeReady } from '../lib/cryptoRuntimeAdapter';
import {
  GOOGLE_AUTH_ATTEMPT_TTL_MS,
  GOOGLE_AUTH_ENABLED,
  GOOGLE_AUTH_PENDING_KEY,
  GOOGLE_AUTH_REDIRECT,
  createGoogleAuthAttemptId,
  isGoogleAuthAttemptId,
  isGoogleAuthFlowId,
  parseGoogleAuthCallback,
} from './googleAuth';
import {
  GOOGLE_AUTH_SESSION_GUARD_KEY,
  clearOAuthSessionGuardDurably,
  createOAuthSessionGuard,
  createOAuthSessionGuardDurably,
  getSupabaseSessionId,
  guardWithSessionIdentity,
  oauthGuardMatchesSession,
  parseOAuthSessionGuard,
  readOAuthSessionGuard,
  updateOAuthSessionGuardDurably,
} from './oauthSessionGuard';

const AuthContext = createContext(null);
const RECOVERY_QUARANTINE_KEY = 'usgcorso.password-recovery.pending.v1';
const RECOVERY_STATE_TTL_MS = 30 * 60 * 1000;

function secureCryptoReadinessError(required = SUPABASE_AUTH_FLOW_TYPE === 'pkce') {
  return required && !isSecureCryptoRuntimeReady()
    ? new Error('Secure PKCE cryptography is unavailable')
    : null;
}

function normalizeEmail(email) {
  return typeof email === 'string' ? email.trim().toLowerCase() : '';
}

export function isPasswordRecoveryUrl(url) {
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'usgcorso:' &&
      parsed.hostname === 'reset-password' &&
      ['', '/'].includes(parsed.pathname) &&
      !parsed.username &&
      !parsed.password &&
      !parsed.port;
  } catch {
    return false;
  }
}

function parseRecoveryUrl(url) {
  if (!isPasswordRecoveryUrl(url)) return null;
  try {
    const parsed = new URL(url);
    const params = new URLSearchParams();
    const sources = [parsed.searchParams, new URLSearchParams(parsed.hash.replace(/^#/, ''))];
    for (const source of sources) {
      for (const [key, value] of source.entries()) {
        if (params.has(key)) return null;
        params.append(key, value);
      }
    }
    return params;
  } catch {
    return null;
  }
}

function recoveryError(message = 'Password recovery could not be verified') {
  return { data: null, error: new Error(message) };
}

function recoveryNetworkError() {
  const error = new Error('Password recovery network request failed');
  error.name = 'RecoveryNetworkError';
  return { data: null, error };
}

function recoveryStorageError() {
  const error = new Error('Password recovery state could not be stored safely');
  error.name = 'RecoveryStorageError';
  return { data: null, error };
}

function legacyRecoveryCodeRequiredError() {
  const error = new Error('Legacy recovery links require recovery code verification');
  error.name = 'LegacyRecoveryCodeRequiredError';
  return { data: null, error };
}

function busyError() {
  const error = new Error('Another authentication operation is in progress');
  error.name = 'AuthOperationInProgressError';
  return error;
}

function sameUser(session, identity) {
  return Boolean(session?.user?.id) &&
    session.user.id === identity.userId &&
    normalizeEmail(session.user.email) === identity.email;
}

async function verifyOAuthSessionWithAuthServer(session) {
  const sessionId = getSupabaseSessionId(session);
  if (!sessionId || !session?.access_token || !session?.user?.id) return null;
  try {
    const user = await verifySupabaseAccessToken(session.access_token);
    if (user?.id !== session.user.id) return null;
    return { userId: user.id, sessionId, email: normalizeEmail(user.email) };
  } catch {
    return null;
  }
}

function oauthSessionIdentityMatches(left, right) {
  return Boolean(left && right && left.userId === right.userId && left.sessionId === right.sessionId);
}

export function AuthProvider({ children }) {
  const [session, setSession] = useState(null);
  const [loading, setLoading] = useState(true);
  const [recoveryIdentity, setRecoveryIdentity] = useState(null);
  const [recoveryInterrupted, setRecoveryInterrupted] = useState(false);
  const [recoveryStorageUnavailable, setRecoveryStorageUnavailable] = useState(false);
  const [recoveryVerificationPending, setRecoveryVerificationPending] = useState(false);
  const [googleAuthPending, setGoogleAuthPending] = useState(null);
  const [googleAuthStorageUnavailable, setGoogleAuthStorageUnavailable] = useState(false);
  const [googleAuthCallbackError, setGoogleAuthCallbackError] = useState(null);
  const [googleAuthVerificationPending, setGoogleAuthVerificationPending] = useState(false);
  const [googleOAuthExchangeInFlight, setGoogleOAuthExchangeInFlight] = useState(false);
  const [googleOAuthRecoveryRequired, setGoogleOAuthRecoveryRequired] = useState(false);
  const [googleOAuthStorageUnavailable, setGoogleOAuthStorageUnavailable] = useState(false);
  const sessionRef = useRef(null);
  const recoveryIdentityRef = useRef(null);
  const quarantineRef = useRef(null);
  const recoveryTransitionSessionRef = useRef(null);
  const authEventObservedRef = useRef(false);
  const authEpochRef = useRef(0);
  const authOperationRef = useRef(null);
  const operationIdRef = useRef(0);
  const googleAuthPendingRef = useRef(null);
  const googleAttemptEpochRef = useRef(null);
  const googleCallbackSessionRef = useRef(null);
  const googleAuthVerificationRef = useRef(false);
  const googleCandidateSessionRef = useRef(null);
  const googleOAuthGuardRef = useRef(null);
  const googleOAuthGuardRawRef = useRef(null);
  const googleOAuthQuarantineRef = useRef(false);
  const authBootstrapReadyRef = useRef(false);

  function setPendingGoogleAuth(attempt) {
    googleAuthPendingRef.current = attempt;
    googleAttemptEpochRef.current = attempt?.attemptId
      ? { attemptId: attempt.attemptId, authEpoch: authEpochRef.current }
      : null;
    setGoogleAuthPending(attempt);
  }

  function setGoogleOAuthGuardState(guard, raw, { required = true, unavailable = false } = {}) {
    googleOAuthGuardRef.current = guard;
    googleOAuthGuardRawRef.current = raw;
    googleOAuthQuarantineRef.current = required;
    setGoogleOAuthRecoveryRequired(required);
    setGoogleOAuthStorageUnavailable(unavailable);
  }

  function clearGoogleOAuthGuardState() {
    googleOAuthGuardRef.current = null;
    googleOAuthGuardRawRef.current = null;
    googleOAuthQuarantineRef.current = false;
    setGoogleOAuthRecoveryRequired(false);
    setGoogleOAuthStorageUnavailable(false);
  }

  function reportGoogleAuthCallbackFailure(kind = 'error') {
    setGoogleAuthCallbackError(
      kind === 'cancelled' ? 'cancelled' : kind === 'cleanup' ? 'cleanup' : 'error'
    );
  }

  function clearGoogleAuthCallbackError() {
    setGoogleAuthCallbackError(null);
  }

  function recoveryBlocksGoogleAuth() {
    return Boolean(
      recoveryIdentityRef.current ||
      quarantineRef.current ||
      recoveryVerificationPending ||
      recoveryInterrupted ||
      recoveryStorageUnavailable
    );
  }

  function setVerifiedRecovery(identity) {
    recoveryIdentityRef.current = identity;
    setRecoveryIdentity(identity);
    setRecoveryInterrupted(false);
    setRecoveryStorageUnavailable(false);
  }

  function invalidateRecoveryAuthorization() {
    recoveryIdentityRef.current = null;
    setRecoveryIdentity(null);
  }

  async function enterRecoveryQuarantine() {
    const previous = quarantineRef.current;
    const quarantine = {
      startedAt: Number.isFinite(previous?.startedAt) ? previous.startedAt : Date.now(),
    };
    try {
      await AsyncStorage.setItem(RECOVERY_QUARANTINE_KEY, JSON.stringify(quarantine));
      quarantineRef.current = quarantine;
      setRecoveryInterrupted(true);
      setRecoveryStorageUnavailable(false);
      return true;
    } catch {
      setRecoveryInterrupted(true);
      setRecoveryStorageUnavailable(true);
      return false;
    }
  }

  async function clearRecoveryQuarantine() {
    try {
      await AsyncStorage.removeItem(RECOVERY_QUARANTINE_KEY);
      quarantineRef.current = null;
      setRecoveryInterrupted(false);
      setRecoveryStorageUnavailable(false);
      invalidateRecoveryAuthorization();
      return true;
    } catch {
      setRecoveryInterrupted(true);
      setRecoveryStorageUnavailable(true);
      return false;
    }
  }

  function acquireAuthOperation(kind) {
    if (authOperationRef.current) return null;
    if (googleOAuthQuarantineRef.current && kind !== 'google-oauth-recovery-cancel') return null;
    if (
      GOOGLE_AUTH_ENABLED &&
      !googleAuthStorageUnavailable &&
      googleAuthPendingRef.current &&
      !['google-oauth-callback', 'google-oauth-cancel', 'google-oauth-cleanup', 'google-oauth-recovery-cancel'].includes(kind)
    ) return null;
    const operation = { id: ++operationIdRef.current, kind };
    authOperationRef.current = operation;
    return operation;
  }

  function releaseAuthOperation(operation) {
    if (authOperationRef.current?.id === operation.id) {
      authOperationRef.current = null;
    }
  }

  async function cleanupSessionIfCurrent(candidate) {
    if (!candidate?.access_token || !candidate?.user?.id) return true;
    try {
      const { data } = await supabase.auth.getSession();
      const current = data?.session;
      if (
        current?.access_token !== candidate.access_token ||
        current?.user?.id !== candidate.user.id
      ) {
        return true;
      }
      const { error } = await supabase.auth.signOut({ scope: 'local' });
      return !error;
    } catch {
      return false;
    }
  }

  async function cleanupFailedRecovery(beforeEpoch, returnedSession) {
    const changedDuringAttempt = authEpochRef.current !== beforeEpoch;
    const candidate = returnedSession || recoveryTransitionSessionRef.current;
    if (!changedDuringAttempt && !candidate) return true;
    const cleaned = await cleanupSessionIfCurrent(candidate);
    if (!cleaned) {
      setRecoveryInterrupted(true);
      return false;
    }
    invalidateRecoveryAuthorization();
    return true;
  }

  useEffect(() => {
    let active = true;

    const inspectLiveSession = async () => {
      for (let attempt = 0; attempt < 3; attempt += 1) {
        const epoch = authEpochRef.current;
        let loaded;
        try { loaded = await supabase.auth.getSession(); }
        catch { return { status: 'error', session: null, identity: null }; }
        if (loaded?.error) return { status: 'error', session: null, identity: null };
        let candidate = authEventObservedRef.current
          ? sessionRef.current
          : loaded?.data?.session ?? null;
        if (!candidate) {
          if (epoch !== authEpochRef.current) continue;
          return { status: 'missing', session: null, identity: null };
        }
        let identity = await verifyOAuthSessionWithAuthServer(candidate);
        if (!identity) return { status: 'unverified', session: candidate, identity: null };
        let latest;
        try { latest = await supabase.auth.getSession(); }
        catch { return { status: 'error', session: null, identity: null }; }
        if (latest?.error) return { status: 'error', session: null, identity: null };
        const live = authEventObservedRef.current
          ? sessionRef.current
          : latest?.data?.session ?? null;
        if (epoch !== authEpochRef.current) continue;
        if (!live) return { status: 'missing', session: null, identity: null };
        const liveSessionId = getSupabaseSessionId(live);
        if (liveSessionId !== identity.sessionId || live.user?.id !== identity.userId) continue;
        if (live.access_token !== candidate.access_token) {
          candidate = live;
          identity = await verifyOAuthSessionWithAuthServer(candidate);
          if (!identity) return { status: 'unverified', session: candidate, identity: null };
          if (epoch !== authEpochRef.current || getSupabaseSessionId(sessionRef.current) !== identity.sessionId) continue;
        }
        return { status: 'verified', session: live, identity };
      }
      return { status: 'changed', session: null, identity: null };
    };

    const restoreGuardAfterRace = async (guard) => {
      const restored = await createOAuthSessionGuardDurably(AsyncStorage, guard);
      setGoogleOAuthGuardState(guard, restored.raw || JSON.stringify(guard), { required: true, unavailable: !restored.ok });
    };

    const sessionPromise = supabase.auth.getSession()
      .then(({ data, error }) => ({ session: error ? null : data?.session ?? null, error }))
      .catch((error) => ({ session: null, error }));
    const quarantinePromise = AsyncStorage.getItem(RECOVERY_QUARANTINE_KEY)
      .then((value) => ({ value, error: null }))
      .catch((error) => ({ value: null, error }));
    const googlePendingPromise = GOOGLE_AUTH_ENABLED
      ? AsyncStorage.getItem(GOOGLE_AUTH_PENDING_KEY)
        .then((value) => ({ value, error: null }))
        .catch((error) => ({ value: null, error }))
      : Promise.resolve({ value: null, error: null });
    const oauthGuardPromise = readOAuthSessionGuard(AsyncStorage);

    Promise.all([sessionPromise, quarantinePromise, googlePendingPromise, oauthGuardPromise]).then(async ([loaded, stored, googleStored, oauthStored]) => {
      if (!active) return;
      let initialSession = authEventObservedRef.current ? sessionRef.current : loaded.session;
      if (!authEventObservedRef.current) sessionRef.current = initialSession;

      if (stored.error) {
        quarantineRef.current = { startedAt: Date.now(), unresolved: true };
        setRecoveryInterrupted(true);
        setRecoveryStorageUnavailable(true);
      } else if (stored.value) {
        let quarantine = null;
        try { quarantine = JSON.parse(stored.value); } catch {}
        quarantineRef.current = quarantine && Number.isFinite(quarantine.startedAt)
          ? quarantine
          : { startedAt: Date.now() };
        invalidateRecoveryAuthorization();
        setRecoveryInterrupted(true);
      } else {
        setRecoveryInterrupted(false);
        setRecoveryStorageUnavailable(false);
      }

      let oauthGuardBlocksSession = false;
      let releasableIdentity = null;
      if (oauthStored.status === 'error') {
        oauthGuardBlocksSession = true;
        setGoogleOAuthGuardState(null, null, { required: true, unavailable: true });
      } else if (oauthStored.status === 'malformed') {
        oauthGuardBlocksSession = true;
        setGoogleOAuthGuardState(null, oauthStored.raw, { required: true, unavailable: false });
      } else if (oauthStored.status === 'valid') {
        const guard = oauthStored.guard;
        oauthGuardBlocksSession = true;
        setGoogleOAuthGuardState(guard, oauthStored.raw, { required: true, unavailable: false });
        if (active) {
          const inspected = await inspectLiveSession();
          if (active && inspected.status === 'missing' && guard.phase === 'exchanging' && !loaded.error) {
            const stableEpoch = authEpochRef.current;
            const cleared = await clearOAuthSessionGuardDurably(AsyncStorage, guard.attemptId, oauthStored.raw);
            if (!active) {
              if (cleared) await createOAuthSessionGuardDurably(AsyncStorage, guard);
              return;
            }
            if (active && cleared) {
              if (stableEpoch === authEpochRef.current) {
                const afterClear = await inspectLiveSession();
                const guardAfterClear = await readOAuthSessionGuard(AsyncStorage);
                if (active && afterClear.status === 'missing' && guardAfterClear.status === 'missing' &&
                    stableEpoch === authEpochRef.current) {
                  oauthGuardBlocksSession = false;
                  setGoogleOAuthGuardState(null, null, { required: false, unavailable: false });
                } else {
                  await restoreGuardAfterRace(guard);
                }
              } else {
                await restoreGuardAfterRace(guard);
              }
            }
          } else if (active && inspected.status === 'verified') {
            const matchesBoundSession = oauthGuardMatchesSession(guard, inspected.session);
            // A different valid session has unknown provenance. Keep the guard
            // until the session bound to the verified marker is restored.
            const mayResolve = guard.phase === 'verified' && matchesBoundSession;
            if (mayResolve) {
              const cleared = await clearOAuthSessionGuardDurably(AsyncStorage, guard.attemptId, oauthStored.raw);
              if (!active) {
                if (cleared) await createOAuthSessionGuardDurably(AsyncStorage, guard);
                return;
              }
              if (active && cleared) {
                const afterClear = await inspectLiveSession();
                const guardAfterClear = await readOAuthSessionGuard(AsyncStorage);
                const stillBound = afterClear.status === 'verified' &&
                  oauthGuardMatchesSession(guard, afterClear.session);
                if (active && stillBound && guardAfterClear.status === 'missing') {
                  initialSession = afterClear.session;
                  sessionRef.current = afterClear.session;
                  releasableIdentity = afterClear.identity;
                  oauthGuardBlocksSession = false;
                  setGoogleOAuthGuardState(null, null, { required: false, unavailable: false });
                } else {
                  await restoreGuardAfterRace(guard);
                }
              }
            }
          }
        }
        if (oauthGuardBlocksSession && active) {
          setGoogleOAuthGuardState(googleOAuthGuardRef.current || guard, googleOAuthGuardRawRef.current || oauthStored.raw, {
            required: true,
            unavailable: googleOAuthStorageUnavailable,
          });
        }
      } else {
        setGoogleOAuthGuardState(null, null, { required: false, unavailable: false });
      }

      if (GOOGLE_AUTH_ENABLED && googleStored.error) {
        setGoogleAuthStorageUnavailable(true);
      } else if (GOOGLE_AUTH_ENABLED && googleStored.value) {
        let attempt = null;
        try { attempt = JSON.parse(googleStored.value); } catch {}
        const pendingAge = Number.isFinite(attempt?.createdAt)
          ? Date.now() - attempt.createdAt
          : -1;
        const canRestoreAttempt = Boolean(
          !oauthGuardBlocksSession &&
          attempt &&
          isGoogleAuthAttemptId(attempt.attemptId) &&
          isGoogleAuthFlowId(attempt.flowId) &&
          pendingAge >= 0 &&
          pendingAge <= GOOGLE_AUTH_ATTEMPT_TTL_MS &&
          !initialSession?.user?.id &&
          !recoveryIdentityRef.current &&
          !quarantineRef.current &&
          !recoveryVerificationPending
        );
        if (canRestoreAttempt) {
          setPendingGoogleAuth(attempt);
        } else if (!oauthGuardBlocksSession) {
          setPendingGoogleAuth(null);
          try { await AsyncStorage.removeItem(GOOGLE_AUTH_PENDING_KEY); }
          catch { setGoogleAuthStorageUnavailable(true); }
        } else {
          setPendingGoogleAuth(null);
        }
      }

      if (!active) return;
      if (releasableIdentity) {
        const latestSession = authEventObservedRef.current ? sessionRef.current : initialSession;
        if (!oauthSessionIdentityMatches(releasableIdentity, {
          userId: latestSession?.user?.id,
          sessionId: getSupabaseSessionId(latestSession),
        })) {
          const guardCheck = await readOAuthSessionGuard(AsyncStorage);
          if (guardCheck.status === 'missing' && oauthStored.status === 'valid') await restoreGuardAfterRace(oauthStored.guard);
          oauthGuardBlocksSession = true;
          initialSession = null;
        } else {
          initialSession = latestSession;
        }
      } else if (authEventObservedRef.current) {
        initialSession = sessionRef.current;
      }
      if (!active) return;
      setSession(oauthGuardBlocksSession ? null : initialSession);
      authBootstrapReadyRef.current = true;
    }).catch(() => {
      if (active) {
        setRecoveryInterrupted(true);
        setRecoveryStorageUnavailable(true);
        setGoogleOAuthGuardState(null, null, { required: true, unavailable: true });
        authBootstrapReadyRef.current = true;
      }
    }).finally(() => {
      if (active) setLoading(false);
    });
    const { data } = supabase.auth.onAuthStateChange((event, nextSession) => {
      authEventObservedRef.current = true;
      const previousSession = sessionRef.current;
      sessionRef.current = nextSession;
      if (authBootstrapReadyRef.current) {
        setSession(googleOAuthQuarantineRef.current ? null : nextSession);
      }

      const operationKind = authOperationRef.current?.kind;
      if (event === 'INITIAL_SESSION') return;
      if (operationKind === 'google-oauth-callback' && event === 'SIGNED_IN') {
        googleCallbackSessionRef.current = nextSession;
      }

      if (
        GOOGLE_AUTH_ENABLED &&
        googleAuthPendingRef.current &&
        !['google-oauth-callback', 'google-oauth-cancel'].includes(operationKind)
      ) {
        void discardGoogleAuthAttempt(googleAuthPendingRef.current.attemptId);
      }

      if (event === 'PASSWORD_RECOVERY') {
        authEpochRef.current += 1;
        recoveryTransitionSessionRef.current = nextSession;
        invalidateRecoveryAuthorization();
        if (operationKind === 'recovery-verify' || operationKind === 'recovery-link') {
          setRecoveryVerificationPending(true);
        } else {
          setRecoveryInterrupted(true);
        }
        return;
      }

      if (event === 'TOKEN_REFRESHED' || event === 'USER_UPDATED') {
        if (previousSession?.user?.id !== nextSession?.user?.id) {
          authEpochRef.current += 1;
          invalidateRecoveryAuthorization();
          setRecoveryInterrupted(true);
        }
        return;
      }

      if (event === 'SIGNED_IN' || event === 'SIGNED_OUT') {
        authEpochRef.current += 1;
        invalidateRecoveryAuthorization();
        if (operationKind === 'recovery-link' && event === 'SIGNED_IN') {
          recoveryTransitionSessionRef.current = nextSession;
          setRecoveryVerificationPending(true);
        } else if (operationKind === 'recovery-verify' || operationKind === 'recovery-link') {
          if (event === 'SIGNED_IN') recoveryTransitionSessionRef.current = nextSession;
          setRecoveryVerificationPending(true);
        } else if (operationKind !== 'recovery-cancel') {
          setRecoveryVerificationPending(false);
        }
      }
    });

    return () => {
      active = false;
      data.subscription.unsubscribe();
    };
  }, []);

  async function signIn(email, password) {
    const operation = acquireAuthOperation('sign-in');
    if (!operation) return { data: { user: null, session: null }, error: busyError() };
    try {
      const result = await supabase.auth.signInWithPassword({
        email: email.trim().toLowerCase(),
        password,
      });
      if (!result.error && result.data?.session && quarantineRef.current) {
        if (!await clearRecoveryQuarantine()) return { ...result, error: new Error('Recovery state could not be cleared') };
      }
      return result;
    } finally {
      releaseAuthOperation(operation);
    }
  }

  async function signUp(email, password) {
    const cryptoError = secureCryptoReadinessError();
    if (cryptoError) return { data: { user: null, session: null }, error: cryptoError };
    const operation = acquireAuthOperation('sign-up');
    if (!operation) return { data: { user: null, session: null }, error: busyError() };
    try {
      const result = await supabase.auth.signUp({
        email: email.trim().toLowerCase(),
        password,
      });
      if (!result.error && result.data?.session && quarantineRef.current) {
        if (!await clearRecoveryQuarantine()) return { ...result, error: new Error('Recovery state could not be cleared') };
      }
      return result;
    } finally {
      releaseAuthOperation(operation);
    }
  }

  async function discardGoogleAuthAttempt(expectedAttemptId) {
    const current = googleAuthPendingRef.current;
    if (!current || current.attemptId !== expectedAttemptId) return false;
    if (authOperationRef.current?.kind === 'google-oauth-callback') return false;
    const operation = acquireAuthOperation('google-oauth-cleanup');
    if (!operation) return false;
    try {
      const stored = await AsyncStorage.getItem(GOOGLE_AUTH_PENDING_KEY);
      if (googleAuthPendingRef.current?.attemptId !== expectedAttemptId) return false;
      if (stored) {
        let persisted;
        try { persisted = JSON.parse(stored); } catch {}
        if (persisted?.attemptId !== expectedAttemptId) {
          setGoogleAuthStorageUnavailable(true);
          return false;
        }
        await AsyncStorage.removeItem(GOOGLE_AUTH_PENDING_KEY);
      }
      if (googleAuthPendingRef.current?.attemptId !== expectedAttemptId) return false;
      setPendingGoogleAuth(null);
      setGoogleAuthStorageUnavailable(false);
      return true;
    } catch {
      setGoogleAuthStorageUnavailable(true);
      return false;
    } finally {
      releaseAuthOperation(operation);
    }
  }

  useEffect(() => {
    if (!GOOGLE_AUTH_ENABLED || !googleAuthPending?.attemptId) return undefined;
    const remaining = GOOGLE_AUTH_ATTEMPT_TTL_MS - (Date.now() - googleAuthPending.createdAt);
    if (remaining <= 0) {
      void discardGoogleAuthAttempt(googleAuthPending.attemptId);
      return undefined;
    }
    const timer = setTimeout(() => {
      void discardGoogleAuthAttempt(googleAuthPending.attemptId);
    }, remaining);
    return () => clearTimeout(timer);
  }, [googleAuthPending]);

  async function startGoogleSignIn() {
    if (!GOOGLE_AUTH_ENABLED) {
      return { data: null, error: new Error('Google sign-in is not released') };
    }
    const cryptoError = secureCryptoReadinessError(true);
    if (cryptoError) return { data: null, error: cryptoError };
    if (
      loading ||
      sessionRef.current?.user?.id ||
      recoveryBlocksGoogleAuth() ||
      googleAuthStorageUnavailable ||
      googleOAuthStorageUnavailable
    ) return { data: null, error: busyError() };

    const operation = acquireAuthOperation('google-oauth-start');
    if (!operation) return { data: null, error: busyError() };
    const startingEpoch = authEpochRef.current;
    try {
      const attemptId = createGoogleAuthAttemptId();
      const redirectTo = `${GOOGLE_AUTH_REDIRECT}?attempt=${attemptId}`;
      const { data, error } = await supabase.auth.signInWithOAuth({
        provider: 'google',
        options: { redirectTo, skipBrowserRedirect: true },
      });
      if (error || !data?.url || !isGoogleAuthFlowId(data.flowId)) {
        return { data: null, error: new Error('Google sign-in could not be started') };
      }
      if (
        authEpochRef.current !== startingEpoch ||
        sessionRef.current?.user?.id ||
        recoveryBlocksGoogleAuth()
      ) return { data: null, error: busyError() };
      const attempt = { attemptId, flowId: data.flowId, createdAt: Date.now() };
      try {
        await AsyncStorage.setItem(GOOGLE_AUTH_PENDING_KEY, JSON.stringify(attempt));
      } catch {
        setGoogleAuthStorageUnavailable(true);
        return { data: null, error: new Error('Google sign-in state could not be stored safely') };
      }
      setPendingGoogleAuth(attempt);
      releaseAuthOperation(operation);
      try {
        await Linking.openURL(data.url);
      } catch {
        if (googleAuthPendingRef.current?.attemptId === attemptId) {
          await clearPendingGoogleAuth(attemptId);
        }
        return { data: null, error: new Error('The browser could not be opened') };
      }
      return { data: { started: true }, error: null };
    } catch {
      return { data: null, error: new Error('Google sign-in could not be started safely') };
    } finally {
      releaseAuthOperation(operation);
    }
  }

  async function persistGoogleOAuthGuardUpdate(expectedAttemptId, nextGuard) {
    const previousRaw = googleOAuthGuardRawRef.current;
    if (!previousRaw || googleOAuthGuardRef.current?.attemptId !== expectedAttemptId) return false;
    const result = await updateOAuthSessionGuardDurably(
      AsyncStorage,
      expectedAttemptId,
      previousRaw,
      nextGuard
    );
    if (!result.ok) {
      setGoogleOAuthGuardState(googleOAuthGuardRef.current, result.raw || previousRaw, {
        required: true,
        unavailable: true,
      });
      return false;
    }
    googleOAuthGuardRef.current = nextGuard;
    googleOAuthGuardRawRef.current = result.raw;
    return true;
  }

  async function clearGoogleOAuthGuard(expectedAttemptId) {
    const guard = googleOAuthGuardRef.current;
    const raw = googleOAuthGuardRawRef.current;
    if (!raw || (expectedAttemptId && guard?.attemptId !== expectedAttemptId)) return false;
    const cleared = await clearOAuthSessionGuardDurably(AsyncStorage, expectedAttemptId, raw);
    if (cleared) clearGoogleOAuthGuardState();
    else setGoogleOAuthGuardState(guard, raw, { required: true, unavailable: true });
    return cleared;
  }

  async function cleanupGoogleOAuthSession(candidate, guard) {
    let current;
    try {
      const result = await supabase.auth.getSession();
      if (result?.error) return false;
      current = result?.data?.session ?? null;
    } catch {
      return false;
    }
    if (!current) return true;
    const authEpoch = authEpochRef.current;
    const verifiedCurrent = await verifyOAuthSessionWithAuthServer(current);
    if (!verifiedCurrent || authEpoch !== authEpochRef.current) return false;
    const boundIdentity = guard?.sessionIdentity || (candidate?.user?.id && getSupabaseSessionId(candidate)
      ? { userId: candidate.user.id, sessionId: getSupabaseSessionId(candidate) }
      : null);
    if (!boundIdentity) return false;
    if (verifiedCurrent.sessionId !== boundIdentity.sessionId) return false;
    if (verifiedCurrent.userId !== boundIdentity.userId) return false;
    // signOut has no conditional session_id argument. Recheck immediately
    // before invoking it, while retaining quarantine on any ambiguity.
    let beforeSignOut;
    try {
      const result = await supabase.auth.getSession();
      if (result?.error) return false;
      beforeSignOut = result?.data?.session ?? null;
    } catch { return false; }
    if (authEpoch !== authEpochRef.current || !beforeSignOut ||
        getSupabaseSessionId(beforeSignOut) !== verifiedCurrent.sessionId ||
        beforeSignOut.user?.id !== verifiedCurrent.userId) return false;
    const finalIdentity = await verifyOAuthSessionWithAuthServer(beforeSignOut);
    if (!finalIdentity || authEpoch !== authEpochRef.current ||
        finalIdentity.sessionId !== verifiedCurrent.sessionId ||
        finalIdentity.userId !== verifiedCurrent.userId) return false;
    try {
      const { error } = await supabase.auth.signOut({ scope: 'local' });
      if (error) return false;
      const confirmed = await supabase.auth.getSession();
      return !confirmed?.error && !confirmed?.data?.session;
    } catch {
      return false;
    }
  }
  async function handleGoogleAuthCallback(url) {
    if (!GOOGLE_AUTH_ENABLED) return { data: null, error: null, ignored: true };
    const cryptoError = secureCryptoReadinessError(true);
    if (cryptoError) return { data: null, error: cryptoError };
    if (googleAuthStorageUnavailable) {
      return { data: null, error: new Error('Google sign-in state is unavailable') };
    }
    const callback = parseGoogleAuthCallback(url);
    if (!callback) return { data: null, error: new Error('Invalid Google sign-in callback') };
    const pending = googleAuthPendingRef.current;
    if (!pending || pending.invalid || pending.attemptId !== callback.attemptId) {
      return { data: null, error: new Error('Unsolicited Google sign-in callback') };
    }
    const operation = acquireAuthOperation('google-oauth-callback');
    if (!operation) return { data: null, error: busyError() };
    try {
      const current = googleAuthPendingRef.current;
      if (!current || current.attemptId !== callback.attemptId) {
        return { data: null, error: new Error('Stale Google sign-in callback') };
      }
      const attemptEpoch = googleAttemptEpochRef.current;
      if (
        !isGoogleAuthFlowId(current.flowId) ||
        !Number.isFinite(current.createdAt) ||
        Date.now() - current.createdAt < 0 ||
        Date.now() - current.createdAt > GOOGLE_AUTH_ATTEMPT_TTL_MS ||
        attemptEpoch?.attemptId !== current.attemptId ||
        attemptEpoch.authEpoch !== authEpochRef.current ||
        sessionRef.current?.user?.id ||
        recoveryBlocksGoogleAuth()
      ) {
        await clearPendingGoogleAuth(current.attemptId);
        return { data: null, error: new Error('Google sign-in attempt is no longer valid') };
      }
      let preflightSession = null;
      let preflightFailed = false;
      try {
        const preflight = await supabase.auth.getSession();
        preflightSession = preflight?.data?.session ?? null;
        preflightFailed = Boolean(preflight?.error);
      } catch {
        preflightFailed = true;
      }
      if (
        preflightFailed ||
        preflightSession?.user?.id ||
        sessionRef.current?.user?.id ||
        authEpochRef.current !== attemptEpoch.authEpoch ||
        recoveryBlocksGoogleAuth()
      ) {
        await clearPendingGoogleAuth(current.attemptId);
        return { data: null, error: new Error('Google sign-in state changed before callback verification') };
      }
      if (callback.failed) {
        const cleared = await clearPendingGoogleAuth(current.attemptId);
        const failure = new Error(cleared
          ? 'Google sign-in was cancelled or rejected'
          : 'Google sign-in state could not be cleared safely');
        failure.name = cleared ? 'GoogleAuthCancelledError' : 'GoogleAuthCleanupError';
        return { data: null, error: failure };
      }

      const beforeEpoch = authEpochRef.current;
      const initialGuard = createOAuthSessionGuard(current.attemptId, Date.now());
      const storedGuard = await createOAuthSessionGuardDurably(AsyncStorage, initialGuard);
      if (!storedGuard.ok) {
        const persistedGuard = parseOAuthSessionGuard(storedGuard.raw);
        setGoogleOAuthGuardState(persistedGuard, storedGuard.raw, { required: true, unavailable: true });
        setGoogleAuthStorageUnavailable(true);
        reportGoogleAuthCallbackFailure('cleanup');
        return { data: null, error: new Error('Google sign-in verification guard could not be stored safely') };
      }
      setGoogleOAuthGuardState(initialGuard, storedGuard.raw, { required: true, unavailable: false });
      googleCallbackSessionRef.current = null;
      googleAuthVerificationRef.current = true;
      setGoogleAuthVerificationPending(true);
      setGoogleOAuthExchangeInFlight(true);

      const { data, error } = await supabase.auth.exchangeCodeForSession(
        callback.code,
        { flowId: current.flowId }
      );
      const returnedSession = data?.session;
      googleCandidateSessionRef.current = returnedSession || googleCallbackSessionRef.current;
      const returnedUser = data?.user;
      let authoritativeSession = null;
      let sessionReadFailed = false;
      try {
        const currentResult = await supabase.auth.getSession();
        authoritativeSession = currentResult?.error ? null : currentResult?.data?.session ?? null;
        sessionReadFailed = Boolean(currentResult?.error);
      } catch {
        sessionReadFailed = true;
      }
      const eventSession = googleCallbackSessionRef.current;
      const guardCandidate = returnedSession || eventSession || authoritativeSession;
      let guardPersisted = true;
      let currentGuard = googleOAuthGuardRef.current;
      if (guardCandidate?.user?.id && normalizeEmail(guardCandidate.user.email)) {
        const identifiedGuard = guardWithSessionIdentity(currentGuard, guardCandidate);
        guardPersisted = Boolean(identifiedGuard) &&
          await persistGoogleOAuthGuardUpdate(current.attemptId, identifiedGuard);
        currentGuard = googleOAuthGuardRef.current;
      }
      const returnedIdentity = await verifyOAuthSessionWithAuthServer(returnedSession);
      const verifyRepresentation = (candidate) => {
        if (!candidate?.access_token) return Promise.resolve(null);
        return candidate.access_token === returnedSession?.access_token
          ? Promise.resolve(returnedIdentity)
          : verifyOAuthSessionWithAuthServer(candidate);
      };
      const [eventIdentity, currentIdentity, authoritativeIdentity] = await Promise.all([
        verifyRepresentation(eventSession),
        verifyRepresentation(sessionRef.current),
        verifyRepresentation(authoritativeSession),
      ]);
      const validExchange = Boolean(
        !error &&
        !sessionReadFailed &&
        guardPersisted &&
        returnedIdentity &&
        returnedIdentity.userId === returnedUser?.id &&
        returnedIdentity.email === normalizeEmail(returnedUser?.email) &&
        returnedUser?.id &&
        returnedUser.id === returnedSession?.user?.id &&
        normalizeEmail(returnedUser.email) &&
        normalizeEmail(returnedUser.email) === normalizeEmail(returnedSession.user.email) &&
        oauthSessionIdentityMatches(returnedIdentity, eventIdentity) &&
        oauthSessionIdentityMatches(returnedIdentity, currentIdentity) &&
        oauthSessionIdentityMatches(returnedIdentity, authoritativeIdentity) &&
        authEpochRef.current === beforeEpoch + 1 &&
        !recoveryBlocksGoogleAuth()
      );
      if (!validExchange) {
        const cleaned = currentGuard
          ? await cleanupGoogleOAuthSession(returnedSession || eventSession, currentGuard)
          : await cleanupSessionIfCurrent(returnedSession || eventSession);
        const guardCleared = cleaned && currentGuard
          ? await clearGoogleOAuthGuard(current.attemptId)
          : cleaned;
        const pendingCleared = guardCleared && await clearPendingGoogleAuth(current.attemptId);
        if (cleaned && guardCleared) {
          googleAuthVerificationRef.current = false;
          setGoogleAuthVerificationPending(false);
          googleCandidateSessionRef.current = null;
        }
        if (!cleaned || !guardCleared || !pendingCleared) reportGoogleAuthCallbackFailure('cleanup');
        return { data: null, error: new Error('Google sign-in callback could not be verified') };
      }

      const verifiedGuard = guardWithSessionIdentity(
        googleOAuthGuardRef.current,
        returnedSession,
        'verified',
        Date.now()
      );
      const verifiedPersisted = Boolean(verifiedGuard) &&
        await persistGoogleOAuthGuardUpdate(current.attemptId, verifiedGuard);
      if (!verifiedPersisted) {
        const unresolvedGuard = googleOAuthGuardRef.current;
        const cleaned = await cleanupGoogleOAuthSession(returnedSession, unresolvedGuard);
        const guardCleared = cleaned && await clearGoogleOAuthGuard(current.attemptId);
        const pendingCleared = guardCleared && await clearPendingGoogleAuth(current.attemptId);
        if (cleaned && guardCleared) {
          googleAuthVerificationRef.current = false;
          setGoogleAuthVerificationPending(false);
          googleCandidateSessionRef.current = null;
        }
        if (!cleaned || !guardCleared || !pendingCleared) reportGoogleAuthCallbackFailure('cleanup');
        return { data: null, error: new Error('Google sign-in verification could not be persisted safely') };
      }

      // Keep the durable verified marker and quarantine in place while all
      // asynchronous storage work completes. Revalidate the live session after
      // each boundary because the public SDK cannot atomically condition removal.
      const verifiedEpoch = beforeEpoch + 1;
      const verifyLiveExchange = async () => {
        if (authEpochRef.current !== verifiedEpoch) return false;
        let live;
        try {
          const result = await supabase.auth.getSession();
          if (result?.error) return false;
          live = result?.data?.session ?? null;
        } catch { return false; }
        if (!live || authEpochRef.current !== verifiedEpoch) return false;
        const identity = await verifyOAuthSessionWithAuthServer(live);
        return identity && authEpochRef.current === verifiedEpoch &&
          identity.sessionId === returnedIdentity.sessionId &&
          identity.userId === returnedIdentity.userId ? live : null;
      };
      if (!await verifyLiveExchange()) {
        setGoogleOAuthGuardState(verifiedGuard, googleOAuthGuardRawRef.current, { required: true, unavailable: false });
        return { data: null, error: new Error('Google sign-in session changed during verification persistence') };
      }
      const pendingCleared = await clearPendingGoogleAuth(current.attemptId);
      if (!pendingCleared || !await verifyLiveExchange()) {
        setGoogleOAuthGuardState(verifiedGuard, googleOAuthGuardRawRef.current, { required: true, unavailable: !pendingCleared });
        reportGoogleAuthCallbackFailure('cleanup');
        const cleanupError = new Error('Google sign-in cleanup could not be verified safely');
        cleanupError.name = 'GoogleAuthCleanupError';
        return { data: null, error: cleanupError };
      }
      const guardRaw = googleOAuthGuardRawRef.current;
      const guardRemoved = await clearOAuthSessionGuardDurably(AsyncStorage, current.attemptId, guardRaw);
      if (!guardRemoved) {
        setGoogleOAuthGuardState(verifiedGuard, guardRaw, { required: true, unavailable: true });
        reportGoogleAuthCallbackFailure('cleanup');
        return { data: null, error: new Error('Google sign-in completed but verification guard removal failed') };
      }
      const finalLiveSession = await verifyLiveExchange();
      if (!finalLiveSession) {
        const restored = await createOAuthSessionGuardDurably(AsyncStorage, verifiedGuard);
        setGoogleOAuthGuardState(verifiedGuard, restored.raw || guardRaw, { required: true, unavailable: !restored.ok });
        reportGoogleAuthCallbackFailure('cleanup');
        return { data: null, error: new Error('Google sign-in session changed during guard removal') };
      }

      clearGoogleOAuthGuardState();
      googleAuthVerificationRef.current = false;
      setGoogleAuthVerificationPending(false);
      googleCandidateSessionRef.current = null;
      sessionRef.current = finalLiveSession;
      setSession(finalLiveSession);
      return { data: { user: returnedUser }, error: null };
    } catch {
      const current = googleAuthPendingRef.current;
      if (current?.attemptId === callback.attemptId) {
        const guard = googleOAuthGuardRef.current;
        const candidate = googleCandidateSessionRef.current || googleCallbackSessionRef.current;
        const cleaned = guard
          ? await cleanupGoogleOAuthSession(candidate, guard)
          : await cleanupSessionIfCurrent(candidate);
        const guardCleared = cleaned && guard
          ? await clearGoogleOAuthGuard(current.attemptId)
          : cleaned;
        if (cleaned && guardCleared) {
          googleAuthVerificationRef.current = false;
          setGoogleAuthVerificationPending(false);
          googleCandidateSessionRef.current = null;
        }
        if (guardCleared) await clearPendingGoogleAuth(current.attemptId);
        else reportGoogleAuthCallbackFailure('cleanup');
      }
      return { data: null, error: new Error('Google sign-in callback could not be processed') };
    } finally {
      setGoogleOAuthExchangeInFlight(false);
      releaseAuthOperation(operation);
    }
  }
  async function clearPendingGoogleAuth(expectedAttemptId) {
    const current = googleAuthPendingRef.current;
    if (expectedAttemptId && current?.attemptId !== expectedAttemptId) return false;
    try {
      await AsyncStorage.removeItem(GOOGLE_AUTH_PENDING_KEY);
      setPendingGoogleAuth(null);
      setGoogleAuthStorageUnavailable(false);
      return true;
    } catch {
      setGoogleAuthStorageUnavailable(true);
      return false;
    }
  }

  async function cancelInterruptedGoogleOAuth() {
    const operation = acquireAuthOperation('google-oauth-recovery-cancel');
    if (!operation) return { error: busyError() };
    try {
      let stored = await readOAuthSessionGuard(AsyncStorage);
      if (stored.status === 'error') {
        const retried = await readOAuthSessionGuard(AsyncStorage);
        if (retried.status === 'error') {
          setGoogleOAuthGuardState(googleOAuthGuardRef.current, googleOAuthGuardRawRef.current, { required: true, unavailable: true });
          return { error: new Error('OAuth verification storage remains unavailable') };
        }
        stored = retried;
      }

      const guard = stored.guard;
      const cleanupEpoch = authEpochRef.current;
      let currentSession;
      try {
        const result = await supabase.auth.getSession();
        if (result?.error) throw result.error;
        currentSession = result?.data?.session ?? null;
      } catch {
        setGoogleOAuthGuardState(guard, stored.raw, { required: true, unavailable: true });
        return { error: new Error('The interrupted sign-in session could not be checked safely') };
      }

      const currentIdentity = currentSession
        ? await verifyOAuthSessionWithAuthServer(currentSession)
        : null;
      if (currentSession && !currentIdentity) {
        setGoogleOAuthGuardState(guard, stored.raw, { required: true, unavailable: true });
        return { error: new Error('The interrupted sign-in session could not be verified safely') };
      }
      const isBoundSession = currentSession && (
        oauthGuardMatchesSession(guard, currentSession) ||
        (googleCandidateSessionRef.current &&
          getSupabaseSessionId(googleCandidateSessionRef.current) === currentIdentity?.sessionId &&
          googleCandidateSessionRef.current.user?.id === currentIdentity?.userId)
      );
      const isVerifiedBoundSession = stored.status === 'valid' && guard?.phase === 'verified' && isBoundSession;
      if (currentSession && !isVerifiedBoundSession && !isBoundSession) {
        setGoogleOAuthGuardState(guard, stored.raw, { required: true, unavailable: false });
        return { error: new Error('The current session cannot be safely attributed to the interrupted sign-in') };
      }
      if (currentSession && isBoundSession && !isVerifiedBoundSession) {
        try {
          // Public signOut has no conditional session identity; re-read and
          // re-verify immediately before invoking it, keeping the guard on any race.
          const beforeSignOutResult = await supabase.auth.getSession();
          const beforeSignOut = beforeSignOutResult?.error ? null : beforeSignOutResult?.data?.session ?? null;
          if (cleanupEpoch !== authEpochRef.current || !beforeSignOut ||
              getSupabaseSessionId(beforeSignOut) !== currentIdentity.sessionId ||
              beforeSignOut.user?.id !== currentIdentity.userId) throw new Error('Session changed before cleanup');
          const beforeSignOutIdentity = await verifyOAuthSessionWithAuthServer(beforeSignOut);
          if (!beforeSignOutIdentity || cleanupEpoch !== authEpochRef.current ||
              beforeSignOutIdentity.sessionId !== currentIdentity.sessionId ||
              beforeSignOutIdentity.userId !== currentIdentity.userId) throw new Error('Session changed before cleanup');
          const { error } = await supabase.auth.signOut({ scope: 'local' });
          if (error) throw error;
          const confirmed = await supabase.auth.getSession();
          if (confirmed?.error || confirmed?.data?.session) throw new Error('Local session remains');
          currentSession = null;
        } catch {
          setGoogleOAuthGuardState(guard, stored.raw, { required: true, unavailable: true });
          return { error: new Error('The interrupted sign-in session could not be closed safely') };
        }
      }

      if (cleanupEpoch !== authEpochRef.current) {
        setGoogleOAuthGuardState(guard, stored.raw, { required: true, unavailable: false });
        return { error: new Error('The session changed while OAuth quarantine was being resolved') };
      }
      if (stored.raw !== null) {
        const cleared = await clearOAuthSessionGuardDurably(
          AsyncStorage,
          guard?.attemptId || null,
          stored.raw
        );
        if (!cleared) {
          setGoogleOAuthGuardState(guard, stored.raw, { required: true, unavailable: true });
          return { error: new Error('OAuth verification state could not be cleared safely') };
        }
        // Guard removal is asynchronous too. Verify that the only session being
        // released is still the same verified session, or that no session exists.
        let afterClear;
        try {
          const result = await supabase.auth.getSession();
          if (result?.error) throw result.error;
          afterClear = result?.data?.session ?? null;
        } catch { afterClear = undefined; }
        const stableEmpty = afterClear === null && cleanupEpoch === authEpochRef.current;
        let stableBound = false;
        if (afterClear && cleanupEpoch === authEpochRef.current && currentIdentity &&
            getSupabaseSessionId(afterClear) === currentIdentity.sessionId &&
            afterClear.user?.id === currentIdentity.userId) {
          const afterClearIdentity = await verifyOAuthSessionWithAuthServer(afterClear);
          stableBound = Boolean(afterClearIdentity && cleanupEpoch === authEpochRef.current &&
            afterClearIdentity.sessionId === currentIdentity.sessionId &&
            afterClearIdentity.userId === currentIdentity.userId);
        }
        if (afterClear === undefined || (!stableEmpty && !stableBound) || cleanupEpoch !== authEpochRef.current) {
          const restored = await createOAuthSessionGuardDurably(AsyncStorage, guard);
          setGoogleOAuthGuardState(guard, restored.raw || stored.raw, { required: true, unavailable: !restored.ok });
          return { error: new Error('OAuth quarantine resolution became ambiguous') };
        }
        if (stableBound) currentSession = afterClear;
      }
      clearGoogleOAuthGuardState();
      setGoogleAuthVerificationPending(false);
      googleAuthVerificationRef.current = false;
      googleCandidateSessionRef.current = null;
      if (googleAuthPendingRef.current?.attemptId) {
        await clearPendingGoogleAuth(googleAuthPendingRef.current.attemptId);
      }
      sessionRef.current = currentSession;
      setSession(currentSession);
      return { error: null };
    } finally {
      releaseAuthOperation(operation);
    }
  }
  async function cancelGoogleSignIn() {
    if (!GOOGLE_AUTH_ENABLED) return { error: null, ignored: true };
    if (googleOAuthQuarantineRef.current) return cancelInterruptedGoogleOAuth();
    const operation = acquireAuthOperation('google-oauth-cancel');
    if (!operation) return { error: busyError() };
    try {
      if (googleAuthVerificationRef.current) {
        const cleaned = await cleanupSessionIfCurrent(googleCandidateSessionRef.current || googleCallbackSessionRef.current);
        if (!cleaned) return { error: new Error('Google sign-in candidate session could not be closed safely') };
        googleAuthVerificationRef.current = false;
        setGoogleAuthVerificationPending(false);
        googleCandidateSessionRef.current = null;
      }
      const attemptId = googleAuthPendingRef.current?.attemptId;
      if (!await clearPendingGoogleAuth(attemptId)) {
        return { error: new Error('Google sign-in state could not be cleared safely') };
      }
      return { error: null };
    } finally {
      releaseAuthOperation(operation);
    }
  }

  async function signOut(options) {
    const operation = acquireAuthOperation('sign-out');
    if (!operation) return { error: busyError() };
    try {
      const result = await supabase.auth.signOut(options);
      if (!result.error) {
        invalidateRecoveryAuthorization();
        if (!await clearRecoveryQuarantine()) {
          return { error: new Error('The recovery state could not be cleared safely') };
        }
      }
      return result;
    } catch (error) {
      return { error };
    } finally {
      releaseAuthOperation(operation);
    }
  }

  async function requestPasswordReset(email, redirectTo) {
    const cryptoError = secureCryptoReadinessError();
    if (cryptoError) return { data: null, error: cryptoError };
    const operation = acquireAuthOperation('password-reset-request');
    if (!operation) return { data: null, error: busyError() };
    try {
      return await supabase.auth.resetPasswordForEmail(
        email.trim().toLowerCase(),
        redirectTo ? { redirectTo } : undefined
      );
    } finally {
      releaseAuthOperation(operation);
    }
  }

  async function recoverSessionFromUrl(url) {
    const params = parseRecoveryUrl(url);
    if (!params) return recoveryError();
    if (params.has('error') || params.has('error_description') || params.has('error_code')) return recoveryError();

    const code = params.get('code');
    const accessToken = params.get('access_token');
    const refreshToken = params.get('refresh_token');
    const hasCode = Boolean(code);
    const hasAccessToken = Boolean(accessToken);
    const hasRefreshToken = Boolean(refreshToken);
    if (!hasCode && hasAccessToken && hasRefreshToken) {
      const operation = acquireAuthOperation('recovery-link');
      if (!operation) return recoveryError('Another authentication operation is in progress');
      try {
        if (!await enterRecoveryQuarantine()) return recoveryStorageError();
        setRecoveryInterrupted(true);
        return legacyRecoveryCodeRequiredError();
      } finally {
        releaseAuthOperation(operation);
      }
    }
    if (
      (hasCode && (hasAccessToken || hasRefreshToken)) ||
      (!hasCode && (!hasAccessToken || !hasRefreshToken))
    ) return recoveryError();

    const cryptoError = secureCryptoReadinessError();
    if (cryptoError) return recoveryError(cryptoError.message);

    const operation = acquireAuthOperation('recovery-link');
    if (!operation) return recoveryError('Another authentication operation is in progress');
    const hadUnresolvedQuarantine = Boolean(quarantineRef.current);
    recoveryTransitionSessionRef.current = null;
    const beforeEpoch = authEpochRef.current;
    setRecoveryVerificationPending(true);

    try {
      if (!await enterRecoveryQuarantine()) return recoveryStorageError();
      const flowId = params.get('sb_flow_id');
      const result = await supabase.auth.exchangeCodeForSession(
        code,
        flowId ? { flowId } : undefined
      );
      const verifiedSession = result.data?.session;
      const user = verifiedSession?.user;
      const current = (await supabase.auth.getSession()).data?.session;
      if (
        result.error ||
        result.data?.redirectType !== 'recovery' ||
        !user?.id ||
        !normalizeEmail(user.email) ||
        current?.access_token !== verifiedSession?.access_token ||
        current?.user?.id !== user.id
      ) {
        const cleaned = await cleanupFailedRecovery(beforeEpoch, verifiedSession);
        if (cleaned && !hadUnresolvedQuarantine) await clearRecoveryQuarantine();
        return recoveryError();
      }
      const identity = {
        userId: user.id,
        email: normalizeEmail(user.email),
        verifiedAt: Date.now(),
        authEpoch: authEpochRef.current,
        passwordUpdated: false,
      };
      setVerifiedRecovery(identity);
      return { data: { user, session: verifiedSession }, error: null };
    } catch {
      const cleaned = await cleanupFailedRecovery(beforeEpoch, recoveryTransitionSessionRef.current);
      if (cleaned && !hadUnresolvedQuarantine) await clearRecoveryQuarantine();
      return recoveryError();
    } finally {
      recoveryTransitionSessionRef.current = null;
      setRecoveryVerificationPending(false);
      releaseAuthOperation(operation);
    }
  }

  async function verifyPasswordRecoveryCode(email, token) {
    const cleanEmail = normalizeEmail(email);
    const cleanToken = typeof token === 'string' ? token.replace(/\s/g, '') : '';
    if (!cleanEmail || !/^\d+$/.test(cleanToken)) return recoveryError();

    const operation = acquireAuthOperation('recovery-verify');
    if (!operation) return recoveryError('Another authentication operation is in progress');
    const hadUnresolvedQuarantine = Boolean(quarantineRef.current);
    recoveryTransitionSessionRef.current = null;
    const beforeEpoch = authEpochRef.current;
    setRecoveryVerificationPending(true);

    try {
      if (!await enterRecoveryQuarantine()) return recoveryStorageError();
      const { data, error } = await supabase.auth.verifyOtp({
        email: cleanEmail,
        token: cleanToken,
        type: 'recovery',
      });
      if (error) {
        const cleaned = await cleanupFailedRecovery(beforeEpoch, recoveryTransitionSessionRef.current);
        if (cleaned && !hadUnresolvedQuarantine) await clearRecoveryQuarantine();
        return error.name === 'AuthRetryableFetchError' || error.status >= 500
          ? recoveryNetworkError()
          : recoveryError();
      }

      const user = data?.user;
      const verifiedSession = data?.session;
      const current = (await supabase.auth.getSession()).data?.session;
      if (
        !user?.id ||
        user.id !== verifiedSession?.user?.id ||
        normalizeEmail(user.email) !== cleanEmail ||
        current?.access_token !== verifiedSession?.access_token ||
        current?.user?.id !== user.id
      ) {
        const cleaned = await cleanupFailedRecovery(beforeEpoch, verifiedSession);
        if (cleaned && !hadUnresolvedQuarantine) await clearRecoveryQuarantine();
        return recoveryError();
      }

      const identity = {
        userId: user.id,
        email: cleanEmail,
        verifiedAt: Date.now(),
        authEpoch: authEpochRef.current,
        passwordUpdated: false,
      };
      setVerifiedRecovery(identity);
      return { data: { user: { id: user.id, email: cleanEmail } }, error: null };
    } catch {
      const cleaned = await cleanupFailedRecovery(beforeEpoch, recoveryTransitionSessionRef.current);
      if (cleaned && !hadUnresolvedQuarantine) await clearRecoveryQuarantine();
      return recoveryNetworkError();
    } finally {
      recoveryTransitionSessionRef.current = null;
      setRecoveryVerificationPending(false);
      releaseAuthOperation(operation);
    }
  }

  async function hasVerifiedRecoveryIdentity(expectedUserId, expectedEmail) {
    const identity = recoveryIdentityRef.current;
    if (
      !identity ||
      identity.authEpoch !== authEpochRef.current ||
      identity.userId !== expectedUserId ||
      (expectedEmail && normalizeEmail(identity.email) !== normalizeEmail(expectedEmail))
    ) {
      return false;
    }
    const { data } = await supabase.auth.getSession();
    return identity.authEpoch === authEpochRef.current && sameUser(data?.session, identity);
  }

  async function updatePassword(password, expectedUserId) {
    const operation = acquireAuthOperation('password-update');
    if (!operation) return { data: null, error: busyError() };
    try {
      const identity = recoveryIdentityRef.current;
      const age = identity ? Date.now() - identity.verifiedAt : -1;
      if (identity && identity.userId !== expectedUserId) {
        return { data: null, error: new Error('Password recovery verification required') };
      }
      if (identity?.passwordUpdated) {
        return { data: null, error: new Error('Password was already updated for this recovery attempt') };
      }
      if (
        !identity ||
        identity.authEpoch !== authEpochRef.current ||
        identity.userId !== expectedUserId ||
        age < 0 ||
        age > RECOVERY_STATE_TTL_MS
      ) {
        invalidateRecoveryAuthorization();
        if (quarantineRef.current) setRecoveryInterrupted(true);
        return { data: null, error: new Error('Password recovery verification required') };
      }

      const sessionEpoch = authEpochRef.current;
      const { data } = await supabase.auth.getSession();
      if (
        sessionEpoch !== authEpochRef.current ||
        !sameUser(data?.session, identity)
      ) {
        invalidateRecoveryAuthorization();
        setRecoveryInterrupted(true);
        return { data: null, error: new Error('Password recovery verification required') };
      }

      const result = await supabase.auth.updateUser({ password });
      if (!result.error && sessionEpoch === authEpochRef.current) {
        const updatedIdentity = { ...identity, passwordUpdated: true };
        recoveryIdentityRef.current = updatedIdentity;
        setRecoveryIdentity(updatedIdentity);
      } else if (sessionEpoch !== authEpochRef.current) {
        invalidateRecoveryAuthorization();
        setRecoveryInterrupted(true);
        return { data: null, error: new Error('Authentication session changed during password update') };
      }
      return result;
    } catch (error) {
      return { data: null, error };
    } finally {
      releaseAuthOperation(operation);
    }
  }

  async function cancelInterruptedRecovery() {
    const operation = acquireAuthOperation('recovery-cancel');
    if (!operation) return { error: busyError() };
    try {
      let currentSession = sessionRef.current;
      if (!currentSession) {
        try {
          currentSession = (await supabase.auth.getSession()).data?.session ?? null;
        } catch {
          return { error: new Error('The recovery session could not be checked safely') };
        }
      }
      if (currentSession) {
        const { error } = await supabase.auth.signOut({ scope: 'local' });
        if (error) return { error };
      }
      if (!await clearRecoveryQuarantine()) {
        return { error: new Error('The interrupted recovery state could not be cleared') };
      }
      return { error: null };
    } finally {
      releaseAuthOperation(operation);
    }
  }

  return (
    <AuthContext.Provider
      value={{
        session: !authBootstrapReadyRef.current || googleAuthVerificationPending || googleOAuthRecoveryRequired ? null : session,
        user: !authBootstrapReadyRef.current || googleAuthVerificationPending || googleOAuthRecoveryRequired ? null : session?.user ?? null,
        googleAuthVerificationPending,
        googleOAuthExchangeInFlight,
        googleOAuthRecoveryRequired,
        googleOAuthStorageUnavailable,
        cancelInterruptedGoogleOAuth,
        loading,
        signIn,
        signUp,
        startGoogleSignIn,
        handleGoogleAuthCallback,
        cancelGoogleSignIn,
        googleAuthEnabled: GOOGLE_AUTH_ENABLED && !googleAuthStorageUnavailable,
        googleAuthPending,
        googleAuthStorageUnavailable,
        googleAuthCallbackError,
        reportGoogleAuthCallbackFailure,
        clearGoogleAuthCallbackError,
        signOut,
        requestPasswordReset,
        recoverSessionFromUrl,
        verifyPasswordRecoveryCode,
        hasVerifiedRecoveryIdentity,
        recoveryIdentity,
        recoveryInterrupted,
        recoveryStorageUnavailable,
        recoveryVerificationPending,
        cancelInterruptedRecovery,
        updatePassword,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function isNormalAuthenticatedSession({
  session,
  loading,
  recoveryIdentity,
  recoveryInterrupted,
  recoveryStorageUnavailable,
  recoveryVerificationPending,
  googleAuthVerificationPending,
  googleOAuthRecoveryRequired,
}) {
  return Boolean(
    !loading &&
    session?.user?.id &&
    !recoveryIdentity &&
    !recoveryInterrupted &&
    !recoveryStorageUnavailable &&
    !recoveryVerificationPending &&
    !googleAuthVerificationPending &&
    !googleOAuthRecoveryRequired
  );
}

export function useAuth() {
  return useContext(AuthContext);
}
