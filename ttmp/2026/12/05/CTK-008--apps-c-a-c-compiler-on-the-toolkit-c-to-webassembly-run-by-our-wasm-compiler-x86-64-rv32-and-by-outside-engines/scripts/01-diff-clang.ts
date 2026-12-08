// 01-diff-clang.ts — differential test: each C program compiled by ctk-c and by clang (--target=wasm32 -nostdlib,
// linked by rust-lld as apps/wasm/bench/build.ts finds it), both modules run on apps/wasm's interpreter with the
// test host (apps/c/src/host.ts), output and exit code compared. Both compilers see the same headers (apps/c/include
// and the program's directory), so a difference is a difference between the compilers.
//
//   node --conditions=ctk-source --stack-size=4000 <this file> [--goto-all] [-O0] [--keep DIR] [files.c …]
//
// Without files: every apps/c/test/programs/*.c. Exits 1 if any program differs or fails on either side.

import { execFileSync } from 'node:child_process';
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { compile } from '../../../../../../apps/c/src/index.ts';
import { fileResolver, INCLUDE_DIR } from '../../../../../../apps/c/src/resolve.ts';
import { run } from '../../../../../../apps/c/src/host.ts';
import { findRustLld } from '../../../../../../apps/wasm/bench/build.ts';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '../../../../../..');
const argv = process.argv.slice(2);
const gotoAll = argv.includes('--goto-all');
const o0 = argv.includes('-O0');
const keepAt = argv.indexOf('--keep');
const keep = keepAt >= 0 ? argv[keepAt + 1] : null;
let files = argv.filter((a, i) => !a.startsWith('-') && argv[i - 1] !== '--keep');
if (!files.length) {
  const dir = join(repo, 'apps/c/test/programs');
  files = readdirSync(dir).filter(f => f.endsWith('.c')).sort().map(f => join(dir, f));
}
const clang = process.env['CLANG'] ?? 'clang';
const lld = findRustLld();
const work = keep ?? mkdtempSync(join(tmpdir(), 'ctk-c-diff-'));
mkdirSync(work, { recursive: true });

function clangBuild(file: string): Uint8Array {
  const obj = join(work, basename(file, '.c') + '.clang.o');
  const wasm = join(work, basename(file, '.c') + '.clang.wasm');
  execFileSync(clang, ['--target=wasm32', '-O1', '-nostdlib', '-nostdinc', '-isystem', INCLUDE_DIR, '-fno-builtin', '-c', file, '-o', obj], { stdio: 'pipe' });
  execFileSync(lld, ['-flavor', 'wasm', '--no-entry', '--export=main', '--allow-undefined', '-o', wasm, obj], { stdio: 'pipe' });
  return new Uint8Array(readFileSync(wasm));
}

type Outcome = { ok: true; code: number; out: string } | { ok: false; err: string };
const attempt = (f: () => { code: number; out: string }): Outcome => {
  try {
    return { ok: true, ...f() };
  } catch (e) {
    return { ok: false, err: String((e as Error).message ?? e).split('\n')[0] };
  }
};

let bad = 0;
for (const file of files) {
  const name = basename(file);
  const ours = attempt(() => {
    const r = compile(readFileSync(file, 'utf8'), file, { resolve: fileResolver([]), gotoAll, opt: o0 ? 0 : 1 });
    if (keep) writeFileSync(join(work, basename(file, '.c') + '.ctk.wasm'), r.bytes);
    return run(r.bytes);
  });
  const theirs = attempt(() => run(clangBuild(file)));
  const same = ours.ok && theirs.ok && ours.code === theirs.code && ours.out === theirs.out;
  if (!same) bad++;
  const desc = (o: Outcome) => (o.ok ? `exit ${o.code}, ${o.out.length} bytes of output` : `FAILED: ${o.err}`);
  console.log(`${same ? 'same' : 'DIFF'}  ${name}${same ? `  (${desc(ours)})` : ''}`);
  if (!same) {
    console.log(`  ctk-c: ${desc(ours)}\n  clang: ${desc(theirs)}`);
    if (ours.ok && theirs.ok) {
      const a = ours.out.split('\n'),
        b = theirs.out.split('\n');
      for (let i = 0; i < Math.max(a.length, b.length); i++)
        if (a[i] !== b[i]) {
          console.log(`  first difference at line ${i + 1}:\n    ctk-c: ${a[i]}\n    clang: ${b[i]}`);
          break;
        }
    }
  }
}
if (!keep) rmSync(work, { recursive: true, force: true });
console.log(`\n${files.length - bad}/${files.length} programs behave the same${gotoAll ? ' (ctk-c with --goto-all)' : ''}`);
process.exitCode = bad ? 1 : 0;
