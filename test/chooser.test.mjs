import { describe, expect, it } from 'vitest';
import { crumbsFor, sortEntries } from '../src/ui/chooser.js';

describe('chooser helpers', () => {
  it('builds breadcrumbs from the storage root down', () => {
    expect(crumbsFor('Files://Mail attachments/2026', 'filex')).toEqual([
      { id: '', label: 'filex' },
      { id: 'Files://', label: 'Files' },
      { id: 'Files://Mail attachments', label: 'Mail attachments' },
      { id: 'Files://Mail attachments/2026', label: '2026' },
    ]);
    expect(crumbsFor('', 'filex')).toEqual([{ id: '', label: 'filex' }]);
  });

  it('puts folders first, then names in natural order', () => {
    const out = sortEntries([
      { basename: 'b10.txt', type: 'file' },
      { basename: 'z', type: 'dir' },
      { basename: 'b2.txt', type: 'file' },
      { basename: 'a', kind: 'folder' },
    ]).map((e) => e.basename);
    expect(out).toEqual(['a', 'z', 'b2.txt', 'b10.txt']);
  });
});
