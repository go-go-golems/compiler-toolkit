// rv32/sched.ts — a local list scheduler on the RV32 machine IR, before allocation: loads and multiplies apart from
// their uses.
//
// The P4's core is single-issue and in order: a load's or a multiply's result is ready one cycle after the next
// instruction would need it (packages/rv32's cycle model: cpu.loadUse = cpu.mulUse = 1, calibrated on the board), so
// `lw a0, 0(t6); add a1, a0, a2` stalls a cycle that an independent instruction between the two would fill. Selection
// keeps the Wasm order, which puts each use right after its load in most loops (crc32's table lookups, sha256's and
// chacha20's rounds, the multiplies of a 64-bit product).
//
// The scheduler reorders runs of movable values only: values without effects that are one or two instructions and
// have no fixed register (constants, ALU and float operations, conversions, loads, context addresses). Any other value
// (a store, a check, a call and its argument copies, a select, block parameters, the terminator) ends a run and keeps
// its place, so a load never crosses a store or a check and nothing moves between a fixed register's copy and its
// use. Inside a run every order that respects the operands is exact: no value of a run writes memory or traps.
//
// The schedule is greedy over a simulated clock: take the first value in program order whose operands are ready; if
// none is, the one that is ready first. Without stalls this is the program order, so values move only to fill a stall,
// which keeps the allocator's register pressure close to what selection made.

import type { AnyValue, Fn } from '@go-go-golems/compiler-toolkit';
import { tk } from '@go-go-golems/compiler-toolkit';

type V = AnyValue;

const MOVABLE: ReadonlySet<string> = new Set([
  'li', 'fli', 'alu', 'alui', 'un', 'rot', 'roti', 'setcc', 'setcci', 'fop', 'fsqrt', 'fcmp', 'fcvtws', 'fcvtsw',
  'fmvxw', 'fmvwx', 'load', 'ctxaddr', 'nat', 'loadn',
]);
const MUL: ReadonlySet<string> = new Set(['mul', 'mulh', 'mulhu', 'mulhsu']);

/** cycles from the start of v until its result is ready for the next instruction */
function latency(v: V): number {
  if (v.kind === 'load' || v.kind === 'loadn') return 2;
  if (v.kind === 'alu' && MUL.has(v.attrs.o)) return 2;
  return 1;
}

/** instructions v emits (an estimate: li of a constant beyond 12 bits is lui + addi) */
function size(v: V): number {
  switch (v.kind) {
    case 'li': {
      const k = v.attrs.value | 0;
      return k >= -2048 && k <= 2047 ? 1 : (k & 0xfff) === 0 ? 1 : 2;
    }
    case 'fli':
      return (v.attrs.bits | 0) === 0 ? 1 : 3;
    case 'load':
      return 2; // add t6, s11, x; l* rd, off(t6)
    case 'un':
      return v.attrs.o === 'sext8' || v.attrs.o === 'sext16' ? 2 : 1;
    default:
      return 1;
  }
}

function movable(v: V): boolean {
  return MOVABLE.has(v.kind) && tk.regs.get(v) === undefined;
}

/** Reorder one run of movable values (in program order); returns the new order. */
function scheduleRun(run: V[]): V[] {
  const index = new Map<V, number>(run.map((v, i) => [v, i]));
  const preds = run.map(v => (v.args as V[]).filter(a => index.has(a)).map(a => index.get(a)!));
  const left = run.map((_, i) => new Set(preds[i]).size);
  const succs: number[][] = run.map(() => []);
  run.forEach((_, i) => new Set(preds[i]).forEach(p => succs[p]!.push(i)));
  const readyAt = run.map(() => 0); // the cycle at which i's operands are all ready
  const ready: number[] = run.map((_, i) => i).filter(i => left[i] === 0);
  const out: V[] = [];
  let t = 0;
  while (ready.length) {
    let pick = -1;
    for (const i of ready) if (readyAt[i]! <= t && (pick < 0 || i < pick)) pick = i;
    if (pick < 0) for (const i of ready) if (pick < 0 || readyAt[i]! < readyAt[pick]! || (readyAt[i] === readyAt[pick] && i < pick)) pick = i;
    ready.splice(ready.indexOf(pick), 1);
    const v = run[pick]!;
    t = Math.max(t, readyAt[pick]!);
    // a multi-instruction value's result comes from its last instruction
    const done = t + size(v) - 1 + latency(v);
    t += size(v);
    out.push(v);
    for (const s of succs[pick]!) {
      readyAt[s] = Math.max(readyAt[s]!, done);
      if (--left[s]! === 0) ready.push(s);
    }
  }
  if (out.length !== run.length) throw new Error('rv32 schedule: a cycle in a run');
  return out;
}

/** Schedule every block of fn (in place). */
export function scheduleFn(fn: Fn<any>): void {
  for (const b of fn.blocks) {
    const vals = b.values() as V[];
    let i = 0;
    while (i < vals.length) {
      if (!movable(vals[i]!)) {
        i++;
        continue;
      }
      let j = i;
      while (j < vals.length && movable(vals[j]!)) j++;
      if (j - i > 1) {
        const run = vals.slice(i, j);
        const order = scheduleRun(run);
        if (order.some((v, k) => v !== run[k])) {
          const after = vals[j]; // the barrier that ends the run (or undefined at the block's end)
          for (const v of order) v.moveTo(b, after ? { before: after } : {});
        }
      }
      i = j;
    }
  }
}

export const schedule = tk
  .pass('rv32-schedule')
  .doc({ summary: 'loads and multiplies apart from their uses, inside runs of movable machine values' })
  .run(fn => scheduleFn(fn as Fn<any>));
