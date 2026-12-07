// libc/pack.ts — the C library for ctk-c's npm package (CTK-018, decision 2: the user chose to ship it), run as the
// package's prepack. It writes libc/dist (ignored by git, listed in package.json's files):
//
//   dist/<wasi-libc>/          the files of the pinned wasi-libc the library is made from: every member's source and
//                              every file its preprocessing reads there, the files libc/sysroot.ts lays out,
//                              and wasi-libc's licence files (MIT, Apache-2.0 with the LLVM exception, musl's
//                              COPYRIGHT, cloudlibc's BSD-2, musl-fts's BSD-3)
//   dist/ctk-c-libc-<key>/     the laid-out headers and the archive's index, built from that copy (libc/library.ts)
//
// ctk-c then finds both there (fetch.ts's libcSourceDir, library.ts's wasiLibc) before $CTK_THIRD_PARTY, and never
// builds the index on a user's machine while its key, a hash of ctk-c's own sources, matches. The pinned archive is
// downloaded and checked by sha256 first (fetch.ts) if it is not extracted yet. Checks, each fatal: the index built
// from the copy equals the one built from the whole extraction, and a hello world compiled in a fresh process, with
// an empty $CTK_THIRD_PARTY, uses the shipped copy.
//
//   node --conditions=ctk-source --stack-size=4000 libc/pack.ts      (npm pack runs it as prepack)

import { spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { decodeSource, preprocess } from '../src/front/pp.ts';
import { fetchPinned, pinnedDir, SHIPPED, WASI_LIBC } from './fetch.ts';
import { filesUnder, libraryMembers, OVERLAY_INCLUDE } from './library.ts';
import { memberDefines, memberResolver } from './members.ts';
import { sysrootHeaders, writeSysroot } from './sysroot.ts';

const APP = resolve(dirname(fileURLToPath(import.meta.url)), '..');

/** wasi-libc's licence files, relative to its root */
export const LICENCES = [
  'LICENSE',
  'LICENSE-MIT',
  'LICENSE-APACHE',
  'LICENSE-APACHE-LLVM',
  'libc-top-half/musl/COPYRIGHT',
  'libc-bottom-half/cloudlibc/LICENSE',
  'fts/musl-fts/COPYING',
];

/** the files of the extraction at `root` the library needs, relative to it, sorted */
export function neededFiles(root: string): string[] {
  const need = new Set<string>(LICENCES);
  // what libc/sysroot.ts reads to lay the headers out
  const sysroot = new Set<string>();
  sysrootHeaders(root, sysroot);
  for (const f of sysroot) need.add(relative(root, f));
  // the members' includes, resolved against the sysroot laid out from the whole extraction
  const tmp = mkdtempSync(join(tmpdir(), 'ctk-c-libc-pack-'));
  try {
    writeSysroot(root, join(tmp, 'include'));
    const system = [OVERLAY_INCLUDE, join(tmp, 'include')];
    for (const m of libraryMembers(root).members) {
      if (!m.spec) continue;
      need.add(m.spec.src);
      const { files } = preprocess(decodeSource(readFileSync(m.path)), m.path, { resolve: memberResolver(root, m.spec, system), defines: memberDefines(m.spec) });
      for (const f of files.keys()) {
        const r = relative(root, f);
        if (!r.startsWith('..')) need.add(r);
      }
    }
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
  return [...need].sort();
}

/** build the library's index and headers from wasi-libc at `root` in a fresh process, into $CTK_THIRD_PARTY = `tp` */
function buildIndex(root: string, tp: string): string {
  const r = spawnSync(process.execPath, ['--conditions=ctk-source', '--stack-size=4000', '--input-type=module', '-e', "import { wasiLibc } from './libc/library.ts'; console.log(wasiLibc().dir);"], {
    cwd: APP,
    env: { ...process.env, CTK_WASI_LIBC_DIR: root, CTK_THIRD_PARTY: tp },
    encoding: 'utf8',
  });
  if (r.status !== 0) throw new Error(`building the index from ${root}: ${r.stderr}`);
  return r.stdout.trim();
}

function du(dir: string): number {
  return filesUnder(dir, ['']).reduce((n, f) => n + (statSync(f).isFile() ? statSync(f).size : 0), 0);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  for (const l of fetchPinned(WASI_LIBC)) console.error(`libc/pack: ${l}`);
  const full = pinnedDir(WASI_LIBC);
  const files = neededFiles(full);
  rmSync(SHIPPED, { recursive: true, force: true });
  const src = join(SHIPPED, WASI_LIBC.name);
  for (const f of files) {
    mkdirSync(dirname(join(src, f)), { recursive: true });
    copyFileSync(join(full, f), join(src, f));
  }
  console.error(`libc/pack: ${files.length} files of ${WASI_LIBC.name} copied (${du(src)} bytes)`);
  const work = mkdtempSync(join(tmpdir(), 'ctk-c-libc-pack-'));
  try {
    const fromFull = buildIndex(full, join(work, 'full'));
    const fromCopy = buildIndex(src, join(work, 'copy'));
    const name = relative(join(work, 'copy'), fromCopy);
    if (relative(join(work, 'full'), fromFull) !== name) throw new Error(`two keys: ${fromFull} and ${fromCopy}`);
    if (!readFileSync(join(fromFull, 'index.json')).equals(readFileSync(join(fromCopy, 'index.json'))))
      throw new Error('the index built from the copy differs from the one built from the whole extraction');
    renameSync(fromCopy, join(SHIPPED, name));
    console.error(`libc/pack: ${name} (headers and index, ${du(join(SHIPPED, name))} bytes), the same index as from the whole extraction`);
    // a hello world in a fresh process that may not build anything in $CTK_THIRD_PARTY
    const empty = join(work, 'empty');
    mkdirSync(empty);
    writeFileSync(join(work, 'hello.c'), '#include <stdio.h>\nint main(void) { printf("hello %g\\n", 0.5); return 0; }\n');
    const env: Record<string, string | undefined> = { ...process.env, CTK_THIRD_PARTY: empty };
    delete env[WASI_LIBC.env];
    const r = spawnSync(process.execPath, ['--conditions=ctk-source', '--stack-size=4000', 'src/cli.ts', join(work, 'hello.c'), '-o', join(work, 'hello.wasm')], { cwd: APP, env, encoding: 'utf8' });
    if (r.status !== 0 || !existsSync(join(work, 'hello.wasm'))) throw new Error(`hello world with the shipped library: ${r.stderr}`);
    if (filesUnder(empty, ['']).length) throw new Error(`hello world wrote into an empty $CTK_THIRD_PARTY: the shipped library was not used`);
    console.error(`libc/pack: hello world compiled with the shipped library; libc/dist ${du(SHIPPED)} bytes`);
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
}
