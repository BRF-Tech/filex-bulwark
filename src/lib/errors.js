// Errors from filex and from the webmail's secret proxy, turned into one of a
// few codes the interface has a sentence for (locales: `error.<code>`).

export class FilexError extends Error {
  constructor(code, message, status = 0, detail = '') {
    super(message || code);
    this.name = 'FilexError';
    this.code = code;
    this.status = status;
    this.detail = detail;
  }
}

const PROXY_CODES = {
  not_connected: 'not_connected',
  no_credential: 'not_connected',
  blocked_address: 'blocked',
  rate_limited: 'rate_limited',
  too_large: 'too_large',
  timeout: 'unreachable',
  unreachable: 'unreachable',
};

/** The code for an HTTP status filex answered with. */
export function codeForStatus(status) {
  if (status === 401) return 'auth';
  if (status === 403) return 'forbidden';
  if (status === 404) return 'not_found';
  if (status === 413) return 'too_large';
  if (status === 429) return 'rate_limited';
  if (status === 507) return 'quota';
  if (status >= 500) return 'server';
  return 'unknown';
}

/** A short detail string from a filex error body (JSON `error`/`code`), or ''. */
export function detailFromBody(body) {
  if (!body) return '';
  let parsed = body;
  if (typeof body === 'string') {
    try {
      parsed = JSON.parse(body);
    } catch {
      return body.slice(0, 160);
    }
  }
  if (parsed && typeof parsed === 'object') {
    const code = typeof parsed.code === 'string' ? parsed.code : '';
    const message = typeof parsed.error === 'string' ? parsed.error : (typeof parsed.message === 'string' ? parsed.message : '');
    if (code === 'QUOTA_EXCEEDED') return 'QUOTA_EXCEEDED';
    return [code, message].filter(Boolean).join(': ').slice(0, 160);
  }
  return '';
}

/** A FilexError for a proxy answer that was not ok. */
export function errorFromResponse(res) {
  if (res && res.proxyError) {
    const raw = typeof res.proxyError === 'string' ? res.proxyError : (res.proxyError.code || '');
    return new FilexError(PROXY_CODES[raw] || 'unreachable', `proxy: ${raw}`, res.status || 0, raw);
  }
  const status = res ? res.status : 0;
  const detail = detailFromBody(res ? res.body : '');
  const code = detail === 'QUOTA_EXCEEDED' ? 'quota' : codeForStatus(status);
  return new FilexError(code, `filex answered ${status}`, status, detail);
}

/** Any thrown value as a FilexError (a proxy call that rejected, a bug). */
export function asFilexError(err) {
  if (err instanceof FilexError) return err;
  const message = err && err.message ? String(err.message) : String(err);
  if (/not connected|no account|not set up/i.test(message)) return new FilexError('not_connected', message);
  if (/not allowed|blocked/i.test(message)) return new FilexError('blocked', message);
  if (/rate limit/i.test(message)) return new FilexError('rate_limited', message);
  if (/timed? ?out|network|fetch failed|ECONN|ENOTFOUND/i.test(message)) return new FilexError('unreachable', message);
  return new FilexError('unknown', message);
}

/** The sentence for an error, in the interface language. */
export function errorText(t, err) {
  const e = asFilexError(err);
  const key = `error.${e.code}`;
  const text = t(key);
  return text === key ? t('error.unknown') : text;
}
