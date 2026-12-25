// lower.ts — meanings as Mid code, and a whole module of a task-specific IR as a Mid program.
//
// Read on a Mid builder, a meaning builds what the op computes, so an op with a meaning needs no lowering written for
// it. One written by hand (a case of a `tk.lower` to Mid) goes first, and `checkLowering` compares the two.

import { COLD, Mid, mid, typedParams } from '@go-go-golems/ctk-mid';
import type { MidProgram, MidType } from '@go-go-golems/ctk-mid';
import { tk } from '@go-go-golems/compiler-toolkit';
import type { AnyBuilder, AnyValue, Block, Fn, Inner, Lowering, Module } from '@go-go-golems/compiler-toolkit';
import { computing, endOf, entering, typesOf } from './flow.ts';
import type { Way } from './flow.ts';
import { meaningOf } from './means.ts';
import { carried, words } from './words.ts';
import type { ValType, Words } from './words.ts';

/**
 * Meanings on a Mid builder: each word builds the op of its name where the builder is. `params` are the types of the
 * function's parameters: `mid.program` notes them only when a body is finished, and a choice asks for them before.
 */
export function onMid(b: AnyBuilder, params?: readonly ValType[]): Words<AnyValue> {
  if (params) b.fn.meta.params ??= [...params];
  const constant = (type: ValType, n: number | bigint): AnyValue => {
    const c = carried(type, n);
    return type[0] === 'i' ? b[`${type}.const`](c) : b[`${type}.const`]({ bits: c });
  };
  return words<AnyValue>({
    const: constant,
    op: (name, args) => b[name](...args),
    select: (c, x, y) => b.select(x, y, c),
    trapIf: c => {
      const out = b.block('trap'), on = b.block('ok');
      COLD.set(out, true);
      b.br(c, out.to(), on.to());
      b.at(out).unreachable();
      b.at(on);
    },
    typeOf: v => (v.type === 'ptr' ? 'i32' : v.type) as ValType,
  });
}

export interface ToMidOptions {
  /** cases that go before the derived ones, and the only ones for ops without a meaning */
  lowering?: Lowering<any, any>;
  /** the program to add the functions to (`mid.program({ mems: … })`); default: a new one */
  into?: ReturnType<typeof mid.program>;
}

/**
 * A module as a Mid program: every function under its own name, exported. Blocks keep their names and their shape;
 * each value records the value it was made from as its origin.
 */
export function toMid(mod: Module<any>, { lowering, into = mid.program() }: ToMidOptions = {}): MidProgram {
  if (lowering && (lowering.from !== mod.ir || lowering.to !== (Mid as unknown)))
    throw new TypeError(`toMid: the lowering goes from ${lowering.from.name} to ${lowering.to.name}, not from ${mod.ir.name} to mid`);
  const all = mod.fns.map(fn => {
    const types = typesOf(fn), params = (fn.params as AnyValue[]).map(p => types.get(p)!);
    return { fn, types, handle: into.declare(fn.name, params as MidType[], resultsOf(fn, types) as MidType[]) };
  });
  for (const { fn, types, handle } of all) {
    into.define(handle, (b, ...params) => lowerFunction(fn, types, b, params, lowering));
    into.exportFunction(fn.name, handle);
  }
  return into.finish();
}

function resultsOf(fn: Fn<any>, types: Map<AnyValue, ValType>): ValType[] {
  const returns = (fn.blocks as Block<any>[]).map(endOf).flatMap(e => ('ret' in e ? [e.ret.map(v => types.get(v)!)] : []));
  if (returns.some(r => String(r) !== String(returns[0])))
    throw new TypeError(`${fn.name} returns ${returns.map(r => `(${r})`).join(' and ')}`);
  return returns[0] ?? [];
}

function lowerFunction(fn: Fn<any>, types: Map<AnyValue, ValType>, b: AnyBuilder, params: AnyValue[], lowering?: Lowering<any, any>): void {
  const at = new Map<AnyValue, AnyValue>((fn.params as AnyValue[]).map((p, i) => [p, params[i]]));
  const blocks = new Map<Block<any>, Block<any>>(), m = onMid(b, (fn.params as AnyValue[]).map(p => types.get(p)!));
  for (const block of fn.blocks as Block<any>[]) {
    const to = block === fn.entry ? b.current : b.block(block.name), values = entering(block);
    blocks.set(block, to);
    typedParams(b, to, values.map(v => types.get(v)!)).forEach((p, i) => at.set(values[i], p));
  }
  const get = (v: AnyValue): AnyValue => {
    const x = at.get(v);
    if (!x) throw new TypeError(`${fn.name}: ${v.ref} is used before it is computed`);
    return x;
  };
  // A hand-written case sees the same bindings as the surrounding Mid lowering.
  const inner: Inner = {
    get,
    set: (source, target) => { at.set(source, target as AnyValue); },
    body: () => { throw new TypeError('toMid: lower nested bodies before translating a control-flow graph'); },
  };
  for (const block of (fn.get(tk.std.depthFirst).rpo as Block<any>[])) {
    b.at(blocks.get(block)!);
    for (const v of computing(block)) {
      b.origin(v);
      const args = v.args.map(get), by = lowering?.cases.get(v.kind), o = meaningOf(v.op);
      if (!by && !o) throw new TypeError(`${fn.name}: ${v.kind} has no meaning and no case in a lowering: it needs one of them`);
      const r: unknown = by ? by(v, b as never, args, blocks, inner) : o!.means(m, args, v.attrs);
      const x = typeof r === 'number' || typeof r === 'bigint' ? (m as any)[o!.gives].const(r) : r;
      if (x) at.set(v, x);
    }
    b.origin(...(block.terminator ? [block.terminator] : []));
    const end = endOf(block), to = (w: Way) => blocks.get(w.to)!.to(...w.gives.map(([, v]) => get(v)));
    if ('unknown' in end) throw new TypeError(`${fn.name}: ${end.unknown}`);
    if ('trap' in end) b.unreachable();
    if ('ret' in end) b.ret(...end.ret.map(get));
    if ('ways' in end) {
      const { ways } = end, [first, second] = ways, on = first.when && get(first.when.on);
      if (!first.when) b.jump(to(first));
      else if ('yes' in first.when) b.br(on, to(first), to(second));
      else b.switch(on, ways.slice(0, -1).map(w => [(w.when as { is: number | bigint }).is, to(w)]), to(ways[ways.length - 1]));
    }
  }
  // blocks nothing reaches were not lowered: they need an end all the same
  for (const to of blocks.values()) if (!to.terminator) b.at(to).unreachable();
}
