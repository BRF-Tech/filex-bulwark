// The two small pickers the plugin needs, drawn with the webmail's own Files
// components: "choose files" (attach from filex) and "choose a folder" (save
// to filex). Browsing filex itself is filex's own interface, added to the
// webmail as a Sidebar App; this stays a plain list on purpose.

import { createElement as h, useEffect, useMemo, useState } from 'react';
import { Alert, Breadcrumbs, DialogButtons, EmptyState, FileIcon, List, ListRow, Loading, Stack, Text } from '@plugin-host/ui';
import hostApi from '@plugin-host';
import { listFolder, serverBase, storages } from '../lib/client.js';
import { errorText } from '../lib/errors.js';
import { formatSize, localeOf } from '../lib/format.js';
import { joinAddress, splitAddress } from '../lib/paths.js';

const LAST_FOLDER_KEY = 'lastFolder';
export const ATTACH_LIMIT = 25 * 1024 * 1024;

const isFolder = (f) => f.type === 'dir' || f.kind === 'folder';

/** Breadcrumb items for an address; '' is the list of storages. */
export function crumbsFor(address, rootLabel) {
  const items = [{ id: '', label: rootLabel }];
  if (!address) return items;
  const { storage, path } = splitAddress(address);
  items.push({ id: joinAddress(storage, ''), label: storage });
  const segments = path.split('/').filter(Boolean);
  segments.forEach((segment, i) => {
    items.push({ id: joinAddress(storage, segments.slice(0, i + 1).join('/')), label: segment });
  });
  return items;
}

/** Folders first, then files, each by name. */
export function sortEntries(files) {
  return [...files].sort((a, b) => {
    if (isFolder(a) !== isFolder(b)) return isFolder(a) ? -1 : 1;
    return String(a.basename).localeCompare(String(b.basename), undefined, { numeric: true, sensitivity: 'base' });
  });
}

export function Chooser({ mode, onResult }) {
  const api = hostApi;
  const t = api.i18n.t;
  const [base, setBase] = useState('');
  const [rootStorages, setRootStorages] = useState([]);
  const [address, setAddress] = useState(null);
  const [entries, setEntries] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [picked, setPicked] = useState({});

  useEffect(() => {
    let live = true;
    (async () => {
      try {
        const b = await serverBase(api);
        const list = await storages(api, b);
        const last = await api.storage.get(LAST_FOLDER_KEY).catch(() => null);
        if (!live) return;
        setBase(b);
        setRootStorages(list);
        const lastStorage = typeof last === 'string' ? splitAddress(last).storage : '';
        if (lastStorage && list.includes(lastStorage)) setAddress(last);
        else setAddress(list.length === 1 ? joinAddress(list[0], '') : '');
      } catch (err) {
        if (live) {
          setError(errorText(t, err));
          setLoading(false);
        }
      }
    })();
    return () => { live = false; };
  }, [api, t]);

  useEffect(() => {
    if (address === null || !base) return undefined;
    let live = true;
    setLoading(true);
    setError('');
    (async () => {
      try {
        if (address === '') {
          if (live) setEntries(rootStorages.map((s) => ({ path: joinAddress(s, ''), basename: s, type: 'dir' })));
        } else {
          const r = await listFolder(api, base, address);
          if (live) setEntries(sortEntries(r.files.filter((f) => mode === 'file' || isFolder(f))));
        }
      } catch (err) {
        if (live) {
          setEntries([]);
          setError(errorText(t, err));
        }
      } finally {
        if (live) setLoading(false);
      }
    })();
    return () => { live = false; };
  }, [api, base, address, mode, rootStorages, t]);

  const chosen = useMemo(() => Object.values(picked), [picked]);
  const tooLarge = chosen.some((f) => Number(f.size) > ATTACH_LIMIT);

  function open(entry) {
    setAddress(entry.path);
    setPicked({});
  }

  function toggle(entry) {
    setPicked((p) => {
      const next = { ...p };
      if (next[entry.path]) delete next[entry.path];
      else next[entry.path] = { path: entry.path, name: entry.basename, size: Number(entry.size) || 0, type: entry.mime_type || '' };
      return next;
    });
  }

  function remember() {
    if (address) api.storage.set(LAST_FOLDER_KEY, address).catch(() => {});
  }

  function click(id) {
    if (id === 'cancel') {
      onResult(null);
      return;
    }
    remember();
    if (mode === 'folder') {
      onResult({ folder: address });
      return;
    }
    onResult({ action: id, files: chosen });
  }

  const buttons = mode === 'folder'
    ? [
      { id: 'cancel', label: t('common.cancel'), variant: 'secondary' },
      { id: 'here', label: t('chooser.saveHere'), disabled: !address },
    ]
    : [
      { id: 'cancel', label: t('common.cancel'), variant: 'secondary' },
      { id: 'link', label: t('chooser.link'), variant: 'secondary', disabled: chosen.length === 0 },
      { id: 'attach', label: chosen.length > 1 ? t('chooser.attachN', { n: chosen.length }) : t('chooser.attach'), disabled: chosen.length === 0 || tooLarge },
    ];

  const rows = entries.map((entry) => {
    const folder = isFolder(entry);
    const on = !!picked[entry.path];
    return h(ListRow, {
      key: entry.path,
      title: entry.basename,
      icon: h(FileIcon, { name: entry.basename, folder }),
      folder,
      meta: folder ? [] : [formatSize(entry.size, localeOf(api))],
      selected: on,
      checked: mode === 'file' && !folder ? on : undefined,
      onCheck: mode === 'file' && !folder ? () => toggle(entry) : undefined,
      checkLabel: t('chooser.select', { name: entry.basename }),
      onClick: folder ? () => open(entry) : (mode === 'file' ? () => toggle(entry) : undefined),
      disabled: !folder && mode !== 'file',
    });
  });

  return h(Stack, { gap: 3 },
    h(Breadcrumbs, { items: crumbsFor(address || '', t('chooser.root')), onSelect: (id) => open({ path: id }), label: t('chooser.where') }),
    error ? h(Alert, { tone: 'danger' }, error) : null,
    loading
      ? h(Loading, { label: t('chooser.loading') })
      : rows.length
        ? h(List, { label: t('chooser.where') }, rows)
        : (error ? null : h(EmptyState, { icon: 'folder', title: mode === 'folder' ? t('chooser.noFolders') : t('chooser.empty'), compact: true })),
    tooLarge ? h(Text, { tone: 'muted', size: 'xs' }, t('chooser.tooLarge', { size: formatSize(ATTACH_LIMIT, localeOf(api)) })) : null,
    h(DialogButtons, { buttons, onClick: click }));
}
