// compare.ts — do two functions do the same for every input?
//
// Both run on terms (symbolic.ts), over the same unknown inputs. What is left is one condition: the inputs for which
// they differ. It is settled in steps, the cheap ones first: algebra may show it can never hold; trying some inputs may
// find one where it does; the solver decides the rest, by cases if need be, or gives up. A difference is only reported
// after the two functions, run on the input that was found, gave different answers.

import { Fn, tk } from '@go-go-golems/compiler-toolkit';
import type { AnyValue, Block } from '@go-go-golems/compiler-toolkit';
import { computing, endOf, entering, typesOf } from './flow.ts';
import { meaningOf, onNumbers } from './means.ts';
import { meet } from './range.ts';
import type { Range } from './range.ts';
import { ranges } from './ranges.ts';
import { decide } from './solve.ts';
import type { Limits } from './solve.ts';
import { Unsupported, symbolic, widthOf } from './symbolic.ts';
import type { LoopNames, Outcome, Pass, WalkOptions } from './symbolic.ts';
import { Terms, evaluate, under } from './term.ts';
import type { Term } from './term.ts';
import { carried, settle } from './words.ts';
import type { Carried, ValType } from './words.ts';

/** a function, or the value an expression ends in (of an IR without blocks) */
export type Code = Fn<any> | AnyValue;

export type Comparison =
  | { verdict: 'equal'; /** what settled it */ by: 'algebra' | 'solver' }
  | {
      verdict: 'different';
      /** an input that shows it: one value per parameter */
      inputs: Carried[];
      /** what each gives for it: its result, or 'a trap' */
      before: string;
      after: string;
    }
  | { verdict: 'unknown'; reason: string };

export interface CompareOptions extends Limits, WalkOptions {}

/** the numbers most mistakes are about, for an integer or the bits of a float */
const EDGES = [
  ...[0n, 1n, -1n, 2n, 3n, 7n, 8n, 31n, 32n, 63n, 64n, 255n, 256n],
  ...[0x7fffffffn, -0x80000000n, 0xffffffffn, 1n << 63n, (1n << 63n) - 1n],
];

/** numbers that look random, the same in every run */
export function random(seed: number): (below: number) => number {
  let s = seed | 0;
  return below => {
    s = (Math.imul(s ^ (s >>> 15), 0x2c1b3c6d) + 0x6d2b79f5) | 0;
    return ((s ^ (s >>> 13)) >>> 0) % below;
  };
}
/** a value of a type: often an edge, else random bits */
export function sample(type: ValType, pick: (below: number) => number): Carried {
  const near = BigInt(pick(5) - 2), edge = EDGES[pick(EDGES.length)];
  const n = pick(2) ? edge + (pick(4) ? 0n : near) : (BigInt(pick(2 ** 32)) << 32n) | BigInt(pick(2 ** 32));
  return widthOf(type) === 64 ? settle(type, n) : settle(type, Number(BigInt.asIntN(32, n)));
}

export function compare(before: Code, after: Code, options: CompareOptions = {}): Comparison {
  const types = parametersOf(before);
  // with loops: try to show that the two stay in step for any number of turns, before counting turns
  if (!loopy(before) || !loopy(after)) return attemptAt(options);
  const loops = [before, after] as [Fn<any>, Fn<any>];
  let matched = attemptAt(options, pairLoops(...loops));
  if (matched.verdict === 'equal') return matched;
  const again = attemptAt(options, pairLoops(...loops, sameValues(...loops)));
  if (again.verdict === 'equal') return again;
  if (/their loops$/.test((matched as { reason?: string }).reason ?? '')) matched = again;
  const r = attemptAt(options);
  if (r.verdict === 'unknown' && matched.verdict === 'unknown') return { verdict: 'unknown', reason: `${r.reason} (${matched.reason})` };
  return r;

  function attemptAt(options: CompareOptions, names?: [LoopNames, LoopNames]): Comparison {
    const T = new Terms(), inputs = types.map((t, i) => T.input(widthOf(t), `x${i}`));
    let f: Outcome, g: Outcome;
    try {
      f = symbolic(T, before, inputs, { ...options, names: names?.[0] });
      g = symbolic(T, after, inputs, { ...options, names: names?.[1] });
    } catch (e) {
      if (e instanceof Unsupported) return { verdict: 'unknown', reason: e.message };
      throw e;
    }
    const other = mismatch(f, g);
    if (other) return { verdict: 'unknown', reason: other };
    const differ = T.and(
      T.not(T.or(f.cut, g.cut, f.undefined, f.outside, g.outside)),
      T.or(
        g.undefined,
        T.bin('xor', f.trapped, g.trapped),
        T.bin('xor', f.returned, g.returned),
        ...f.effects.map((e, k) => T.or(T.bin('xor', e.when, g.effects[k].when), T.and(e.when, unequal(T, e.args, g.effects[k].args)))),
        ...headsDiffer(T, f, g),
        T.and(f.returned, unequal(T, f.values, g.values)),
      ),
    );
    const by = differ === T.no ? 'algebra' : 'solver';
    if (differ !== T.no) {
      const at = distinguish(T, differ, inputs, options);
      if ('reason' in at) return { verdict: 'unknown', reason: at.reason };
      if (at.found && names) return { verdict: 'unknown', reason: 'they do not pass equal values around their loops' };
      if (at.found) return confirm(before, after, types, inputs, f, g, at.found);
    }
    // equal as far as the loops were followed: does any input go further?
    const longer = T.and(T.or(f.cut, g.cut), T.not(T.or(f.undefined, f.outside, g.outside)));
    if (longer === T.no || decide(T, longer, options).found === false) return { verdict: 'equal', by };
    return {
      verdict: 'unknown',
      reason: `no difference in runs of at most ${options.turns ?? 8} turns of a loop, and longer ones are open`,
    };
  }
}

const loopy = (code: Code): boolean => code instanceof Fn && code.get(tk.std.depthFirst).retreating.length > 0;

/** values of an input that make a condition hold: some tries first, then the solver */
function distinguish(T: Terms, differ: Term, inputs: Term[], options: CompareOptions): { found?: Map<Term, bigint> } | { reason: string } {
  const terms = under([differ]), unknowns = terms.filter(t => t.op === 'input'), pick = random(1);
  const holds = (at: Map<Term, bigint>) => evaluate(terms, t => at.get(t) ?? 0n).get(differ) === 1n;
  for (let k = 0; k < 200; k++) {
    const at = new Map(unknowns.map(t => [t, BigInt.asUintN(t.width, BigInt(sample(t.width === 64 ? 'i64' : 'i32', pick)))]));
    if (holds(at)) return { found: shrink(at) };
  }
  const { found, inputs: at, conflicts } = decide(T, differ, options);
  if (found === null) return { reason: `no difference found, but no proof after ${conflicts} steps of the solver` };
  return { found: found ? shrink(at) : undefined };

  /** smaller numbers that still do: the smallest first, then what is left after taking a power of two away */
  function shrink(at: Map<Term, bigint>): Map<Term, bigint> {
    let tries = 2_000;
    const better = (t: Term): bigint | undefined => {
      const now = at.get(t) ?? 0n, size = now >> BigInt(t.width - 1) ? (1n << BigInt(t.width)) - now : now;
      const less = Array.from({ length: t.width }, (_, k) => size - (1n << BigInt(t.width - 1 - k)));
      const smaller = [0n, 1n, 2n, 3n, ...less].filter(n => n >= 0n && n < size).flatMap(n => [n, -n]);
      return smaller.map(n => BigInt.asUintN(t.width, n)).find(n => tries-- > 0 && holds(new Map(at).set(t, n)));
    };
    for (let again = true; again; ) {
      again = false;
      for (const t of inputs) {
        const n = better(t);
        if (n === undefined) continue;
        at = new Map(at).set(t, n);
        again = true;
      }
    }
    return at;
  }
}

/** the terms say that this input tells the two apart: run both on it */
function confirm(before: Code, after: Code, types: ValType[], inputs: Term[], f: Outcome, g: Outcome, at: Map<Term, bigint>): Comparison {
  const xs = inputs.map((t, i) => number(types[i], at.get(t) ?? 0n));
  const all = under([f.trapped, g.trapped, g.undefined, ...f.values, ...g.values]), value = evaluate(all, t => at.get(t) ?? 0n);
  const box = all.find(t => t.op === 'input' && !inputs.includes(t))?.name;
  const says = (o: Outcome) =>
    value.get(o.trapped) ? TRAP : o.values.map((v, k) => String(number(resultType(before, k), value.get(v)!))).join(', ');
  const expected = [says(f), says(g)], ran = [attempt(before, xs), attempt(after, xs)];
  // with nothing but the inputs in it, what the terms say is what the meanings say
  const [a, b] = box ? ran : ran.map((r, k) => r ?? expected[k]);
  if (value.get(g.undefined))
    return { verdict: 'different', inputs: xs, before: a ?? expected[0], after: 'a broken fact (nsw, nuw or exact)' };
  if (a !== undefined && b !== undefined && a !== b) return { verdict: 'different', inputs: xs, before: a, after: b };
  if (box) {
    const reason = `not equal by their meanings alone: it depends on ${/^[^\s(]*/.exec(box)![0]}, which has none`;
    return searched(before, after, types) ?? { verdict: 'unknown', reason };
  }
  const reason = `the meanings give ${expected.join(' and ')} for ${xs.join(', ')}, but running both gives ${a}`;
  return { verdict: 'unknown', reason: `${reason}: an op's eval and its meaning disagree (checkOps finds which)` };
}

const TRAP = 'a trap';
const number = (type: ValType, n: bigint): Carried => settle(type, widthOf(type) === 64 ? n : Number(n));

/** the terms cannot tell what a black box gives, but its `eval` may: run both on some inputs */
function searched(before: Code, after: Code, types: ValType[]): Comparison | undefined {
  const pick = random(2);
  const differ = (inputs: Carried[]): Comparison | undefined => {
    const [a, b] = [attempt(before, inputs, 20_000), attempt(after, inputs, 20_000)];
    return a !== undefined && b !== undefined && a !== b ? { verdict: 'different', inputs, before: a, after: b } : undefined;
  };
  for (let k = 0; k < 200; k++) {
    const xs = types.map(t => (t[0] === 'f' && pick(2) ? carried(t, FLOATS[pick(FLOATS.length)]) : sample(t, pick)));
    if (!differ(xs)) continue;
    types.forEach((t, i) => {
      const zero = xs.map((x, j) => (j === i ? carried(t, 0) : x));
      if (differ(zero)) xs[i] = zero[i];
    });
    return differ(xs);
  }
  return undefined;
}
const FLOATS = [0, -0, 1, -1, 0.5, 1.5, 3, 1e10, 1e-40, Infinity, -Infinity, NaN];

/** the types of a function's parameters; of an expression's, in the order of their indices */
function parametersOf(code: Code): ValType[] {
  const fn = code instanceof Fn ? code : code.fn!, types = typesOf(fn);
  if (code instanceof Fn) return (fn.params as AnyValue[]).map(p => types.get(p)!);
  const out: ValType[] = [];
  for (const v of fn.values() as AnyValue[]) if (v.kind === 'param') out[v.attrs.index] = types.get(v)!;
  return Array.from(out, t => t ?? 'i32');
}
function resultType(code: Code, k: number): ValType {
  if (!(code instanceof Fn)) return typesOf(code.fn!).get(code) ?? 'i32';
  const types = typesOf(code);
  for (const b of code.blocks) if (b.terminator?.kind === 'ret') return types.get(b.terminator.args[k] as AnyValue) ?? 'i32';
  return 'i32';
}

/** why the effects or results of two functions cannot be put side by side */
function mismatch(f: Outcome, g: Outcome): string | undefined {
  if (f.values.length && g.values.length) {
    if (f.values.length !== g.values.length) return `one returns ${f.values.length} values, the other ${g.values.length}`;
    if (f.values.some((v, k) => v.width !== g.values[k].width)) return 'they return values of different widths';
  }
  for (let k = 0; k < Math.max(f.effects.length, g.effects.length); k++) {
    const [a, b] = [f.effects[k], g.effects[k]];
    if (!a || !b || a.op !== b.op || a.what !== b.what || a.args.length !== b.args.length)
      return `their effects differ: ${a ? a.what : 'nothing'} before, ${b ? b.what : 'nothing'} after`;
  }
  return undefined;
}
const unequal = (T: Terms, xs: Term[], ys: Term[]): Term =>
  T.or(...xs.map((x, k) => (ys[k] === undefined ? T.no : x.width === ys[k].width ? T.not(T.eq(x, ys[k])) : T.yes)));

/**
 * Names for the loops of two functions, the same for what belongs together: a pass works on a copy, so a header keeps
 * its name and a parameter's origin is the one it copies. Otherwise they go by their order. Two parameters with one name
 * are equal as long as the functions are in step, so what the ranges of either say holds for both.
 */
function pairLoops(before: Fn<any>, after: Fn<any>, guess?: Pairs): [LoopNames, LoopNames] {
  const [ours, theirs] = [headsOf(before), headsOf(after)], known = new Map(ours.map(b => [b.name, b]));
  const byName = theirs.every(b => known.has(b.name));
  const partner = guess?.heads ?? new Map(theirs.map((b, k) => [b, byName ? known.get(b.name) : ours[k]]));
  const names = new Map<AnyValue, { name: string; range: Range }>(), [r, s] = [before.get(ranges), after.get(ranges)];
  ours.forEach((b, k) => entering(b).forEach((p, i) => names.set(p, { name: `loop ${k} value ${i}`, range: r.of(p, b) })));
  theirs.forEach((b, k) => {
    const mine = partner.get(b), from = mine ? entering(mine) : [], params = entering(b);
    const copied = params.map(p => p.origin()[0] as AnyValue);
    const byOrigin = copied.some(o => from.includes(o));
    params.forEach((p, i) => {
      const o = guess ? guess.values.get(p) : byOrigin ? copied[i] : from[i];
      const same = o && from.includes(o) ? names.get(o)! : undefined, range = s.of(p, b);
      if (same) same.range = meet(same.range, range) ?? range;
      names.set(p, same ?? { name: `loop ${k} value ${i} of the second`, range });
    });
  });
  const name = (b: Block<any> | undefined, other: string) => (b ? `loop ${ours.indexOf(b)}` : other);
  const value = (p: AnyValue) => names.get(p)!;
  return [
    { head: b => name(b, ''), value },
    { head: b => name(partner.get(b), `a loop of the second, ${b.name}`), value },
  ];
}
const headsOf = (fn: Fn<any>): Block<any>[] => {
  const { all } = fn.get(tk.std.loops);
  return fn.get(tk.std.depthFirst).rpo.filter(b => all.some(l => l.header === b));
};

/** which loop of the first a loop of the second belongs to, and which of its parameters is which: no two the same one */
interface Pairs {
  heads: Map<Block<any>, Block<any> | undefined>;
  values: Map<AnyValue, AnyValue>;
}
/**
 * A guess for functions that carry the same values in another order, as a code generator's loop does: both run on some
 * inputs, and what takes the same values, turn by turn, belongs together. The proof does not rely on it: a wrong guess
 * only leaves the comparison open.
 */
function sameValues(before: Fn<any>, after: Fn<any>): Pairs {
  const pick = random(3), types = parametersOf(before);
  const samples = Array.from({ length: 12 }, (_, k) => types.map(t => carried(t, k < 8 ? pick(12) : (sample(t, pick) as number))));
  const [ours, theirs] = [before, after].map(fn => {
    const seen = new Map<unknown, string[]>(headsOf(fn).flatMap(b => [b, ...entering(b)].map(x => [x, []])));
    for (const xs of samples) {
      let turns = 40; // of all loops together: the two may take a different number of steps for one
      follow(fn, xs, (b, at) => {
        if (!seen.has(b)) return true;
        seen.get(b)!.push('.');
        for (const p of entering(b)) seen.get(p)!.push(String(at.get(p)));
        return --turns > 0;
      });
      for (const said of seen.values()) said.push('|');
    }
    return new Map([...seen].map(([x, said]) => [x, said.join(' ')]));
  });
  const heads: Pairs['heads'] = new Map(), values: Pairs['values'] = new Map(), free = new Set(headsOf(before));
  for (const b of headsOf(after)) {
    const shared = (h: Block<any>) => entering(b).filter(p => entering(h).some(q => ours.get(q) === theirs.get(p))).length;
    const [mine] = [...free].filter(h => ours.get(h) === theirs.get(b)).sort((x, y) => shared(y) - shared(x));
    heads.set(b, mine);
    if (!mine) continue;
    free.delete(mine);
    const left = new Set(entering(mine));
    for (const p of entering(b)) {
      const q = [...left].find(x => ours.get(x) === theirs.get(p));
      if (q) values.set(p, q), left.delete(q);
    }
  }
  return { heads, values };
}
/** run a function by its meanings while `see` says so, block by block, until it ends, traps, or meets what has no meaning */
function follow(fn: Fn<any>, inputs: Carried[], see: (b: Block<any>, at: Map<AnyValue, Carried>) => boolean, fuel = 20_000): void {
  const at = new Map((fn.params as AnyValue[]).map((p, i) => [p, inputs[i]]));
  for (let b: Block<any> = fn.entry; see(b, at); ) {
    for (const v of computing(b)) {
      const o = meaningOf(v.op);
      if (!o || --fuel < 0) return;
      try {
        at.set(v, onNumbers(o, v.args.map((a: AnyValue) => at.get(a)!), v.attrs));
      } catch {
        return;
      }
    }
    const end = endOf(b);
    if (!('ways' in end) || --fuel < 0) return;
    const taken = end.ways.find(({ when }) => !when || ('yes' in when ? !!at.get(when.on) === when.yes : !('is' in when) || when.is === at.get(when.on)))!;
    const given = taken.gives.map(([to, from]) => [to, at.get(from)!] as const);
    for (const [to, x] of given) at.set(to, x);
    b = taken.to;
  }
}

/** whether two functions could leave step at a loop: get there on other inputs, or with other values for what they share */
function headsDiffer(T: Terms, f: Outcome, g: Outcome): Term[] {
  const never: Pass = { when: T.no, values: new Map(), memory: '' };
  return [...new Set([...f.heads.keys(), ...g.heads.keys()])].flatMap(name => {
    const [a, b] = [f.heads.get(name), g.heads.get(name)];
    return (['in', 'again'] as const).map(way => {
      const [x, y] = [a?.[way] ?? never, b?.[way] ?? never], shared = [...x.values.keys()].filter(k => y.values.has(k));
      if (x.when === T.no && y.when === T.no) return T.no;
      const values = unequal(T, shared.map(k => x.values.get(k)!), shared.map(k => y.values.get(k)!));
      return T.or(T.bin('xor', x.when, y.when), T.and(x.when, x.memory === y.memory ? values : T.yes));
    });
  });
}

/** what a function gives when the toolkit runs it with its ops' `eval`s; undefined when it cannot run by itself, or not end */
function attempt(code: Code, inputs: Carried[], fuel = 1_000_000): string | undefined {
  if (!(code instanceof Fn) || !code.module) return undefined;
  const { module } = code;
  if (module.fns.find(f => f === code) === undefined) return undefined;
  const runs = (v: AnyValue) => v.op.terminator || v.kind === 'phi' || v.kind === 'arg' || v.op.spec.eval;
  if (!(code.values() as AnyValue[]).every(runs)) return undefined;
  try {
    const r = module.run(code.name, inputs, { fuel });
    return Array.isArray(r) ? r.join(', ') : String(r);
  } catch (e) {
    // a trap is an error an op threw on purpose; a missing context or a mistake in an `eval` is not
    const name = (e as Error)?.constructor?.name;
    return name === 'Trap' || (e as Error)?.message === 'trap' || (e as Error)?.message === 'unreachable' ? TRAP : undefined;
  }
}
