import { describe, expect, it } from 'vitest';
import { linkSnippet, safeLink } from '../src/lib/links.js';
import { translate } from './fake.mjs';

describe('linkSnippet', () => {
  const t = translate('en');

  it('escapes the file name in the HTML', () => {
    const s = linkSnippet(t, { name: '<b>x</b>.pdf', size: 2048, url: 'https://f.example.com/s/abc' }, 'en');
    expect(s.html).toContain('&lt;b&gt;x&lt;/b&gt;.pdf');
    expect(s.html).not.toContain('<b>x</b>');
    expect(s.html).toContain('href="https://f.example.com/s/abc"');
  });

  it('adds the expiry and the PIN', () => {
    const s = linkSnippet(t, { name: 'a.zip', size: 5 * 1024 * 1024, url: 'https://f.example.com/s/abc', expiresAt: '2026-11-26T12:00:00Z', pin: '12345678' }, 'en');
    expect(s.html).toContain('available until November 26, 2026');
    expect(s.html).toContain('PIN: 12345678');
    expect(s.text).toContain('a.zip (5 MB, available until November 26, 2026): https://f.example.com/s/abc');
    expect(s.text).toContain('PIN: 12345678');
  });

  it('speaks Turkish', () => {
    const s = linkSnippet(translate('tr'), { name: 'rapor.pdf', size: 1024, url: 'https://f.example.com/s/x', expiresAt: '2026-11-26T12:00:00Z' }, 'tr');
    expect(s.text).toContain('26 Kasım 2026 tarihine kadar açık');
  });

  it('puts no link that is not http(s)', () => {
    expect(safeLink('javascript:alert(1)')).toBe('');
    expect(linkSnippet(t, { name: 'x', size: 1, url: 'javascript:alert(1)' }, 'en')).toEqual({ html: '', text: '' });
  });
});

describe('formatSize', () => {
  it('writes numbers in the interface language', async () => {
    const { formatSize } = await import('../src/lib/format.js');
    expect(formatSize(11.1 * 1024, 'en')).toBe('11.1 KB');
    expect(formatSize(11.1 * 1024, 'tr')).toBe('11,1 KB');
    expect(formatSize(25 * 1024 * 1024, 'tr')).toBe('25 MB');
    expect(formatSize(700, 'en')).toBe('700 B');
  });
});
