// goto.ts — computed goto, an extension of Mid: a jump to a code address that the program holds. The code of a direct
// threaded interpreter has one in every instruction. Between blocks:
//
//   goto.label {case: k}      the code address of case k of this function's goto, an i32
//   goto x [k -> block(…)]    go to the case whose address x is
//
// and between functions, as a tail call:
//
//   tail.label(i) {sig, table}        the code address of element i of a table, an i32
//   tail.goto(args…, x) {sig, table}  the tail call of the function whose address x is: what tail.call_indirect(args…, i)
//                                     does for x = tail.label(i), traps included, with nothing left to test at the call
//
// An address made any other way is undefined behaviour (UBError on the interpreter): nothing checks it, so it must not
// come from memory that others can write.
//
// Standard Mid does not have the four. A front end that wants them makes a Mid of its own:
//
//   const Mine = createMid().use(computedGoto);
//   const p = mid.program({ ir: Mine, … });
//
// Every backend takes such a program. RV32 and x86-64 jump to the address. For the others, and for a target that is
// not asked to keep them, `legalizeMid` writes a switch, where the label of case k is k (`lowerGoto`), and plain
// tail.call_indirect, where the label of element i is i.
//
// One goto. A label stands for one place in the code, whichever goto jumps there. But an edge can need moves (its
// target's parameters live in registers), so two gotos could need two different entries into one block. A function
// therefore has one goto when it reaches a backend; `joinGotos` sees to that: each goto becomes a jump to a shared
// block that ends in the only one. A native backend copies that block into the blocks that jump to it, after registers
// are assigned, when every copy finds the values in the same places (GCC does the same: it factors computed gotos early
// and duplicates the one that is left late). For the same reason no pass may copy a goto or the function around it.

import { tk } from '@go-go-golems/compiler-toolkit';
import type { AnyBuilder, AnyValue, Block, Fn, Value } from '@go-go-golems/compiler-toolkit';
import { POISON, ub } from './facts.ts';
import { typedParams } from './ir.ts';
import type { MidType } from './ir.ts';
import type { MidRuntime } from './runtime.ts';

type V = AnyValue;
type AnyBlock = Block<any>;
type Edge = { block: AnyBlock; args: V[] };

/** labels on the interpreter: not the number of the case or element, and no address in memory, so that a mix-up shows */
const LABEL = 0x7c000000, TAIL_LABEL = 0x7d000000;
/** the label of every element past the end of any table (Wasm's limit is lower) */
const PAST = 0xffffff;
const element = (x: unknown): number => {
  const i = x === POISON ? -1 : (x as number) - TAIL_LABEL;
  if (!(i >= 0 && i <= PAST)) ub(`tail.goto: ${x === POISON ? 'the address is poison' : `${x} is not the label of an element`}`);
  return i;
};

export const computedGoto = tk
  .fragment('computed-goto')
  .define(ir => {
    ir.op('goto.label', { attrs: { case: 'int' }, type: 'i32', eval: (_, { case: k }) => LABEL + (k as number) });
    ir.op('goto', {
      args: '*',
      attrs: { cases: 'any' },
      terminator: true,
      control: ([x]: unknown[], _: unknown, __: unknown, v: any) => {
        const k = x === POISON ? -1 : (v.attrs.cases as number[]).indexOf((x as number) - LABEL);
        if (k < 0) ub(`goto: ${x === POISON ? 'the address is poison' : `${x} is not the label of a case`}`);
        return k;
      },
      format: (v: any) => `goto ${v.own[0].ref} [${(v.edges as Edge[]).map((e, i) => `${v.attrs.cases[i]} -> ${e.block.name}(${e.args.map(a => a.ref).join(', ')})`).join(', ')}]`,
    } as any);
    ir.op('tail.label', { args: 1, attrs: { sig: 'int', table: 'int' }, type: 'i32', eval: ([i]) => (i === POISON ? POISON : TAIL_LABEL + Math.min((i as number) >>> 0, PAST)) });
    ir.op('tail.goto', {
      args: '*',
      attrs: { sig: 'int', table: 'int' },
      effect: 'call',
      result: false,
      eval: (args: unknown[], { sig, table }: any, ctx: MidRuntime) => {
        const i = element(args[args.length - 1]);
        return ctx.tailCallIndirect!(table, sig, i === PAST ? -1 : i, args.slice(0, -1));
      },
    } as any);
  })
  .builder({
    /** jump to the case whose label x is; `cases` as for `switch`, without a default */
    goto(this: any, x: Value<any>, cases: [number, Edge][]) {
      return this.branch('goto', [x], cases.map(([, e]) => e), { cases: cases.map(([k]) => k) });
    },
  });

/** the names of the ops, for whoever lets them pass */
export const GOTO_OPS: ReadonlySet<string> = new Set(['goto', 'goto.label', 'tail.label', 'tail.goto']);

/** whether a function jumps to code addresses or makes them: such a function, and a block that ends in a goto, has no copies */
export const hasGoto = (fn: Fn<any>): boolean => fn.ir.ops().has('goto') && (fn.values('goto').length > 0 || fn.values('goto.label').length > 0);
export const endsInGoto = (b: AnyBlock): boolean => (b.terminator as V | null)?.kind === 'goto';

/**
 * Make the gotos of a function one: see the header. They must agree on where each case goes. A goto that can only go to
 * one place becomes a jump: a backend makes the moves of a jump's edge before it, where they could overwrite the
 * address. The labels of a function that is left without a goto are the numbers of their cases.
 */
export function joinGotos(fn: Fn<any>): void {
  join(fn);
  const [g] = fn.values('goto') as V[];
  if (g && (g.edges as Edge[]).length > 1) return;
  if (g) {
    const from = g.block as AnyBlock, [e] = g.edges as Edge[], to = e.block.to(...e.args);
    g.erase();
    (fn.builder(from) as unknown as AnyBuilder).jump(to);
  }
  numberLabels(fn);
}
const numberLabels = (fn: Fn<any>): void => {
  for (const v of fn.values('goto.label') as V[]) v.replaceWith((b: AnyBuilder) => b['i32.const'](v.attrs.case as number));
};

function join(fn: Fn<any>): void {
  const all = fn.values('goto') as V[], [first] = all;
  if (all.length < 2) return;
  const cases = first.attrs.cases as number[], edges = all.map(g => g.edges as Edge[]);
  for (const [n, g] of all.entries())
    if (String(g.attrs.cases) !== String(cases) || edges[n].some((e, k) => e.block !== edges[0][k].block))
      throw new Error(`${fn.name}: its gotos have different cases, so a label would stand for two places`);
  // what the shared block takes: the address, and each value the edges pass, once where every goto passes the same
  const passed = edges.map(es => es.flatMap(e => e.args)), key = (i: number) => passed.map(p => p[i].id).join(' ');
  const kept: number[] = [], at = passed[0].map((_, i) => {
    const same = kept.findIndex(j => key(j) === key(i));
    return same < 0 ? kept.push(i) - 1 : same;
  });
  const shared = fn.addBlock('goto'), b = fn.builder(shared) as unknown as AnyBuilder;
  const [x, ...ps] = typedParams(b, shared, ['i32', ...kept.map(i => passed[0][i].type as MidType)]);
  let i = 0;
  (b as any).goto(x, edges[0].map((e, k) => [cases[k], e.block.to(...e.args.map(() => ps[at[i++]]))]));
  for (const [n, g] of all.entries()) {
    const from = g.block as AnyBlock, args = [g.own[0], ...kept.map(j => passed[n][j])] as V[];
    g.erase();
    (fn.builder(from) as unknown as AnyBuilder).jump(shared.to(...args));
  }
}

/** a goto as a switch, for a target without code addresses: the label of case k is k, and no other number occurs */
export function lowerGoto(fn: Fn<any>): void {
  joinGotos(fn);
  numberLabels(fn);
  for (const g of fn.values('goto') as V[]) {
    const from = g.block as AnyBlock, cases = g.attrs.cases as number[], x = g.own[0] as V;
    const edges = (g.edges as Edge[]).map(e => ({ block: e.block, args: [...e.args] }));
    const none = fn.addBlock('no.case', { after: from });
    (fn.builder(none) as unknown as AnyBuilder).unreachable();
    g.erase();
    (fn.builder(from) as unknown as AnyBuilder).switch(x, edges.map((e, k): [number, Edge] => [cases[k], e.block.to(...e.args)]), none.to());
  }
}

/** tail calls by address as plain ones, for a target without code addresses: the label of element i is i */
export function lowerTailGoto(fn: Fn<any>): void {
  if (!fn.ir.ops().has('tail.goto')) return;
  for (const v of fn.values('tail.goto') as V[]) {
    (fn.builder(v) as unknown as AnyBuilder)['tail.call_indirect'](...v.args, { sig: v.attrs.sig, table: v.attrs.table });
    v.erase();
  }
  for (const v of fn.values('tail.label') as V[]) v.replaceWith(v.args[0]);
}
