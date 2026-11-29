// Connecting filex with "Allow": the person signs in to their filex in a new
// tab, allows Bulwark there, and filex hands back a one-time code that the
// webmail server exchanges for the person's own filex key. The plugin never
// sees the key: the exchange goes through the webmail's credential proxy,
// which keeps the answer's `token` as the credential (capture).
//
// filex's side (docs/INTEGRATION.md, "Connecting an app with Allow"):
//
//   <server>/admin/login?connect_state&connect_challenge&redirect_uri&name&scope
//   -> the person signs in and answers Allow
//   -> <redirect_uri>?code&state         (Cancel: ?error=access_denied&state)
//   POST <server>/api/auth/connect/exchange {state, code, verifier, redirect_uri}
//   -> {token, email}
//
// A filex without this (before 0.63) does not know the exchange: the plugin
// asks for an API key instead, as it always did.

import { CREDENTIAL, rememberServer } from './client.js';
import { originOf } from './paths.js';

/** The name filex shows in its question and on the key. */
export const APP_NAME = 'Bulwark Mail';
/** What the key may do: the plugin reads and writes, it never deletes. */
export const SCOPE = 'read,write';
const PENDING_PREFIX = 'connect:';
/** The outcome the settings frame waits for (written by the background). */
export const RESULT_KEY = 'connect:result';
/** How long a sign-in may take before its record is dropped (the webmail keeps its state 15 min). */
const PENDING_TTL_MS = 15 * 60 * 1000;

const EXCHANGE_PATH = '/api/auth/connect/exchange';

function base64url(bytes) {
  let bin = '';
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

/** A PKCE pair (RFC 7636, S256): the verifier stays here, the challenge goes to filex. */
export async function pkcePair(cryptoImpl = globalThis.crypto) {
  const raw = new Uint8Array(32);
  cryptoImpl.getRandomValues(raw);
  const verifier = base64url(raw);
  const digest = await cryptoImpl.subtle.digest('SHA-256', new TextEncoder().encode(verifier));
  return { verifier, challenge: base64url(new Uint8Array(digest)) };
}

/** The filex sign-in page that asks the person to allow Bulwark. */
export function connectUrl(base, { state, challenge, redirectUri, name = APP_NAME, scope = SCOPE }) {
  const q = new URLSearchParams({
    connect_state: state,
    connect_challenge: challenge,
    redirect_uri: redirectUri,
    name,
    scope,
  });
  return `${base}/admin/login?${q.toString()}`;
}

/**
 * How this filex connects, from what its exchange answers an empty request:
 *
 *   'allow'    - "Allow" on its sign-in page: a 400 of its own;
 *   'disabled' - it has "Allow", but its administrator has not turned it on:
 *                filex 0.63 connects no app until its trusted return addresses
 *                list one (403 connect_not_enabled). Sending the person to
 *                filex would only show them a refusal;
 *   'key'      - a filex without it (404 or 405), or no answer: the plugin
 *                asks for an API key instead.
 */
export async function allowSupport(api, base) {
  let res;
  try {
    res = await api.proxy.fetch(CREDENTIAL, `${base}${EXCHANGE_PATH}`, {
      method: 'POST',
      headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
      body: '{}',
    });
  } catch {
    return 'key';
  }
  if (!res || res.proxyError) return 'key';
  const text = typeof res.body === 'string' ? res.body : JSON.stringify(res.body || {});
  if (res.status === 403 && /"connect_not_enabled"/.test(text)) return 'disabled';
  if (res.status !== 400) return 'key';
  return /authorization|json/i.test(text) ? 'allow' : 'key';
}

/** The webmail's own origin: what a filex administrator adds to its trusted return addresses. */
export async function webmailOrigin(api) {
  try {
    return new URL(await api.oauth.getRedirectUri()).origin;
  } catch {
    return '';
  }
}

/** Keeps what the exchange needs, under the state the webmail made. */
export async function savePending(api, state, pending) {
  await api.storage.set(PENDING_PREFIX + state, { ...pending, created: Date.now() });
}

async function takePending(api, state) {
  const key = PENDING_PREFIX + state;
  const pending = await api.storage.get(key).catch(() => null);
  await api.storage.remove(key).catch(() => {});
  if (!pending || typeof pending !== 'object') return null;
  if (typeof pending.created !== 'number' || Date.now() - pending.created > PENDING_TTL_MS) return null;
  return pending;
}

/**
 * Starts the sign-in: a PKCE pair and the webmail's state and callback
 * address, kept for the exchange, and filex's page opened in a new tab.
 * Answers the page's address (the settings section offers it again when the
 * browser did not open the tab).
 */
export async function startAllow(api, base) {
  const [state, redirectUri, pair] = await Promise.all([api.oauth.createState(), api.oauth.getRedirectUri(), pkcePair()]);
  await savePending(api, state, { base, verifier: pair.verifier, redirectUri });
  await api.storage.remove(RESULT_KEY).catch(() => {});
  const url = connectUrl(base, { state, challenge: pair.challenge, redirectUri });
  await api.ui.openExternalUrl(url);
  return url;
}

/**
 * The webmail's OAuth callback (onOAuthCallback, in the background): the code
 * is exchanged through the credential proxy, which keeps the key. Writes the
 * outcome for the settings section and says it in a toast.
 */
export async function finishAllow(api, payload) {
  const t = api.i18n.t;
  const state = payload && typeof payload.state === 'string' ? payload.state : '';
  if (!state) return { ok: false, error: 'invalid_request' };
  const pending = await takePending(api, state);
  if (!pending) return { ok: false, error: 'unknown_state' };
  const done = async (result) => {
    await api.storage.set(RESULT_KEY, { ...result, state, at: Date.now() }).catch(() => {});
    return result;
  };
  if (payload.error || typeof payload.code !== 'string' || !payload.code) {
    const error = payload.error === 'access_denied' ? 'access_denied' : 'failed';
    api.toast.info(t(error === 'access_denied' ? 'connect.denied' : 'connect.allowFailed'));
    return done({ ok: false, error });
  }
  let res;
  try {
    res = await api.proxy.fetch(CREDENTIAL, `${pending.base}${EXCHANGE_PATH}`, {
      method: 'POST',
      headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
      body: JSON.stringify({ state, code: payload.code, verifier: pending.verifier, redirect_uri: pending.redirectUri }),
      capture: { secret: 'token', username: 'email' },
    });
  } catch {
    res = null;
  }
  let captured = false;
  if (res && res.ok && !res.proxyError) {
    try {
      const body = typeof res.body === 'string' ? JSON.parse(res.body) : res.body;
      captured = !!(body && body.captured === true);
    } catch {
      captured = false;
    }
  }
  if (!captured) {
    api.toast.error(t('connect.allowFailed'));
    return done({ ok: false, error: 'exchange', status: res ? res.status : 0 });
  }
  await rememberServer(api, pending.base);
  api.toast.success(t('connect.done', { host: new URL(originOf(pending.base)).host }));
  return done({ ok: true });
}
