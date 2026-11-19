// filex addresses.
//
// filex names a place as `<storage>://<relative path>` (`Files://Mail
// attachments/report.pdf`); the storage root is `<storage>://`. The web app's
// explorer shows a folder at `<base>/explore#<storage>/<path>`, each segment
// percent-encoded on its own.

/** The base URL of a filex server, normalised: https (or http), no trailing slash, no query. */
export function normaliseServer(input) {
  if (typeof input !== 'string') return null;
  let raw = input.trim();
  if (!raw) return null;
  if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(raw)) raw = `https://${raw}`;
  let url;
  try {
    url = new URL(raw);
  } catch {
    return null;
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return null;
  if (url.username || url.password) return null;
  const path = url.pathname.replace(/\/+$/, '');
  return `${url.origin}${path}`;
}

/** The origin (scheme, host, port) of a base URL. */
export function originOf(base) {
  try {
    return new URL(base).origin;
  } catch {
    return '';
  }
}

/** The host name for messages ("files.example.com"). */
export function hostOf(base) {
  try {
    return new URL(base).host;
  } catch {
    return base || '';
  }
}

/** Joins a storage and a relative path into a filex address. */
export function joinAddress(storage, relative) {
  const rel = String(relative || '').split('/').filter((s) => s && s !== '.' && s !== '..').join('/');
  return `${storage}://${rel}`;
}

/** Splits a filex address into { storage, path }. */
export function splitAddress(address) {
  const m = /^([^:/]+):\/\/(.*)$/.exec(String(address || ''));
  if (!m) return { storage: '', path: '' };
  return { storage: m[1], path: m[2].replace(/^\/+|\/+$/g, '') };
}

/** The parent folder of a filex address, and its last segment. */
export function parentOf(address) {
  const { storage, path } = splitAddress(address);
  const segments = path.split('/').filter(Boolean);
  const name = segments.pop() || '';
  return { folder: joinAddress(storage, segments.join('/')), name };
}

/** The address of `name` inside `folder`. */
export function childOf(folder, name) {
  const { storage, path } = splitAddress(folder);
  return joinAddress(storage, path ? `${path}/${name}` : name);
}

/** The folder setting as path segments (no empty, no `.`/`..`, no separators inside names). */
export function folderSegments(setting) {
  return String(setting || '')
    .split(/[\\/]+/)
    .map((s) => s.trim())
    .filter((s) => s && s !== '.' && s !== '..');
}

/**
 * The web app address of a folder, with a file in it selected when given:
 * `<base>/drive/explore?select=<file>#<storage>/<folder>` (filex's own link
 * form, docs/UPLOADERS.md).
 */
export function explorerUrl(base, folderAddress, fileAddress) {
  const { storage, path } = splitAddress(folderAddress);
  const hash = [storage, ...path.split('/').filter(Boolean)].map(encodeURIComponent).join('/');
  const select = fileAddress ? `?select=${encodeURIComponent(fileAddress)}` : '';
  return `${base}/drive/explore${select}#${hash}`;
}

/**
 * A file name that is not taken in the folder: `report.pdf`, then
 * `report (2).pdf`, `report (3).pdf`…
 */
export function freeName(name, taken) {
  const lower = new Set([...taken].map((n) => String(n).toLowerCase()));
  if (!lower.has(name.toLowerCase())) return name;
  const dot = name.lastIndexOf('.');
  const stem = dot > 0 ? name.slice(0, dot) : name;
  const ext = dot > 0 ? name.slice(dot) : '';
  for (let i = 2; i < 10000; i += 1) {
    const candidate = `${stem} (${i})${ext}`;
    if (!lower.has(candidate.toLowerCase())) return candidate;
  }
  return `${stem} (${Date.now()})${ext}`;
}

/** A name that is safe as a file name: no separators or control characters, at most 200 characters. */
export function safeFileName(name, fallback = 'file') {
  let out = '';
  for (const ch of String(name || '')) {
    const code = ch.codePointAt(0);
    if (code < 32 || code === 127) continue;
    out += '/\\:*?"<>|'.includes(ch) ? '_' : ch;
  }
  out = out.trim().replace(/^\.+/, '');
  if (!out) out = fallback;
  return out.length > 200 ? out.slice(0, 200) : out;
}
