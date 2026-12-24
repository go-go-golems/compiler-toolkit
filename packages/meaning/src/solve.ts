// solve.ts — is there an input for which a condition holds?
//
// `solve` turns the condition into a circuit of one-bit gates, the circuit into clauses (an "or" of bits or their
// opposites, all of which must hold), and searches for bits that satisfy every clause. The search is the usual
// conflict-driven one: guess a bit, follow what it forces, and when that ends in a contradiction, work out a new
// clause that rules the contradiction out, go back, and go on. It ends with an input, with a proof that there is none
// (a contradiction without any guess), or at its limit.

import { evaluate, under } from './term.ts';
import type { Term, Terms } from './term.ts';

/** a bit: 2v says that variable v is true, 2v + 1 that it is false */
type Bit = number;
const flip = (b: Bit): Bit => b ^ 1;

const UNSET = 2;

class Search {
  /** the clauses, one after another: a length, then the bits; 0 for a forgotten one */
  private db = new Int32Array(1 << 14);
  private top = 1;
  /** for each bit, the clauses to look at when it becomes false: pairs of a clause and one of its other bits */
  private readonly watch: number[][] = [];
  /** by variable: 0 true, 1 false, UNSET */
  private readonly value: number[] = [];
  private readonly level: number[] = [];
  /** the clause that forced a variable, 0 for a guess */
  private readonly reason: number[] = [];
  private readonly activity: number[] = [];
  /** the value to guess for a variable: the last one it had */
  private readonly phase: number[] = [];
  private readonly seen: boolean[] = [];
  private readonly trail: Bit[] = [];
  /** where in the trail each guess is */
  private readonly guesses: number[] = [];
  private head = 0;
  // the unset variables, the most active first (a binary heap and each variable's place in it)
  private readonly heap: number[] = [];
  private readonly place: number[] = [];
  private step = 1;
  private learnt: number[] = [];
  /** false once the clauses contradict each other without any guess */
  private possible = true;
  conflicts = 0;

  get variables(): number {
    return this.value.length;
  }
  fresh(guess = 1): Bit {
    const v = this.value.length;
    this.watch.push([], []);
    this.value.push(UNSET);
    this.level.push(0);
    this.reason.push(0);
    this.activity.push(0);
    this.phase.push(guess);
    this.seen.push(false);
    this.place.push(-1);
    this.enqueue(v);
    return 2 * v;
  }
  /** 0 when the bit holds, 1 when it does not, UNSET */
  is(b: Bit): number {
    const x = this.value[b >> 1];
    return x === UNSET ? UNSET : x ^ (b & 1);
  }
  /** what to guess for a gate: whether it holds for the first input tried */
  suggest(b: Bit, holds: boolean): void {
    this.phase[b >> 1] = (b & 1) ^ (holds ? 0 : 1);
  }
  /** one of these bits must hold (all clauses are added before the search) */
  add(...bits: Bit[]): void {
    const clause: Bit[] = [];
    for (const b of bits) {
      const x = this.is(b);
      if (x === 0 || clause.includes(flip(b))) return;
      if (x === UNSET && !clause.includes(b)) clause.push(b);
    }
    if (!this.possible) return;
    if (!clause.length) this.possible = false;
    else if (clause.length === 1) {
      this.set(clause[0], 0);
      this.possible = !this.follow();
    } else this.store(clause);
  }
  private store(clause: Bit[]): number {
    const at = this.top;
    if (at + clause.length + 1 > this.db.length) {
      const larger = new Int32Array(Math.max(this.db.length * 2, at + clause.length + 1));
      larger.set(this.db);
      this.db = larger;
    }
    this.db[at] = clause.length;
    this.db.set(clause, at + 1);
    this.top = at + 1 + clause.length;
    this.watch[clause[0]].push(at, clause[1]);
    this.watch[clause[1]].push(at, clause[0]);
    return at;
  }
  private set(b: Bit, why: number): void {
    const v = b >> 1;
    this.value[v] = this.phase[v] = b & 1;
    this.level[v] = this.guesses.length;
    this.reason[v] = why;
    this.trail.push(b);
  }
  /** set every bit that the ones set so far force; the clause that cannot hold any more, or 0 */
  private follow(): number {
    while (this.head < this.trail.length) {
      const no = flip(this.trail[this.head++]), list = this.watch[no], { db } = this;
      let kept = 0;
      for (let i = 0; i < list.length; i += 2) {
        const at = list[i], hint = list[i + 1], length = db[at];
        if (length && this.is(hint) !== 0) {
          // the clause's first two bits are the watched ones: put `no` second
          if (db[at + 1] === no) {
            db[at + 1] = db[at + 2];
            db[at + 2] = no;
          }
          const first = db[at + 1];
          let k = 3;
          if (this.is(first) !== 0) while (k <= length && this.is(db[at + k]) === 1) k++;
          else k = length + 1;
          if (k <= length) {
            // another bit can still hold: watch that one instead
            db[at + 2] = db[at + k];
            db[at + k] = no;
            this.watch[db[at + 2]].push(at, first);
            continue;
          }
          list[kept++] = at;
          list[kept++] = first;
          const x = this.is(first);
          if (x === 0) continue;
          if (x === 1) {
            for (i += 2; i < list.length; i++) list[kept++] = list[i];
            list.length = kept;
            this.head = this.trail.length;
            return at;
          }
          this.set(first, at);
        } else if (length) {
          list[kept++] = at;
          list[kept++] = hint;
        }
      }
      list.length = kept;
    }
    return 0;
  }
  /** undo every guess after the first `to`, with what followed from them */
  private back(to: number): void {
    if (this.guesses.length <= to) return;
    const from = this.guesses[to];
    for (let i = this.trail.length - 1; i >= from; i--) {
      const v = this.trail[i] >> 1;
      this.value[v] = UNSET;
      if (this.place[v] < 0) this.enqueue(v);
    }
    this.trail.length = from;
    this.guesses.length = to;
    this.head = from;
  }
  /**
   * The clause that a contradiction teaches: start from the clause that failed, and replace each bit set since the
   * last guess by the clause that forced it, until one such bit is left. Returns it first, and how far to go back.
   */
  private learn(at: number): { clause: Bit[]; to: number } {
    const { db, seen, level } = this, now = this.guesses.length, rest: Bit[] = [];
    let open = 0, i = this.trail.length - 1, bit = -1;
    do {
      for (let k = at + 1; k <= at + db[at]; k++) {
        const v = db[k] >> 1;
        if (db[k] === bit || seen[v] || !level[v]) continue;
        seen[v] = true;
        this.bump(v);
        if (level[v] === now) open++;
        else rest.push(db[k]);
      }
      while (!seen[this.trail[i] >> 1]) i--;
      bit = this.trail[i--];
      at = this.reason[bit >> 1];
      seen[bit >> 1] = false;
    } while (--open > 0);
    // a bit that the others already force can go
    const forced = (b: Bit) => {
      const r = this.reason[b >> 1];
      if (!r) return false;
      for (let k = r + 1; k <= r + db[r]; k++) {
        const v = db[k] >> 1;
        if (v !== b >> 1 && !seen[v] && level[v]) return false;
      }
      return true;
    };
    const kept = rest.filter(b => !forced(b));
    for (const b of rest) seen[b >> 1] = false;
    // the bit set last among the others comes second: it is watched, and the search goes back to it
    let last = 0;
    for (let k = 1; k < kept.length; k++) if (level[kept[k] >> 1] > level[kept[last] >> 1]) last = k;
    if (kept.length) [kept[0], kept[last]] = [kept[last], kept[0]];
    return { clause: [flip(bit), ...kept], to: kept.length ? level[kept[0] >> 1] : 0 };
  }
  private bump(v: number): void {
    if ((this.activity[v] += this.step) > 1e100) {
      for (let i = 0; i < this.activity.length; i++) this.activity[i] *= 1e-100;
      this.step *= 1e-100;
    }
    if (this.place[v] >= 0) this.up(this.place[v]);
  }
  private enqueue(v: number): void {
    this.place[v] = this.heap.length;
    this.heap.push(v);
    this.up(this.place[v]);
  }
  private up(i: number): void {
    const { heap, place, activity } = this, v = heap[i];
    while (i > 0) {
      const parent = (i - 1) >> 1;
      if (activity[heap[parent]] >= activity[v]) break;
      heap[i] = heap[parent];
      place[heap[i]] = i;
      i = parent;
    }
    heap[i] = v;
    place[v] = i;
  }
  private dequeue(): number {
    const { heap, place, activity } = this, v = heap[0], x = heap.pop()!;
    place[v] = -1;
    if (heap.length) {
      let i = 0;
      for (let c = 1; c < heap.length; c = 2 * i + 1) {
        if (c + 1 < heap.length && activity[heap[c + 1]] > activity[heap[c]]) c++;
        if (activity[heap[c]] <= activity[x]) break;
        heap[i] = heap[c];
        place[heap[i]] = i;
        i = c;
      }
      heap[i] = x;
      place[x] = i;
    }
    return v;
  }
  /** forget the longer half of the learnt clauses, but none that is a reason now */
  private forget(): void {
    const { db } = this;
    this.learnt.sort((a, b) => db[a] - db[b]);
    const half = this.learnt.length / 2;
    this.learnt = this.learnt.filter((at, i) => {
      if (i < half || db[at] <= 3 || this.reason[db[at + 1] >> 1] === at) return true;
      db[at] = 0;
      return false;
    });
  }
  /** true with every variable set, false when no values work, null at the limit */
  run(limit: number, late: () => boolean): boolean | null {
    if (!this.possible) return false;
    let turn = 1, left = 100, room = 2000;
    for (;;) {
      const failed = this.follow();
      if (failed) {
        this.conflicts++;
        if (!this.guesses.length) return false;
        const { clause, to } = this.learn(failed);
        this.back(to);
        let at = 0;
        if (clause.length > 1) this.learnt.push((at = this.store(clause)));
        this.set(clause[0], at);
        this.step *= 1.05;
        left--;
        if (this.conflicts >= limit || (this.conflicts % 256 === 0 && late())) return null;
        continue;
      }
      if (left <= 0) {
        // start over now and then, keeping what was learnt: after 100, 100, 200, 100, 100, 200, 400, … conflicts
        left = 100 * luby(++turn);
        this.back(0);
      }
      if (this.learnt.length > room) {
        this.forget();
        room *= 1.1;
      }
      let v = -1;
      while (this.heap.length && v < 0) {
        const x = this.dequeue();
        if (this.value[x] === UNSET) v = x;
      }
      if (v < 0) return true;
      this.guesses.push(this.trail.length);
      this.set(2 * v + this.phase[v], 0);
    }
  }
}

/** 1, 1, 2, 1, 1, 2, 4, 1, 1, 2, 1, 1, 2, 4, 8, … */
function luby(i: number): number {
  let k = 1;
  while (2 ** k - 1 < i) k++;
  return 2 ** k - 1 === i ? 2 ** (k - 1) : luby(i - (2 ** (k - 1) - 1));
}

// ------------------------------------------------------------------ circuits

/** gates over bits, each made once; `on` and `off` are the constant bits */
class Circuit {
  readonly search = new Search();
  readonly on: Bit = this.search.fresh(0);
  readonly off: Bit = flip(this.on);
  private readonly gates = new Map<string, Bit>();
  constructor() {
    this.search.add(this.on);
  }
  private gate(key: string, clauses: (g: Bit) => Bit[][]): Bit {
    let g = this.gates.get(key);
    if (g === undefined) {
      g = this.search.fresh();
      for (const c of clauses(g)) this.search.add(...c);
      this.gates.set(key, g);
    }
    return g;
  }
  and(a: Bit, b: Bit): Bit {
    const { on, off } = this;
    if (a === off || b === off || a === flip(b)) return off;
    if (a === on || a === b) return b;
    if (b === on) return a;
    if (a > b) [a, b] = [b, a];
    return this.gate(`& ${a} ${b}`, g => [[flip(g), a], [flip(g), b], [g, flip(a), flip(b)]]);
  }
  or(a: Bit, b: Bit): Bit {
    return flip(this.and(flip(a), flip(b)));
  }
  xor(a: Bit, b: Bit): Bit {
    const { on, off } = this;
    if (a === off) return b;
    if (b === off) return a;
    if (a === on) return flip(b);
    if (b === on) return flip(a);
    if (a === b) return off;
    if (a === flip(b)) return on;
    const odd = (a ^ b) & 1;
    a &= ~1;
    b &= ~1;
    if (a > b) [a, b] = [b, a];
    const g = this.gate(`^ ${a} ${b}`, g => [
      [flip(g), a, b],
      [flip(g), flip(a), flip(b)],
      [g, flip(a), b],
      [g, a, flip(b)],
    ]);
    return g ^ odd;
  }
  /** a when c holds, else b */
  pick(c: Bit, a: Bit, b: Bit): Bit {
    const { on, off } = this;
    if (c === on || a === b) return a;
    if (c === off) return b;
    if (a === on || a === c) return this.or(c, b);
    if (a === off || a === flip(c)) return this.and(flip(c), b);
    if (b === on || b === flip(c)) return this.or(flip(c), a);
    if (b === off || b === c) return this.and(c, a);
    if (a === flip(b)) return this.xor(c, b);
    if (c & 1) [c, a, b] = [flip(c), b, a];
    return this.gate(`? ${c} ${a} ${b}`, g => [
      [flip(c), flip(a), g],
      [flip(c), a, flip(g)],
      [c, flip(b), g],
      [c, b, flip(g)],
      [flip(a), flip(b), g],
      [a, b, flip(g)],
    ]);
  }
  /** whether two or three of three bits hold: the carry of an addition */
  private most(a: Bit, b: Bit, c: Bit): Bit {
    [a, b, c] = [a, b, c].sort((x, y) => x - y);
    const { on, off } = this;
    for (const [x, y, z] of [[a, b, c], [b, a, c], [c, a, b]]) {
      if (x === off) return this.and(y, z);
      if (x === on) return this.or(y, z);
      if (y === z) return y;
      if (y === flip(z)) return x;
    }
    return this.gate(`# ${a} ${b} ${c}`, g => [
      [flip(g), a, b],
      [flip(g), a, c],
      [flip(g), b, c],
      [g, flip(a), flip(b)],
      [g, flip(a), flip(c)],
      [g, flip(b), flip(c)],
    ]);
  }

  // ---- words of bits, the lowest first
  fill(n: number, b: Bit): Bit[] {
    return Array.from({ length: n }, () => b);
  }
  all(bits: Bit[]): Bit {
    // pairs of pairs: a tree, so that equal parts of two comparisons are one gate
    while (bits.length > 1) {
      const next: Bit[] = [];
      for (let i = 0; i < bits.length; i += 2) next.push(i + 1 < bits.length ? this.and(bits[i], bits[i + 1]) : bits[i]);
      bits = next;
    }
    return bits.length ? bits[0] : this.on;
  }
  add(a: Bit[], b: Bit[], carry: Bit): Bit[] {
    return a.map((x, i) => {
      const sum = this.xor(this.xor(x, b[i]), carry);
      carry = this.most(x, b[i], carry);
      return sum;
    });
  }
  sub(a: Bit[], b: Bit[]): Bit[] {
    return this.add(a, b.map(flip), this.on);
  }
  less(a: Bit[], b: Bit[]): Bit {
    let r = this.off;
    for (let i = 0; i < a.length; i++) r = this.pick(this.xor(a[i], b[i]), b[i], r);
    return r;
  }
  mul(a: Bit[], b: Bit[]): Bit[] {
    const known = (x: Bit[]) => x.filter(y => y === this.off).length;
    if (known(a) > known(b)) [a, b] = [b, a]; // a row for each bit of b that can be set
    let r = this.fill(a.length, this.off);
    b.forEach((y, k) => {
      if (y !== this.off)
        r = [...r.slice(0, k), ...this.add(r.slice(k), a.slice(0, a.length - k).map(x => this.and(x, y)), this.off)];
    });
    return r;
  }
  /** the quotient and the remainder, by long division; a division by zero gives all ones and a */
  divide(a: Bit[], b: Bit[]): [Bit[], Bit[]] {
    let n = b.length;
    while (n > 1 && b[n - 1] === this.off) n--;
    const by = [...b.slice(0, n), this.off], quotient = this.fill(a.length, this.off);
    let rest = this.fill(n + 1, this.off);
    for (let i = a.length - 1; i >= 0; i--) {
      rest = [a[i], ...rest.slice(0, n)];
      quotient[i] = flip(this.less(rest, by));
      const without = this.sub(rest, by);
      rest = rest.map((x, k) => this.pick(quotient[i], without[k], x));
    }
    const zero = this.all(b.map(flip));
    return [quotient, a.map((x, k) => this.pick(zero, x, rest[k] ?? this.off))];
  }
  shift(a: Bit[], by: Bit[], step: 1 | -1, filler: Bit): Bit[] {
    // bit k of the amount moves everything by 2^k; one amount too large for the width moves everything out
    const w = a.length;
    let r = a, out = this.off;
    by.forEach((y, k) => {
      if (2 ** k >= w) out = this.or(out, y);
      else r = r.map((x, i) => this.pick(y, r[i - step * 2 ** k] ?? filler, x));
    });
    return r.map(x => this.pick(out, filler, x));
  }
  /** how many zeros come before the first one, reading the bits in this order */
  zeros(order: Bit[]): Bit[] {
    const w = order.length, number = (n: number) => order.map((_, k) => ((n / 2 ** k) & 1 ? this.on : this.off));
    let r = number(w);
    for (let i = w - 1; i >= 0; i--) {
      const here = number(i);
      r = r.map((x, k) => this.pick(order[i], here[k], x));
    }
    return r;
  }

  of(t: Term, args: Bit[][]): Bit[] {
    const [a, b, c] = args, w = t.width, sign = (x: Bit[]) => [...x.slice(0, -1), flip(x[x.length - 1])];
    switch (t.op) {
      case 'const':
        return Array.from({ length: w }, (_, k) => ((t.n >> BigInt(k)) & 1n ? this.on : this.off));
      case 'input':
        return Array.from({ length: w }, () => this.search.fresh());
      case 'add':
        return this.add(a, b, this.off);
      case 'sub':
        return this.sub(a, b);
      case 'mul':
        return this.mul(a, b);
      case 'udiv':
        return this.divide(a, b)[0];
      case 'urem':
        return this.divide(a, b)[1];
      case 'and':
        return a.map((x, k) => this.and(x, b[k]));
      case 'or':
        return a.map((x, k) => this.or(x, b[k]));
      case 'xor':
        return a.map((x, k) => this.xor(x, b[k]));
      case 'shl':
        return this.shift(a, b, 1, this.off);
      case 'lshr':
        return this.shift(a, b, -1, this.off);
      case 'ashr':
        return this.shift(a, b, -1, a[a.length - 1]);
      case 'eq':
        return [this.all(a.map((x, k) => flip(this.xor(x, b[k]))))];
      case 'ult':
        return [this.less(a, b)];
      case 'slt':
        return [this.less(sign(a), sign(b))];
      case 'ite':
        return b.map((x, k) => this.pick(a[0], x, c[k]));
      case 'concat':
        return [...b, ...a];
      case 'extract':
        return a.slice(Number(t.n), Number(t.n) + w);
      case 'zext':
        return [...a, ...this.fill(w - a.length, this.off)];
      case 'sext':
        return [...a, ...this.fill(w - a.length, a[a.length - 1])];
      case 'clz':
        return this.zeros([...a].reverse());
      case 'ctz':
        return this.zeros(a);
      case 'popcnt':
        return a.reduce((sum, x) => this.add(sum, this.fill(w, this.off), x), this.fill(w, this.off));
    }
  }
}

export interface Limits {
  /** how many contradictions to learn from before giving up */
  conflicts?: number;
  /** how long to search, in milliseconds */
  ms?: number;
}
export interface Solved {
  /** whether an input makes every condition hold; null: gave up */
  found: boolean | null;
  /** that input's values */
  inputs: Map<Term, bigint>;
  conflicts: number;
  /** the circuit's size, in variables */
  gates: number;
}

/** an input for which all these conditions hold */
export function solve(conditions: readonly Term[], { conflicts = 100_000, ms = 10_000 }: Limits = {}): Solved {
  const circuit = new Circuit(), { search } = circuit, bits = new Map<Term, Bit[]>(), terms = under(conditions);
  const guess = evaluate(terms, () => 0n);
  for (const t of terms) {
    const r = circuit.of(t, t.args.map(a => bits.get(a)!));
    bits.set(t, r);
    // the first guess for every gate is what it is when all inputs are 0
    if (t.op !== 'const') r.forEach((b, k) => search.suggest(b, ((guess.get(t)! >> BigInt(k)) & 1n) === 1n));
  }
  for (const t of conditions) search.add(bits.get(t)![0]);
  const end = Date.now() + ms, found = search.run(conflicts, () => Date.now() > end), inputs = new Map<Term, bigint>();
  if (found)
    for (const t of terms)
      if (t.op === 'input') inputs.set(t, bits.get(t)!.reduce((n, b, k) => (search.is(b) === 0 ? n | (1n << BigInt(k)) : n), 0n));
  return { found, inputs, conflicts: search.conflicts, gates: search.variables };
}

/**
 * The same for one condition, by cases. What a short search does not settle is split in two by a condition that its
 * terms choose on: `x < 0`, say. In each half those choices are gone, and the algebra often settles what is left.
 * `short` is how many contradictions a search may meet before that.
 */
export function decide(T: Terms, condition: Term, limits: Limits & { short?: number } = {}): Omit<Solved, 'gates'> {
  const { conflicts = 100_000, ms = 10_000, short = 1_000 } = limits, end = Date.now() + ms;
  let used = 0, open = false;
  const search = (t: Term, depth: number): Map<Term, bigint> | undefined => {
    if (t === T.no) return undefined;
    const by = depth < DEPTH ? choice(t) : undefined, left = conflicts - used;
    const r = solve([t], { conflicts: by ? Math.min(left, short) : left, ms: end - Date.now() });
    used += r.conflicts;
    if (r.found) return r.inputs;
    if (r.found === false) return undefined;
    if (!by || used >= conflicts || Date.now() > end) {
      open = true;
      return undefined;
    }
    return search(half(T, t, by, true), depth + 1) ?? search(half(T, t, by, false), depth + 1);
  };
  const inputs = search(condition, 0);
  return { found: inputs ? true : open ? null : false, inputs: inputs ?? new Map(), conflicts: used };
}
/** how often a condition is split */
const DEPTH = 6;
/** the condition that the most choices in a term depend on */
function choice(t: Term): Term | undefined {
  const uses = new Map<Term, number>();
  for (const { op, args } of under([t])) if (op === 'ite') uses.set(args[0], (uses.get(args[0]) ?? 0) + 1);
  return [...uses].reduce<[Term?, number?]>((best, e) => (e[1] > (best[1] ?? 0) ? e : best), [])[0];
}
/** t where `by` holds, or where it does not */
function half(T: Terms, t: Term, by: Term, holds: boolean): Term {
  const is = holds ? T.yes : T.no, [x] = by.args, top = (x?.width ?? 0) - 1;
  // for the sign of x, put it into x itself: then the bounds of x and of -x know it too
  const sign = by.op === 'extract' && by.n === BigInt(top);
  return T.and(holds ? by : T.not(by), sign ? T.replace(t, x, T.concat(is, T.extract(x, 0, top))) : T.replace(t, by, is));
}
