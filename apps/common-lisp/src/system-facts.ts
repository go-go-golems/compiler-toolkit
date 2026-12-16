import { createHash } from 'node:crypto';
import { coordinates, type FileSystem } from './world/files.ts';
import { storageLengthLimit } from './world/heap.ts';
import { parse } from './world/pathnames.ts';

export function digest(input: string | Uint8Array) {
  return createHash('sha256').update(input).digest('hex');
}

/** All source and object access is relative to the Session's provider.
 * Use the same physical pathname rules as CL:OPEN. */
export function bytes(fs: FileSystem, path: string) {
  const file = fs.open(coordinates(parse(path)), { input: true, output: false, exists: null, missing: null });
  if (!file) return;
  try {
    const size = file.size();
    if (!Number.isSafeInteger(size) || size < 0 || size >= storageLengthLimit)
      throw Error('system input exceeds the storage limit');
    const data = new Uint8Array(size);
    for (let at = 0; at < size;) {
      const n = file.read(at, data.subarray(at));
      if (!n) throw Error('system input ended early at ' + path);
      at += n;
    }
    return data;
  } finally { file.close(false); }
}
