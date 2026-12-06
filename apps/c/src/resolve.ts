// resolve.ts — #include from the file system (node): "x.h" next to the including file first, then the -I
// directories, then ctk-c's own freestanding headers (apps/c/include). The compiler proper takes any resolver.

import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { IncludeResolver } from './pp.ts';

export const INCLUDE_DIR = join(dirname(fileURLToPath(import.meta.url)), '..', 'include');

export function fileResolver(dirs: string[]): IncludeResolver {
  return (name, angled, from) => {
    const cands = [...(angled ? [] : [dirname(from)]), ...dirs, INCLUDE_DIR];
    for (const d of cands) {
      const p = join(d, name);
      if (existsSync(p)) return { path: p, text: readFileSync(p, 'utf8') };
    }
    return null;
  };
}
