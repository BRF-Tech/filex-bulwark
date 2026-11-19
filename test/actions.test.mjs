import { describe, expect, it } from 'vitest';
import { emlName, isLarge, offloadFile, saveAttachment, saveMessage } from '../src/lib/actions.js';
import { uploadFile } from '../src/lib/upload.js';
import { fakeApi, fakeFilex } from './fake.mjs';

const bytes = (n, fill = 65) => new Uint8Array(n).fill(fill);

describe('uploadFile', () => {
  it('sends chunks on the grid the server hands out and commits', async () => {
    const filex = fakeFilex({ chunkSize: 4 });
    const api = fakeApi({ filex });
    const seen = [];
    const address = await uploadFile(api, 'https://files.example.com', 'Files://', 'a.bin', bytes(10), { onProgress: (s, t) => seen.push([s, t]) });
    expect(address).toBe('Files://a.bin');
    const puts = filex.log.filter((r) => r.method === 'PUT').map((r) => r.headers['Content-Range']);
    expect(puts).toEqual(['bytes 0-3/10', 'bytes 4-7/10', 'bytes 8-9/10']);
    expect(filex.nodes.get('Files://a.bin').data.length).toBe(10);
    expect(seen.at(-1)).toEqual([10, 10]);
  });

  it('aborts the staged upload when a chunk fails', async () => {
    const filex = fakeFilex({ chunkSize: 4 });
    const api = fakeApi({ filex });
    const realHandle = filex.handle;
    filex.handle = async (url, init) => (init && init.method === 'PUT' ? { status: 500, ok: false, headers: {}, body: '' } : realHandle(url, init));
    await expect(uploadFile(api, 'https://files.example.com', 'Files://', 'a.bin', bytes(10))).rejects.toMatchObject({ code: 'server' });
    expect(filex.log.some((r) => r.method === 'DELETE')).toBe(true);
    expect(filex.uploads.size).toBe(0);
  });
});

describe('saveAttachment', () => {
  it('makes the folder, picks a free name and uploads', async () => {
    const filex = fakeFilex();
    filex.nodes.set('Files://Mail attachments', { type: 'dir' });
    filex.nodes.set('Files://Mail attachments/invoice.pdf', { type: 'file', data: bytes(1) });
    const api = fakeApi({ filex, email: { attachments: { 'm1/b1': { name: 'invoice.pdf', type: 'application/pdf', size: 3, data: bytes(3).buffer } } } });
    const r = await saveAttachment(api, { emailId: 'm1', blobId: 'b1', name: 'invoice.pdf' });
    expect(r.address).toBe('Files://Mail attachments/invoice (2).pdf');
    expect(r.openUrl).toBe('https://files.example.com/drive/explore?select=Files%3A%2F%2FMail%20attachments%2Finvoice%20(2).pdf#Files/Mail%20attachments');
    expect(filex.nodes.get('Files://Mail attachments/invoice (2).pdf').data.length).toBe(3);
  });

  it('creates nested folders from the setting', async () => {
    const filex = fakeFilex();
    const api = fakeApi({ filex, settings: { uploadFolder: 'Mail/2026' }, email: { attachments: { 'm1/b1': { name: 'x.txt', data: bytes(2).buffer } } } });
    const r = await saveAttachment(api, { emailId: 'm1', blobId: 'b1' });
    expect(filex.nodes.get('Files://Mail').type).toBe('dir');
    expect(r.address).toBe('Files://Mail/2026/x.txt');
  });

  it('refuses when filex is not connected', async () => {
    const api = fakeApi({ connected: false, email: { attachments: { 'm1/b1': { name: 'x', data: bytes(1).buffer } } } });
    await expect(saveAttachment(api, { emailId: 'm1', blobId: 'b1' })).rejects.toMatchObject({ code: 'not_connected' });
  });

  it('keeps a base path of a filex under a sub-path', async () => {
    const filex = fakeFilex();
    const api = fakeApi({ filex, origin: 'https://example.com', email: { attachments: { 'm1/b1': { name: 'x', data: bytes(1).buffer } } } });
    await api.storage.set('server', 'https://example.com/filex');
    await saveAttachment(api, { emailId: 'm1', blobId: 'b1' });
    expect(api.calls('proxy.fetch').every((c) => c.args[1].startsWith('https://example.com/filex/api/'))).toBe(true);
  });
});

describe('saveMessage', () => {
  it('saves the raw message as Subject.eml', async () => {
    const filex = fakeFilex();
    const api = fakeApi({ filex, email: { messages: { m1: { subject: 'Re: Q3 / report' } }, raw: { m1: bytes(7).buffer } } });
    const r = await saveMessage(api, { emailId: 'm1' });
    expect(r.name).toBe('Re_ Q3 _ report.eml');
    expect(emlName('', new Date('2026-11-19T00:00:00Z'))).toBe('Message 2026-11-19.eml');
  });
});

describe('offloadFile', () => {
  it('uploads and returns the link lines for the composer', async () => {
    const filex = fakeFilex();
    const api = fakeApi({ filex, settings: { linkDays: 30, linkPin: true } });
    const file = new Blob([bytes(12)]);
    file.name = 'video.mp4';
    const r = await offloadFile(api, 'f1', Object.assign(file, { name: 'video.mp4' }));
    expect(r.externalAttachment).toBe(true);
    expect(r.fileId).toBe('f1');
    expect(r.html).toContain('href="https://files.example.com/s/tok1"');
    expect(r.html).toContain('PIN: 12345678');
    expect(filex.shares[0].req).toEqual({ path: 'Files://Mail attachments/video.mp4', expires_in: 30 * 86400, password: true });
  });

  it('decides what is large from the settings', () => {
    const api = fakeApi({ settings: { largeFileMb: 5 } });
    expect(isLarge(api, 5 * 1024 * 1024)).toBe(true);
    expect(isLarge(api, 5 * 1024 * 1024 - 1)).toBe(false);
    expect(isLarge(fakeApi({ settings: { offerLargeUpload: false } }), 1e12)).toBe(false);
  });
});
