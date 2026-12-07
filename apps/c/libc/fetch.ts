// libc/fetch.ts — the C library's pinned sources: wasi-libc (musl plus a WASI layer, with dlmalloc), libc-test, the
// test suite wasi-libc's CI runs a subset of, and compiler-rt, whose builtins the clang reference builds link
// (libc/reference.ts: clang's long double on wasm32 is binary128, done in software). `npm run libc:fetch` downloads each archive once into
// $CTK_THIRD_PARTY/archives (shared with apps/c/realworld and the spec data), checks its sha256, and extracts it into a
// new directory renamed into place when complete; anything there that is neither a regular file nor a directory is
// removed. Nothing in them is run: ctk-c reads the C sources, and the library build (libc/build.ts) lays the headers out
// itself; the clang reference (libc/reference.ts) compiles wasi-libc with its CMake build and compiler-rt's builtins
// with clang, for wasm32.
//
//   $CTK_WASI_LIBC_DIR, $CTK_LIBC_TEST_DIR,
//   $CTK_COMPILER_RT_DIR                      an extraction used as it is
//   $CTK_THIRD_PARTY/<name>/                  otherwise (default third-party directory: _third_party beside the
//                                             repository)
//
//   npm run libc:fetch -w apps/c              download (once), check and extract the three; prints the directories

import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export interface Pinned {
  name: string;
  url: string;
  archive: string;
  sha256: string;
  /** the archive's top directory, stripped on extraction */
  top: string;
  /** regular files in the extraction: checked */
  files: number;
  env: string;
}

/** wasi-libc at the newest wasi-sdk release tag at least 7 days old when pinned (2026-12-07; the tag's commit is of 2026-08-19) */
export const WASI_LIBC: Pinned = {
  name: 'wasi-libc-wasi-sdk-34',
  url: 'https://github.com/WebAssembly/wasi-libc/archive/refs/tags/wasi-sdk-34.tar.gz',
  archive: 'wasi-libc-wasi-sdk-34.tar.gz',
  sha256: '21bc47f96cf0eb535e532697dce4cdfdbc91f59223bdc00d8495d191888c5fe8',
  top: 'wasi-libc-wasi-sdk-34',
  files: 5491,
  env: 'CTK_WASI_LIBC_DIR',
};

/** libc-test at the commit wasi-libc's test/CMakeLists.txt pins (LIBC_TEST_COMMIT) */
export const LIBC_TEST: Pinned = {
  name: 'libc-test-18e28496',
  url: 'https://github.com/bytecodealliance/libc-test/archive/18e28496adee3d84fefdda6efcb9c5b8996a2398.tar.gz',
  archive: 'libc-test-18e28496adee3d84fefdda6efcb9c5b8996a2398.tar.gz',
  sha256: '5838fed9a3a46c845359e5bc18173624e431ce46eee6c645e49948c8578bc099',
  top: 'libc-test-18e28496adee3d84fefdda6efcb9c5b8996a2398',
  files: 937,
  env: 'CTK_LIBC_TEST_DIR',
};

/**
 * compiler-rt 18.1.8 (LLVM's last 18.x; clang 18 compiles it here, on uu and on bling). GitHub gives no digest for the
 * release's files: the archive was checked against its signature (compiler-rt-18.1.8.src.tar.xz.sig) with the keys of
 * https://releases.llvm.org/release-keys.asc in a keyring of its own, 2026-12-07: "Good signature from Tom Stellard
 * <tstellar@redhat.com>", key 474E 2231 6ABF 4785 A88C 6E8E A2C7 94A9 8641 9D8A (expired 2025; the signature is of
 * 2024-06-21); the sha256 here is that archive's.
 */
export const COMPILER_RT: Pinned = {
  name: 'compiler-rt-18.1.8',
  url: 'https://github.com/llvm/llvm-project/releases/download/llvmorg-18.1.8/compiler-rt-18.1.8.src.tar.xz',
  archive: 'compiler-rt-18.1.8.src.tar.xz',
  sha256: 'e054e99a9c9240720616e927cb52363abbc8b4f1ef0286bad3df79ec8fdf892f',
  top: 'compiler-rt-18.1.8.src',
  files: 4312,
  env: 'CTK_COMPILER_RT_DIR',
};

const REPO = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');

/** $CTK_THIRD_PARTY, or _third_party beside the repository */
export function thirdParty(): string {
  return process.env['CTK_THIRD_PARTY'] || join(REPO, '..', '_third_party');
}

/**
 * the C library as ctk-c's npm package ships it (libc/pack.ts, the package's prepack): `<name>/`, the pinned wasi-libc's
 * files that the library's members and headers are made from, with its licence files, and `ctk-c-libc-<key>/`, the
 * laid-out headers and the archive's index (libc/library.ts)
 */
export const SHIPPED = join(dirname(fileURLToPath(import.meta.url)), 'dist');

/** wasi-libc's sources for ctk-c's library: $CTK_WASI_LIBC_DIR when set, else the shipped copy, else the extraction in
 * $CTK_THIRD_PARTY (the clang reference, libc-test and the member check use the whole extraction: sourceDir) */
export function libcSourceDir(): string {
  if (process.env[WASI_LIBC.env]) return sourceDir(WASI_LIBC);
  const shipped = join(SHIPPED, WASI_LIBC.name);
  return existsSync(shipped) ? shipped : sourceDir(WASI_LIBC);
}

/** where an extraction is (it may not exist yet) */
export function pinnedDir(p: Pinned): string {
  return process.env[p.env] || join(thirdParty(), p.name);
}

/** the extraction's directory; throws, saying how to fetch it, when it is not there */
export function sourceDir(p: Pinned): string {
  const dir = pinnedDir(p);
  if (!existsSync(dir)) throw new Error(`no ${p.name} in ${dir}: run \`npm run libc:fetch -w apps/c\` (or set ${p.env})`);
  return dir;
}

function countFiles(dir: string): number {
  let n = 0;
  for (const f of readdirSync(dir)) {
    const p = join(dir, f);
    const st = lstatSync(p);
    if (st.isDirectory()) n += countFiles(p);
    else if (st.isFile()) n++;
    else rmSync(p, { force: true });
  }
  return n;
}

/** download (unless there), check and extract one archive; returns what happened, one line each */
export function fetchPinned(p: Pinned): string[] {
  const root = pinnedDir(p);
  if (existsSync(root)) return [`extracted already: ${root}`];
  const log: string[] = [];
  const archives = join(thirdParty(), 'archives');
  mkdirSync(archives, { recursive: true });
  const file = join(archives, p.archive);
  if (!existsSync(file)) {
    const part = `${file}.part`;
    rmSync(part, { force: true });
    execFileSync('curl', ['-fsSL', '--proto', '=https', '--proto-redir', '=https', '--max-redirs', '5', '--retry', '2', '-o', part, p.url], {
      stdio: ['ignore', 'ignore', 'inherit'],
    });
    renameSync(part, file);
    log.push(`downloaded ${p.url}`);
  }
  const got = createHash('sha256').update(readFileSync(file)).digest('hex');
  if (got !== p.sha256) {
    rmSync(file, { force: true });
    throw new Error(`${p.url}: sha256 ${got}, expected ${p.sha256}; the archive was deleted`);
  }
  log.push(`sha256 ok: ${file}`);
  const tmp = `${root}.tmp-${process.pid}`;
  rmSync(tmp, { recursive: true, force: true });
  try {
    mkdirSync(tmp, { recursive: true });
    // GNU tar refuses members with `..` and strips a leading `/`; no owners or permissions from the archive
    execFileSync('tar', ['-xf', file, '-C', tmp, '--no-same-owner', '--no-same-permissions', '--strip-components=1', p.top], {
      stdio: ['ignore', 'ignore', 'inherit'],
    });
    const n = countFiles(tmp);
    if (p.files && n !== p.files) throw new Error(`${p.archive}: ${n} files, expected ${p.files}`);
    log.push(`${p.name}: ${n} files`);
    mkdirSync(dirname(root), { recursive: true });
    renameSync(tmp, root);
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
  log.push(`extracted into ${root}`);
  return log;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  for (const p of [WASI_LIBC, LIBC_TEST, COMPILER_RT]) {
    for (const line of fetchPinned(p)) console.error(line);
    console.log(pinnedDir(p));
  }
}
