// ranges.ts — meanings on ranges, and what every value of a function can be.
//
// `ranges` is an analysis for any IR with meanings, Mid included: `fn.get(ranges).of(v)`. It runs the function on
// ranges with the toolkit's dataflow solver, until nothing changes. Two things make it sharp. A comparison remembers
// what it compared, so a branch or a choice on it narrows the values on each side. And a value that is another one
// plus a constant remembers that, so narrowing `i` also narrows `i + 4`.

import { Value, tk } from '@go-go-golems/compiler-toolkit';
import type { AnyValue, Block, Fn } from '@go-go-golems/compiler-toolkit';
import { computing, endOf, typesOf } from './flow.ts';
import type { Way, When } from './flow.ts';
import { boundsOf, meaningOf } from './means.ts';
import { ONE, OPPOSITE, TWO, anything, between, constantOf, exactly, has, isOne, join, learn, meet, narrow } from './range.ts';
import { sameRange, signExtend, square, widen, within, zeroExtend } from './range.ts';
import type { Range } from './range.ts';
import { widthOf } from './symbolic.ts';
import { SCALARS, carried, onNumber, words } from './words.ts';
import type { Carried, Scalar, ValType, Words } from './words.ts';

/** a comparison that holds */
interface Test {
  op: string;
  a: Seen;
  b: Seen;
}
/**
 * A value while a meaning runs on ranges. Only `range` says something about the state the program is in; the rest is
 * about the code, and must come out the same whenever the op is looked at again with other ranges. A loop does that:
 * a value that is exactly 0 in the first round is not a constant.
 */
export interface Seen {
  type: ValType;
  range: Range;
  /** it is `root` plus `plus`, whatever root is: a value of the function, or something a meaning made on the way */
  root: object;
  plus: bigint;
  /** a constant: made from constants alone, and `range` is the one number it is */
  fixed: boolean;
  /** what holds when it is not zero, and what holds when it is */
  yes: Test[];
  no: Test[];
}
const seen = (type: ValType, range: Range, more: Partial<Seen> = {}): Seen => ({
  ...{ type, range, root: {}, plus: 0n, yes: [], no: [] },
  ...more,
  fixed: !!more.fixed && isOne(range),
});

/** an instruction on constants; undefined when it traps */
function computed(name: Scalar, args: Seen[]): Carried | undefined {
  try {
    return onNumber(name, args.map(x => constantOf(x.range)!));
  } catch {
    return undefined;
  }
}
/** r plus a constant, modulo its width */
const shifted = (r: Range, plus: bigint): Range => (plus ? TWO.add(r.width, r, exactly(r.width, plus)) : r);

/** what `x` can be where these comparisons hold; null when they cannot all hold */
function given(x: Seen, tests: Test[]): Range | null {
  let r: Range | null = x.range;
  for (const { op, a, b } of tests) {
    const now = learn(op, a.range, b.range, true);
    if (!now) return null;
    for (const [side, range] of [[a, now[0]], [b, now[1]]] as const)
      if (r && side.root === x.root && range.width === r.width) r = meet(r, shifted(range, x.plus - side.plus));
  }
  return r;
}

/**
 * Meanings on ranges. `marks` collects the constants that are compared with; `assume` is told what holds after a
 * check that did not trap (null: it always traps).
 */
export function onRanges(marks: Set<bigint> = new Set(), assume: (tests: Test[] | null) => void = () => {}): Words<Seen> {
  const compare = (op: string, a: Seen, b: Seen, range: Range): Seen => {
    for (const x of [a, b]) if (x.fixed) for (const d of [-1n, 0n, 1n]) marks.add(x.range.smin + d);
    const yes: Test[] = [{ op, a, b }], no: Test[] = [{ op: OPPOSITE[op], a, b }];
    // a comparison of a condition with zero is the condition again, or its opposite
    if (b.fixed && b.range.umin === 0n && op === 'ne') yes.push(...a.yes), no.push(...a.no);
    if (b.fixed && b.range.umin === 0n && op === 'eq') yes.push(...a.no), no.push(...a.yes);
    return seen('i32', range, { yes, no, fixed: a.fixed && b.fixed });
  };
  return words<Seen>({
    const: (type, n) =>
      type[0] === 'i' ? seen(type, exactly(widthOf(type), carried(type, n)), { fixed: true }) : seen(type, anything(widthOf(type))),
    op(name, [a, b]) {
      const { result } = SCALARS.get(name)!, op = name.slice(4), w = a.range.width, fixed = a.fixed && (b?.fixed ?? true);
      if (name[0] === 'f' || a.type[0] === 'f')
        return seen(result, /^(eq|ne|[lg][te])$/.test(op) ? between(32, 0, 1) : anything(widthOf(result)));
      if (fixed) {
        // the ranges of two numbers may leave some room for the result (8 % 7 is from 0 to 6), and the numbers do not
        const n = computed(name, b ? [a, b] : [a]);
        if (n !== undefined && result[0] === 'i') return seen(result, exactly(widthOf(result), n), { fixed });
      }
      if (op === 'eqz') return compare('eq', a, seen(a.type, exactly(w, 0), { fixed: true }), ONE.eqz(w, a.range));
      if (OPPOSITE[op]) return compare(op, a, b, TWO[op](w, a.range, b.range));
      if (b) {
        const itself = op === 'mul' && a.root === b.root && a.plus === b.plus;
        const range = itself ? square(w, a.range) : (TWO[op]?.(w, a.range, b.range) ?? anything(widthOf(result)));
        const [x, k] = a.fixed && !b.fixed ? [b, a] : [a, b];
        // a constant more or less than something
        if (k.fixed && (op === 'add' || (op === 'sub' && k === b))) {
          const by = op === 'add' ? k.range.smin : -k.range.smin;
          return seen(result, range, { fixed, root: x.root, plus: x.plus + by });
        }
        // not zero only when both are not; zero only when both are
        if (op === 'and') return seen(result, range, { fixed, yes: [...a.yes, ...b.yes] });
        if (op === 'or') return seen(result, range, { fixed, no: [...a.no, ...b.no] });
        return seen(result, range, { fixed });
      }
      const bits = /^extend(\d+)_s$/.exec(op), half = bits ? 1n << (BigInt(bits[1]) - 1n) : 0n;
      if (bits) return seen(result, within(a.range, -half, half - 1n) ? a.range : between(w, -half, half - 1n), { fixed });
      if (op === 'wrap_i64') return seen(result, narrow(a.range, 32), { fixed });
      if (op === 'extend_i32_s') return seen(result, signExtend(a.range, 64), { fixed });
      if (op === 'extend_i32_u') return seen(result, zeroExtend(a.range, 64), { fixed });
      return seen(result, ONE[op] ? ONE[op](w, a.range) : anything(widthOf(result)), { fixed: fixed && !!ONE[op] });
    },
    select(c, a, b) {
      const x = isOne(c.range) && c.range.umin === 0n ? null : given(a, c.yes), y = has(c.range, 0) ? given(b, c.no) : null;
      const range = x && y ? join(x, y) : (x ?? y ?? a.range), fixed = a.fixed && b.fixed && c.fixed;
      return seen(a.type, range, a.root === b.root && a.plus === b.plus ? { fixed, root: a.root, plus: a.plus } : { fixed });
    },
    trapIf: c => assume(has(c.range, 0) ? c.no : null),
    typeOf: x => x.type,
  });
}

/** what is known where control is: each value's range; null where control never gets */
type State = Map<AnyValue, Range> | null;

/** what the values of a function can be */
export interface Ranges {
  /** what a value can be; where control is at `at` (just before that op, or at the start of that block), if given */
  of(v: AnyValue, at?: AnyValue | Block<any>): Range;
  /** whether control can get to a block */
  reaches(block: Block<any>): boolean;
}

/** the ranges of a function; `params` says what is known of its parameters, by name */
export function rangesOf(fn: Fn<any>, params: Record<string, Range> = {}): Ranges {
  const types = typesOf(fn), marks = new Set<bigint>(), widthAt = (v: AnyValue) => widthOf(types.get(v)!);
  // facts about the code, the same in every state: constants, "this is that plus 4", and what a condition compared
  const fixed = new Set<AnyValue>(), links = new Map<AnyValue, { root: AnyValue; plus: bigint }>();
  const conditions = new Map<AnyValue, Pick<Seen, 'yes' | 'no'>>();

  const look = (s: Map<AnyValue, Range>, v: AnyValue): Range => {
    const r = s.get(v) ?? anything(widthAt(v)), link = links.get(v);
    return link ? (meet(r, shifted(look(s, link.root), link.plus)) ?? r) : r;
  };
  /** the state where these comparisons hold */
  const assume = (s: Map<AnyValue, Range>, list: Test[]): State => {
    const next = new Map(s);
    const now = (x: Seen): Range => {
      if (x.fixed) return x.range;
      return x.root instanceof Value ? shifted(look(next, x.root as AnyValue), x.plus) : anything(x.range.width);
    };
    for (const { op, a, b } of list) {
      const learnt = learn(op, now(a), now(b), true);
      if (!learnt) return null;
      for (const [x, range] of [[a, learnt[0]], [b, learnt[1]]] as const)
        if (!x.fixed && x.root instanceof Value && !narrowed(next, x.root as AnyValue, shifted(range, -x.plus))) return null;
    }
    return next;
  };
  /** note that a value is in a range, and what it is made from with it; false when it cannot be */
  const narrowed = (s: Map<AnyValue, Range>, v: AnyValue, to: Range): boolean => {
    const r = meet(look(s, v), to), link = links.get(v);
    if (r) s.set(v, r);
    return !!r && (!link || narrowed(s, link.root, shifted(r, -link.plus)));
  };
  /** the state after one op */
  const step = (v: AnyValue, state: Map<AnyValue, Range>): State => {
    let s: State = new Map(state);
    const o = meaningOf(v.op), type = types.get(v)!;
    let r: Seen;
    if (o) {
      const m = onRanges(marks, list => void (s = s && list && assume(s, list)));
      const args = v.args.map((a: AnyValue) => seen(types.get(a)!, look(state, a), { root: a, fixed: fixed.has(a), ...conditions.get(a) }));
      const got = o.means(m, args, v.attrs);
      r = typeof got === 'number' || typeof got === 'bigint' ? seen(type, exactly(widthAt(v), carried(type, got)), { fixed: true }) : got;
    } else {
      const bounds = boundsOf(v.op, v.attrs);
      r = seen(type, bounds ? between(widthAt(v), ...bounds) : anything(widthAt(v)));
    }
    if (r.fixed) fixed.add(v);
    if (r.root instanceof Value && r.root !== v) links.set(v, { root: r.root as AnyValue, plus: r.plus });
    if (r.yes.length || r.no.length) conditions.set(v, { yes: r.yes, no: r.no });
    if (s && v.hasResult) s.set(v, r.range);
    return s;
  };

  const ends = new Map((fn.blocks as Block<any>[]).map(b => [b, endOf(b)]));
  const waysOf = (b: Block<any>): Way[] => {
    const e = ends.get(b)!;
    return 'ways' in e ? e.ways : [];
  };
  const isWay = (n: Block<any> | Way): n is Way => 'gives' in n;
  const taken = (w: When, s: Map<AnyValue, Range>): State => {
    const on = look(s, w.on), t = conditions.get(w.on), here = seen(types.get(w.on)!, on, { root: w.on });
    const is = (n: number | bigint, op: string): Test => ({ op, a: here, b: seen(here.type, exactly(on.width, n), { fixed: true }) });
    if ('is' in w) return assume(s, [is(w.is, 'eq')]);
    if ('not' in w) return assume(s, w.not.map(n => is(n, 'ne')));
    return assume(s, [is(0, w.yes ? 'ne' : 'eq'), ...((w.yes ? t?.yes : t?.no) ?? [])]);
  };
  // the graph the solver walks: blocks, and between them the edges, where a branch teaches and parameters are passed
  const graph = tk.view.graph<Block<any> | Way>({
    nodes: [...fn.blocks, ...fn.blocks.flatMap(waysOf)],
    entry: fn.entry,
    succ: n => (isWay(n) ? [n.to] : waysOf(n)),
  });
  const start: State = new Map((fn.params as AnyValue[]).map(p => [p, params[p.name ?? ''] ?? anything(widthAt(p))]));
  const run = (block: Block<any>, s: State, until?: AnyValue): State => {
    for (const v of computing(block)) {
      if (!s || v === until) return s;
      s = step(v, s);
    }
    return s;
  };
  const either = (a: State, b: State): State => {
    if (!a || !b) return a ?? b;
    const both = new Map<AnyValue, Range>();
    for (const [v, r] of a) if (b.has(v)) both.set(v, join(r, b.get(v)!));
    return both;
  };
  const transfer = (n: Block<any> | Way, s: State): State => {
    if (!isWay(n)) return run(n, s);
    const to = s && (n.when ? taken(n.when, s) : new Map(s));
    if (!to) return null;
    const passed = n.gives.map(([, from]) => look(to, from));
    n.gives.forEach(([p], i) => to.set(p, passed[i]));
    return to;
  };
  const solution = tk.std.dataflow<Block<any> | Way, State>(graph, {
    bottom: () => null,
    boundary: start,
    join: either,
    equal: (a, b) => a === b || (!!a && !!b && a.size === b.size && [...a].every(([v, r]) => b.has(v) && sameRange(r, b.get(v)!))),
    widen: (a, b) => {
      if (!a || !b) return b;
      const list = [...marks];
      return new Map([...b].map(([v, r]) => [v, a.has(v) ? widen(a.get(v)!, r, list) : r]));
    },
    transfer,
  });
  // Widening went too far where a loop limits itself later on (`s = (s + c) & 1023`). What holds after a block follows
  // from what holds before it, so working it out again from the solution can only sharpen it.
  const before = new Map(graph.nodes.map(n => [n, solution.in(n)])), after = new Map(graph.nodes.map(n => [n, solution.out(n)]));
  const from = new Map<unknown, (Block<any> | Way)[]>(graph.nodes.map(n => [n, []]));
  for (const n of graph.nodes) for (const to of graph.succ(n)) from.get(to)!.push(n);
  const { rpo } = tk.std.depthFirst(graph);
  for (let round = 0; round < 2; round++)
    for (const n of rpo) {
      before.set(n, from.get(n)!.reduce((s: State, p) => either(s, after.get(p)!), n === fn.entry ? start : null));
      after.set(n, transfer(n, before.get(n)!));
    }

  const at = (where: AnyValue | Block<any>): State => {
    if (!(where instanceof Value)) return before.get(where as Block<any>)!;
    return where.block ? run(where.block, before.get(where.block)!, where as AnyValue) : start;
  };
  return {
    of(v, where) {
      const s = where ? at(where) : v.block ? after.get(v.block)! : start;
      return s ? look(s, v) : anything(widthAt(v));
    },
    reaches: block => !!before.get(block),
  };
}

/** the ranges of a function, as an analysis: `fn.get(ranges)`, or `.needs({ r: ranges })` in a pass */
export const ranges = tk.analysis('ranges', (fn: Fn<any>) => rangesOf(fn));
