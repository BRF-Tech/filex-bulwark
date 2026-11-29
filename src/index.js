// filex for Bulwark Mail.
//
// The background part registers the menu entries and the attachment hook;
// each dialog is a React component in its own frame. Every request to filex
// goes through the webmail's secret proxy with the "filex" credential, so the
// API key never reaches the plugin.
//
// Browsing filex itself is filex's own interface, which an admin or a user
// adds as a Sidebar App (see the README); the plugin only adds what belongs to
// mail: attach from filex, save to filex, large files as filex links.

import { setApi } from './lib/host.js';
import { connectedAccount } from './lib/client.js';
import { finishAllow } from './lib/connect.js';
import { attachFiles, emlName, insertLinks, isLarge } from './lib/actions.js';
import { errorText } from './lib/errors.js';
import { PluginDialog } from './ui/dialog.js';
import { SettingsSection } from './ui/settings-section.js';

let bg = null;

export async function registerActions(api) {
  const t = api.i18n.t;
  await api.ui.setActions('attachment-menu', [
    { id: 'save-attachment', label: t('action.saveAttachment'), icon: 'cloud-upload' },
  ]);
  await api.ui.setActions('reader-actions', [
    { id: 'save-message', label: t('action.saveMessage'), icon: 'cloud-upload', order: 210 },
  ]);
  await api.ui.setActions('composer-attach-menu', [
    { id: 'from-filex', label: t('action.attachFromFilex'), icon: 'cloud' },
  ]);
}

async function requireConnection(api) {
  const account = await connectedAccount(api);
  if (account) return true;
  api.toast.info(api.i18n.t('error.not_connected'));
  return false;
}

/** "From filex" in the composer's Attach menu. */
export async function attachFromFilex(api, composerId) {
  const t = api.i18n.t;
  if (typeof composerId !== 'string' || !composerId) return { attached: 0, links: 0 };
  if (!(await requireConnection(api))) return { attached: 0, links: 0 };
  const picked = await api.ui.openDialog({ title: t('chooser.titleFiles'), slot: 'plugin-dialog', extraProps: { view: 'choose-files' }, width: 640 });
  if (!picked || !Array.isArray(picked.files) || picked.files.length === 0) return { attached: 0, links: 0 };
  try {
    if (picked.action === 'link') {
      const links = await insertLinks(api, composerId, picked.files);
      return { attached: 0, links };
    }
    const { attached, refused } = await attachFiles(api, composerId, picked.files);
    if (refused.length) api.toast.warning(t('attach.refused', { names: refused.join(', ') }));
    return { attached, links: 0 };
  } catch (err) {
    api.toast.error(errorText(t, err));
    return { attached: 0, links: 0 };
  }
}

/** "Save to filex" on an attachment, "Save message to filex" on a message. */
export async function onAction(api, { surface, actionId, context } = {}) {
  const t = api.i18n.t;
  if (surface === 'composer-attach-menu' && actionId === 'from-filex') {
    await attachFromFilex(api, context && context.composerId);
    return;
  }
  let props;
  if (surface === 'attachment-menu' && actionId === 'save-attachment') {
    if (!context || !context.emailId || !context.blobId) return;
    props = { kind: 'attachment', emailId: context.emailId, blobId: context.blobId, name: context.name || 'attachment' };
  } else if (surface === 'reader-actions' && actionId === 'save-message') {
    if (!context || !context.emailId) return;
    const email = await api.email.get(context.emailId).catch(() => null);
    props = { kind: 'message', emailId: context.emailId, name: emlName(email && email.subject) };
  } else {
    return;
  }
  if (!(await requireConnection(api))) return;
  const title = props.kind === 'message' ? t('save.titleMessage') : t('save.titleAttachment', { name: props.name });
  const where = await api.ui.openDialog({ title, slot: 'plugin-dialog', extraProps: { view: 'choose-folder' }, width: 640 });
  if (!where || typeof where.folder !== 'string' || !where.folder) return;
  await api.ui.openDialog({ title, slot: 'plugin-dialog', extraProps: { view: 'save', ...props, folder: where.folder }, width: 560 });
}

/**
 * A file being attached in the composer (onBeforeBlobUpload hands over its
 * staged id). From the size in the settings on, offer to send it as a filex
 * link. Returns the composer's ExternalAttachmentResult, or undefined to
 * attach the file as usual. Closing the dialog cancels the attachment.
 */
export async function offerLargeUpload(api, payload) {
  const fileId = typeof payload === 'string' ? payload : payload && payload.fileId;
  if (typeof fileId !== 'string' || !fileId) return undefined;
  if (!(await connectedAccount(api))) return undefined;
  const file = await api.upfiles.get(fileId);
  if (!file || !isLarge(api, file.size)) return undefined;
  const result = await api.ui.openDialog({
    title: api.i18n.t('offload.title'),
    slot: 'plugin-dialog',
    extraProps: { view: 'offload', fileId, name: file.name, size: file.size },
    width: 560,
  });
  if (result && result.externalAttachment === true && typeof result.html === 'string' && typeof result.text === 'string') {
    return { externalAttachment: true, html: result.html, text: result.text, fileId };
  }
  if (result && result.action === 'attach') return undefined;
  return { externalAttachment: true, html: '', text: '', fileId };
}

export async function activate(api) {
  bg = api;
  setApi(api);
  await registerActions(api).catch((err) => api.log.warn('setActions failed', err));
  api.i18n.onLocaleChange(() => {
    registerActions(api).catch(() => {});
  });
}

/**
 * The webmail's OAuth callback: filex sent the person back with a code (or
 * with access_denied). The exchange runs on its own: an observer hook has a
 * few seconds, and the settings section waits for the outcome it writes.
 */
export function onOAuthCallback(api, payload) {
  finishAllow(api, payload).catch((err) => api.log.warn('connect: exchange failed', err));
}

export const hooks = {
  onAction: (payload) => (bg ? onAction(bg, payload) : undefined),
  onBeforeBlobUpload: (payload) => (bg ? offerLargeUpload(bg, payload) : undefined),
  onOAuthCallback: (payload) => {
    if (bg) onOAuthCallback(bg, payload);
  },
};

export const slots = {
  'settings-section': { component: SettingsSection },
  'plugin-dialog': { component: PluginDialog },
};
