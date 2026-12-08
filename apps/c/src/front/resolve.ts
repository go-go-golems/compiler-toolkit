// resolve.ts — headers from the file system (node): #include ("x.h" next to the including file first, then the -I
// directories, then the system directories: a C library's headers, then ctk-c's freestanding ones). The compiler
// proper takes any resolver; libc/library.ts's hosted() gives wasi-libc's.

import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { decodeSource } from './pp.ts';
import type { IncludeResolver } from './pp.ts';

const APP = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
/** the freestanding headers (stddef.h, stdint.h, stdarg.h, …) */
export const INCLUDE_DIR = join(APP, 'include');

/** a resolver over `dirs`, then the system directories: `system` (a library's headers, as wasiLibc().include), then the freestanding headers */
export function fileResolver(dirs: string[], opts: { system?: string[] } = {}): IncludeResolver {
  const sys = [...(opts.system ?? []), INCLUDE_DIR];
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
