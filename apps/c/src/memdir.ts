// memdir.ts — a host directory as a MemFS and back (node): the interpreter's and the RV32 emulator's WASI host keep
// files in memory (wasi.ts), so a directory a program should see is loaded into a MemFS before the run and the MemFS
// written back after it. Only regular files and directories are loaded; a symbolic link is skipped, so a program sees
// nothing outside the directory, as with the native host's openat2 and wazero's mount.

import { lstatSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { memFS } from './wasi.ts';
import type { MemFS } from './wasi.ts';

/** the files and directories under `dir` as a MemFS */
export function loadDir(dir: string): MemFS {
  const fs = memFS();
  const walk = (at: string, rel: string) => {
    for (const name of readdirSync(at).sort()) {
      const p = join(at, name);
      const st = lstatSync(p);
      const r = rel ? `${rel}/${name}` : name;
      if (st.isDirectory()) {
        fs.mkdir(r);
        walk(p, r);
      } else if (st.isFile()) fs.write(r, new Uint8Array(readFileSync(p)));
    }
  };
  walk(dir, '');
  return fs;
}

/** make `dir` hold what the MemFS holds: its files and directories written, everything else under `dir` removed */
export function saveDir(fs: MemFS, dir: string): void {
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir, { recursive: true });
  for (const d of fs.dirs()) mkdirSync(join(dir, d), { recursive: true });
  for (const [p, data] of fs.files()) writeFileSync(join(dir, p), data);
}
