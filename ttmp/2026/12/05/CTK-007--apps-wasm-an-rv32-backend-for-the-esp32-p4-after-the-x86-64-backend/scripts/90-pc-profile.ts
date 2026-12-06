// 90-pc-profile.ts — CTK-007 R5: where a benchmark's instructions go. Compiles the P4-sized module with the current
// RV32 backend (RV32_OPT as script 81), runs bench_run(n) on the emulator (no cycle model), counts executed
// instructions per pc, and prints the code of every function as a listing with each instruction's count, the
// hottest first by function. Only instructions executed at least --min times (default 1/1000 of the total) are kept.
//   node --conditions=ctk-source 90-pc-profile.ts NAME [--div D] [--min K]
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { disasm } from '@go-go-golems/rv32';
import { p4Benchmarks } from '../../../../../../apps/wasm/bench/p4.ts';
import { compileRv32Image } from '../../../../../../apps/wasm/src/backend/rv32/compile.ts';
import { EmuRuntime } from '../../../../../../apps/wasm/src/backend/rv32/emu.ts';

const here = fileURLToPath(new URL('.', import.meta.url));
const root = resolve(here, '../../../../../..');
const argv = process.argv.slice(2);
const opt = (k: string, d: string) => (argv.includes(k) ? argv[argv.indexOf(k) + 1]! : d);
const name = argv[0]!;
const div = Number(opt('--div', '8'));
const b = p4Benchmarks.find(x => x.name === name)!;
const n = Math.max(1, Math.round(b.n / div));
const compileOpts = process.env['RV32_OPT'] ? JSON.parse(process.env['RV32_OPT']) : {};
const out = compileRv32Image(new Uint8Array(readFileSync(join(root, 'apps/wasm/p4/build/wasm', `${name}.wasm`))), compileOpts);
const rt = new EmuRuntime({ checks: false });
rt.stepLimit = 6e9;
const counts = new Map<number, number>();
const m = rt.m as any;
const step = m.step.bind(m);
m.step = () => {
  step();
  counts.set(m.lastPc, (counts.get(m.lastPc) ?? 0) + 1);
};
const inst = rt.instantiate(out.image, () => undefined) as any;
const run = inst.exports.get('bench_run');
const [res] = rt.call(run.value, [BigInt(n)]);
const total = [...counts.values()].reduce((a, x) => a + x, 0);
const min = Number(opt('--min', String(Math.ceil(total / 1000))));
const base: number = inst.image.base;
const a = out.assembled;
const syms = [...a.symbols].sort((p, q) => p[1] - q[1]);
const fns = syms.map(([s, at], k) => {
  const from = at - a.base, to = k + 1 < syms.length ? syms[k + 1]![1] - a.base : a.text;
  let sum = 0;
  for (let p = from; p < to; p++) sum += counts.get(base + p) ?? 0;
  return { s, from, to, sum };
}).sort((x, y) => y.sum - x.sum);
console.log(`${name} n=${n}: ${total} instructions, result ${res}`);
for (const f of fns) {
  if (f.sum < min) continue;
  console.log(`\n${f.s}: ${f.sum} (${((100 * f.sum) / total).toFixed(1)} %)`);
  for (const line of disasm(a.bytes, a.base, { from: f.from, to: f.to })) {
    const pc = parseInt(line, 16) - a.base + base;
    const c = counts.get(pc) ?? 0;
    if (c >= min) console.log(`${String(c).padStart(11)}  ${line}`);
  }
}
