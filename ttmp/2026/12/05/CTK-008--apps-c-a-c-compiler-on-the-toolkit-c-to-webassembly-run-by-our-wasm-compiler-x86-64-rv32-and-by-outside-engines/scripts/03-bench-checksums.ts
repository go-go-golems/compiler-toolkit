// 03-bench-checksums.ts — the 13 benchmarks of apps/wasm/bench (sources unchanged), compiled by ctk-c and by clang
// (the bench's own flags: --target=wasm32 -O2 -nostdlib, rust-lld --no-entry --export=bench_run), each run on
// apps/wasm's interpreter as bench_run(n) at the interpreter's n (benchmarks.ts nInterp, or n / --div), checksums
// compared. Also prints module sizes. Nothing is timed.
//
//   node --conditions=ctk-source --stack-size=4000 <this file> [--div K] [--keep DIR] [names…]

import { execFileSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { compile } from '../../../../../../apps/c/src/index.ts';
import { fileResolver } from '../../../../../../apps/c/src/resolve.ts';
import { compile as compileWasm, instantiate } from '../../../../../../apps/wasm/src/index.ts';
import { findRustLld } from '../../../../../../apps/wasm/bench/build.ts';
import { benchmarks } from '../../../../../../apps/wasm/bench/benchmarks.ts';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '../../../../../..');
const src = join(repo, 'apps/wasm/bench/src');
const argv = process.argv.slice(2);
const opt = (f: string) => (argv.includes(f) ? argv[argv.indexOf(f) + 1] : undefined);
const div = Number(opt('--div') ?? 1);
const keep = opt('--keep');
const names = argv.filter((a, i) => !a.startsWith('-') && !['--div', '--keep'].includes(argv[i - 1]));
const work = keep ?? mkdtempSync(join(tmpdir(), 'ctk-c-bench-'));
mkdirSync(work, { recursive: true });
const lld = findRustLld();

const runBench = (bytes: Uint8Array, n: number): string => {
  const inst = instantiate(compileWasm(bytes));
  const r = inst.invoke('bench_run', [n]);
  return String(r[0]);
};

let bad = 0;
console.log('benchmark      n        ctk-c checksum        clang checksum        ctk-c bytes  clang bytes');
for (const b of benchmarks) {
  if (names.length && !names.includes(b.name)) continue;
  const file = join(src, `${b.name}.c`);
  const n = Math.max(1, Math.floor(b.nInterp / div));
  const ours = compile(readFileSync(file, 'utf8'), file, { resolve: fileResolver([]) }).bytes;
  const obj = join(work, `${b.name}.o`),
    cw = join(work, `${b.name}.clang.wasm`);
  execFileSync(process.env['CLANG'] ?? 'clang', ['--target=wasm32', '-O2', '-nostdlib', '-c', file, '-o', obj], { stdio: 'pipe' });
  execFileSync(lld, ['-flavor', 'wasm', '--no-entry', '--export=bench_run', '-o', cw, obj], { stdio: 'pipe' });
  const theirs = new Uint8Array(readFileSync(cw));
  if (keep) writeFileSync(join(work, `${b.name}.ctk.wasm`), ours);
  let a: string, c: string;
  try {
    a = runBench(ours, n);
  } catch (e) {
    a = `ERROR ${(e as Error).message.split('\n')[0]}`;
  }
  c = runBench(theirs, n);
  const same = a === c;
  if (!same) bad++;
  console.log(
    `${b.name.padEnd(14)} ${String(n).padEnd(8)} ${a.padEnd(21)} ${c.padEnd(21)} ${String(ours.length).padStart(11)}  ${String(theirs.length).padStart(11)}${same ? '' : '   DIFF'}`,
  );
}
if (!keep) rmSync(work, { recursive: true, force: true });
console.log(bad ? `\n${bad} benchmark(s) differ` : '\nall checksums equal clang\'s');
process.exitCode = bad ? 1 : 0;
