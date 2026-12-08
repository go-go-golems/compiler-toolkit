// 07-libc-expected-wasi.ts — write apps/c/test/libc/NAME.expected (and test/sjlj, test/native when given) from what
// each program does when clang compiles it against wasi-libc: the clang reference (apps/c/libc/reference.ts: the same
// pinned wasi-libc built by clang, compiler-rt's builtins), `--target=wasm32-wasip1 -std=gnu11 -O1 -fno-builtin`
// (gnu11: ctk-c defines no __STRICT_ANSI__ either; -fno-builtin: clang calls the library instead of folding a call at
// compile time, as ctk-c does), linked by rust-lld, run on ctk-c's native WASI host (apps/wasm's backend) in an empty
// directory with NAME.args and NAME.stdin. Before writing, the old expectation (gcc + glibc, CTK-008 scripts/10) and
// the new one are compared: the differences go to stdout as a unified diff, one section per program, for the record.
// Where ctk-c differs on purpose (its long double is double, clang's binary128), the expectation is ctk-c's: the lines
// in ON_PURPOSE replace the reference's, each with its reason.
//
//   node --conditions=ctk-source --stack-size=4000 <this file> [--dry-run] [files.c …]   (default: apps/c/test/libc/*.c)
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { clang, clangReference } from '../../../../../../apps/c/libc/reference.ts';
import { findRustLld } from '../../../../../../apps/c/realworld/build.ts';
import { buildWasiHost, compileNative, runNative } from '../../../../../../apps/c/src/native.ts';
import { formatRun, testArgs, testStdin } from '../../../../../../apps/c/test/libc-format.ts';

/** program → [the reference's line, ctk-c's line, why] */
const ON_PURPOSE: Record<string, [string, string, string][]> = {
  strtod: [
    [
      '[0x1.0000000000000801p0] 0x1.0000000000001p+0 - end+22 | 0x1p+0 -',
      '[0x1.0000000000000801p0] 0x1p+0 - end+22 | 0x1p+0 -',
      "musl's hexfloat keeps 13 fraction digits when LDBL_MANT_DIG is 53 and puts a sticky tail just over half an ulp at exactly half (CTK-018 scripts/05)",
    ],
  ],
};

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '../../../../../..');
const argv = process.argv.slice(2);
const dry = argv.includes('--dry-run');
let files = argv.filter(a => !a.startsWith('--')).map(f => resolve(f));
if (!files.length) {
  const dir = join(repo, 'apps/c/test/libc');
  files = readdirSync(dir).filter(f => f.endsWith('.c')).sort().map(f => join(dir, f));
}
const ref = await clangReference({ log: s => console.error(s) });
const host = buildWasiHost();
const work = mkdtempSync(join(tmpdir(), 'ctk-c-libc-expected-wasi-'));
const tmpOld = join(work, 'old'),
  tmpNew = join(work, 'new');
try {
  for (const file of files) {
    const name = basename(file, '.c');
    const obj = join(work, `${name}.o`),
      wasm = join(work, `${name}.wasm`),
      so = join(work, `${name}.so`);
    execFileSync(clang(), [...ref.cflags, '-std=gnu11', '-O1', '-fno-builtin', '-w', '-c', file, '-o', obj], { stdio: 'pipe' });
    execFileSync(findRustLld(), ['-flavor', 'wasm', '-z', 'stack-size=1048576', '-o', wasm, obj, ...ref.linkArgs], { stdio: 'pipe' });
    compileNative(new Uint8Array(readFileSync(wasm)), so);
    const root = mkdtempSync(join(work, `${name}-root-`));
    const r = runNative(host, so, testArgs(file), { dir: root, stdin: testStdin(file), timeout: 120000 });
    if (r.signal) throw new Error(`${name}: ${r.signal}`);
    let now = formatRun(r.stdout, r.stderr, r.code);
    for (const [theirs, ours, why] of ON_PURPOSE[name] ?? []) {
      if (!now.includes(theirs + '\n')) throw new Error(`${name}: the reference no longer prints ${JSON.stringify(theirs)}`);
      now = now.replace(theirs + '\n', ours + '\n');
      console.log(`## ${name}: ctk-c's line on purpose (${why}): ${ours}`);
    }
    const expFile = file.replace(/\.c$/, '.expected');
    const old = readFileSync(expFile, 'latin1');
    if (old === now) console.log(`## ${name}: unchanged`);
    else {
      writeFileSync(tmpOld, old, 'latin1');
      writeFileSync(tmpNew, now, 'latin1');
      const d = spawnSync('diff', ['-u', '--label', `${name} (gcc + glibc)`, '--label', `${name} (clang + wasi-libc)`, tmpOld, tmpNew], { encoding: 'latin1' });
      console.log(`## ${name}: changed\n${d.stdout}`);
      if (!dry) writeFileSync(expFile, now, 'latin1');
    }
  }
} finally {
  rmSync(work, { recursive: true, force: true });
}
