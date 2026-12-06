// 14-libc-clang.ts — the C library and its test programs compiled by clang instead of ctk-c: every libc source and
// every program in apps/c/test/libc compiled by clang (--target=wasm32 -O1 -mbulk-memory, the library's and apps/c's
// headers only), linked by rust-lld into a WASI command (crt1.c's _start), run on apps/wasm's interpreter, and
// compared with the same program built by ctk-c and with its .expected (gcc + glibc). It checks two things: that
// the library is portable C a second compiler accepts, and that ctk-c compiles the library and the programs as clang
// does (a difference is a bug in one of them, or a program relying on unspecified behaviour).
//
//   node --conditions=ctk-source --stack-size=4000 <this file> [--keep DIR] [--fno-builtin] [programs.c …]
//
// --fno-builtin compiles the programs with -fno-builtin too (clang then calls the library instead of folding a
// call such as fmax(-0.0, 0.0) at compile time).

import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { compileProgram } from '../../../../../../apps/c/src/index.ts';
import { fileResolver, INCLUDE_DIR, libcSources } from '../../../../../../apps/c/src/resolve.ts';
import { runWasi } from '../../../../../../apps/c/src/wasi.ts';
import { formatRun, testArgs, testStdin } from '../../../../../../apps/c/test/libc-format.ts';
import { findRustLld } from '../../../../../../apps/wasm/bench/build.ts';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '../../../../../..');
const LIBC = join(repo, 'apps/c/libc');
const argv = process.argv.slice(2);
const keepAt = argv.indexOf('--keep');
const keep = keepAt >= 0 ? argv[keepAt + 1] : null;
let files = argv.filter((a, i) => !a.startsWith('-') && argv[i - 1] !== '--keep').map(f => resolve(f));
if (!files.length) {
  const dir = join(repo, 'apps/c/test/libc');
  files = readdirSync(dir).filter(f => f.endsWith('.c')).sort().map(f => join(dir, f));
}
const clang = process.env['CLANG'] ?? 'clang';
const lld = findRustLld();
const work = keep ?? mkdtempSync(join(tmpdir(), 'ctk-c-libc-clang-'));
mkdirSync(work, { recursive: true });

const cflags = ['--target=wasm32', '-O1', '-mbulk-memory', '-nostdlib', '-nostdinc', '-isystem', join(LIBC, 'include'), '-isystem', INCLUDE_DIR, '-w'];
const cc = (src: string, obj: string, extra: string[] = []) => execFileSync(clang, [...cflags, ...extra, '-c', src, '-o', obj], { stdio: 'pipe' });

// the library, compiled once (-fno-builtin: clang must not turn the library's own loops into calls of itself)
const libObjs: string[] = [];
let libFailed = 0;
for (const f of readdirSync(join(LIBC, 'src')).filter(f => f.endsWith('.c')).sort()) {
  const obj = join(work, `libc-${basename(f, '.c')}.o`);
  try {
    cc(join(LIBC, 'src', f), obj, ['-fno-builtin']);
    libObjs.push(obj);
  } catch (e) {
    libFailed++;
    console.log(`clang rejects libc/src/${f}:\n${String((e as { stderr?: Buffer }).stderr ?? e).trim()}`);
  }
}
console.log(`libc: ${libObjs.length} sources compiled by clang${libFailed ? `, ${libFailed} rejected` : ''}`);

const libc = libcSources();
const resolveInc = fileResolver([], { hosted: true });
let bad = 0;
for (const file of files) {
  const name = basename(file, '.c');
  const args = testArgs(file);
  const stdin = testStdin(file);
  const expected = readFileSync(file.replace(/\.c$/, '.expected'), 'latin1');
  const runOn = (bytes: Uint8Array) => {
    const r = runWasi(bytes, { args, stdin });
    return formatRun(r.stdout, r.stderr, r.code);
  };
  let ours: string, theirs: string;
  try {
    ours = runOn(compileProgram([{ path: file, text: readFileSync(file, 'utf8') }], { resolve: resolveInc, libc }).bytes);
  } catch (e) {
    ours = `ctk-c failed: ${(e as Error).message.split('\n')[0]}`;
  }
  try {
    const obj = join(work, `${name}.o`);
    const wasm = join(work, `${name}.clang.wasm`);
    cc(file, obj, argv.includes('--fno-builtin') ? ['-fno-builtin'] : []);
    execFileSync(lld, ['-flavor', 'wasm', '-z', 'stack-size=1048576', '-o', wasm, obj, ...libObjs], { stdio: 'pipe' });
    theirs = runOn(new Uint8Array(readFileSync(wasm)));
  } catch (e) {
    theirs = `clang build failed: ${String((e as { stderr?: Buffer }).stderr ?? (e as Error).message).trim().split('\n')[0]}`;
  }
  const same = ours === theirs && ours === expected;
  if (!same) bad++;
  console.log(`${same ? 'same' : 'DIFF'}  ${name}${same ? '' : `  ctk-c ${ours === expected ? 'matches' : 'differs from'} glibc, clang ${theirs === expected ? 'matches' : 'differs from'} glibc`}`);
  if (!same) {
    const a = ours.split('\n'),
      b = theirs.split('\n'),
      c = expected.split('\n');
    let shown = 0;
    for (let i = 0; i < Math.max(a.length, b.length, c.length) && shown < 6; i++)
      if (a[i] !== b[i] || a[i] !== c[i]) {
        console.log(`  line ${i + 1}:\n    ctk-c: ${a[i]}\n    clang: ${b[i]}\n    glibc: ${c[i]}`);
        shown++;
      }
  }
}
if (!keep) rmSync(work, { recursive: true, force: true });
console.log(`\n${files.length - bad}/${files.length} programs: ctk-c + libc, clang + libc and gcc + glibc agree`);
process.exitCode = bad || libFailed ? 1 : 0;
