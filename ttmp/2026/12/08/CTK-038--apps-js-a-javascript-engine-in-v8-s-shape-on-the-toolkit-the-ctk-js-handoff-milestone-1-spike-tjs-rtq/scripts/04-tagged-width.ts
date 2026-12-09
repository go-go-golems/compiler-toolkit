// 04-tagged-width.ts — CTK-038 Phase B step 1: how wide is a tagged value (rtq document §11, the first open question)?
// Builds the rtq library's NumberAdd under each tagging (apps/js/src/rtq/heap.ts: an i32 with 31-bit Smis, an i64 with
// 32-bit Smis), with three loops beside it, compiled to WebAssembly through mid's optimizer as apps/js compiles code,
// and times them, counting the values each boxes:
//   sum    acc = acc + i for i < n: the sum passes 2^30 at i = 46,341 and 2^31 at i = 65,536
//   pairs  x + y for two int32s from an LCG, each made a Number first (a Smi, or a HeapNumber when the Smi range does
//          not hold it): integer code whose values fill the int32 range
//   small  x + y for x, y < 1024: no boxing under either; what the tag tests themselves cost
// The loops run inside WebAssembly (an i64 export would take BigInts from JavaScript at every call), and recycle the
// allocation space when it is nearly full (no collector yet: every boxed value is dead by the next iteration, but a
// sum's accumulator, which NumberAdd reads before it allocates). Each loop's count of boxed values is checked against a
// replica of its arithmetic in JavaScript before any time is reported.
//
//   node --conditions=ctk-source ttmp/…/scripts/04-tagged-width.ts [--n N] [--repeats R] [--out FILE.json]
// Timings are uu's (the gate's timing family, run on the reserved CPU); a laptop run checks the counts only.

import { writeFileSync } from 'node:fs';
import { tk } from '@go-go-golems/compiler-toolkit';
import type { AnyValue } from '@go-go-golems/compiler-toolkit';
import { optimizeMid } from '@go-go-golems/ctk-mid';
import { emitModule, encode } from '@go-go-golems/ctk-backend/wasm';
import { GLOBAL, HeapView, LAYOUT, RuntimeModule, SIZE, TAGGINGS, defineNumberAdd, isSmiNumber } from '../../../../../../apps/js/src/index.ts';
import type { Rt, Tagging } from '../../../../../../apps/js/src/index.ts';

type V = AnyValue;
const arg = (name: string, dflt: number): number => {
  const i = process.argv.indexOf(name);
  return i < 0 ? dflt : Number(process.argv[i + 1]);
};
const N = arg('--n', 2_000_000);
const REPEATS = arg('--repeats', 7);
const outAt = process.argv.indexOf('--out');
const OUT = outAt < 0 ? null : process.argv[outAt + 1];
const SEED = 12345;

/** keep the allocation space from filling: start it again when less than 64 bytes are left */
function recycle(rt: Rt): void {
  const b = rt.b as Record<string, (...a: unknown[]) => V>;
  const top = b['global.get']({ global: GLOBAL.top, ty: 'i32' });
  const full = b['i32.gt_u'](top, rt.int32(LAYOUT.allocationLimit - 64));
  b['global.set'](b['select'](rt.int32(LAYOUT.allocationStart), top, full), { global: GLOBAL.top });
}
const not = (rt: Rt, x: V): V => (rt.b as Record<string, (...a: unknown[]) => V>)['i32.eqz'](x);

function defineLoops(m: RuntimeModule): void {
  const T = m.tagged;
  /** a counted loop: state (i, …), the body gives the next state; returns the last of the state (a count) */
  const loop = (name: string, extra: string[], init: (rt: Rt, ...ps: V[]) => V[], body: (rt: Rt, i: V, s: V[]) => V[]) =>
    m.define(name, ['i32', ...(extra as 'i32'[])], ['i32'], (rt, n, ...ps) => {
      const b = rt.b as Record<string, (...a: unknown[]) => V>;
      const start = init(rt, ...ps);
      const head = rt.label('head', ['i32', ...start.map((_, k) => (k === 0 && name === 'SumLoop' ? T : 'i32'))] as never);
      rt.goto(head, rt.int32(0), ...start);
      const [i, ...s] = rt.bind(head);
      const go = rt.label('body');
      const exit = rt.label('exit');
      rt.branch(b['i32.lt_s'](i, n), go, exit);
      rt.bind(exit);
      rt.ret(s[s.length - 1]);
      rt.bind(go);
      recycle(rt);
      rt.goto(head, b['i32.add'](i, rt.int32(1)), ...body(rt, i, [...s]));
    });
  // sum: (acc, boxes)
  loop('SumLoop', [], rt => [rt.smiTag(rt.int32(0)), rt.int32(0)], (rt, i, [acc, boxes]) => {
    const b = rt.b as Record<string, (...a: unknown[]) => V>;
    const r = rt.call('NumberAdd', acc, rt.smiTag(i));
    return [r, b['i32.add'](boxes, not(rt, rt.isSmi(r)))];
  });
  // pairs: (lcg state, boxes), seeded by the second parameter; boxes counts inputs and results
  loop('PairsLoop', ['i32'], (rt, seed) => [seed, rt.int32(0)], (rt, _i, [s, boxes]) => {
    const b = rt.b as Record<string, (...a: unknown[]) => V>;
    const next = (x: V) => b['i32.add'](b['i32.mul'](x, rt.int32(1664525)), rt.int32(1013904223));
    const s1 = next(s);
    const s2 = next(s1);
    const x = rt.numberFromInt32(s1);
    const y = rt.numberFromInt32(s2);
    const r = rt.call('NumberAdd', x, y);
    const made = b['i32.add'](b['i32.add'](not(rt, rt.isSmi(x)), not(rt, rt.isSmi(y))), not(rt, rt.isSmi(r)));
    return [s2, b['i32.add'](boxes, made)];
  });
  // small: (boxes)
  loop('SmallLoop', [], rt => [rt.int32(0)], (rt, i, [boxes]) => {
    const b = rt.b as Record<string, (...a: unknown[]) => V>;
    const x = rt.smiTag(b['i32.and'](i, rt.int32(1023)));
    const y = rt.smiTag(b['i32.and'](b['i32.shr_u'](i, rt.int32(10)), rt.int32(1023)));
    const r = rt.call('NumberAdd', x, y);
    return [b['i32.add'](boxes, not(rt, rt.isSmi(r)))];
  });
}

/** what each loop must report, from the same arithmetic in JavaScript. NumberAdd's result is a Smi only when both
 * operands are Smis and their sum is in the Smi range (V8's rule): a HeapNumber operand gives a HeapNumber */
function expected(t: Tagging, n: number): Record<string, number> {
  const smiSum = (x: number, y: number) => isSmiNumber(x, t) && isSmiNumber(y, t) && isSmiNumber(x + y, t);
  let sumBoxes = 0;
  for (let i = 0, acc = 0; i < n; acc += i, i++) if (!smiSum(acc, i)) sumBoxes++;
  let pairBoxes = 0;
  for (let i = 0, s = SEED; i < n; i++) {
    const s1 = (Math.imul(s, 1664525) + 1013904223) | 0;
    const s2 = (Math.imul(s1, 1664525) + 1013904223) | 0;
    pairBoxes += +!isSmiNumber(s1, t) + +!isSmiNumber(s2, t) + +!smiSum(s1, s2);
    s = s2;
  }
  return { sum: sumBoxes, pairs: pairBoxes, small: 0 };
}

interface Row {
  tagging: string;
  workload: string;
  n: number;
  boxes: number;
  bytesAllocated: number;
  nsPerIterationMedian: number;
  nsPerIterationMin: number;
  timesMs: number[];
}

const W = (globalThis as unknown as { WebAssembly: { Module: new (b: Uint8Array) => object; Instance: new (m: object) => { exports: Record<string, unknown> } } }).WebAssembly;
const rows: Row[] = [];
const sizes: Record<string, number> = {};
for (const tagging of Object.values(TAGGINGS)) {
  const m = new RuntimeModule(tagging);
  defineNumberAdd(m);
  defineLoops(m);
  const { ir, shell } = m.finish();
  ir.apply(tk.std.verifySSA);
  optimizeMid(ir);
  const bytes = encode(emitModule(shell, ir).module);
  sizes[tagging.name] = bytes.length;
  const inst = new W.Instance(new W.Module(bytes));
  new HeapView(new DataView((inst.exports.memory as { buffer: ArrayBuffer }).buffer), tagging).init();
  const want = expected(tagging, N);
  const loops: Record<string, () => number> = {
    sum: () => (inst.exports.SumLoop as (n: number) => number)(N),
    pairs: () => (inst.exports.PairsLoop as (n: number, s: number) => number)(N, SEED),
    small: () => (inst.exports.SmallLoop as (n: number) => number)(N),
  };
  for (const [workload, run] of Object.entries(loops)) {
    const boxes = run();
    if (boxes !== want[workload]) throw new Error(`${tagging.name} ${workload}: ${boxes} boxed values, the replica says ${want[workload]}`);
    run();
    const times: number[] = [];
    for (let r = 0; r < REPEATS; r++) {
      const t0 = performance.now();
      run();
      times.push(performance.now() - t0);
    }
    const sorted = [...times].sort((a, b) => a - b);
    rows.push({ tagging: tagging.name, workload, n: N, boxes, bytesAllocated: boxes * SIZE.heapNumber, nsPerIterationMedian: (sorted[sorted.length >> 1] * 1e6) / N, nsPerIterationMin: (sorted[0] * 1e6) / N, timesMs: times });
  }
}

const fmt = (x: number) => x.toFixed(2);
console.log(`n = ${N}, ${REPEATS} timed repeats after two warm-up runs; module bytes: i32 ${sizes.i32}, i64 ${sizes.i64}`);
console.log('| tagging | workload | boxed values | bytes allocated | ns/iteration (median) | ns/iteration (min) |');
console.log('|---|---|---:|---:|---:|---:|');
for (const r of rows) console.log(`| ${r.tagging} | ${r.workload} | ${r.boxes} | ${r.bytesAllocated} | ${fmt(r.nsPerIterationMedian)} | ${fmt(r.nsPerIterationMin)} |`);
if (OUT) writeFileSync(OUT, JSON.stringify({ n: N, repeats: REPEATS, seed: SEED, moduleBytes: sizes, node: process.version, rows }, null, 1) + '\n');
