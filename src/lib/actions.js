// What the plugin does, without any UI: save an attachment or a message to
// filex, and turn a file the user is attaching into a filex link.

import { createLink, downloadFile, serverBase } from './client.js';
import { linkSnippet } from './links.js';
import { explorerUrl, parentOf, safeFileName } from './paths.js';
import { freeNameIn, resolveFolder, uploadFile } from './upload.js';

const MB = 1024 * 1024;

export function settingsOf(api) {
  const s = (api.plugin && api.plugin.settings) || {};
  return {
    offerLargeUpload: s.offerLargeUpload !== false,
    largeFileMb: Math.max(1, Number(s.largeFileMb) || 10),
    uploadFolder: typeof s.uploadFolder === 'string' && s.uploadFolder.trim() ? s.uploadFolder : 'Mail attachments',
    linkDays: Math.max(1, Math.min(365, Number(s.linkDays) || 7)),
    linkPin: s.linkPin === true,
  };
}

/**
 * A bare media type for a mail blob: filex reports `text/plain; charset=utf-8`,
 * the webmail takes `text/plain` only.
 */
export function mediaType(value) {
  const bare = String(value || '').split(';')[0].trim().toLowerCase();
  return /^[a-z0-9!#$&^_.+-]+\/[a-z0-9!#$&^_.+-]+$/.test(bare) ? bare : 'application/octet-stream';
}

/** `Subject.eml`, or a dated name for a message without a subject. */
export function emlName(subject, now = new Date()) {
  const base = String(subject || '').trim() || `Message ${now.toISOString().slice(0, 10)}`;
  return `${safeFileName(base, 'message').slice(0, 180)}.eml`;
}

/**
 * Uploads bytes under a free name into `folder` (a filex address the user
 * chose), or into the folder from the settings when none is given.
 */
async function saveBytes(api, name, data, onProgress, folder) {
  const base = await serverBase(api);
  const target = folder || await resolveFolder(api, base, settingsOf(api).uploadFolder);
  const finalName = await freeNameIn(api, base, target, name);
  const address = await uploadFile(api, base, target, finalName, data, { onProgress });
  return { address, folder: parentOf(address).folder, name: finalName, openUrl: explorerUrl(base, parentOf(address).folder) };
}

/** Saves one attachment of a message. */
export async function saveAttachment(api, { emailId, blobId, name, folder }, onProgress) {
  const file = await api.email.getAttachment(emailId, blobId);
  const fileName = (file && file.name) || name || 'attachment';
  return saveBytes(api, fileName, file.data, onProgress, folder);
}

/** Saves a whole message as an .eml file. */
export async function saveMessage(api, { emailId, folder }, onProgress) {
  const email = await api.email.get(emailId).catch(() => null);
  const raw = await api.email.getRaw(emailId);
  return saveBytes(api, emlName(email && email.subject), raw, onProgress, folder);
}

/**
 * Attaches files picked in filex to the message being written: each one is
 * downloaded through the proxy, uploaded as a mail blob and handed to the
 * composer, which applies its usual checks (size limit). Answers how many
 * went in and which were refused.
 */
export async function attachFiles(api, composerId, files) {
  const base = await serverBase(api);
  let attached = 0;
  const refused = [];
  for (const f of files) {
    try {
      const bytes = await downloadFile(api, base, f.path);
      const type = mediaType(f.type);
      const blob = await api.jmap.uploadBlob(bytes, f.name, type);
      const ok = await api.composer.attach(composerId, { blobId: blob.blobId, name: f.name, type: blob.type || type, size: blob.size || f.size });
      if (ok === false) refused.push(f.name);
      else attached += 1;
    } catch (err) {
      api.log.warn('attach failed', f.name, err && err.message);
      refused.push(f.name);
    }
  }
  return { attached, refused };
}

/** Puts filex links for the picked files into the message at the caret. */
export async function insertLinks(api, composerId, files) {
  const s = settingsOf(api);
  const base = await serverBase(api);
  const locale = (api.i18n && (api.i18n.locale || (api.i18n.getLocale && api.i18n.getLocale()))) || 'en';
  const parts = [];
  for (const f of files) {
    const link = await createLink(api, base, f.path, { days: s.linkDays, pin: s.linkPin });
    parts.push(linkSnippet(api.i18n.t, { name: f.name, size: f.size, url: link.url, expiresAt: link.expiresAt, pin: link.pin }, locale).html);
  }
  if (!parts.length) return 0;
  await api.composer.replaceSelection(composerId, { html: parts.join('') }, { below: true });
  return parts.length;
}

/** Whether a file of this size should be offered as a filex link. */
export function isLarge(api, size) {
  const s = settingsOf(api);
  return s.offerLargeUpload && Number(size) >= s.largeFileMb * MB;
}

/**
 * Uploads a file the user is attaching and makes a link for it. Answers the
 * composer's ExternalAttachmentResult: the file is dropped from the message
 * and the link lines are added instead.
 */
export async function offloadFile(api, fileId, file, onProgress, onStage) {
  const s = settingsOf(api);
  const base = await serverBase(api);
  const folder = await resolveFolder(api, base, s.uploadFolder);
  const name = await freeNameIn(api, base, folder, file.name || 'file');
  const address = await uploadFile(api, base, folder, name, file, { onProgress });
  if (onStage) onStage('linking');
  const link = await createLink(api, base, address, { days: s.linkDays, pin: s.linkPin });
  const locale = (api.i18n && (api.i18n.locale || (api.i18n.getLocale && api.i18n.getLocale()))) || 'en';
  const snippet = linkSnippet(api.i18n.t, { name: file.name || name, size: file.size, url: link.url, expiresAt: link.expiresAt, pin: link.pin }, locale);
  return { externalAttachment: true, html: snippet.html, text: snippet.text, fileId };
}
