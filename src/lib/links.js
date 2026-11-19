// The lines a filex link adds to a message, in rich text and in plain text.
// The composer sanitises the HTML again; escaping here keeps a file name
// from becoming markup in the first place.

import { formatDate, formatSize } from './format.js';

export function escapeHtml(value) {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/** Only http(s) links go into a message. */
export function safeLink(url) {
  try {
    const u = new URL(url);
    return u.protocol === 'https:' || u.protocol === 'http:' ? u.toString() : '';
  } catch {
    return '';
  }
}

/**
 * { html, text } for one file sent as a filex link.
 * `t` is api.i18n.t, `locale` the interface language for the date.
 */
export function linkSnippet(t, { name, size, url, expiresAt, pin }, locale) {
  const href = safeLink(url);
  if (!href) return { html: '', text: '' };
  const sizeText = formatSize(size, locale);
  const until = expiresAt ? t('link.until', { date: formatDate(expiresAt, locale) }) : '';
  const pinText = pin ? t('link.pin', { pin }) : '';
  const details = [sizeText, until].filter(Boolean).join(', ');

  const html = [
    '<p>',
    `&#128206; <a href="${escapeHtml(href)}">${escapeHtml(name)}</a>`,
    details ? ` (${escapeHtml(details)})` : '',
    pinText ? `<br>${escapeHtml(pinText)}` : '',
    '</p>',
  ].join('');

  const lines = [t('link.text', { name, size: details || sizeText, url: href })];
  if (pinText) lines.push(pinText);
  return { html, text: `\n${lines.join('\n')}\n` };
}
