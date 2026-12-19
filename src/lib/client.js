// filex's REST API, reached through the webmail's secret proxy.
//
// The plugin never holds the API key: it names the "filex" credential and the
// webmail server adds `Authorization: Bearer <key>` on its way to the one
// origin the user connected. Everything here uses filex's public endpoints
// (docs/API.md, docs/UPLOADS.md, docs/SHARING.md); nothing is specific to
// this plugin.

import { FilexError, errorFromResponse, asFilexError } from './errors.js';
import { childOf, normaliseServer, originOf } from './paths.js';

export const CREDENTIAL = 'filex';
/** Where the address the person connected is kept (synced, see rememberServer). */
export const SERVER_KEY = 'server';

/** The admin's fixed server, or '' when users choose. */
export async function adminServer(api) {
  try {
    const config = (await api.config.get()) || {};
    return normaliseServer(config.serverUrl || '') || '';
  } catch {
    return '';
  }
}

/** The connected account: { connected, origin, username } or null. */
export async function connectedAccount(api) {
  const list = await api.proxy.accounts().catch(() => []);
  const row = (list || []).find((a) => a && a.credentialId === CREDENTIAL && a.scope === 'user');
  return row && row.connected ? row : null;
}

/**
 * The filex base URL to call, path included: a filex under
 * https://example.com/filex answers there, not at the origin. The credential
 * keeps only the origin (the one place the proxy sends the key to), so the
 * path comes from, in this order:
 *
 *   1. the administrator's server, when it is on the connected origin: the
 *      same in every browser of the account, and it follows a filex the
 *      administrator moved to another path on that origin;
 *   2. the address the person connected, kept with `{ sync: true }`: in the
 *      browser they connected in, and in the account's other browsers when
 *      settings sync is on (Bulwark 1.22 and later);
 *   3. the origin alone.
 */
export async function serverBase(api) {
  const account = await connectedAccount(api);
  if (!account) throw new FilexError('not_connected', 'filex is not connected');
  const admin = await adminServer(api);
  if (admin && originOf(admin) === account.origin) return admin;
  const stored = normaliseServer((await api.storage.get(SERVER_KEY).catch(() => '')) || '');
  if (stored && originOf(stored) === account.origin) return stored;
  return account.origin;
}

/**
 * Keeps the address the person connected. `sync` takes it to the account's
 * other browsers (Bulwark 1.22 and later, with settings sync on); an older
 * Bulwark ignores the option and keeps it in this browser.
 */
export async function rememberServer(api, base) {
  await api.storage.set(SERVER_KEY, base, { sync: true });
}

export async function forgetServer(api) {
  await api.storage.remove(SERVER_KEY).catch(() => {});
}

function parseBody(res) {
  if (typeof res.body !== 'string') return res.body;
  const text = res.body.trim();
  if (!text) return null;
  if (text.startsWith('{') || text.startsWith('[')) {
    try {
      return JSON.parse(text);
    } catch {
      return text;
    }
  }
  return text;
}

/**
 * One request to filex. `json` sends a JSON body; `body` sends bytes as they
 * are. Answers the parsed JSON (or the bytes for `responseType: 'arraybuffer'`),
 * and throws a FilexError for anything but 2xx.
 */
export async function filexRequest(api, base, path, { method = 'GET', json, body, headers = {}, responseType = 'text', onProgress, signal } = {}) {
  const init = { method, headers: { Accept: 'application/json', ...headers }, responseType };
  if (json !== undefined) {
    init.headers['Content-Type'] = 'application/json';
    init.body = JSON.stringify(json);
  } else if (body !== undefined) {
    init.body = body;
  }
  if (onProgress) init.onProgress = onProgress;
  if (signal) init.signal = signal;
  let res;
  try {
    res = await api.proxy.fetch(CREDENTIAL, `${base}${path}`, init);
  } catch (err) {
    throw asFilexError(err);
  }
  if (!res || !res.ok || res.proxyError) throw errorFromResponse(res);
  if (responseType === 'arraybuffer') return { bytes: res.body, headers: res.headers || {} };
  return parseBody(res);
}

function managerPath(action, params = {}) {
  const q = new URLSearchParams({ q: action, action });
  for (const [k, v] of Object.entries(params)) {
    if (v !== undefined && v !== null) q.set(k, String(v));
  }
  return `/api/files/manager?${q.toString()}`;
}

/**
 * Who the key belongs to: { email, name, username }. A 404 here is not a
 * missing file: every filex answers /api/auth/me, so nothing at this address
 * is filex (a filex under a path, called at its origin, reaches the site
 * there instead): `not_filex`.
 */
export async function whoAmI(api, base) {
  let me;
  try {
    me = await filexRequest(api, base, '/api/auth/me');
  } catch (err) {
    if (err instanceof FilexError && err.code === 'not_found') {
      throw new FilexError('not_filex', `no filex at ${base}`, err.status, err.detail);
    }
    throw err;
  }
  const user = (me && me.user) || {};
  return { email: user.email || '', name: user.display_name || '', username: user.username || '' };
}

/** A folder's listing: { storage, storages, folder, files, readOnly }. */
export async function listFolder(api, base, address = '') {
  const r = await filexRequest(api, base, managerPath('index', { path: address }));
  return {
    storage: r.adapter || '',
    storages: Array.isArray(r.storages) ? r.storages : [],
    folder: r.dirname || address,
    readOnly: !!r.read_only,
    files: Array.isArray(r.files) ? r.files : [],
  };
}

/** The storages the key can open, first one first. */
export async function storages(api, base) {
  const r = await listFolder(api, base, '');
  return r.storages.length ? r.storages : (r.storage ? [r.storage] : []);
}

/** Creates `name` in `parent`; an existing folder of that name is fine. */
export async function ensureFolder(api, base, parent, name) {
  const listing = await listFolder(api, base, parent);
  const existing = listing.files.find((f) => (f.type === 'dir' || f.kind === 'folder') && String(f.basename).toLowerCase() === name.toLowerCase());
  if (existing) return existing.path;
  try {
    const r = await filexRequest(api, base, managerPath('newfolder'), { method: 'POST', json: { path: parent, name } });
    const made = (r && Array.isArray(r.files) ? r.files : []).find((f) => f.basename === name);
    if (made && made.path) return made.path;
  } catch (err) {
    if (!(err instanceof FilexError) || err.status !== 409) throw err;
  }
  return childOf(parent, name);
}

/** A file's bytes (at most 25 MB through the proxy in one piece). */
export async function downloadFile(api, base, address) {
  const r = await filexRequest(api, base, managerPath('download', { path: address }), { responseType: 'arraybuffer' });
  return r.bytes;
}

/**
 * A download link for a file: { url, expiresAt, pin, clamped }. `days` is the
 * life asked for; the server keeps it within its own maximum and says so.
 */
export async function createLink(api, base, address, { days, pin } = {}) {
  const payload = { path: address };
  if (days) payload.expires_in = Math.round(Number(days) * 86400);
  if (pin) payload.password = true;
  const r = await filexRequest(api, base, '/api/files/share', { method: 'POST', json: payload });
  const share = (r && r.share) || r || {};
  if (!share.url) throw new FilexError('server', 'filex answered without a link');
  return {
    url: share.url,
    expiresAt: share.expires_at || r.expires_at || '',
    pin: share.pin || r.pin || '',
    clamped: !!(share.expiry_clamped || r.expiry_clamped),
  };
}
