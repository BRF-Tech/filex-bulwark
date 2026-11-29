import { createHash, webcrypto } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { APP_NAME, connectUrl, finishAllow, pkcePair, RESULT_KEY, SCOPE, startAllow, supportsAllow } from '../src/lib/connect.js';
import { onOAuthCallback } from '../src/index.js';
import { fakeApi, fakeFilex } from './fake.mjs';

const BASE = 'https://files.example.com';

describe('pkcePair', () => {
  it('makes a verifier and its S256 challenge, base64url without padding', async () => {
    const { verifier, challenge } = await pkcePair(webcrypto);
    expect(verifier).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(challenge).toBe(createHash('sha256').update(verifier).digest('base64url'));
  });
});

describe('connectUrl', () => {
  it('is filex sign-in page with the connect request', () => {
    const u = new URL(connectUrl(`${BASE}/filex`, { state: 's', challenge: 'c', redirectUri: 'https://mail.example.com/tr/plugins/oauth/callback' }));
    expect(u.origin + u.pathname).toBe(`${BASE}/filex/admin/login`);
    expect(Object.fromEntries(u.searchParams)).toEqual({
      connect_state: 's', connect_challenge: 'c', redirect_uri: 'https://mail.example.com/tr/plugins/oauth/callback',
      name: APP_NAME, scope: SCOPE,
    });
    expect(SCOPE).toBe('read,write');
  });
});

describe('supportsAllow', () => {
  it('is true for a filex whose exchange answers an empty request itself', async () => {
    const api = fakeApi();
    expect(await supportsAllow(api, BASE)).toBe(true);
  });
  it('is false for an older filex, which has no such route', async () => {
    const api = fakeApi({ filex: fakeFilex({ allow: false }) });
    expect(await supportsAllow(api, BASE)).toBe(false);
  });
  it('is false when the proxy refuses', async () => {
    const api = fakeApi({ origin: 'https://other.example.com' });
    expect(await supportsAllow(api, BASE)).toBe(false);
  });
});

describe('startAllow and finishAllow', () => {
  it('opens filex, then exchanges the code through the proxy, which keeps the key', async () => {
    const api = fakeApi({ connected: false });
    const url = await startAllow(api, BASE);
    expect(api.calls('ui.openExternalUrl')[0].args[0]).toBe(url);
    const q = new URL(url).searchParams;
    expect(q.get('connect_state')).toBe('st-1');
    expect(q.get('redirect_uri')).toBe('https://mail.example.com/en/plugins/oauth/callback');

    const out = await finishAllow(api, { code: 'good-code', state: 'st-1' });
    expect(out).toEqual({ ok: true });
    expect(api.captured).toEqual({ secret: 'fx-token', username: 'me@example.com' });
    const exchange = api.calls('proxy.fetch').find((c) => c.args[1].endsWith('/api/auth/connect/exchange') && c.args[2].capture);
    expect(exchange.args[0]).toBe('filex');
    const body = JSON.parse(exchange.args[2].body);
    expect(body).toMatchObject({ state: 'st-1', code: 'good-code', redirect_uri: 'https://mail.example.com/en/plugins/oauth/callback' });
    expect(createHash('sha256').update(body.verifier).digest('base64url')).toBe(q.get('connect_challenge'));
    expect(exchange.args[2].capture).toEqual({ secret: 'token', username: 'email' });
    expect(await api.storage.get('server')).toBe(BASE);
    expect((await api.storage.get(RESULT_KEY)).ok).toBe(true);
    expect(api.calls('toast.success')).toHaveLength(1);
  });

  it('answers a state it did not start with nothing, and spends a state once', async () => {
    const api = fakeApi({ connected: false });
    expect(await finishAllow(api, { code: 'good-code', state: 'nope' })).toEqual({ ok: false, error: 'unknown_state' });
    await startAllow(api, BASE);
    expect((await finishAllow(api, { code: 'good-code', state: 'st-1' })).ok).toBe(true);
    expect(await finishAllow(api, { code: 'good-code', state: 'st-1' })).toEqual({ ok: false, error: 'unknown_state' });
    expect(api.calls('proxy.fetch').filter((c) => c.args[2] && c.args[2].capture)).toHaveLength(1);
  });

  it('says so when the person cancelled in filex, and exchanges nothing', async () => {
    const api = fakeApi({ connected: false });
    await startAllow(api, BASE);
    const out = await finishAllow(api, { error: 'access_denied', state: 'st-1' });
    expect(out).toEqual({ ok: false, error: 'access_denied' });
    expect(api.calls('proxy.fetch')).toHaveLength(0);
    expect((await api.storage.get(RESULT_KEY)).error).toBe('access_denied');
    expect(api.calls('toast.info')[0].args[0]).toContain('Allow');
  });

  it('reports an exchange filex refused', async () => {
    const api = fakeApi({ connected: false });
    await startAllow(api, BASE);
    const out = await finishAllow(api, { code: 'bad-code', state: 'st-1' });
    expect(out).toMatchObject({ ok: false, error: 'exchange', status: 400 });
    expect(api.captured).toBeUndefined();
    expect(api.calls('toast.error')).toHaveLength(1);
  });

  it('runs from the hook without holding it', async () => {
    const api = fakeApi({ connected: false });
    await startAllow(api, BASE);
    expect(onOAuthCallback(api, { code: 'good-code', state: 'st-1' })).toBeUndefined();
    await new Promise((r) => setTimeout(r, 0));
    await expect.poll(async () => (await api.storage.get(RESULT_KEY))?.ok).toBe(true);
  });
});
