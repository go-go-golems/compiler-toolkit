// What the code generator needs to know about a clause: where its calls are, and which variables outlive one.
import { cmp, con, variable } from './cells.ts';
import type { Clause, Position, Term, Var } from './cells.ts';
import { SourceError } from './errors.ts';
import { SUMMARIES } from './library.ts';

export const COMPARE: Readonly<Record<string, string>> = {
  '<': 'i32.lt_s', '>': 'i32.gt_s', '=<': 'i32.le_s', '>=': 'i32.ge_s', '=:=': 'i32.eq', '=\\=': 'i32.ne',
};
/** goals that only look. `$first` begins a call that reads clauses, and nobody sees that if a goal behind it fails */
export const TESTS = new Set(['$no_list/1', '$static/1', '$nowhere/1', '$first/3', 'var/1', 'nonvar/1', 'atom/1', 'integer/1', 'atomic/1', ...Object.keys(COMPARE).map(o => o + '/2')]);
/** goals that read or change clauses while the program runs (store.ts). A program that can reach none of them has no store */
export const STORED = new Set(['$first/3', '$next/4', '$open/1', '$fetch/3', '$erase/1', '$insert/3', '$static/1', '$nowhere/1', '$declare/1', '$forget/1', '$skeleton/3']);
/** goals that are not calls, for programs and for the library. `$add` has one argument more than the call/N that it is for */
const INLINE = new Set([...TESTS, ...STORED, '=/2', 'is/2', '!/0', 'true/0', 'fail/0', '$barrier/1', '$newest/1', '$cut/1', '$body/2', '$indicator/2',
  '$throw/1', '$leave/2', '$thrown/0', '$in_findall/1', '$ask/0', '$ball/2', '$side/1', '$push/2', '$ask/1', '$answers/2',
  ...[2, 3, 4, 5, 6, 7, 8].map(n => `$add/${n + 1}`)]);
/** functions of compiled arithmetic. `$eval` gives the value of an expression that is a term, in the library */
const FUNCTIONS = new Set(['-/1', '+/2', '-/2', '*/2', '///2', 'rem/2', 'mod/2', '$eval/1']);
/** the expressions of a goal that computes */
export const expressions = (g: Term): Term[] => keyOf(g) === 'is/2' ? args(g).slice(1) : g.type === 'cmp' && g.args.length === 2 && COMPARE[g.name] ? g.args : [];

export const keyOf = (t: Term) => t.type === 'cmp' ? `${t.name}/${t.args.length}` : t.type === 'con' ? `${t.value}/0` : 'call/1';
export const args = (t: Term): Term[] => t.type === 'cmp' ? t.args : [];
export const isList = (t: Term) => t.type === 'cmp' && t.name === '.' && t.args.length === 2;
export const isCall = (g: Term) => !INLINE.has(keyOf(g));
/** the term itself and everything inside it, from left to right */
export function* parts(t: Term): Generator<Term> {
  for (const rest = [t]; rest.length;) {
    const next = rest.pop()!;
    yield next;
    for (let xs = args(next), i = xs.length; i--;) rest.push(xs[i]);
  }
}
export function* vars(t: Term): Generator<Var> { for (const x of parts(t)) if (x.type === 'var') yield x; }
/** the cells of a term's blocks: the term itself and everything inside it */
export function cells(t: Term): number {
  let n = 0;
  for (const x of parts(t)) if (x.type === 'cmp') n += x.args.length + (isList(x) ? 0 : 1);
  return n;
}

/** Why a program cannot define this predicate, or undefined. */
export const refusal = (key: string): string | undefined =>
  key.startsWith('$') ? 'names that begin with $ belong to the compiler'
    : key in SUMMARIES || key === ':-/2' ? 'is built in and cannot be defined again' : undefined;

/** Refuse, with its place, a clause that a program cannot have. */
export function check(clauses: readonly Clause[]): void {
  for (const { head, body, at } of clauses) {
    const key = keyOf(head), why = refusal(key);
    if (!isBody(head) || head.type === 'var') throw new SourceError('the head of a clause has to be an atom or a structure', at);
    if (why) throw new SourceError(`${key}: ${why}`, at);
    checkGoals(body, at);
  }
}
/** Refuse goals that no value of their variables can make right, and names that belong to the compiler. */
export function checkGoals(goals: readonly Term[], at?: Position): void {
  for (const g of goals) {
    if (!isBody(g)) throw new SourceError('a number cannot be a goal', at);
    for (const t of inside(g).flatMap(g => [g, ...expressions(g).flatMap(e => [...parts(e)])])) if (keyOf(t).startsWith('$')) throw new SourceError(`${keyOf(t)}: ${refusal('$')}`, at);
  }
}
/** Has compiled arithmetic code for it? */
export const isFunction = (t: Term): boolean => t.type === 'cmp' ? FUNCTIONS.has(keyOf(t)) : t.type === 'con' && typeof t.value === 'number';
/** the smallest and the greatest value of an expression whose operands have 32 bits. A variable is a cell, which has 28 */
export function bounds(t: Term): [number, number] {
  if (t.type === 'con') return [t.value as number, t.value as number];
  if (t.type === 'var') return [-(2 ** 27), 2 ** 27 - 1];
  const [x, y = x] = args(t).map(within);
  switch (keyOf(t)) {
    case '-/1': return [-x[1], -x[0]];
    case '+/2': return [x[0] + y[0], x[1] + y[1]];
    case '-/2': return [x[0] - y[1], x[1] - y[0]];
    case '*/2': { const all = [x[0] * y[0], x[0] * y[1], x[1] * y[0], x[1] * y[1]]; return [Math.min(...all), Math.max(...all)]; }
  }
  return [-(2 ** 31), 2 ** 31 - 1];
}
export const has32 = ([low, high]: [number, number]): boolean => low >= -(2 ** 31) && high < 2 ** 31;
/** the same of a result that has been tested */
export const within = (t: Term): [number, number] => { const [low, high] = bounds(t); return [Math.max(low, -(2 ** 31)), Math.min(high, 2 ** 31 - 1)]; };
/** the constructs that a cut reaches through, up to the clause around them */
const OPEN = new Set([',/2', ';/2', '->/2']);
/** The body of a clause as one term, as `$body` makes it at run time: a variable in the place of a goal is `call` of it. */
export function asBody(goals: readonly Term[]): Term {
  const convert = (t: Term): Term => t.type === 'var' ? cmp('call', t) : OPEN.has(keyOf(t)) ? cmp((t as { name: string }).name, ...args(t).map(convert)) : t;
  return goals.length ? goals.map(convert).reduceRight((rest, g) => cmp(',', g, rest)) : con('true');
}
/** Can the term be run as a goal? A number inside a control construct is found here, a variable is a goal for later. */
const isBody = (t: Term): boolean => t.type === 'var' || (OPEN.has(keyOf(t)) ? args(t).every(isBody) : t.type === 'cmp' || typeof t.value === 'string');
/** the goals that a goal can run, also those that `plain` takes out of the argument of a predicate */
const inside = (g: Term): Term[] => OPEN.has(keyOf(g)) || ['\\+/1', 'once/1', 'call/1'].includes(keyOf(g)) ? args(g).flatMap(inside) : [g];
/** Is every goal of the body known? `call`, `once` and `\\+` read their argument when they run, with the values that its variables have then. */
const closed = (t: Term): boolean => t.type !== 'var' && (OPEN.has(keyOf(t)) ? args(t).every(closed) : isBody(t));
/** Has it a cut that reaches the clause around it? The condition of `->` keeps its cuts. */
const hasCut = (t: Term): boolean => keyOf(t) === '!/0' || OPEN.has(keyOf(t)) && args(t).slice(keyOf(t) === '->/2' ? 1 : 0).some(hasCut);
/** the same goal, but its cuts go to the barrier b, which is a value */
function cutsTo(b: Var, t: Term): Term {
  const key = keyOf(t);
  if (key === '!/0') return cmp('$cut', b);
  if (key === '->/2') return cmp('->', args(t)[0], cutsTo(b, args(t)[1]));
  return t.type === 'cmp' && OPEN.has(key) ? cmp(t.name, ...t.args.map(a => cutsTo(b, a))) : t;
}
/** a goal whose cuts are its own: they go back to the choice points that there are when it begins */
function alone(t: Term): Term[] {
  if (!hasCut(t)) return [t];
  const b = variable('_B');
  return [cmp('$newest', b), cutsTo(b, t)];
}

export interface Rule extends Clause {
  /** its position among the clauses of its predicate */
  n: number;
  /** the goals up to and with each call; the last chunk may end without one */
  chunks: Term[][];
  /** the variables that outlive a call, with their words in the environment */
  slots: Map<Var, number>;
  /** the word of the cut barrier, if a cut or `$barrier` stands behind a call */
  level?: number;
  /** words of the environment, -1 if the clause needs none */
  size: number;
  uses: Map<Var, number>;
  /** the table slot of the continuation behind each call */
  next: number[];
}

const conjuncts = (t: Term): Term[] => keyOf(t) === ',/2' ? args(t).flatMap(conjuncts) : [t];

/**
 * The goals of a body without control constructs. `;`, `->`, `\+`, and `once/1` and `call/1` of a known goal become
 * predicates of their own, whose clauses are added to `out`. The cut that ends a condition is the ordinary cut of such a
 * clause. A cut of the program that has to reach further out gets its barrier as an argument.
 */
export function plain(body: readonly Term[], out: Clause[], fresh: () => string): Term[] {
  let goals = body.flatMap(conjuncts);
  // The barrier stands directly in front of the first goal that needs it, because a clause can do without a choice point
  // only as long as it has nothing but tests in front of a cut.
  const first = goals.findIndex(g => keyOf(g) !== '!/0' && hasCut(g));
  if (first >= 0) {
    const b = variable('_B');
    goals = [...goals.slice(0, first), cmp('$barrier', b), ...goals.slice(first).map(g => keyOf(g) === '!/0' ? g : cutsTo(b, g))];
  }
  const cut = con('!'), argument = (t: Term): Term[] => closed(t) ? alone(t) : [cmp('call', t)];
  return goals.flatMap((g): Term[] => {
    if (g.type === 'var') return [cmp('call', g)];
    const key = keyOf(g), [x] = args(g), known = (key === 'call/1' || key === 'once/1') && closed(x);
    if (key === 'call/1' && known && !hasCut(x)) return plain([x], out, fresh);
    if (![';/2', '->/2', '\\+/1'].includes(key) && !known) return [g];
    const head = cmp(fresh(), ...new Set(vars(g)));
    const add = (...goals: Term[]) => { out.push({ head, body: plain(goals, out, fresh) }); };
    const one = (t: Term) => { if (keyOf(t) === '->/2') add(...alone(args(t)[0]), cut, args(t)[1]); else add(t); };
    if (key === '\\+/1') { add(...argument(x), cut, con('fail')); add(); }
    else if (key === 'once/1') add(...alone(x), cut);
    else if (key === 'call/1') add(x);
    else {                                                // the cut of a condition ends this choice only, so a choice in the left branch stays a goal
      let t: Term = g;
      for (; keyOf(t) === ';/2'; t = args(t)[1]) one(args(t)[0]);
      one(t);
    }
    return [head];
  });
}

export function analyse({ head, body }: Clause, n: number): Rule {
  const chunks: Term[][] = [[]];
  body.forEach((g, i) => { chunks.at(-1)!.push(g); if (isCall(g) && i < body.length - 1) chunks.push([]); });
  const first = new Map<Var, number>(), last = new Map<Var, number>(), uses = new Map<Var, number>();
  const see = (t: Term, k: number) => {
    for (const v of vars(t)) {
      if (!first.has(v)) first.set(v, k);
      last.set(v, k);
      uses.set(v, (uses.get(v) ?? 0) + 1);
    }
  };
  see(head, 0);
  chunks.forEach((goals, k) => goals.forEach(g => see(g, k)));
  const slots = new Map<Var, number>();
  for (const [v, k] of first) if (last.get(v) !== k) slots.set(v, slots.size);
  const level = chunks.slice(1).flat().some(g => ['!/0', '$barrier/1'].includes(keyOf(g))) ? slots.size : undefined;
  return { head, body, n, chunks, slots, level, uses, next: [], size: chunks.length > 1 ? slots.size + (level === undefined ? 0 : 1) : -1 };
}
