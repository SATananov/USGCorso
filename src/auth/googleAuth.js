import { isSecureCryptoRuntimeReady } from '../lib/cryptoRuntimeAdapter';

export const GOOGLE_AUTH_PENDING_KEY = 'usgcorso.google-auth.pending.v1';
export const GOOGLE_AUTH_REDIRECT = 'usgcorso://auth/callback';
export const GOOGLE_AUTH_ENABLED = false;
export const GOOGLE_AUTH_ATTEMPT_TTL_MS = 10 * 60 * 1000;

const ATTEMPT_ID_PATTERN = /^[a-f0-9]{32}$/;
const FLOW_ID_PATTERN = /^[a-zA-Z0-9_-]{8,64}$/;
const CALLBACK_KEYS = new Set(['attempt', 'code', 'error', 'error_code', 'error_description']);

export function hasSecurePKCECrypto(
  cryptoApi = globalThis.crypto,
  TextEncoderApi = globalThis.TextEncoder
) {
  const capabilitiesAvailable = typeof cryptoApi?.getRandomValues === 'function' &&
    typeof cryptoApi?.subtle?.digest === 'function' &&
    typeof TextEncoderApi === 'function';
  return capabilitiesAvailable && (cryptoApi !== globalThis.crypto || isSecureCryptoRuntimeReady());
}

export function createGoogleAuthAttemptId(
  cryptoApi = globalThis.crypto,
  TextEncoderApi = globalThis.TextEncoder
) {
  if (!hasSecurePKCECrypto(cryptoApi, TextEncoderApi)) {
    throw new Error('Secure PKCE cryptography is unavailable');
  }
  const bytes = new Uint8Array(16);
  cryptoApi.getRandomValues(bytes);
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
}

export function isGoogleAuthAttemptId(value) {
  return typeof value === 'string' && ATTEMPT_ID_PATTERN.test(value);
}

export function isGoogleAuthFlowId(value) {
  return typeof value === 'string' && FLOW_ID_PATTERN.test(value);
}

export function isGoogleAuthCallbackUrl(value) {
  try {
    const url = new URL(value);
    return url.protocol === 'usgcorso:' &&
      url.hostname === 'auth' &&
      url.pathname === '/callback' &&
      !url.username &&
      !url.password &&
      !url.port;
  } catch {
    return false;
  }
}

export function parseGoogleAuthCallback(value) {
  if (!isGoogleAuthCallbackUrl(value)) return null;
  try {
    const url = new URL(value);
    const params = new Map();
    for (const source of [url.searchParams, new URLSearchParams(url.hash.replace(/^#/, ''))]) {
      for (const key of source.keys()) {
        if (!CALLBACK_KEYS.has(key) || source.getAll(key).length !== 1 || params.has(key)) return null;
        params.set(key, source.get(key));
      }
    }
    const attemptId = url.searchParams.get('attempt');
    if (!isGoogleAuthAttemptId(attemptId)) return null;
    const code = url.searchParams.get('code');
    const error = params.get('error') || params.get('error_code');
    if ((params.has('error_description') || params.has('error_code')) && !error) return null;
    if (Boolean(code) === Boolean(error)) return null;
    return { attemptId, code: code || null, failed: Boolean(error) };
  } catch {
    return null;
  }
}
