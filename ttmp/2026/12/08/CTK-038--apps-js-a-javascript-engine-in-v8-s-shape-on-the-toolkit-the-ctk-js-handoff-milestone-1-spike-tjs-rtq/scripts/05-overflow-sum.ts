// 05-overflow-sum.ts — tjs task 6's measurement: `sum` (apps/js/corpus/sum.js) compiled to x86-64 twice from one tree,
// with mid's overflow predicates selected as the operation and jo (`ovf`, compileMid's default), and expanded into sign
// tests as before this change (`expand`, overflowBranches: false). Each is linked with a C `bench_run(n)` that calls
// sum(65536) n times (65536 is the largest n whose sum fits in int32), and timed by apps/wasm's driver, bench-native.
//
//   node --conditions=ctk-source 05-overflow-sum.ts build --dir DIR
//   node --conditions=ctk-source 05-overflow-sum.ts run --dir DIR [--n 4000] [--calls 9] [--warmup 1] [--repeats 9] [--out FILE]
//
// build: the committed listing → ign → tjs → mid (lowerIntegers), mid's optimizer (as tier.ts runs it), then per variant
// compileMid (x86-64, C exports, bench_init) and cc; the driver; one call of each variant checked against the checksum
// computed from mid's interpreter. Each variant's sum is written beside it (DIR/<variant>.sum.s) and printed.
// run: `repeats` rounds; a round runs the driver once per variant, one after the other; the driver makes `warmup`
// untimed calls and `calls` timed ones and reports their median. The result has each variant's round medians, their
// median per bench_run call and per loop iteration (ns), and the variants' ratio.

import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { optimizeMid } from '@go-go-golems/ctk-mid';
import { compileMid } from '@go-go-golems/ctk-backend';
import { buildRuntime } from '@go-go-golems/ctk-wasm/native';
import { importProgram, lowerIntegers, translate } from '../../../../../../apps/js/src/index.ts';

const REPO = new URL('../../../../../../', import.meta.url).pathname;
const CC = process.env.CC || 'cc';
const ARG = 65536;
const VARIANTS = { ovf: true, expand: false } as const;
type Variant = keyof typeof VARIANTS;

const opt = (name: string, dflt?: string): string => {
  const i = process.argv.indexOf(name);
  if (i < 0 && dflt === undefined) throw new Error(`${name} is required`);
  return i < 0 ? dflt! : process.argv[i + 1];
};
const cmd = process.argv[2];
const DIR = opt('--dir');
const N = Number(opt('--n', '4000'));

/** the checksum bench_run(n) returns: acc = acc * 31 + sum(65536), as uint32 */
const checksum = (s: number, n: number) => {
  let acc = 0;
  for (let k = 0; k < n; k++) acc = (Math.imul(acc, 31) + s) >>> 0;
  return acc;
};

const BENCH_C = `#include <stdint.h>
int32_t sum(int32_t n);
uint32_t bench_run(uint32_t n) {
  uint32_t acc = 0;
  for (uint32_t k = 0; k < n; k++) acc = acc * 31u + (uint32_t)sum(${ARG});
  return acc;
}
`;

function driver(so: string, n: number, calls: number, warmup: number): { checksum: string; median_ns: number; times_ns: number[] } {
  const out = execFileSync(join(DIR, 'bench-native'), [so, String(n), '--runs', String(calls), '--warmup', String(warmup)], { encoding: 'utf8' });
  return JSON.parse(out.trim().split('\n').pop()!);
}

if (cmd === 'build') {
  mkdirSync(DIR, { recursive: true });
  const listing = readFileSync(join(REPO, 'apps/js/corpus/sum.listing'), 'utf8');
  const low = lowerIntegers(translate(importProgram(listing)).module);
  optimizeMid(low.ir);
  const run = (n: number) => (low.ir.run('sum', [n]) as number[])[0];
  if (run(10) !== 45) throw new Error(`sum(10) is ${run(10)} on the interpreter, not 45`);
  const s = run(ARG);
  if (s !== (ARG * (ARG - 1)) / 2) throw new Error(`sum(${ARG}) is ${s} on the interpreter`);
  buildRuntime(DIR);
  writeFileSync(join(DIR, 'bench.c'), BENCH_C);
  execFileSync(CC, ['-O2', '-o', join(DIR, 'bench-native'), join(REPO, 'apps/wasm/bench/driver/native.c'), '-ldl'], { stdio: 'inherit' });
  const i = low.names.indexOf('sum');
  for (const [v, overflowBranches] of Object.entries(VARIANTS)) {
    const { asm } = compileMid(low.shell, low.ir.clone(), { target: 'x64', cExports: true, initSymbol: 'bench_init', overflowBranches });
    const s_ = join(DIR, `${v}.s`), so = join(DIR, `${v}.so`);
    writeFileSync(s_, asm);
    execFileSync(CC, ['-O2', '-fPIC', '-shared', '-o', so, s_, join(DIR, 'bench.c'), `-L${DIR}`, '-lctkwasm', `-Wl,-rpath,${DIR}`, '-Wl,-z,noexecstack'], { stdio: 'inherit' });
    const lines = asm.split('\n');
    const from = lines.findIndex(l => l.startsWith(`__ctkw_f${i}:`));
    const text = lines.slice(from, lines.findIndex((l, k) => k > from && l.includes(`.size __ctkw_f${i},`))).join('\n');
    writeFileSync(join(DIR, `${v}.sum.s`), text + '\n');
    console.log(`== ${v}\n${text}`);
    const r = driver(so, 3, 1, 0);
    if (r.checksum !== String(checksum(s, 3))) throw new Error(`${v}: bench_run(3) is ${r.checksum}, the interpreter's sum gives ${checksum(s, 3)}`);
  }
  writeFileSync(join(DIR, 'sum.txt'), String(s));
  console.log(`build: ${Object.keys(VARIANTS).join(', ')} in ${DIR}; sum(${ARG}) = ${s} on both and on the interpreter`);
} else if (cmd === 'run') {
  const calls = Number(opt('--calls', '9')),
    warmup = Number(opt('--warmup', '1')),
    repeats = Number(opt('--repeats', '9'));
  const s = Number(readFileSync(join(DIR, 'sum.txt'), 'utf8'));
  const want = String(checksum(s, N));
  const rounds: Record<Variant, number[]> = { ovf: [], expand: [] };
  for (let r = 0; r < repeats; r++)
    for (const v of Object.keys(VARIANTS) as Variant[]) {
      const res = driver(join(DIR, `${v}.so`), N, calls, warmup);
      if (res.checksum !== want) throw new Error(`${v}: checksum ${res.checksum}, want ${want}`);
      rounds[v].push(res.median_ns);
    }
  const median = (xs: number[]) => {
    const s_ = [...xs].sort((a, b) => a - b);
    return s_.length % 2 ? s_[(s_.length - 1) / 2] : (s_[s_.length / 2 - 1] + s_[s_.length / 2]) / 2;
  };
  const per = (v: Variant) => {
    const m = median(rounds[v]);
    return { rounds_ns: rounds[v], median_ns: m, min_ns: Math.min(...rounds[v]), max_ns: Math.max(...rounds[v]), ns_per_iteration: m / (N * ARG), spread: Math.max(...rounds[v]) / Math.min(...rounds[v]) };
  };
  const result = { n: N, iterations_per_call: N * ARG, calls, warmup, repeats, checksum: want, ovf: per('ovf'), expand: per('expand'), expand_over_ovf: median(rounds.expand) / median(rounds.ovf) };
  const text = JSON.stringify(result, null, 2);
  console.log(text);
  const out = opt('--out', '');
  if (out) writeFileSync(out, text + '\n');
} else throw new Error('usage: 05-overflow-sum.ts build|run --dir DIR …');
