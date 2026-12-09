// memdir.ts — a host directory as a MemFS and back (node): the interpreter's and the RV32 emulator's WASI host keep
// files in memory (wasi-host.ts), so a directory a program should see is loaded into a MemFS before the run and the MemFS
// written back after it. Only regular files and directories are loaded; a symbolic link (or a device, a socket…) is
// skipped, so a program sees nothing outside the directory, as with the native host's openat2.
//
// Writing back changes only what the program could see: a skipped entry stays on the host unless the program created
// a file or directory of the same name, which then replaces it (the link is removed, never followed).

import { lstatSync, mkdirSync, readdirSync, readFileSync, rmdirSync, rmSync, unlinkSync, writeFileSync } from 'node:fs';
import type { Stats } from 'node:fs';
import { join } from 'node:path';
import { memFS } from '@go-go-golems/ctk-wasm/wasi';
import type { MemFS } from '@go-go-golems/ctk-wasm/wasi';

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

const lstat = (p: string): Stats | null => {
  try {
    return lstatSync(p);
  } catch {
    return null;
  }
};

/**
 * Make what `dir` shows a program equal what the MemFS holds: regular files and directories the program removed are
 * removed, those it created or changed are written. Entries loadDir skips stay, unless a file or directory of the
 * program's takes their name.
 */
export function saveDir(fs: MemFS, dir: string): void {
  const files = fs.files();
  const dirs = new Set(fs.dirs());
  mkdirSync(dir, { recursive: true });
  // what the program removed: files first, then directories that are empty once those are gone (a directory that
  // still holds a skipped entry stays, unless a file of the program's replaces it below)
  const prune = (at: string, rel: string) => {
    for (const name of readdirSync(at)) {
      const p = join(at, name);
      const r = rel ? `${rel}/${name}` : name;
      const st = lstatSync(p);
      if (st.isDirectory()) {
        prune(p, r);
        if (!dirs.has(r) && readdirSync(p).length === 0) rmdirSync(p);
      } else if (st.isFile() && !files.has(r)) unlinkSync(p);
    }
  };
  prune(dir, '');
  // a real directory at r and at each directory on the way to it: anything else there (a link, a file) is replaced
  const ensureDir = (r: string) => {
    const parts = r.split('/');
    for (let k = 1; k <= parts.length; k++) {
      const p = join(dir, ...parts.slice(0, k));
      const st = lstat(p);
      if (st?.isDirectory()) continue;
      if (st) rmSync(p, { force: true });
      mkdirSync(p);
    }
  };
  for (const d of [...dirs].sort()) ensureDir(d);
  for (const [r, data] of files) {
    const at = r.lastIndexOf('/');
    if (at > 0) ensureDir(r.slice(0, at));
    const p = join(dir, r);
    const st = lstat(p);
    if (st && !st.isFile()) rmSync(p, { recursive: true, force: true });
    else if (st && st.size === data.length && readFileSync(p).equals(data)) continue;
    writeFileSync(p, data);
  }
}
