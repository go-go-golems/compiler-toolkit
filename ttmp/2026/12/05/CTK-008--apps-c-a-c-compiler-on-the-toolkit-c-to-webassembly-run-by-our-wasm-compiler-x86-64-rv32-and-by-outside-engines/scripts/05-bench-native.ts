// 05-bench-native.ts — the 13 benchmarks through apps/wasm's x86-64 backend: ctk-c's module and clang's (the bench's
// own flags) each compiled to assembler text and a shared object (compileToSo, linked with the runtime by cc), loaded
// by a small driver (05-native-driver.c) that prints bench_run(n) once. Compares the checksums, and from the .s
// counts the instructions of each module and of its innermost loops (a label and a later branch back to it, with no
// other such loop inside). Nothing is timed.
//
//   node --conditions=ctk-source --stack-size=4000 <this file> [--n interp|full] [--keep DIR] [names…]

import { execFileSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { compile } from '../../../../../../apps/c/src/index.ts';
import { fileResolver } from '../../../../../../apps/c/src/resolve.ts';
import { buildRuntime, compileToSo } from '../../../../../../apps/wasm/src/native/build.ts';
import { findRustLld } from '../../../../../../apps/wasm/bench/build.ts';
import { benchmarks } from '../../../../../../apps/wasm/bench/benchmarks.ts';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '../../../../../..');
const src = join(repo, 'apps/wasm/bench/src');
const argv = process.argv.slice(2);
const opt = (f: string) => (argv.includes(f) ? argv[argv.indexOf(f) + 1] : undefined);
const which = opt('--n') ?? 'full';
const keep = opt('--keep');
const names = argv.filter((a, i) => !a.startsWith('-') && !['--n', '--keep'].includes(argv[i - 1]));
const work = keep ?? mkdtempSync(join(tmpdir(), 'ctk-c-native-'));
mkdirSync(work, { recursive: true });
const lib = buildRuntime(join(work, 'lib'));
const driver = join(work, 'driver');
execFileSync(process.env['CC'] ?? 'cc', ['-O2', '-o', driver, join(here, '05-native-driver.c'), '-ldl'], { stdio: 'inherit' });
const lld = findRustLld();

/** instruction lines of a function body in the backend's .s (labels, directives and blank lines are not) */
const isInstr = (l: string) => /^\s+[a-z]/.test(l) && !/^\s+\./.test(l);

/** the static instruction count of the module's code, and of each innermost loop */
function loops(asm: string): { total: number; inner: number[] } {
  const lines = asm.split('\n');
  const end = lines.findIndex(l => l.startsWith('__ctkw_text_end'));
  const text = lines.slice(0, end < 0 ? lines.length : end);
  const total = text.filter(isInstr).length;
  const labelAt = new Map<string, number>();
  text.forEach((l, i) => {
    const m = /^(\.L[\w.]+|__ctkw_\w+):/.exec(l);
    if (m) labelAt.set(m[1], i);
  });
  const found: [number, number][] = [];
  text.forEach((l, i) => {
    const m = /^\s+j[a-z]*\s+(\S+)\s*$/.exec(l);
    if (!m) return;
    const at = labelAt.get(m[1]);
    if (at !== undefined && at < i) found.push([at, i]);
  });
  const innermost = found.filter(([a, b]) => !found.some(([c, d]) => (c > a || d < b) && c >= a && d <= b && !(c === a && d === b)));
  const inner = innermost.map(([a, b]) => text.slice(a, b + 1).filter(isInstr).length).sort((x, y) => x - y);
  return { total, inner };
}

let bad = 0;
const rows: string[] = [];
console.log('benchmark      n            ctk-c native          clang native          .s instrs ctk-c/clang  innermost loops ctk-c | clang');
for (const b of benchmarks) {
  if (names.length && !names.includes(b.name)) continue;
  const n = which === 'interp' ? b.nInterp : b.n;
  const file = join(src, `${b.name}.c`);
  const ours = compile(readFileSync(file, 'utf8'), file, { resolve: fileResolver([]) }).bytes;
  const obj = join(work, `${b.name}.o`),
    cw = join(work, `${b.name}.clang.wasm`);
  execFileSync(process.env['CLANG'] ?? 'clang', ['--target=wasm32', '-O2', '-nostdlib', '-c', file, '-o', obj], { stdio: 'pipe' });
  execFileSync(lld, ['-flavor', 'wasm', '--no-entry', '--export=bench_run', '-o', cw, obj], { stdio: 'pipe' });
  const theirs = new Uint8Array(readFileSync(cw));
  const res: { sum: string; total: number; inner: number[] }[] = [];
  for (const [tag, bytes] of [['ctk', ours], ['clang', theirs]] as const) {
    const so = join(work, `${b.name}.${tag}.so`);
    const c = compileToSo(bytes, so, lib, { cExports: true, initSymbol: 'bench_init', name: `${b.name}-${tag}` });
    let sum: string;
    try {
      sum = execFileSync(driver, [so, String(n), b.result], { encoding: 'utf8' }).trim();
    } catch (e) {
      sum = `ERROR ${String((e as Error).message).split('\n')[0]}`;
    }
    res.push({ sum, ...loops(c.asm) });
  }
  const same = res[0].sum === res[1].sum;
  if (!same) bad++;
  const line = `${b.name.padEnd(14)} ${String(n).padEnd(12)} ${res[0].sum.padEnd(21)} ${res[1].sum.padEnd(21)} ${`${res[0].total}/${res[1].total}`.padStart(21)}  [${res[0].inner.join(' ')}] | [${res[1].inner.join(' ')}]${same ? '' : '   DIFF'}`;
  console.log(line);
  rows.push(line);
}
if (!keep) rmSync(work, { recursive: true, force: true });
console.log(bad ? `\n${bad} benchmark(s) differ` : '\nall native checksums equal clang\'s');
process.exitCode = bad ? 1 : 0;
