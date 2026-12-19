// Which filex address the plugin calls, in the browser the person connected
// in and in their other browsers. The credential keeps only an origin, so a
// filex under a path (FILEX_BASE_PATH=/filex) has to get its path from
// somewhere else: the administrator's server, or the address kept when the
// person connected.

import { describe, expect, it } from 'vitest';
import { saveAttachment } from '../src/lib/actions.js';
import { rememberServer, serverBase, whoAmI } from '../src/lib/client.js';
import { finishAllow, startAllow } from '../src/lib/connect.js';
import { errorText } from '../src/lib/errors.js';
import { fakeApi, fakeFilex } from './fake.mjs';

const MAIL = 'https://mail.example.com';
const SUB = `${MAIL}/filex`;
const ROOT = 'https://files.example.com';
const attachment = { 'm1/b1': { name: 'a.pdf', data: new Uint8Array(3).buffer } };

/** The person connects with Allow in this browser (startAllow, then the webmail's callback). */
async function connectWithAllow(api, base) {
  await startAllow(api, base);
  const r = await finishAllow(api, { state: 'st-1', code: 'good-code' });
  expect(r.ok).toBe(true);
}

describe('a filex under a path, on the webmail\'s own origin (FILEX_BASE_PATH=/filex)', () => {
  it('works in a second browser of the account when the administrator set the server', async () => {
    const filex = fakeFilex({ basePath: '/filex' });
    const config = { serverUrl: SUB };
    const a = fakeApi({ filex, origin: MAIL, config });
    await connectWithAllow(a, SUB);
    expect(await serverBase(a)).toBe(SUB);

    // Browser B: the same account, connected on the server, nothing kept here.
    const b = fakeApi({ filex, origin: MAIL, config, email: { attachments: attachment } });
    expect(await b.storage.get('server')).toBe(null);
    expect(await serverBase(b)).toBe(SUB);
    expect((await whoAmI(b, await serverBase(b))).email).toBe('me@example.com');
    await saveAttachment(b, { emailId: 'm1', blobId: 'b1' });
    const urls = b.calls('proxy.fetch').map((c) => c.args[1]);
    expect(urls.length).toBeGreaterThan(0);
    expect(urls.every((u) => u.startsWith(`${SUB}/api/`))).toBe(true);
    expect(filex.log.some((r) => r.outside)).toBe(false);
  });

  it('follows the administrator when filex moved to another path on the same origin', async () => {
    const filex = fakeFilex({ basePath: '/files' });
    const api = fakeApi({ filex, origin: MAIL, config: { serverUrl: `${MAIL}/files` } });
    await api.storage.set('server', SUB);
    expect(await serverBase(api)).toBe(`${MAIL}/files`);
    expect((await whoAmI(api, await serverBase(api))).email).toBe('me@example.com');
  });

  it('keeps the address with sync, so it reaches the other browsers when the person chose it', async () => {
    const filex = fakeFilex({ basePath: '/filex' });
    const synced = new Map();
    const a = fakeApi({ filex, origin: MAIL, store: synced });
    await connectWithAllow(a, SUB);
    const kept = a.calls('storage.set').find((c) => c.args[0] === 'server');
    expect(kept.args).toEqual(['server', SUB, { sync: true }]);

    const b = fakeApi({ filex, origin: MAIL, store: synced });
    expect(await serverBase(b)).toBe(SUB);
    expect((await whoAmI(b, await serverBase(b))).email).toBe('me@example.com');
  });

  it('says there is no filex at the address, not that a file is gone, when nothing gives the path', async () => {
    // A browser that never saw the address, settings sync off, no server set
    // by the administrator: all it has is the origin, where the webmail answers.
    const filex = fakeFilex({ basePath: '/filex' });
    for (const locale of ['en', 'tr']) {
      const b = fakeApi({ filex, origin: MAIL, locale });
      expect(await serverBase(b)).toBe(MAIL);
      const err = await whoAmI(b, MAIL).catch((e) => e);
      expect(err.code).toBe('not_filex');
      expect(err.status).toBe(404);
      const said = errorText(b.i18n.t, err);
      expect(said).toBe(b.i18n.t('error.not_filex'));
      expect(said).not.toBe(b.i18n.t('error.not_found'));
      expect(said).toContain('https://example.com/filex');
    }
  });

  it('keeps not_found for a file that is gone', async () => {
    const filex = fakeFilex({ basePath: '/filex' });
    const api = fakeApi({ filex, origin: MAIL, config: { serverUrl: SUB }, email: { attachments: attachment } });
    filex.fail['/api/files/manager'] = 404;
    const err = await saveAttachment(api, { emailId: 'm1', blobId: 'b1' }).catch((e) => e);
    expect(err.code).toBe('not_found');
  });
});

describe('a filex at the root of its own origin', () => {
  it('calls the origin, with the administrator\'s server, the kept address or neither', async () => {
    const filex = fakeFilex({ basePath: '' });
    for (const [config, kept] of [[{ serverUrl: ROOT }, null], [{ serverUrl: `${ROOT}/` }, null], [{}, ROOT], [{}, null]]) {
      const api = fakeApi({ filex, origin: ROOT, config, email: { attachments: attachment } });
      if (kept) await rememberServer(api, kept);
      expect(await serverBase(api)).toBe(ROOT);
      expect((await whoAmI(api, await serverBase(api))).email).toBe('me@example.com');
      await saveAttachment(api, { emailId: 'm1', blobId: 'b1' });
      expect(api.calls('proxy.fetch').every((c) => c.args[1].startsWith(`${ROOT}/api/`))).toBe(true);
    }
    expect(filex.log.some((r) => r.outside)).toBe(false);
  });

  it('ignores an administrator\'s server on another origin than the connected one', async () => {
    const api = fakeApi({ origin: ROOT, config: { serverUrl: 'https://other.example.com/filex' } });
    expect(await serverBase(api)).toBe(ROOT);
    await rememberServer(api, `${ROOT}/sub`);
    expect(await serverBase(api)).toBe(`${ROOT}/sub`);
  });

  it('refuses when filex is not connected, whatever the administrator set', async () => {
    const api = fakeApi({ connected: false, config: { serverUrl: SUB } });
    await expect(serverBase(api)).rejects.toMatchObject({ code: 'not_connected' });
  });
});
