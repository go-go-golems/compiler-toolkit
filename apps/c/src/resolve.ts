// resolve.ts — files from the file system (node): #include ("x.h" next to the including file first, then the -I
// directories, then the C library's headers when hosted, then ctk-c's freestanding headers), and the C library's
// sources. The compiler proper takes any resolver and any list of sources.

import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { decodeSource } from './pp.ts';
import type { IncludeResolver } from './pp.ts';
import type { SourceFile } from './index.ts';

const APP = join(dirname(fileURLToPath(import.meta.url)), '..');
/** the freestanding headers (stddef.h, stdint.h, stdarg.h, …) */
export const INCLUDE_DIR = join(APP, 'include');
/** the C library: headers in libc/include, sources in libc/src */
export const LIBC_DIR = join(APP, 'libc');
export const LIBC_INCLUDE = join(LIBC_DIR, 'include');

/**
 * a resolver over `dirs`, then the system directories: `system` (a library's headers, as wasiLibc().include), else
 * the old libc's headers when hosted; then the freestanding headers
 */
export function fileResolver(dirs: string[], opts: { hosted?: boolean; system?: string[] } = {}): IncludeResolver {
  const sys = [...(opts.system ?? (opts.hosted ? [LIBC_INCLUDE] : [])), INCLUDE_DIR];
  return (name, angled, from, next) => searchDirs(name, angled, from, next, [...dirs, ...sys]);
}

/**
 * `name` in the first of the directories that has it (a quoted name first next to `from`); for #include_next, in the
 * directories after the one `from` is in (as GCC and clang: a header that wraps another of the same name)
 */
export function searchDirs(name: string, angled: boolean, from: string, next: boolean | undefined, dirs: string[]): { path: string; text: string } | null {
  let cands = [...(angled || next ? [] : [dirname(from)]), ...dirs];
  if (next) {
    const at = cands.findIndex(d => from.startsWith(d.endsWith('/') ? d : d + '/'));
    cands = cands.slice(at + 1);
  }
  for (const d of cands) {
    const p = join(d, name);
    if (existsSync(p)) return { path: p, text: decodeSource(readFileSync(p)) };
  }
  return null;
}

let libcCache: SourceFile[] | null = null;
/** the C library's sources (libc/src/*.c), read once per process */
export function libcSources(): SourceFile[] {
  if (!libcCache) {
    const dir = join(LIBC_DIR, 'src');
    libcCache = readdirSync(dir)
      .filter(f => f.endsWith('.c'))
      .sort()
      .map(f => ({ path: join(dir, f), text: readFileSync(join(dir, f), 'utf8') }));
  }
  return libcCache;
}
