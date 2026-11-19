// Sizes and dates for messages.

const UNITS = ['B', 'KB', 'MB', 'GB', 'TB'];

/** "12 MB", "11.1 KB" ("11,1 KB" in Turkish): numbers in the interface language. */
export function formatSize(bytes, locale) {
  const n = Number(bytes);
  if (!Number.isFinite(n) || n < 0) return '';
  let value = n;
  let unit = 0;
  while (value >= 1024 && unit < UNITS.length - 1) {
    value /= 1024;
    unit += 1;
  }
  const digits = unit === 0 || value >= 100 ? 0 : 1;
  let text;
  try {
    text = new Intl.NumberFormat(locale || 'en', { maximumFractionDigits: digits }).format(value);
  } catch {
    text = String(Math.round(value * 10 ** digits) / 10 ** digits);
  }
  return `${text} ${UNITS[unit]}`;
}

/** The interface language of the plugin api, for numbers and dates. */
export function localeOf(api) {
  const i18n = api && api.i18n;
  return (i18n && (i18n.locale || (i18n.getLocale && i18n.getLocale()))) || 'en';
}

/** A date for the message body, in the interface language ("26 November 2026"). */
export function formatDate(iso, locale) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  try {
    return new Intl.DateTimeFormat(locale || 'en', { day: 'numeric', month: 'long', year: 'numeric' }).format(d);
  } catch {
    return d.toISOString().slice(0, 10);
  }
}

export function percent(done, total) {
  if (!total) return 0;
  return Math.max(0, Math.min(100, Math.round((done / total) * 100)));
}
