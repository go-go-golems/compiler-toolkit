// A failing program made small. It knows nothing about the failure but a function that says whether a program still fails.
import { args, isList, keyOf } from '../src/clauses.ts';
import type { Clause, Term } from '../src/index.ts';
import { cmp, con, variable } from '../src/cells.ts';

export interface Program { clauses: Clause[]; goals: Term[] }
const CONTROL = new Set([',/2', ';/2', '->/2', '\\+/1', 'call/1', 'once/1']);
let fresh = 0;
const replaced = <T>(xs: readonly T[], i: number, ...by: T[]): T[] => [...xs.slice(0, i), ...by, ...xs.slice(i + 1)];

/** the term with one structure in it replaced: a goal by one of its parts, an argument by a constant, a variable or one of its own arguments */
function* changes(t: Term, isGoal: boolean): Generator<Term> {
  if (t.type !== 'cmp') return;
  const goals = isGoal && CONTROL.has(keyOf(t));
  if (goals || !isGoal) yield* t.args;
  if (!isGoal) yield* [con('a'), ...isList(t) ? [con('[]')] : [], variable('N' + ++fresh)];
  for (const [i, x] of t.args.entries()) for (const y of changes(x, goals)) yield cmp(t.name, ...replaced(t.args, i, y));
}
const bodies = function* (goals: Term[]): Generator<Term[]> {
  for (const i of goals.keys()) yield replaced(goals, i);
  for (const [i, g] of goals.entries()) for (const x of changes(g, true)) yield replaced(goals, i, x);
};
const size = (t: Term): number => args(t).reduce((n, a) => n + size(a), 1);
const sizeOf = ({ clauses, goals }: Program) => [...clauses.flatMap(c => [c.head, ...c.body]), ...goals].reduce((n, t) => n + size(t), 0);

/** Leave out clauses and goals and replace structures by smaller terms, as long as the result `fails`, until nothing more can go. */
export function smaller(program: Program, fails: (p: Program) => boolean): Program {
  let best = program, before = Infinity;
  /** take the first of these programs that fails */
  const take = (programs: Iterable<Program>) => { for (const p of programs) if (fails(p)) { best = p; return true; } return false; };
  while (sizeOf(best) < before) {
    before = sizeOf(best);
    for (let i = best.clauses.length - 1; i >= 0; i--) take([{ ...best, clauses: replaced(best.clauses, i) }]);
    while (take(function* () { for (const goals of bodies(best.goals)) yield { ...best, goals }; }())) { /* once more */ }
    for (const i of best.clauses.keys()) while (take(function* () {
      const { head, body } = best.clauses[i], put = (c: Clause) => ({ ...best, clauses: replaced(best.clauses, i, c) });
      for (const goals of bodies(body)) yield put({ head, body: goals });
      for (const [k, a] of args(head).entries()) for (const x of changes(a, false)) yield put({ head: cmp(keyOf(head).replace(/\/\d+$/, ''), ...replaced(args(head), k, x)), body });
    }())) { /* once more */ }
  }
  return best;
}
