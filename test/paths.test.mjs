import { describe, expect, it } from 'vitest';
import { childOf, explorerUrl, folderSegments, freeName, joinAddress, normaliseServer, parentOf, safeFileName, splitAddress } from '../src/lib/paths.js';

describe('normaliseServer', () => {
  it('adds https and drops the trailing slash', () => {
    expect(normaliseServer('files.example.com/')).toBe('https://files.example.com');
  });
  it('keeps a base path', () => {
    expect(normaliseServer('https://example.com/filex/')).toBe('https://example.com/filex');
  });
  it('keeps plain http for a server on the LAN', () => {
    expect(normaliseServer('http://nas.lan:5212')).toBe('http://nas.lan:5212');
  });
  it('refuses other schemes and credentials in the URL', () => {
    expect(normaliseServer('ftp://x.example.com')).toBeNull();
    expect(normaliseServer('https://user:pw@x.example.com')).toBeNull();
    expect(normaliseServer('')).toBeNull();
  });
});

describe('addresses', () => {
  it('joins and splits storage addresses', () => {
    expect(joinAddress('Files', 'Mail attachments/2026')).toBe('Files://Mail attachments/2026');
    expect(joinAddress('Files', '')).toBe('Files://');
    expect(splitAddress('Files://a/b')).toEqual({ storage: 'Files', path: 'a/b' });
  });
  it('drops dot segments from a joined path', () => {
    expect(joinAddress('Files', '../a/./b')).toBe('Files://a/b');
  });
  it('finds the parent and a child', () => {
    expect(parentOf('Files://a/b.pdf')).toEqual({ folder: 'Files://a', name: 'b.pdf' });
    expect(parentOf('Files://b.pdf')).toEqual({ folder: 'Files://', name: 'b.pdf' });
    expect(childOf('Files://', 'x')).toBe('Files://x');
    expect(childOf('Files://a', 'x')).toBe('Files://a/x');
  });
  it('splits the folder setting into safe segments', () => {
    expect(folderSegments(' Mail attachments / 2026 ')).toEqual(['Mail attachments', '2026']);
    expect(folderSegments('../..//x')).toEqual(['x']);
  });
  it('builds the explorer address with each segment encoded', () => {
    expect(explorerUrl('https://f.example.com', 'Files://Mail attachments/50% #1')).toBe('https://f.example.com/drive/explore#Files/Mail%20attachments/50%25%20%231');
    expect(explorerUrl('https://f.example.com', 'Files://Docs', 'Files://Docs/a b.pdf')).toBe('https://f.example.com/drive/explore?select=Files%3A%2F%2FDocs%2Fa%20b.pdf#Files/Docs');
  });
});

describe('names', () => {
  it('numbers a taken name', () => {
    expect(freeName('a.pdf', ['A.PDF', 'a (2).pdf'])).toBe('a (3).pdf');
    expect(freeName('notes', ['notes'])).toBe('notes (2)');
    expect(freeName('new.txt', ['old.txt'])).toBe('new.txt');
  });
  it('cleans a file name', () => {
    expect(safeFileName('a/b\\c:d?.txt')).toBe('a_b_c_d_.txt');
    expect(safeFileName('..hidden')).toBe('hidden');
    expect(safeFileName('   ')).toBe('file');
    expect(safeFileName('çalışma raporu.pdf')).toBe('çalışma raporu.pdf');
  });
});
