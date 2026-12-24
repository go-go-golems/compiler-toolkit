// symbolic.ts — running a function on terms: what it returns, when it traps, and what else it does, for all inputs at
// once.
//
// The walk goes through the blocks in an order where a block comes after everything that leads to it. Each block has
// a condition, `when`: the inputs for which control gets there. Where paths meet, a value is a choice between what each
// path brings.
//
// There are two ways to walk a loop. By `turns`, its body is walked again and again, up to a limit; `cut` says for
// which inputs that was not enough. By `names`, its body is walked once, from any state: the parameters of its header
// become unknowns with the names given, and what is passed to them, on the way in and on the way back, is noted in
// `heads`. Two functions that pass equal values under equal names stay in step however long they run (compare.ts).
// "Any state" is any that fits the ranges of those parameters, which ranges.ts has shown for every turn.
//
// An op without a meaning is a black box: its result is an unknown, named by the op, its attributes and its
// arguments, so the same box with the same arguments gives the same unknown in both functions of a comparison. A box
// that reads also depends on the writes before it; one that writes or calls is an effect, kept in order.

import { Fn, tk } from '@go-go-golems/compiler-toolkit';
import type { AnyValue, Block, Op } from '@go-go-golems/compiler-toolkit';
import { computing, endOf, entering, typesOf } from './flow.ts';
import type { When } from './flow.ts';
import { boundsOf, meaningOf } from './means.ts';
import { brokenFact, uncheckedFact } from './mid.ts';
import { anything, between } from './range.ts';
import type { Range } from './range.ts';
import { Terms, isC } from './term.ts';
import type { Term } from './term.ts';
import { SCALARS, carried, onNumber, settle, words } from './words.ts';
import type { Carried, Scalar, ValType, Words } from './words.ts';

export const widthOf = (type: ValType): number => (type === 'i64' || type === 'f64' ? 64 : 32);

/** a function the walk cannot follow, and why */
export class Unsupported extends Error {}

/** where the walk is: the condition to be here at all, and the condition to have trapped so far */
export interface Here {
  when: Term;
  trapped: Term;
}

/** meanings on terms: `here` says when the code runs, and learns when it traps */
export function onTerms(T: Terms, here: Here): Words<Term> {
  const trapWhen = (c: Term) => {
    here.trapped = T.or(here.trapped, T.and(here.when, c));
    here.when = T.and(here.when, T.not(c));
  };
  return words<Term>({
    const: (type, n) => T.const(widthOf(type), carried(type, n)),
    op: (name, args) => scalar(T, name, args, trapWhen),
    select: (c, a, b) => T.ite(T.truth(c), a, b),
    trapIf: c => trapWhen(T.truth(c)),
    typeOf: t => (t.width === 64 ? 'i64' : 'i32'),
  });
}

/** what each Wasm number instruction is as a term; float arithmetic is a black box */
function scalar(T: Terms, name: Scalar, args: Term[], trapWhen: (c: Term) => void): Term {
  const [x, y] = args, w = x.width, op = name.slice(4), is = (c: Term) => T.zext(c, 32);
  if (name[0] === 'i' && !op.startsWith('trunc') && !op.startsWith('reinterpret'))
    switch (op) {
      case 'eqz':
        return is(T.eq(x, T.const(w, 0)));
      case 'eq':
        return is(T.eq(x, y));
      case 'ne':
        return is(T.not(T.eq(x, y)));
      case 'lt_s':
        return is(T.slt(x, y));
      case 'lt_u':
        return is(T.ult(x, y));
      case 'gt_s':
        return is(T.slt(y, x));
      case 'gt_u':
        return is(T.ult(y, x));
      case 'le_s':
        return is(T.not(T.slt(y, x)));
      case 'le_u':
        return is(T.not(T.ult(y, x)));
      case 'ge_s':
        return is(T.not(T.slt(x, y)));
      case 'ge_u':
        return is(T.not(T.ult(x, y)));
      case 'add':
      case 'sub':
      case 'mul':
      case 'and':
      case 'or':
      case 'xor':
        return T.bin(op, x, y);
      case 'div_u':
      case 'rem_u':
        trapWhen(T.eq(y, T.const(w, 0)));
        return T.bin(op === 'div_u' ? 'udiv' : 'urem', x, y);
      case 'div_s':
      case 'rem_s': {
        trapWhen(T.eq(y, T.const(w, 0)));
        if (op === 'div_s') trapWhen(T.and(T.eq(x, T.const(w, 1n << BigInt(w - 1))), T.eq(y, T.const(w, -1))));
        // on the sizes, then the sign: of both for a quotient, of x for a remainder
        const nx = T.slt(x, T.const(w, 0)), ny = T.slt(y, T.const(w, 0));
        const r = T.bin(op === 'div_s' ? 'udiv' : 'urem', T.ite(nx, T.neg(x), x), T.ite(ny, T.neg(y), y));
        return T.ite(op === 'div_s' ? T.bin('xor', nx, ny) : nx, T.neg(r), r);
      }
      case 'shl':
      case 'shr_u':
      case 'shr_s': // the amount is taken modulo the width
        return T.bin(op === 'shl' ? 'shl' : op === 'shr_u' ? 'lshr' : 'ashr', x, T.bin('and', y, T.const(w, w - 1)));
      case 'rotl':
      case 'rotr': {
        const by = T.bin('and', op === 'rotl' ? y : T.neg(y), T.const(w, w - 1));
        const rest = T.bin('and', T.neg(by), T.const(w, w - 1));
        return T.bin('or', T.bin('shl', x, by), T.bin('lshr', x, rest));
      }
      case 'clz':
      case 'ctz':
      case 'popcnt':
        return T.count(op, x);
      case 'extend8_s':
        return T.sext(T.extract(x, 0, 8), w);
      case 'extend16_s':
        return T.sext(T.extract(x, 0, 16), w);
      case 'extend32_s':
        return T.sext(T.extract(x, 0, 32), w);
      case 'wrap_i64':
        return T.extract(x, 0, 32);
      case 'extend_i32_s':
        return T.sext(x, 64);
      case 'extend_i32_u':
        return T.zext(x, 64);
    }
  // a float is its bits, so the instructions that only move bits are exact
  const sign = T.const(w, 1n << BigInt(w - 1)), rest = T.const(w, (1n << BigInt(w - 1)) - 1n);
  switch (op) {
    case 'abs':
      return T.bin('and', x, rest);
    case 'neg':
      return T.bin('xor', x, sign);
    case 'copysign':
      return T.bin('or', T.bin('and', x, rest), T.bin('and', y, sign));
    case 'reinterpret_f32':
    case 'reinterpret_f64':
    case 'reinterpret_i32':
    case 'reinterpret_i64':
      return x;
  }
  const { params, result } = SCALARS.get(name)!, known = folded(T, args, params, result, (...xs) => onNumber(name, xs));
  if (known) return known;
  const key = `${name}(${args.map(a => a.id).join(', ')})`;
  if (/^trunc_f/.test(op)) trapWhen(T.input(1, `${key} traps`));
  return T.input(widthOf(result), key);
}
/** a black box with nothing but constants going in, worked out; undefined when it is not, or when it throws */
function folded(T: Terms, args: Term[], takes: readonly ValType[], gives: ValType, f: (...xs: Carried[]) => unknown): Term | undefined {
  if (!args.every(isC)) return undefined;
  try {
    const r = f(...args.map((a, k) => settle(takes[k], a.width === 64 ? a.n : Number(a.n))));
    return typeof r === 'number' || typeof r === 'bigint' ? T.const(widthOf(gives), r) : undefined;
  } catch {
    return undefined;
  }
}

/** an op with an effect, as it happened: when, which one, with what */
export interface Effect {
  when: Term;
  op: Op;
  what: string;
  args: Term[];
}
/** what a function does, for all inputs */
export interface Outcome {
  /** what it returns, for the inputs for which it does */
  values: Term[];
  returned: Term;
  trapped: Term;
  /** a broken fact of Mid came to matter: nothing is promised for these inputs */
  undefined: Term;
  /** the inputs that need more turns of a loop than were walked */
  cut: Term;
  /** an unknown would have a value outside the range that is known for it: this cannot happen */
  outside: Term;
  effects: Effect[];
  /** for each loop walked by names: what its header gets from outside, and from the loop's own end */
  heads: Map<string, { in: Pass; again: Pass }>;
}
/** what is passed to a loop's header, by the names of its parameters, and when */
export interface Pass {
  when: Term;
  values: Map<string, Term>;
  memory: string;
}
/** what to call a function's loops, by their headers, and the parameters of those, with the range each is known to have */
export interface LoopNames {
  head(b: Block<any>): string;
  value(p: AnyValue): { name: string; range: Range };
}

/** a value along the way: what it is, and (for Mid's facts) when it is poison */
interface Known {
  term: Term;
  poison: Term;
}
/** the state of the walk on one path */
interface Path {
  when: Term;
  values: Map<AnyValue, Known>;
  /** which writes a read sees: a name for the state they leave */
  memory: string;
}
/** a block at one turn of each loop around it, and the paths that have come to it */
interface Stop {
  block: Block<any>;
  turns: number[];
  order: number[];
  from: Path[];
}

export interface WalkOptions {
  /** how many times a loop's body is walked; default 8 */
  turns?: number;
  /** how many blocks are walked, counting each turn, before giving up */
  steps?: number;
}

/** run a function, or the expression a value is the root of, on terms: one for each parameter */
export function symbolic(T: Terms, code: Fn<any> | AnyValue, inputs: Term[], options: WalkOptions & { names?: LoopNames } = {}): Outcome {
  const walk = new Walk(T, code instanceof Fn ? code : code.fn!, inputs);
  if (code instanceof Fn) walk.blocks(options);
  else walk.expression(code);
  return walk.out;
}

class Walk {
  declare private readonly T: Terms;
  declare private readonly fn: Fn<any>;
  declare private readonly inputs: Term[];
  declare private readonly types: Map<AnyValue, ValType>;
  declare readonly out: Outcome;
  constructor(T: Terms, fn: Fn<any>, inputs: Term[]) {
    this.T = T;
    this.fn = fn;
    this.inputs = inputs;
    this.types = typesOf(fn);
    this.out = { values: [], returned: T.no, trapped: T.no, undefined: T.no, cut: T.no, outside: T.no, effects: [], heads: new Map() };
  }
  private begin(params: AnyValue[]): Path {
    const values = new Map(params.map(p => [p, { term: this.inputs[p.attrs.index], poison: this.T.no }]));
    return { when: this.T.yes, values, memory: 'start' };
  }

  expression(root: AnyValue): void {
    const all = this.fn.values() as AnyValue[], needed = new Set([root]);
    for (const v of [...all].reverse()) if (needed.has(v)) v.args.forEach((a: AnyValue) => needed.add(a));
    const path = this.begin(all.filter(v => v.kind === 'param'));
    this.compute(all.filter(v => needed.has(v) && v.kind !== 'param'), path);
    this.out.values = [this.read(path, root).term];
    this.out.returned = path.when;
  }

  blocks({ turns = 8, steps = 2000, names }: WalkOptions & { names?: LoopNames }): void {
    const { T, fn, out } = this, loops = fn.get(tk.std.loops), { rpo, retreating } = fn.get(tk.std.depthFirst);
    for (const { from, to } of retreating)
      if (!loops.all.some(l => l.header === to && l.contains(from)))
        throw new Unsupported(`the loop through ${to.name} has more than one way in`);
    const place = new Map<unknown, number>(rpo.map((b, i) => [b, i]));
    const around = (b: Block<any>) => loops.all.filter(l => l.contains(b)).sort((x, y) => x.depth - y.depth); // outermost first
    const returns: { when: Term; values: Term[] }[] = [], waiting = new Map<string, Stop>();
    const backs = new Map(loops.all.map(l => [l.header, [] as Path[]]));

    // The order of the walk: a block's place in the graph; inside a loop, the loop's place and turn come before it. So
    // when a block is walked, every path to it is known.
    const arrive = (block: Block<any>, at: number[], path: Path): void => {
      if (path.when === T.no) return;
      const key = `${block.name} ${at.join(' ')}`, stop = waiting.get(key);
      const order = [...around(block).flatMap((l, k) => [place.get(l.header)!, at[k]]), place.get(block)!];
      if (stop) stop.from.push(path);
      else waiting.set(key, { block, turns: at, order, from: [path] });
    };
    arrive(fn.entry, around(fn.entry).map(() => 0), this.begin(fn.params as AnyValue[]));
    for (let n = 0; waiting.size; n++) {
      if (n >= steps) throw new Unsupported(`more than ${steps} blocks to walk`);
      let first: [string, Stop] | undefined;
      for (const e of waiting) if (!first || before(e[1].order, first[1].order)) first = e;
      waiting.delete(first![0]);
      const { block, turns: at, from } = first![1], path = meet(T, from);
      if (names && backs.has(block)) this.enter(block, path, names);
      this.compute(computing(block), path);
      const end = endOf(block);
      if ('unknown' in end) throw new Unsupported(end.unknown);
      if ('trap' in end) out.trapped = T.or(out.trapped, path.when);
      if ('ret' in end) {
        const rs = end.ret.map(v => this.read(path, v));
        for (const r of rs) this.matters(path, r.poison);
        returns.push({ when: path.when, values: rs.map(r => r.term) });
      }
      if ('ways' in end) {
        const mine = around(block);
        if (end.ways[0].when) this.matters(path, this.read(path, end.ways[0].when.on).poison);
        for (const w of end.ways) {
          const taken = T.and(path.when, w.when ? this.holds(path, w.when) : T.yes), next = around(w.to);
          const again = next.findIndex(l => l.header === w.to && mine.includes(l)); // back to the top of a loop
          const there = next.map((l, k) => (k === again ? at[k] + 1 : mine.includes(l) ? at[k] : 0));
          const values = new Map(path.values);
          for (const [to, v] of w.gives) values.set(to, this.read(path, v));
          const onward: Path = { when: taken, values, memory: path.memory };
          if (again < 0 || (!names && there[again] < turns)) arrive(w.to, there, onward);
          else if (names) backs.get(w.to)!.push(onward);
          else out.cut = T.or(out.cut, taken);
        }
      }
    }
    for (const [header, from] of backs) {
      const head = names && out.heads.get(names.head(header));
      if (head && from.length) head.again = this.passed(header, meet(T, from), names);
    }
    out.returned = T.or(...returns.map(r => r.when));
    const last = returns.pop();
    out.values = (last?.values ?? []).map((v, k) => returns.reduceRight((rest, r) => T.ite(r.when, r.values[k], rest), v));
  }

  /** what a path passes to the parameters of a loop's header */
  private passed(header: Block<any>, path: Path, names: LoopNames): Pass {
    const values = entering(header).map((p): [string, Known] => [names.value(p).name, this.read(path, p)]);
    if (values.some(([, v]) => v.poison !== this.T.no)) throw new Unsupported('a value that may be poison goes around a loop');
    return { when: path.when, values: new Map(values.map(([name, v]) => [name, v.term])), memory: path.memory };
  }
  /** start a loop's body from any state: note what came in, then forget it */
  private enter(header: Block<any>, path: Path, names: LoopNames): void {
    const name = names.head(header), nothing: Pass = { when: this.T.no, values: new Map(), memory: '' };
    this.out.heads.set(name, { in: this.passed(header, path, names), again: nothing });
    for (const p of entering(header)) {
      const { poison } = this.read(path, p), { name, range } = names.value(p);
      path.values.set(p, { term: this.unknown(name, range, path), poison });
    }
    path.memory = name;
  }

  /** an unknown that is in a range: with no more bits than that takes, so that algebra knows; the rest as a condition */
  private unknown(name: string, { width: w, umin, umax, smin, smax, step }: Range, path: Path): Term {
    const { T, out } = this;
    if (umin === umax) return T.const(w, umin);
    const signed = smin < 0n, size = (n: bigint) => (n < 0n ? ~n : n).toString(2).length;
    const bits = signed ? Math.min(w, Math.max(size(smin), size(smax)) + 1) : size(umax), short = T.input(bits, name);
    const x = signed ? T.sext(short, w) : T.zext(short, w), less = signed ? 'slt' : 'ult', c = (n: bigint) => T.const(w, n);
    const [lo, hi] = signed ? [smin, smax] : [umin, umax], low = step & -step; // the lowest bits are the same in all of them
    const beside = low > 1n ? T.not(T.eq(T.bin('and', x, c(low - 1n)), c(umin & (low - 1n)))) : T.no;
    out.outside = T.or(out.outside, T.and(path.when, T.or(T[less](x, c(lo)), T[less](c(hi), x), beside)));
    return x;
  }
  private read(path: Path, v: AnyValue): Known {
    const known = path.values.get(v);
    if (!known) throw new Unsupported(`${v.ref} is read where it is not always set`);
    return known;
  }
  /** a poison value was used where it counts */
  private matters(path: Path, poison: Term): void {
    this.out.undefined = this.T.or(this.out.undefined, this.T.and(path.when, poison));
  }
  private holds(path: Path, w: When): Term {
    const { T } = this, on = this.read(path, w.on).term, is = (n: number | bigint) => T.eq(on, T.const(on.width, BigInt(n)));
    if ('yes' in w) return w.yes ? T.truth(on) : T.not(T.truth(on));
    return 'is' in w ? is(w.is) : T.and(...w.not.map(n => T.not(is(n))));
  }

  /** a run of ops, one after another; a trap narrows the path to the inputs that go on */
  private compute(ops: AnyValue[], path: Path): void {
    const { T, out } = this;
    const here: Here = {
      get when() { return path.when; },
      set when(c) { path.when = c; },
      get trapped() { return out.trapped; },
      set trapped(c) { out.trapped = c; },
    };
    const m = onTerms(T, here);
    for (const v of ops) {
      const args = v.args.map((a: AnyValue) => this.read(path, a)), terms = args.map(a => a.term), o = meaningOf(v.op);
      let poison = T.or(...args.map(a => a.poison)), term: Term | undefined;
      if (o) {
        const fact = uncheckedFact(v.attrs);
        if (fact) throw new Unsupported(`${v.kind} says ${fact}, which cannot be checked here`);
        if (v.op.spec.effect) this.matters(path, poison);
        const r = o.means(m, terms, v.attrs);
        term = typeof r === 'number' || typeof r === 'bigint' ? T.const(widthOf(o.gives), carried(o.gives, r)) : r;
        const broken = brokenFact(m, v.kind, v.attrs, terms, term);
        if (broken) poison = T.or(poison, T.truth(broken));
        // Mid's select(a, b, c) passes on the poison of the one it takes
        if (v.kind === 'select' && poison !== T.no)
          poison = T.or(args[2].poison, T.ite(T.truth(terms[2]), args[0].poison, args[1].poison));
      } else term = this.box(v, terms, poison, path, m);
      if (term) path.values.set(v, { term, poison: v.op.spec.effect ? T.no : poison });
    }
  }
  /** an op without a meaning */
  private box(v: AnyValue, args: Term[], poison: Term, path: Path, m: Words<Term>): Term | undefined {
    const { T, out } = this, effect = v.op.spec.effect, what = `${v.kind}${attrsKey(v.attrs)}`;
    // Different IRs can give the same spelling to unrelated operations.
    const key = `${what} #${objectId(v.op)}(${args.map(a => a.id).join(', ')})`;
    const result = (name: string): Term | undefined => {
      if (!v.hasResult) return undefined;
      const w = widthOf(this.types.get(v)!), bounds = boundsOf(v.op, v.attrs);
      return this.unknown(name, bounds ? between(w, ...bounds) : anything(w), path);
    };
    if (!effect) {
      const { eval: run } = v.op.spec, types = v.args.map((a: AnyValue) => this.types.get(a)!);
      return (run && v.hasResult && folded(T, args, types, this.types.get(v)!, (...xs) => run(xs, v.attrs as never, {}))) || result(key);
    }
    this.matters(path, poison);
    if (effect === 'read') {
      m.trapIf(T.zext(T.input(1, `${key} traps after ${path.memory}`), 32));
      return result(`${key} after ${path.memory}`);
    }
    path.memory = `effect ${out.effects.push({ when: path.when, op: v.op, what, args })}`;
    return result(path.memory);
  }
}

/** one path from several that meet in a block: each value a choice between theirs */
function meet(T: Terms, from: Path[]): Path {
  if (from.length === 1) return { ...from[0], values: new Map(from[0].values) };
  const values = new Map<AnyValue, Known>(), last = from[from.length - 1], others = from.slice(0, -1);
  const choose = (pick: (p: Path) => Term) => others.reduceRight((rest, p) => T.ite(p.when, pick(p), rest), pick(last));
  for (const [v, k] of last.values)
    if (others.every(p => p.values.has(v)))
      values.set(v, others.every(p => p.values.get(v) === k)
        ? k
        : { term: choose(p => p.values.get(v)!.term), poison: choose(p => p.values.get(v)!.poison) });
  const same = from.every(p => p.memory === last.memory);
  return {
    when: T.or(...from.map(p => p.when)),
    values,
    memory: same ? last.memory : `(${from.map(p => `${p.when.id}: ${p.memory}`).join(', ')})`,
  };
}

/** a comes before b, comparing number by number */
function before(a: number[], b: number[]): boolean {
  for (let i = 0; i < a.length && i < b.length; i++) if (a[i] !== b[i]) return a[i] < b[i];
  return a.length < b.length;
}

const ids = new WeakMap<object, number>();
let next = 0;
function objectId(x: object): number {
  if (!ids.has(x)) ids.set(x, ++next);
  return ids.get(x)!;
}
/** attributes as text that differs when they differ: what is not plain data goes by which object it is */
export function attrsKey(attrs: Record<string, unknown>): string {
  const text = (x: unknown): string => {
    if (typeof x === 'number') return Object.is(x, -0) ? '-0' : String(x);
    if (typeof x === 'bigint') return `${x}n`;
    if (x === null || (typeof x !== 'object' && typeof x !== 'function')) return JSON.stringify(x) ?? 'undefined';
    if (Array.isArray(x)) return `[${x.map(text).join(',')}]`;
    if (Object.getPrototypeOf(x) === Object.prototype)
      return `{${Object.entries(x).map(([k, y]) => `${k}:${text(y)}`).join(',')}}`;
    return `#${objectId(x)}`;
  };
  const set = Object.entries(attrs).filter(([, x]) => x !== undefined);
  return set.length ? ` ${set.map(([k, x]) => `${k}=${text(x)}`).join(' ')}` : '';
}
