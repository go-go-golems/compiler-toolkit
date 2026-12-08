// 23-pc-profile.ts — CTK-008 C3: where a benchmark's RV32 code spends its instructions. Runs an image of
// scripts/20-bench-images.ts on packages/rv32's emulator (no cycle model: retired instructions only) at the P4 n / --div,
// counts the instructions retired at each pc, and prints the functions by count and the hot instructions (at least
// --min of the hottest pc's count) in address order with their counts, so loops can be read with their trip counts.
//
//   node --conditions=ctk-source --stack-size=4000 <this file> IMAGE.img NAME [--div 8] [--min 0.02] [--top 400]

import { readFileSync } from 'node:fs';
import { disasm, readImage } from '@go-go-golems/rv32';
import { p4Benchmarks } from '../../../../../../apps/wasm/bench/p4.ts';
import { EmuRuntime, P4_LAYOUT } from '../../../../../../apps/wasm/src/backend/rv32/emu.ts';

const argv = process.argv.slice(2);
const opt = (k: string, d: string) => (argv.includes(k) ? argv[argv.indexOf(k) + 1]! : d);
const [file, name] = argv.filter((a, i) => !a.startsWith('--') && !argv[i - 1]?.startsWith('--'));
if (!file || !name) throw new Error('usage: 23-pc-profile.ts IMAGE.img NAME [--div 8] [--min 0.02] [--top 400]');
const b = p4Benchmarks.find(x => x.name === name);
if (!b) throw new Error(`unknown benchmark ${name}`);
const n = Math.max(1, Math.round(b.n / Number(opt('--div', '8'))));
const minFrac = Number(opt('--min', '0.02'));
const top = Number(opt('--top', '400'));

const bytes = new Uint8Array(readFileSync(file));
const rt = new EmuRuntime({ checks: false, layout: { ...P4_LAYOUT, code: [0x4b000000, 0x4c000000], mems: [0x48000000, 0x4b000000] } });
rt.stepLimit = 6e9;
const counts = new Map<number, number>();
const m = rt.m;
rt.exec = limit => {
  m.stopped = null;
  for (let k = 0; ; k++) {
    if (m.pc === 0xfffffffc) return (m.stopped = 'return');
    if (k >= limit) return (m.stopped = 'limit');
    counts.set(m.pc, (counts.get(m.pc) ?? 0) + 1);
    m.step();
    if (m.stopped !== null) return m.stopped;
  }
};
const inst = rt.instantiate(bytes, () => undefined);
const run = inst.exports.get('bench_run');
if (!run || run.kind !== 'func') throw new Error('no bench_run');
const [res] = rt.call(run.value, [BigInt(n)]);
const total = [...counts.values()].reduce((a, x) => a + x, 0);
console.log(`${name} n=${n}: ${total} instructions, result 0x${(res! & 0xffffffffn).toString(16)}`);

const code = readImage(bytes).code;
const base = inst.image.base;
const syms = [...inst.image.symbols].filter(([, a]) => a >= base && a < base + code.length).sort((x, y) => x[1] - y[1]);
const funcOf = (pc: number) => {
  let s = '?';
  for (const [k, a] of syms) if (a <= pc) s = k;
  return s;
};
const perFunc = new Map<string, number>();
let outside = 0;
for (const [pc, c] of counts) {
  if (pc < base || pc >= base + code.length) outside += c;
  else perFunc.set(funcOf(pc), (perFunc.get(funcOf(pc)) ?? 0) + c);
}
for (const [f, c] of [...perFunc].sort((x, y) => y[1] - x[1])) console.log(`  ${f.padEnd(28)} ${c.toString().padStart(12)}  ${((100 * c) / total).toFixed(1)}%`);
if (outside) console.log(`  ${'(runtime, helpers)'.padEnd(28)} ${outside.toString().padStart(12)}  ${((100 * outside) / total).toFixed(1)}%`);

const max = Math.max(...counts.values());
const lines = disasm(code, base);
let last = -1;
let shown = 0;
for (const l of lines) {
  const pc = parseInt(l.slice(0, 8), 16);
  const c = counts.get(pc) ?? 0;
  if (c < max * minFrac) continue;
  if (shown++ >= top) break;
  const i = lines.indexOf(l);
  if (last >= 0 && i !== last + 1) console.log('        ...');
  last = i;
  const sym = syms.find(([, a]) => a === pc);
  if (sym) console.log(`${sym[0]}:`);
  console.log(`${c.toString().padStart(10)}  ${l}`);
}
