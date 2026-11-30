import { decode as decodeBase64 } from 'base64-arraybuffer';

export const GOOGLE_AUTH_SESSION_GUARD_KEY = 'usgcorso.google-auth.session-guard.v1';
export const GOOGLE_AUTH_SESSION_GUARD_VERSION = 2;
const ATTEMPT_ID_PATTERN = /^[a-f0-9]{32}$/;
const SESSION_ID_PATTERN = /^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i;

function isIdentity(value) {
  return Boolean(
    value && typeof value === 'object' && !Array.isArray(value) &&
    typeof value.userId === 'string' && value.userId.length > 0 && value.userId.length <= 256 &&
    SESSION_ID_PATTERN.test(value.sessionId || '')
  );
}

/** Extracts a session identifier only. The payload is untrusted until getUser(jwt) validates the token. */
export function getSupabaseSessionId(session) {
  const token = session?.access_token;
  if (typeof token !== 'string') return null;
  const parts = token.split('.');
  if (parts.length !== 3 || !/^[A-Za-z0-9_-]+$/.test(parts[1])) return null;
  try {
    const base64 = parts[1].replace(/-/g, '+').replace(/_/g, '/');
    const padded = base64.padEnd(Math.ceil(base64.length / 4) * 4, '=');
    const bytes = new Uint8Array(decodeBase64(padded));
    const escaped = Array.from(bytes, (byte) => `%${byte.toString(16).padStart(2, '0')}`).join('');
    const payload = JSON.parse(decodeURIComponent(escaped));
    return SESSION_ID_PATTERN.test(payload?.session_id || '') ? payload.session_id : null;
  } catch {
    return null;
  }
}

export function createOAuthSessionGuard(attemptId, createdAt = Date.now()) {
  if (!ATTEMPT_ID_PATTERN.test(attemptId || '') || !Number.isFinite(createdAt) || createdAt < 0) {
    throw new TypeError('Invalid OAuth guard identity');
  }
  return {
    version: GOOGLE_AUTH_SESSION_GUARD_VERSION,
    attemptId,
    createdAt,
    phase: 'exchanging',
    sessionIdentity: null,
    verifiedAt: null,
  };
}

export function guardWithSessionIdentity(guard, session, phase = 'exchanging', verifiedAt = null) {
  const userId = session?.user?.id;
  const sessionId = getSupabaseSessionId(session);
  if (!guard || !userId || !sessionId || !['exchanging', 'verified'].includes(phase)) return null;
  if (phase === 'verified' && (!Number.isFinite(verifiedAt) || verifiedAt < guard.createdAt)) return null;
  return {
    ...guard,
    phase,
    sessionIdentity: { userId: String(userId), sessionId },
    verifiedAt: phase === 'verified' ? verifiedAt : null,
  };
}

export function parseOAuthSessionGuard(raw) {
  if (typeof raw !== 'string' || !raw) return null;
  try {
    const value = JSON.parse(raw);
    if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
    const keys = Object.keys(value).sort().join(',');
    if (value.version === 1 && keys === 'attemptId,createdAt,phase,sessionIdentity,verifiedAt,version' &&
        ATTEMPT_ID_PATTERN.test(value.attemptId || '') && Number.isFinite(value.createdAt) && value.createdAt >= 0) {
      // Legacy markers were bound only to account identity; they cannot authorize a session restore.
      return { ...createOAuthSessionGuard(value.attemptId, value.createdAt), legacy: true };
    }
    if (keys !== 'attemptId,createdAt,phase,sessionIdentity,verifiedAt,version' ||
        value.version !== GOOGLE_AUTH_SESSION_GUARD_VERSION ||
        !ATTEMPT_ID_PATTERN.test(value.attemptId || '') ||
        !Number.isFinite(value.createdAt) || value.createdAt < 0) return null;
    if (value.phase === 'exchanging') {
      if (value.verifiedAt !== null ||
          (value.sessionIdentity !== null && !isIdentity(value.sessionIdentity))) return null;
    } else if (value.phase === 'verified') {
      if (!isIdentity(value.sessionIdentity) ||
          !Number.isFinite(value.verifiedAt) || value.verifiedAt < value.createdAt) return null;
    } else return null;
    return value;
  } catch {
    return null;
  }
}

export function oauthGuardMatchesSession(guard, session) {
  const identity = guard?.sessionIdentity;
  return Boolean(identity && session?.user?.id === identity.userId &&
    getSupabaseSessionId(session) === identity.sessionId);
}

export async function readOAuthSessionGuard(storage) {
  try {
    const raw = await storage.getItem(GOOGLE_AUTH_SESSION_GUARD_KEY);
    if (raw === null) return { status: 'missing', raw: null, guard: null };
    const guard = parseOAuthSessionGuard(raw);
    return { status: guard ? 'valid' : 'malformed', raw, guard };
  } catch {
    return { status: 'error', raw: null, guard: null };
  }
}

export async function createOAuthSessionGuardDurably(storage, guard) {
  const raw = JSON.stringify(guard);
  try {
    const existing = await storage.getItem(GOOGLE_AUTH_SESSION_GUARD_KEY);
    if (existing !== null) return { ok: false, raw: existing };
    await storage.setItem(GOOGLE_AUTH_SESSION_GUARD_KEY, raw);
    const confirmed = await storage.getItem(GOOGLE_AUTH_SESSION_GUARD_KEY);
    return { ok: confirmed === raw, raw: confirmed };
  } catch {
    let current = null;
    try { current = await storage.getItem(GOOGLE_AUTH_SESSION_GUARD_KEY); } catch {}
    return { ok: false, raw: current };
  }
}

export async function updateOAuthSessionGuardDurably(storage, expectedAttemptId, expectedRaw, guard) {
  const raw = JSON.stringify(guard);
  try {
    const current = await storage.getItem(GOOGLE_AUTH_SESSION_GUARD_KEY);
    const parsed = parseOAuthSessionGuard(current);
    if (current !== expectedRaw || parsed?.attemptId !== expectedAttemptId) {
      return { ok: false, raw: current };
    }
    await storage.setItem(GOOGLE_AUTH_SESSION_GUARD_KEY, raw);
    const confirmed = await storage.getItem(GOOGLE_AUTH_SESSION_GUARD_KEY);
    return { ok: confirmed === raw, raw: confirmed };
  } catch {
    let current = null;
    try { current = await storage.getItem(GOOGLE_AUTH_SESSION_GUARD_KEY); } catch {}
    return { ok: false, raw: current };
  }
}

export async function clearOAuthSessionGuardDurably(storage, expectedAttemptId, expectedRaw) {
  try {
    const current = await storage.getItem(GOOGLE_AUTH_SESSION_GUARD_KEY);
    if (current !== expectedRaw) return false;
    if (expectedAttemptId) {
      const parsed = parseOAuthSessionGuard(current);
      if (parsed?.attemptId !== expectedAttemptId) return false;
    }
    await storage.removeItem(GOOGLE_AUTH_SESSION_GUARD_KEY);
    return (await storage.getItem(GOOGLE_AUTH_SESSION_GUARD_KEY)) === null;
  } catch {
    return false;
  }
}
