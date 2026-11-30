import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  GOOGLE_AUTH_SESSION_GUARD_KEY,
  clearOAuthSessionGuardDurably,
  createOAuthSessionGuard,
  createOAuthSessionGuardDurably,
  guardWithSessionIdentity,
  oauthGuardMatchesSession,
  parseOAuthSessionGuard,
  readOAuthSessionGuard,
  updateOAuthSessionGuardDurably,
} from '../../src/auth/oauthSessionGuard';

const attemptId = '0123456789abcdef0123456789abcdef';
const sessionId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
function makeJwt(id = sessionId) {
  const payload = Buffer.from(JSON.stringify({ sub: 'user-1', session_id: id })).toString('base64url');
  return `header.${payload}.signature`;
}
const session = { access_token: makeJwt(), user: { id: 'user-1', email: 'Person@Example.test' } };

describe('persistent OAuth session guard storage', () => {
  beforeEach(async () => AsyncStorage.clear());

  test('stores a stable session id without tokens and matches the same session after token rotation', async () => {
    const initial = createOAuthSessionGuard(attemptId, 100);
    const created = await createOAuthSessionGuardDurably(AsyncStorage, initial);
    expect(created.ok).toBe(true);
    const verified = guardWithSessionIdentity(initial, session, 'verified', 200);
    expect(verified).toMatchObject({ phase: 'verified', sessionIdentity: { userId: 'user-1', sessionId } });
    expect(JSON.stringify(verified)).not.toMatch(/access_token|refresh_token|password|authorization.?code|verifier/i);
    const updated = await updateOAuthSessionGuardDurably(AsyncStorage, attemptId, created.raw, verified);
    expect(updated.ok).toBe(true);
    expect(parseOAuthSessionGuard(updated.raw)).toEqual(verified);
    expect(oauthGuardMatchesSession(verified, session)).toBe(true);
    expect(oauthGuardMatchesSession(verified, { ...session, access_token: makeJwt(sessionId) })).toBe(true);
    expect(oauthGuardMatchesSession(verified, { ...session, access_token: makeJwt('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb') })).toBe(false);
    expect(oauthGuardMatchesSession(verified, { ...session, user: { ...session.user, id: 'other' } })).toBe(false);
  });

  test('legacy account-only verified markers are downgraded to unresolved', () => {
    const legacy = JSON.stringify({
      version: 1,
      attemptId,
      createdAt: 100,
      phase: 'verified',
      sessionIdentity: { userId: 'user-1', email: 'person@example.test' },
      verifiedAt: 200,
    });
    expect(parseOAuthSessionGuard(legacy)).toMatchObject({ version: 2, phase: 'exchanging', sessionIdentity: null, legacy: true });
  });

  test('missing or malformed session_id never creates an identity binding', () => {
    const guard = createOAuthSessionGuard(attemptId, 100);
    expect(guardWithSessionIdentity(guard, { ...session, access_token: 'not-a-jwt' }, 'verified', 200)).toBeNull();
    expect(guardWithSessionIdentity(guard, { ...session, access_token: makeJwt('not-a-session-id') }, 'verified', 200)).toBeNull();
  });

  test('malformed state is distinct from missing state and is not released by age', async () => {
    await AsyncStorage.setItem(GOOGLE_AUTH_SESSION_GUARD_KEY, '{broken');
    expect(await readOAuthSessionGuard(AsyncStorage)).toMatchObject({ status: 'malformed', guard: null });
    const stale = createOAuthSessionGuard(attemptId, 1);
    await AsyncStorage.setItem(GOOGLE_AUTH_SESSION_GUARD_KEY, JSON.stringify(stale));
    expect((await readOAuthSessionGuard(AsyncStorage)).guard).toEqual(stale);
  });

  test('a stale operation cannot clear or update a newer attempt record', async () => {
    const first = createOAuthSessionGuard(attemptId, 100);
    const created = await createOAuthSessionGuardDurably(AsyncStorage, first);
    const newerId = 'fedcba9876543210fedcba9876543210';
    const newer = createOAuthSessionGuard(newerId, 200);
    await AsyncStorage.setItem(GOOGLE_AUTH_SESSION_GUARD_KEY, JSON.stringify(newer));
    expect(await clearOAuthSessionGuardDurably(AsyncStorage, attemptId, created.raw)).toBe(false);
    expect((await updateOAuthSessionGuardDurably(AsyncStorage, attemptId, created.raw, first)).ok).toBe(false);
    expect(await AsyncStorage.getItem(GOOGLE_AUTH_SESSION_GUARD_KEY)).toBe(JSON.stringify(newer));
  });

  test('durable creation failure is reported and does not claim a stored guard', async () => {
    const failingStorage = {
      getItem: jest.fn(async () => null),
      setItem: jest.fn(async () => { throw new Error('storage failure'); }),
      removeItem: jest.fn(),
    };
    const result = await createOAuthSessionGuardDurably(failingStorage, createOAuthSessionGuard(attemptId));
    expect(result.ok).toBe(false);
    expect(failingStorage.setItem).toHaveBeenCalledTimes(1);
  });
});
