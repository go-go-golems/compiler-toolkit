// 83-f64-microbench.ts — CTK-007 R4: what one call of each f64 helper costs, on the P4 cycle model and (with
// `p4.ts ours`) on the board, to calibrate the model's f64 costs. The model runs the toolchain's libgcc and newlib
// (helpers-lib.ts); the board runs the ROM's libgcc and the firmware's libm, which R3 found much faster (the model was
// 1.6-2.0x high on the f64 benchmarks).
//
// Each kernel is a Wasm module whose bench_run(n) loops n times over one f64 operation in a dependency chain (the
// result feeds the next iteration), with an i32 counter and a result that depends on every iteration. `base` is the
// same loop without the f64 operation. Cycles per call = (kernel - base) / n.
//
//   node --conditions=ctk-source 83-f64-microbench.ts build      writes apps/wasm/p4/build/ours/f64-KERNEL.img (and
//                                                               .wasm), compiled by the working tree's backend
//   node --conditions=ctk-source 83-f64-microbench.ts model [N]  runs each image on the model at n = N (default 20000):
//                                                               cycles, instret, cycles per iteration and per call
//   node --conditions=ctk-source 83-f64-microbench.ts board FILE    parses `p4.ts ours f64-K N` outputs (FILE: the
//                                                               log of a board session, "== K" before each kernel's)
//                                                               into cycles per call, and compares them with the model's
//   node --conditions=ctk-source 83-f64-microbench.ts calibrate [N] the hooks' costs (backend/rv32/rom-f64.ts): the
//                                                               model with zero-cost hooks gives each kernel's cycles
//                                                               around the call; the board's per-call cycles minus those
//                                                               are the helper's own. Writes various/r4-model/
//                                                               rom-f64-cycles.json, then checks the model with them
//   `model [N] --stubs FILE` runs the model with the hooks at FILE's costs
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { CycleModel, P4_V1 } from '@go-go-golems/rv32';
import { compileRv32Image } from '../../../../../../apps/wasm/src/backend/rv32/compile.ts';
import { EmuRuntime, P4_LAYOUT } from '../../../../../../apps/wasm/src/backend/rv32/emu.ts';
import type { EmuLayout } from '../../../../../../apps/wasm/src/backend/rv32/emu.ts';
import { I, wasm } from '../../../../../../apps/wasm/test/asm.ts';
import { stubF64Helpers } from '../../../../../../apps/wasm/src/backend/rv32/rom-f64.ts';

const here = fileURLToPath(new URL('.', import.meta.url));
const root = resolve(here, '../../../../../..');
const outDir = join(root, 'apps/wasm/p4/build/ours');
const costsFile = join(here, '../various/r4-model/rom-f64-cycles.json');
/** the helper each kernel measures; the comparisons share __ltdf2's cost, the unsigned conversion __floatsidf's */
const HELPER: Record<string, string[]> = {
  add: ['__adddf3'], sub: ['__subdf3'], mul: ['__muldf3'], div: ['__divdf3'], sqrt: ['sqrt'],
  lt: ['__ltdf2', '__ledf2', '__gtdf2', '__gedf2', '__eqdf2', '__nedf2'], 'from-i32': ['__floatsidf', '__floatunsidf'],
};
const BOARD_LAYOUT: EmuLayout = { ...P4_LAYOUT, code: [0x4b000000, 0x4c000000], mems: [0x48000000, 0x4b000000] };

// locals: 0 n (param), 1 i, 2 x (f64), 3 s (i32)
const op = {
  'f64.lt': [0x63],
  'f64.sqrt': [0x9f],
  'i32.trunc_f64_s': [0xaa],
} as const;
const bits = [...I['i64.reinterpret_f64'], ...I['i32.wrap_i64']]; // f64 -> its low word
/** the body of one iteration: x (local 2) and s (local 3) updated */
const kernels: Record<string, number[]> = {
  base: [...I.get(3), ...I.get(1), ...I['i32.add'], ...I.set(3)],
  add: [...I.get(2), ...I.f64bits(1e-7), ...I['f64.add'], ...I.set(2)],
  sub: [...I.get(2), ...I.f64bits(1e-7), ...I['f64.sub'], ...I.set(2)],
  mul: [...I.get(2), ...I.f64bits(1.0000001), ...I['f64.mul'], ...I.set(2)],
  div: [...I.get(2), ...I.f64bits(1.0000001), ...I['f64.div'], ...I.set(2)],
  sqrt: [...I.get(2), ...op['f64.sqrt'], ...I.set(2)],
  lt: [...I.get(3), ...I.get(2), ...I.f64bits(1.5), ...op['f64.lt'], ...I['i32.add'], ...I.set(3)],
  'from-i32': [...I.get(3), ...I.get(1), ...I['f64.convert_i32_s'], ...bits, ...I['i32.xor'], ...I.set(3)],
  'to-i32': [...I.get(3), ...I.get(2), ...op['i32.trunc_f64_s'], ...I['i32.add'], ...I.set(3)],
};
/** x's start: sqrt converges to 1 from 2; the others start at 1.25 */
const x0 = (k: string) => (k === 'sqrt' ? 2 : 1.25);

function module(k: string): Uint8Array {
  const body = [
    ...I.f64bits(x0(k)), ...I.set(2),
    ...I.loop(),
    ...kernels[k]!,
    ...I.get(1), ...I.i32(1), ...I['i32.add'], ...I.tee(1), ...I.get(0), ...I['i32.ne'], ...I.br_if(0),
    ...I.end,
    ...I.get(3), ...I.get(2), ...bits, ...I['i32.xor'],
  ];
  return wasm({ types: [[['i32'], ['i32']]], funcs: [{ type: 0, locals: ['i32', 'f64', 'i32'], export: 'bench_run', body: [body] }], memory: 1 });
}

function runModel(n: number, stubs: Record<string, number> | null): Record<string, { cycles: number; instret: number; result: number }> {
  const rows: Record<string, { cycles: number; instret: number; result: number }> = {};
  for (const k of names) {
    const image = new Uint8Array(readFileSync(join(outDir, `f64-${k}.img`)));
    const rt = new EmuRuntime({ checks: false, layout: BOARD_LAYOUT });
    rt.stepLimit = 6e9;
    const cm = new CycleModel(rt.m, P4_V1);
    if (stubs) stubF64Helpers(cm, stubs);
    rt.exec = l => cm.run(l);
    const run = rt.instantiate(image, () => undefined).exports.get('bench_run')!;
    if (run.kind !== 'func') throw new Error('no bench_run');
    rt.call(run.value, [100n]);
    const c0 = cm.counters();
    const [res] = rt.call(run.value, [BigInt(n)]);
    const c1 = cm.counters();
    rows[k] = { cycles: c1.cycles - c0.cycles, instret: c1.instret - c0.instret, result: Number(res! & 0xffffffffn) };
  }
  return rows;
}

const cmd = process.argv[2];
const names = Object.keys(kernels);
if (cmd === 'build') {
  mkdirSync(outDir, { recursive: true });
  for (const k of names) {
    const w = module(k);
    const out = compileRv32Image(w);
    writeFileSync(join(outDir, `f64-${k}.wasm`), w);
    writeFileSync(join(outDir, `f64-${k}.img`), out.image);
    console.log(`f64-${k}: ${out.assembled.bytes.length} bytes of code`);
  }
} else if (cmd === 'model') {
  const n = Number(process.argv[3] ?? 20000);
  const sf = process.argv.indexOf('--stubs');
  const stubs = sf > 0 ? (JSON.parse(readFileSync(process.argv[sf + 1]!, 'utf8')) as { cycles: Record<string, number> }).cycles : null;
  const rows = runModel(n, stubs);
  const b = rows['base']!;
  console.log(`# f64 helpers on the P4 cycle model, n = ${n}\n\n| kernel | cycles/iter | instret/iter | helper cycles/call | helper instret/call | result |\n|---|--:|--:|--:|--:|---|`);
  for (const k of names) {
    const r = rows[k]!;
    console.log(`| ${k} | ${(r.cycles / n).toFixed(1)} | ${(r.instret / n).toFixed(1)} | ${k === 'base' ? '' : ((r.cycles - b.cycles) / n).toFixed(1)} | ${k === 'base' ? '' : ((r.instret - b.instret) / n).toFixed(1)} | 0x${r.result.toString(16)} |`);
  }
  if (!stubs) writeFileSync(join(outDir, 'f64-model.json'), `${JSON.stringify({ n, rows }, null, 1)}\n`);
} else if (cmd === 'board') {
  // FILE: blocks "== KERNEL" followed by the output of `p4.ts ours f64-KERNEL N` (its #JSON line)
  const file = process.argv[3]!;
  const model = JSON.parse(readFileSync(join(outDir, 'f64-model.json'), 'utf8')) as { n: number; rows: Record<string, { cycles: number; instret: number; result: number }> };
  const med = (xs: number[]) => [...xs].sort((a, b) => a - b)[xs.length >> 1]!;
  const board: Record<string, { n: number; cycles: number; instret: number; checksum: string }> = {};
  for (const block of readFileSync(file, 'utf8').split(/^== /m).slice(1)) {
    const k = block.split('\n')[0]!.trim();
    const line = block.split('\n').find(l => l.includes('#JSON') && l.includes('"bench"'));
    if (!line) continue;
    const j = JSON.parse(line.slice(line.indexOf('{')));
    board[k] = { n: j.n, cycles: med(j.cycles), instret: med(j.instret), checksum: j.checksum };
  }
  const b = board['base']!, mb = model.rows['base']!;
  const rows: Record<string, unknown>[] = [];
  console.log(`# f64 helpers: board (n = ${b.n}) against the model (n = ${model.n})\n\n| kernel | board cycles/call | board instret/call | model cycles/call | model instret/call | model / board |\n|---|--:|--:|--:|--:|--:|`);
  for (const k of names) {
    if (k === 'base' || !board[k]) continue;
    const r = board[k]!, m = model.rows[k]!;
    const bc = (r.cycles - b.cycles) / r.n, bi = (r.instret - b.instret) / r.n;
    const mc = (m.cycles - mb.cycles) / model.n, mi = (m.instret - mb.instret) / model.n;
    rows.push({ kernel: k, board_cycles: bc, board_instret: bi, model_cycles: mc, model_instret: mi });
    console.log(`| ${k} | ${bc.toFixed(1)} | ${bi.toFixed(1)} | ${mc.toFixed(1)} | ${mi.toFixed(1)} | ${(mc / bc).toFixed(2)} |`);
  }
  writeFileSync(join(outDir, 'f64-board.json'), `${JSON.stringify({ board, rows }, null, 1)}\n`);
} else if (cmd === 'calibrate') {
  const n = Number(process.argv[3] ?? 20000);
  const board = JSON.parse(readFileSync(join(outDir, 'f64-board.json'), 'utf8')) as { rows: { kernel: string; board_cycles: number }[] };
  const zero = Object.fromEntries(Object.values(HELPER).flat().map(h => [h, 0]));
  const z = runModel(n, zero);
  const cycles: Record<string, number> = {};
  const around: Record<string, number> = {};
  for (const [k, hs] of Object.entries(HELPER)) {
    around[k] = (z[k]!.cycles - z['base']!.cycles) / n;
    const b = board.rows.find(r => r.kernel === k)!.board_cycles;
    for (const h of hs) cycles[h] = Math.round((b - around[k]!) * 10) / 10;
  }
  mkdirSync(join(here, '../various/r4-model'), { recursive: true });
  writeFileSync(costsFile, `${JSON.stringify({ about: 'cycles per call of the P4 ROM f64 helpers (board, CTK-007 R4 session 1), less the call around them on the model; for backend/rv32/rom-f64.ts', n, around, cycles }, null, 1)}\n`);
  const c = runModel(n, cycles);
  console.log('| kernel | board cycles/call | model with hooks | around the call (model) | hook cost |\n|---|--:|--:|--:|--:|');
  for (const [k, hs] of Object.entries(HELPER)) {
    const b = board.rows.find(r => r.kernel === k)!.board_cycles;
    console.log(`| ${k} | ${b.toFixed(1)} | ${((c[k]!.cycles - c['base']!.cycles) / n).toFixed(1)} | ${around[k]!.toFixed(1)} | ${cycles[hs[0]!]} |`);
  }
  console.log(`wrote ${costsFile}`);
} else {
  console.error('usage: 83-f64-microbench.ts build | model [N] [--stubs FILE] | board FILE | calibrate [N]');
  process.exit(2);
}
