// A fake plugin api and a fake filex behind its proxy, for the tests.

import { readFileSync } from 'node:fs';

const manifest = JSON.parse(readFileSync(new URL('../manifest.json', import.meta.url), 'utf8'));

export function translate(locale = 'en') {
  const table = manifest.locales[locale] || manifest.locales.en;
  return (key, vars = {}) => {
    const text = table[key];
    if (typeof text !== 'string') return key;
    return text.replace(/\{(\w+)\}/g, (m, name) => (name in vars ? String(vars[name]) : m));
  };
}

/** An in-memory filex: storages, folders, files, staged uploads, links. */
// `basePath`: a filex served under a path (FILEX_BASE_PATH), strictly: a
// request outside it reaches the site at that origin instead, here a webmail
// answering its own 404 page. Left out, the fake answers with and without
// /filex, as it always did.
export function fakeFilex({ storage = 'Files', chunkSize = 8 * 1024 * 1024, user = { email: 'me@example.com', display_name: 'Me', username: 'me' }, allow = true, basePath } = {}) {
  const nodes = new Map([[`${storage}://`, { type: 'dir' }]]);
  const uploads = new Map();
  const shares = [];
  const log = [];
  let next = 1;
  const fail = {};

  const listing = (dir) => {
    const prefix = dir.endsWith('://') ? dir : `${dir}/`;
    const files = [];
    for (const [path, node] of nodes) {
      if (path === dir || !path.startsWith(prefix)) continue;
      const rest = path.slice(prefix.length);
      if (!rest || rest.includes('/')) continue;
      files.push({ path, basename: rest, type: node.type, size: node.data ? node.data.length : 0 });
    }
    return { adapter: storage, storages: [storage], dirname: dir, read_only: false, files };
  };

  const json = (status, body) => ({ status, ok: status >= 200 && status < 300, headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });

  async function bytesOf(body) {
    if (body == null) return new Uint8Array(0);
    if (typeof Blob !== 'undefined' && body instanceof Blob) return new Uint8Array(await body.arrayBuffer());
    if (body instanceof ArrayBuffer) return new Uint8Array(body);
    if (ArrayBuffer.isView(body)) return new Uint8Array(body.buffer, body.byteOffset, body.byteLength);
    return new TextEncoder().encode(String(body));
  }

  async function handle(url, init = {}) {
    const u = new URL(url);
    const method = (init.method || 'GET').toUpperCase();
    if (typeof basePath === 'string' && !u.pathname.startsWith(`${basePath}/`)) {
      log.push({ method, path: u.pathname + u.search, headers: init.headers || {}, outside: true });
      return { status: 404, ok: false, headers: { 'content-type': 'text/html' }, body: '<!DOCTYPE html><html><body>404: This page could not be found.</body></html>' };
    }
    const pathname = typeof basePath === 'string' ? u.pathname.slice(basePath.length) : u.pathname.replace(/^\/filex(?=\/)/, '');
    log.push({ method, path: pathname + u.search, headers: init.headers || {} });
    if (fail[pathname]) return json(fail[pathname], { error: 'forced' });
    if (pathname === '/api/auth/me') return json(200, { user });
    // "Allow" (filex 0.63): a filex before it has no such route, and one whose
    // administrator lists no trusted return address keeps the door closed.
    if (pathname === '/api/auth/connect/exchange' && method === 'POST') {
      if (!allow) return json(404, { error: 'no route' });
      if (allow === 'disabled') {
        return json(403, { error: 'connect_not_enabled', message: 'This filex connects no app with Allow yet.', reason: 'no_list' });
      }
      const req = JSON.parse(init.body || '{}');
      if (req.code !== 'good-code' || !req.verifier || !req.redirect_uri) return json(400, { error: 'unknown or expired authorization' });
      return json(200, { token: 'fx-token', email: user.email });
    }
    if (pathname === '/api/files/manager') {
      const action = u.searchParams.get('action');
      if (action === 'index') {
        const p = u.searchParams.get('path') || `${storage}://`;
        if (!nodes.has(p)) return json(404, { error: 'not found' });
        return json(200, listing(p));
      }
      if (action === 'newfolder') {
        const { path, name } = JSON.parse(init.body);
        const full = path.endsWith('://') ? `${path}${name}` : `${path}/${name}`;
        if (nodes.has(full)) return json(409, { error: 'exists' });
        nodes.set(full, { type: 'dir' });
        return json(200, listing(path));
      }
      if (action === 'download') {
        const node = nodes.get(u.searchParams.get('path'));
        if (!node || node.type !== 'file') return json(404, { error: 'not found' });
        return { status: 200, ok: true, headers: {}, body: node.data };
      }
    }
    if (pathname === '/api/files/upload/begin') {
      const req = JSON.parse(init.body);
      const id = `up${next++}`;
      uploads.set(id, { ...req, parts: [] });
      return json(200, { id, chunk_size: chunkSize, offset: 0, total_size: req.size });
    }
    const m = /^\/api\/files\/upload\/([^/]+)(\/commit)?$/.exec(pathname);
    if (m) {
      const up = uploads.get(decodeURIComponent(m[1]));
      if (!up) return json(404, { error: 'upload not found' });
      if (method === 'PUT') {
        up.parts.push({ range: init.headers['Content-Range'], bytes: await bytesOf(init.body) });
        return json(200, { offset: up.parts.reduce((s, p) => s + p.bytes.length, 0) });
      }
      if (method === 'DELETE') {
        uploads.delete(decodeURIComponent(m[1]));
        return json(200, { ok: true });
      }
      if (m[2]) {
        const total = up.parts.reduce((s, p) => s + p.bytes.length, 0);
        const data = new Uint8Array(total);
        let at = 0;
        for (const p of up.parts) {
          data.set(p.bytes, at);
          at += p.bytes.length;
        }
        const full = up.path.endsWith('://') ? `${up.path}${up.name}` : `${up.path}/${up.name}`;
        nodes.set(full, { type: 'file', data });
        uploads.delete(decodeURIComponent(m[1]));
        return json(202, { path: full.split('://')[1], node_id: next++, transfer_state: 'staged' });
      }
    }
    if (pathname === '/api/files/share' && method === 'POST') {
      const req = JSON.parse(init.body);
      const token = `tok${shares.length + 1}`;
      const share = { url: `${u.origin}/s/${token}`, expires_at: '2026-11-26T00:00:00Z', expiry_clamped: false, pin: req.password ? '12345678' : undefined };
      shares.push({ req, share });
      return json(200, { share });
    }
    return json(404, { error: 'no route' });
  }

  return { nodes, uploads, shares, log, handle, fail };
}

/** A fake of the parts of the plugin api this plugin uses. */
// `store`: the plugin's storage. Two fakes given the same Map are two
// browsers of one account whose keys sync.
export function fakeApi({ filex = fakeFilex(), connected = true, origin = 'https://files.example.com', settings = {}, config = {}, locale = 'en', email = {}, store = new Map() } = {}) {
  const calls = [];
  const record = (name, args) => calls.push({ name, args });
  const api = {
    calls: (name) => calls.filter((c) => c.name === name),
    plugin: { id: 'filex', version: '0.1.0', settings: { offerLargeUpload: true, largeFileMb: 10, uploadFolder: 'Mail attachments', linkDays: 7, linkPin: false, ...settings } },
    i18n: { locale, getLocale: () => locale, t: translate(locale), onLocaleChange: () => () => {} },
    log: { debug() {}, info() {}, warn() {}, error() {} },
    config: { get: async () => config },
    storage: {
      get: async (k) => (store.has(k) ? store.get(k) : null),
      set: async (k, v, options) => { record('storage.set', [k, v, options]); store.set(k, v); },
      remove: async (k) => { store.delete(k); },
      keys: async () => [...store.keys()],
    },
    toast: { success: (m) => record('toast.success', [m]), info: (m) => record('toast.info', [m]), warning: (m) => record('toast.warning', [m]), error: (m) => record('toast.error', [m]) },
    oauth: {
      createState: async () => { record('oauth.createState', []); return 'st-1'; },
      getRedirectUri: async () => `https://mail.example.com/${locale}/plugins/oauth/callback`,
    },
    proxy: {
      accounts: async () => (connected ? [{ credentialId: 'filex', scope: 'user', origin, username: '', connected: true }] : []),
      connect: async (...args) => { record('proxy.connect', args); return { connected, origin }; },
      disconnect: async (...args) => { record('proxy.disconnect', args); },
      fetch: async (cred, url, init) => {
        record('proxy.fetch', [cred, url, init]);
        if (!url.startsWith(origin)) return { status: 403, ok: false, headers: {}, body: '', proxyError: 'wrong_origin' };
        const res = await filex.handle(url, init);
        if (!init || !init.capture) return res;
        // The webmail's credential proxy: keeps the secret, hands back the rest.
        let body = null;
        try {
          body = JSON.parse(res.body);
        } catch {
          body = null;
        }
        if (!res.ok || !body || typeof body !== 'object') return { ...res, body: JSON.stringify({ captured: false }) };
        const secret = body[init.capture.secret];
        if (typeof secret !== 'string' || !secret) return { ...res, body: JSON.stringify({ ...body, captured: false }) };
        api.captured = { secret, username: init.capture.username ? body[init.capture.username] : undefined };
        const rest = { ...body };
        delete rest[init.capture.secret];
        if (init.capture.username) delete rest[init.capture.username];
        return { ...res, body: JSON.stringify({ ...rest, captured: true }) };
      },
    },
    ui: {
      setActions: async (...args) => record('ui.setActions', args),
      openDialog: async (opts) => {
        record('ui.openDialog', [opts]);
        const answer = Array.isArray(api.dialogAnswers) ? api.dialogAnswers.shift() : api.dialogAnswer;
        return answer ?? null;
      },
      openExternalUrl: async (url) => record('ui.openExternalUrl', [url]),
    },
    email: {
      get: async (id) => (email.messages && email.messages[id]) || null,
      getAttachment: async (emailId, blobId) => email.attachments[`${emailId}/${blobId}`],
      getRaw: async (emailId) => email.raw[emailId],
    },
    upfiles: { get: async (id) => (email.upfiles && email.upfiles[id]) || null },
    jmap: {
      uploadBlob: async (bytes, name, type) => { record('jmap.uploadBlob', [bytes, name, type]); return { blobId: `blob-${name}`, size: bytes.byteLength ?? bytes.length, type }; },
    },
    composer: {
      attach: async (...args) => { record('composer.attach', args); return api.attachAnswer ?? true; },
      replaceSelection: async (...args) => { record('composer.replaceSelection', args); return true; },
    },
    attachAnswer: true,
    dialogAnswer: null,
  };
  return api;
}
