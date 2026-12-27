import { tk } from '@go-go-golems/compiler-toolkit';
import type { ModuleOf, ValueOf } from '@go-go-golems/compiler-toolkit';
import { scalar } from './ir.ts';

// One virtual register represents eight independent u32 lanes. Its evaluator runs one lane.
export const eu = tk
  .ir('xelp.simd8')
  .use(tk.frag.cfg, tk.frag.ssa, tk.frag.machine)
  .op('mov', { attrs: { imm: 'i32' }, eval: (_, a) => a.imm })
  .op('add', { args: 2, eval: ([a, b]) => (a + b) >>> 0 })
  .op('and', { args: 2, eval: ([a, b]) => (a & b) >>> 0 })
  .op('or', { args: 2, eval: ([a, b]) => (a | b) >>> 0 })
  .op('xor', { args: 2, eval: ([a, b]) => (a ^ b) >>> 0 })
  .op('shl', { args: 1, attrs: { imm: 'u5' }, eval: ([a], k) => (a << k.imm) >>> 0 })
  .op('shr', { args: 1, attrs: { imm: 'u5' }, eval: ([a], k) => a >>> k.imm })
  .op('mul16', {
    args: 2,
    attrs: { high: 'bool' },
    eval: ([a, b], k) => Math.imul(a, k.high ? b >>> 16 : b & 65535) >>> 0,
  })
  .doc({ summary: 'Xe-LP arithmetic before physical GRF allocation. Resources live in the map wrapper.' });

export type Selected = ModuleOf<typeof eu>;
export type Reg = ValueOf<typeof eu>;

export const select = tk
  .lower(scalar, eu, 'xelp-select')
  .op('const', (v, b) => b.mov(v.value))
  .op('add', (_, b, [x, y]) => b.add(x, y))
  .op('and', (_, b, [x, y]) => b.and(x, y))
  .op('or', (_, b, [x, y]) => b.or(x, y))
  .op('xor', (_, b, [x, y]) => b.xor(x, y))
  .op('shl', (v, b, [x]) => b.shl(x, v.arg(1).attrs.value))
  .op('shr', (v, b, [x]) => b.shr(x, v.arg(1).attrs.value))
  .op('mul', (_, b, [x, y]) => {
    // x*y = x*lo16(y) + ((x*hi16(y)) << 16) mod 2^32. Never use the accumulator.
    if (x.is('mov')) [x, y] = [y, x];
    // A shift and add replace the constant register and halfword multiply.
    // With bit 16 or above set, this also avoids the second partial product.
    if (y.is('mov') && y.imm > 2) {
      const bit = y.imm - 1;
      if ((bit & (bit - 1)) === 0) return b.add(x, b.shl(x, 31 - Math.clz32(bit)));
    }
    const lo = b.mul16(x, y, false);
    if (y.is('mov') && y.imm <= 65535) return lo;
    return b.add(lo, b.shl(b.mul16(x, y, true), 16));
  });

/** Longest dependent chain, in instructions, used to prioritize a ready expression. */
export const heights = tk.analysis('remaining-depth', (fn) => {
  const depth = new Map<object, number>();
  for (const v of fn.values().reverse()) {
    const d = (depth.get(v) ?? 0) + 1;
    for (const a of v.args) depth.set(a, Math.max(d, depth.get(a) ?? 0));
  }
  return depth;
});

export interface Plan {
  order: Reg[];
  physical: Map<Reg, number>;
  result: number;
  peak: number;
}

/** List scheduling is legal only for this effect-free block. r0..r4 and r127 belong to the wrapper. */
export function allocate(m: Selected, limit = 107): Plan {
  if (!Number.isInteger(limit) || limit < 1 || limit > 107) throw Error('invalid GRF budget');
  const f = m.fn('main');
  const depth = f.get(heights);
  const ops = f.values().filter((v) => !v.is('ret'));
  const users = new Map<Reg, Reg[]>();
  const pending = new Map<Reg, number>();
  const ready: Reg[] = [];
  for (const v of ops) {
    const deps = v.args.filter((a) => !a.is('param'));
    pending.set(v, deps.length);
    if (!deps.length) ready.push(v);
    for (const a of deps) {
      if (!users.has(a)) users.set(a, []);
      users.get(a)!.push(v);
    }
  }
  const order: Reg[] = [];
  while (ready.length) {
    let best = 0;
    for (let j = 1; j < ready.length; j++) if ((depth.get(ready[j]) ?? 0) > (depth.get(ready[best]) ?? 0)) best = j;
    const [v] = ready.splice(best, 1);
    order.push(v);
    for (const u of users.get(v) ?? []) {
      const n = pending.get(u)! - 1;
      pending.set(u, n);
      if (!n) ready.push(u);
    }
  }
  if (order.length !== ops.length) throw Error('cycle in selected shader');
  const output = f.values('ret')[0].arg(0);
  const last = new Map<Reg, number>();
  order.forEach((v, j) => v.args.forEach((a) => last.set(a, j)));
  last.set(output, order.length);
  const physical = new Map<Reg, number>([
    [f.params[0], 1],
    [f.params[1], 4],
  ]);
  const free = Array.from({ length: limit }, (_, j) => 4 + limit - j);
  let peak = 0;
  order.forEach((v, j) => {
    // Do not reuse a dying operand as its own destination. Halfword regions can overlap.
    const r = free.pop();
    if (r === undefined) throw Error('GRF budget exhausted, spilling is unsupported');
    physical.set(v, r);
    peak = Math.max(peak, limit - free.length);
    for (const a of new Set(v.args)) if (!a.is('param') && last.get(a) === j) free.push(physical.get(a)!);
  });
  return { order, physical, result: physical.get(output)!, peak };
}
