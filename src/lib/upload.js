// Uploads into filex with its staged, resumable protocol (docs/UPLOADS.md):
//
//   POST /api/files/upload/begin        {path, name, size}   -> {id, chunk_size}
//   PUT  /api/files/upload/{id}         Content-Range + chunk
//   POST /api/files/upload/{id}/commit                       -> {path, node_id}
//   DELETE /api/files/upload/{id}                            (abort)
//
// It works on every filex storage driver and keeps each request small: the
// webmail's proxy takes request bodies up to 100 MB, filex hands out 8 MiB
// chunks by default.

import { filexRequest, listFolder, ensureFolder, storages } from './client.js';
import { FilexError } from './errors.js';
import { childOf, folderSegments, freeName, joinAddress, safeFileName } from './paths.js';

const PROXY_BODY_LIMIT = 100 * 1024 * 1024;

function sliceOf(data, start, end) {
  if (typeof Blob !== 'undefined' && data instanceof Blob) return data.slice(start, end);
  const bytes = data instanceof Uint8Array ? data : new Uint8Array(data);
  return bytes.subarray(start, end);
}

function sizeOf(data) {
  if (typeof Blob !== 'undefined' && data instanceof Blob) return data.size;
  if (data instanceof ArrayBuffer) return data.byteLength;
  if (ArrayBuffer.isView(data)) return data.byteLength;
  return 0;
}

/**
 * The folder uploads go to: `<first storage>://<setting>`, made when missing.
 * Answers its filex address.
 */
export async function resolveFolder(api, base, setting) {
  const list = await storages(api, base);
  if (!list.length) throw new FilexError('forbidden', 'no storage this key can open');
  let folder = joinAddress(list[0], '');
  for (const segment of folderSegments(setting)) {
    folder = await ensureFolder(api, base, folder, segment);
  }
  return folder;
}

/** A name for `wanted` that nothing in `folder` has yet. */
export async function freeNameIn(api, base, folder, wanted) {
  const listing = await listFolder(api, base, folder);
  return freeName(safeFileName(wanted), listing.files.map((f) => f.basename));
}

/**
 * Uploads `data` (a Blob/File, an ArrayBuffer or a Uint8Array) as `name` into
 * `folder`. `onProgress(sent, total)` follows the chunks. Answers the filex
 * address of the new file.
 */
export async function uploadFile(api, base, folder, name, data, { onProgress, signal } = {}) {
  const total = sizeOf(data);
  const begin = await filexRequest(api, base, '/api/files/upload/begin', {
    method: 'POST',
    json: { path: folder, name, size: total },
    signal,
  });
  const id = begin && begin.id;
  if (!id) throw new FilexError('server', 'filex did not start the upload');
  const chunk = Math.min(Number(begin.chunk_size || begin.chunkSize) || 8 * 1024 * 1024, PROXY_BODY_LIMIT);
  const enc = encodeURIComponent(id);
  try {
    let offset = Number(begin.offset) || 0;
    if (onProgress) onProgress(offset, total);
    while (offset < total) {
      const end = Math.min(offset + chunk, total);
      await filexRequest(api, base, `/api/files/upload/${enc}`, {
        method: 'PUT',
        body: sliceOf(data, offset, end),
        headers: { 'Content-Range': `bytes ${offset}-${end - 1}/${total}`, 'Content-Type': 'application/octet-stream' },
        signal,
      });
      offset = end;
      if (onProgress) onProgress(offset, total);
    }
    const done = await filexRequest(api, base, `/api/files/upload/${enc}/commit`, { method: 'POST', signal });
    return done && done.path ? `${folder.split('://')[0]}://${String(done.path).replace(/^\/+/, '')}` : childOf(folder, name);
  } catch (err) {
    await filexRequest(api, base, `/api/files/upload/${enc}`, { method: 'DELETE' }).catch(() => {});
    throw err;
  }
}
