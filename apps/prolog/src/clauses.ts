// What the code generator needs to know about a clause: where its calls are, and which variables outlive one.
import { cmp, con } from './cells.ts';
import type { Clause, Term, Var } from './cells.ts';
import { SourceError } from './errors.ts';

export const COMPARE: Readonly<Record<string, string>> = {
  '<': 'i32.lt_s', '>': 'i32.gt_s', '=<': 'i32.le_s', '>=': 'i32.ge_s', '=:=': 'i32.eq', '=\\=': 'i32.ne',
};
/** goals that only look */
export const TESTS = new Set(['var/1', 'nonvar/1', 'atom/1', 'integer/1', 'atomic/1', ...Object.keys(COMPARE).map(o => o + '/2')]);
/** goals that are not calls */
const INLINE = new Set([...TESTS, '=/2', 'is/2', '!/0', 'true/0', 'fail/0']);

export const keyOf = (t: Term) => t.type === 'cmp' ? `${t.name}/${t.args.length}` : t.type === 'con' ? `${t.value}/0` : 'call/1';
export const args = (t: Term): Term[] => t.type === 'cmp' ? t.args : [];
export const isList = (t: Term) => t.type === 'cmp' && t.name === '.' && t.args.length === 2;
export const isCall = (g: Term) => !INLINE.has(keyOf(g));
export function* vars(t: Term): Generator<Var> {
  if (t.type === 'var') yield t; else for (const a of args(t)) yield* vars(a);
}
/** the cells of a term's blocks: the term itself and everything inside it */
export const cells = (t: Term): number =>
  t.type !== 'cmp' ? 0 : t.args.length + (isList(t) ? 0 : 1) + t.args.reduce((n, a) => n + cells(a), 0);

/** Refuse, with its place, a clause that a program cannot have. */
export function check(clauses: readonly Clause[]): void {
  for (const { head, at } of clauses) if (keyOf(head).startsWith('$')) throw new SourceError(`${keyOf(head)}: names that begin with $ belong to the compiler`, at);
}

export interface Rule extends Clause {
  /** its position among the clauses of its predicate */
  n: number;
  /** the goals up to and with each call; the last chunk may end without one */
  chunks: Term[][];
  /** the variables that outlive a call, with their words in the environment */
  slots: Map<Var, number>;
  /** the word of the cut barrier, if a cut stands behind a call */
  level?: number;
  /** words of the environment, -1 if the clause needs none */
  size: number;
  uses: Map<Var, number>;
  /** the table slot of the continuation behind each call */
  next: number[];
}

/**
 * `;`, `->` and `\+` become predicates of their own, whose clauses are added to `out`. The cut that ends a condition is
 * the ordinary cut of such a clause. A cut of the program inside one of these constructs would have to reach further
 * out: this experiment refuses it.
 */
export function plain(body: Term[], out: Clause[], fresh: () => string): Term[] {
  const cut = con('!'), fail = con('fail');
  return body.flatMap((g): Term[] => {
    const key = keyOf(g);
    if (key === ',/2') return plain(args(g), out, fresh);
    if (key !== ';/2' && key !== '->/2' && key !== '\\+/1') return [g];
    if (hasCut(g)) throw Error('a cut inside ; -> or \\+ is not supported here');
    const head = cmp(fresh(), ...new Set(vars(g)));
    const add = (...goals: Term[]) => { out.push({ head, body: plain(goals, out, fresh) }); };
    const one = (t: Term) => { if (keyOf(t) === '->/2') add(args(t)[0], cut, args(t)[1]); else add(t); };
    if (key === '\\+/1') { add(args(g)[0], cut, fail); add(); return [head]; }
    // The cut of a condition ends this choice only, so a choice inside the left branch stays a goal.
    let t = g;
    for (; keyOf(t) === ';/2'; t = args(t)[1]) one(args(t)[0]);
    one(t);
    return [head];
  });
}
const hasCut = (t: Term): boolean => keyOf(t) === '!/0' || [',/2', ';/2', '->/2'].includes(keyOf(t)) && args(t).some(hasCut);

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
  const level = chunks.slice(1).flat().some(g => keyOf(g) === '!/0') ? slots.size : undefined;
  return { head, body, n, chunks, slots, level, uses, next: [], size: chunks.length > 1 ? slots.size + (level === undefined ? 0 : 1) : -1 };
}
