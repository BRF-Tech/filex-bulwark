import { describe, expect, it } from 'vitest';
import { activate, hooks, offerLargeUpload, onAction, slots } from '../src/index.js';
import { fakeApi, fakeFilex } from './fake.mjs';

const MB = 1024 * 1024;

describe('activate', () => {
  it('adds the save entries', async () => {
    const api = fakeApi();
    await activate(api);
    const surfaces = api.calls('ui.setActions').map((c) => c.args[0]);
    expect(surfaces).toEqual(['attachment-menu', 'reader-actions', 'composer-attach-menu']);
    expect(Object.keys(slots)).toEqual(['settings-section', 'plugin-dialog']);
    expect(Object.keys(hooks)).toEqual(['onAction', 'onBeforeBlobUpload', 'onOAuthCallback']);
  });
});

describe('onAction', () => {
  it('asks for a folder, then saves the attachment there', async () => {
    const api = fakeApi();
    api.dialogAnswers = [{ folder: 'Files://Docs' }, { path: 'Files://Docs/a.pdf' }];
    await onAction(api, { surface: 'attachment-menu', actionId: 'save-attachment', context: { emailId: 'm1', blobId: 'b1', name: 'a.pdf' } });
    const [chooser, save] = api.calls('ui.openDialog').map((c) => c.args[0]);
    expect(chooser.extraProps).toEqual({ view: 'choose-folder' });
    expect(save.extraProps).toMatchObject({ view: 'save', kind: 'attachment', emailId: 'm1', blobId: 'b1', name: 'a.pdf', folder: 'Files://Docs' });
    expect(save.title).toBe('Save a.pdf to filex');
  });

  it('saves nothing when the folder dialog is closed', async () => {
    const api = fakeApi();
    api.dialogAnswers = [null];
    await onAction(api, { surface: 'reader-actions', actionId: 'save-message', context: { emailId: 'm1' } });
    expect(api.calls('ui.openDialog')).toHaveLength(1);
  });

  it('says where to connect when filex is not connected', async () => {
    const api = fakeApi({ connected: false });
    await onAction(api, { surface: 'attachment-menu', actionId: 'save-attachment', context: { emailId: 'm1', blobId: 'b1' } });
    expect(api.calls('ui.openDialog')).toHaveLength(0);
    expect(api.calls('toast.info')[0].args[0]).toContain('Settings > Plugins > filex');
  });

  it('ignores other surfaces', async () => {
    const api = fakeApi();
    await onAction(api, { surface: 'toolbar-actions', actionId: 'x', context: {} });
    expect(api.calls('ui.openDialog')).toHaveLength(0);
  });
});

describe('attach from filex', () => {
  it('attaches the picked files to the composer', async () => {
    const filex = fakeFilex();
    filex.nodes.set('Files://a.pdf', { type: 'file', data: new Uint8Array(5) });
    const api = fakeApi({ filex });
    api.dialogAnswers = [{ action: 'attach', files: [{ path: 'Files://a.pdf', name: 'a.pdf', size: 5, type: 'application/pdf' }] }];
    await onAction(api, { surface: 'composer-attach-menu', actionId: 'from-filex', context: { composerId: 'c1' } });
    const [composerId, blob] = api.calls('composer.attach')[0].args;
    expect(composerId).toBe('c1');
    expect(blob).toMatchObject({ blobId: 'blob-a.pdf', name: 'a.pdf', type: 'application/pdf', size: 5 });
  });

  it('hands the composer a bare media type', async () => {
    const filex = fakeFilex();
    filex.nodes.set('Files://n.txt', { type: 'file', data: new Uint8Array(3) });
    const api = fakeApi({ filex });
    api.dialogAnswers = [{ action: 'attach', files: [{ path: 'Files://n.txt', name: 'n.txt', size: 3, type: 'text/plain; charset=utf-8' }] }];
    await onAction(api, { surface: 'composer-attach-menu', actionId: 'from-filex', context: { composerId: 'c1' } });
    expect(api.calls('jmap.uploadBlob')[0].args[2]).toBe('text/plain');
    expect(api.calls('composer.attach')[0].args[1].type).toBe('text/plain');
  });

  it('warns about files the composer refused', async () => {
    const filex = fakeFilex();
    filex.nodes.set('Files://a.pdf', { type: 'file', data: new Uint8Array(5) });
    const api = fakeApi({ filex });
    api.attachAnswer = false;
    api.dialogAnswers = [{ action: 'attach', files: [{ path: 'Files://a.pdf', name: 'a.pdf', size: 5 }] }];
    await onAction(api, { surface: 'composer-attach-menu', actionId: 'from-filex', context: { composerId: 'c1' } });
    expect(api.calls('toast.warning')[0].args[0]).toContain('a.pdf');
  });

  it('inserts links instead when asked', async () => {
    const filex = fakeFilex();
    const api = fakeApi({ filex });
    api.dialogAnswers = [{ action: 'link', files: [{ path: 'Files://big.iso', name: 'big.iso', size: 3e9 }] }];
    await onAction(api, { surface: 'composer-attach-menu', actionId: 'from-filex', context: { composerId: 'c1' } });
    const [composerId, content, opts] = api.calls('composer.replaceSelection')[0].args;
    expect(composerId).toBe('c1');
    expect(content.html).toContain('href="https://files.example.com/s/tok1"');
    expect(opts).toEqual({ below: true });
    expect(api.calls('composer.attach')).toHaveLength(0);
  });
});

describe('offerLargeUpload', () => {
  const withFile = (size, extra = {}) => fakeApi({ email: { upfiles: { f1: { name: 'big.zip', size } } }, ...extra });

  it('leaves small files alone', async () => {
    const api = withFile(1 * MB);
    expect(await offerLargeUpload(api, 'f1')).toBeUndefined();
    expect(api.calls('ui.openDialog')).toHaveLength(0);
  });

  it('asks for a large file and hands back the link lines', async () => {
    const api = withFile(50 * MB);
    api.dialogAnswer = { externalAttachment: true, html: '<p>x</p>', text: 'x' };
    expect(await offerLargeUpload(api, 'f1')).toEqual({ externalAttachment: true, html: '<p>x</p>', text: 'x', fileId: 'f1' });
  });

  it('attaches as usual when the user says so', async () => {
    const api = withFile(50 * MB);
    api.dialogAnswer = { action: 'attach' };
    expect(await offerLargeUpload(api, 'f1')).toBeUndefined();
  });

  it('drops the file when the dialog is closed', async () => {
    const api = withFile(50 * MB);
    api.dialogAnswer = null;
    expect(await offerLargeUpload(api, 'f1')).toEqual({ externalAttachment: true, html: '', text: '', fileId: 'f1' });
  });

  it('does nothing while filex is not connected', async () => {
    const api = withFile(50 * MB, { connected: false });
    expect(await offerLargeUpload(api, 'f1')).toBeUndefined();
  });
});
