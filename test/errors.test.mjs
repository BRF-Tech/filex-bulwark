import { describe, expect, it } from 'vitest';
import { asFilexError, codeForStatus, errorFromResponse, errorText, FilexError } from '../src/lib/errors.js';
import { translate } from './fake.mjs';

describe('errors', () => {
  it('maps statuses', () => {
    expect(codeForStatus(401)).toBe('auth');
    expect(codeForStatus(403)).toBe('forbidden');
    expect(codeForStatus(507)).toBe('quota');
    expect(codeForStatus(502)).toBe('server');
  });

  it('reads filex quota errors from the body', () => {
    const e = errorFromResponse({ status: 413, ok: false, body: '{"code":"QUOTA_EXCEEDED","error":"quota"}' });
    expect(e.code).toBe('quota');
  });

  it('tells the proxy refusing from filex answering', () => {
    expect(errorFromResponse({ status: 403, ok: false, proxyError: 'blocked_address' }).code).toBe('blocked');
    expect(errorFromResponse({ status: 403, ok: false, body: '' }).code).toBe('forbidden');
  });

  it('has a sentence for every code it makes', () => {
    const t = translate('en');
    for (const code of ['not_connected', 'auth', 'forbidden', 'not_found', 'quota', 'too_large', 'rate_limited', 'unreachable', 'blocked', 'server', 'unknown']) {
      expect(errorText(t, new FilexError(code))).not.toMatch(/^error\./);
    }
  });

  it('wraps thrown errors', () => {
    expect(asFilexError(new Error('fetch failed')).code).toBe('unreachable');
    expect(asFilexError(new Error('boom')).code).toBe('unknown');
  });
});
