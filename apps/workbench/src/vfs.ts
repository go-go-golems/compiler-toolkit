// vfs.ts — files in memory, for ctk-c's #include in a browser: a map from absolute POSIX paths to text, and an include
// resolver over it with the rules of apps/c's resolve.ts (`"x.h"` next to the including file first, then the
// directories in order; `#include_next` searches the directories after the one the including file is in). Node-free.

import type { IncludeResolver } from '@go-go-golems/ctk-c';

/** files by absolute path ('/a/b.h'): a Map, or layers of them (layered) */
export interface FileMap {
  get(path: string): string | undefined;
}

/** the first layer that has a path wins */
export function layered(...layers: FileMap[]): FileMap {
  return { get: p => layers.reduce<string | undefined>((t, l) => t ?? l.get(p), undefined) };
}

/** a/b/../c → a/c; keeps a leading '/' */
export function normalize(path: string): string {
  const abs = path.startsWith('/');
  const out: string[] = [];
  for (const part of path.split('/')) {
    if (part === '' || part === '.') continue;
    if (part === '..') {
      if (out.length && out[out.length - 1] !== '..') out.pop();
      else if (!abs) out.push('..');
    } else out.push(part);
  }
  return (abs ? '/' : '') + out.join('/');
}

export const join = (...parts: string[]): string => normalize(parts.filter(Boolean).join('/'));

export function dirname(path: string): string {
  const k = path.lastIndexOf('/');
  return k < 0 ? '.' : k === 0 ? '/' : path.slice(0, k);
}

/**
 * `name` in the first of the directories that has it (a quoted name first next to `from`); for #include_next, in the
 * directories after the one `from` is in. The same search as apps/c's resolve.ts's searchDirs, over `files`.
 */
export function searchFiles(files: FileMap, name: string, angled: boolean, from: string, next: boolean | undefined, dirs: string[]): { path: string; text: string } | null {
  let cands = [...(angled || next ? [] : [dirname(from)]), ...dirs];
  if (next) {
    const at = cands.findIndex(d => from.startsWith(d.endsWith('/') ? d : d + '/'));
    cands = cands.slice(at + 1);
  }
  for (const d of cands) {
    const p = join(d, name);
    const text = files.get(p);
    if (text !== undefined) return { path: p, text };
  }
  return null;
}

/** a resolver over `files`: `dirs` (the -I directories), then `system` */
export function filesResolver(files: FileMap, dirs: string[], system: string[] = []): IncludeResolver {
  const all = [...dirs, ...system];
  return (name, angled, from, next) => searchFiles(files, name, angled, from, next, all);
}
