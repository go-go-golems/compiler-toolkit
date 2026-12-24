// An experiment: evaluation limited to a question, as a stage between `bound` and `components`. Rules in, rules out;
// the planner and both executors stay as they are. The method is Chapter 17's (lib/17.js): a goal is asked with some
// columns known, and `ask p bf` holds the values with which p is asked.
import type { datalog } from './index.ts';
import type { Bound, BoundAtom, Fact, Operand, Predicate, Rule } from './resolve.ts';
import type { Aggregate, Row, Value } from './parser.ts';
import { copyValue } from './parser.ts';
import { components } from './components.ts';
import { assemble } from './plan.ts';

/** A constant, or null for a column that is asked for. */
export interface Question { readonly name: string; readonly args: readonly (Value | null)[] }

export function demand(bound: Bound, question: Question): Bound {
  const byName = new Map(bound.predicates.map(p => [p.name, p])), target = byName.get(question.name);
  if (!target || target.arity !== question.args.length) throw Error('unknown predicate ' + question.name + '/' + question.args.length);
  if (byName.has('question')) throw Error('the relation question belongs to withQuestion: give the one in this program another name');
  const predicates: Predicate[] = [], rules: Rule[] = [], seen = new Map<string, Predicate>();
  const predicate = (name: string, arity: number, input: boolean, aggregate?: Aggregate): Predicate => {
    let p = seen.get(name);
    if (!p) { predicates.push(p = Object.freeze({ id: predicates.length, name, arity, input, ...aggregate && { aggregate } })); seen.set(name, p); }
    return p;
  };
  const rulesFor = (p: Predicate) => bound.rules.filter(r => r.head.predicate === p);
  /** Add p and every relation that it is computed from. */
  const include = (p: Predicate, to: Set<Predicate>): Set<Predicate> => {
    if (!to.has(p)) { to.add(p); for (const r of rulesFor(p)) for (const a of r.body) include(a.predicate, to); }
    return to;
  };
  // `not p(X)` needs all of p, a best value the best of all, and a sum all matches. So these relations keep their own rules, unchanged, and
  // so does everything that they are computed from. The other rules read them like inputs. None of them depends on what
  // is asked, so they are still finished before the rules that negate them.
  const whole = new Set<Predicate>();
  for (const p of include(target, new Set())) {
    if (p.aggregate) include(p, whole);
    for (const r of rulesFor(p)) for (const a of r.body) if (a.negated) include(a.predicate, whole);
  }
  const stored = (p: Predicate) => p.input || whole.has(p), copy = (p: Predicate) => predicate(p.name, p.arity, p.input, p.aggregate);
  for (const p of bound.predicates) if (p.input) copy(p);
  const nowhere = { start: 0, end: 0 };
  const pattern = (args: readonly Operand[], known: ReadonlySet<Operand>) => args.map(a => typeof a !== 'number' || known.has(a) ? 'b' : 'f').join('');
  const given = (args: readonly Operand[], ad: string) => args.filter((_, i) => ad[i] === 'b');
  // A relation has at least one column here, so a question without a known value carries a constant.
  const asked = (p: Predicate, ad: string) => predicate(`ask ${p.name} ${ad}`, Math.max(1, given(Array(ad.length).fill(0), ad).length), false);
  const some = (xs: readonly Operand[]): readonly Operand[] => xs.length ? xs : ['yes'];
  const atom = (p: Predicate, args: readonly Operand[], occurrence: number, at: { start: number; end: number; negated?: boolean }): BoundAtom =>
    Object.freeze({ predicate: p, args: Object.freeze([...args]), occurrence, negated: !!at.negated, start: at.start, end: at.end });
  const rule = (head: BoundAtom, body: BoundAtom[], variables: readonly string[], sum?: Rule['sum']) => {
    if (body.length === 1 && body[0].predicate === head.predicate && body[0].args.every((a, i) => a === head.args[i])) return;      // ask p(X) :- ask p(X)
    rules.push(Object.freeze({ id: rules.length, head, body: Object.freeze(body.map((a, i) => Object.freeze({ ...a, occurrence: i }))), variables, ...sum && { sum } }));
  };
  /** A stored relation is asked for only by the question itself. Its answers are then a copy of the rows that fit. */
  const rulesOf = (p: Predicate): readonly Pick<Rule, 'head' | 'body' | 'variables'>[] => {
    if (!stored(p)) return rulesFor(p);
    const row = atom(p, Array.from({ length: p.arity }, (_, i) => i), 0, nowhere);
    return [{ head: row, body: [row], variables: row.args.map(i => 'X' + i) }];
  };
  const work: [Predicate, string][] = [], done = new Set<string>();
  const want = (p: Predicate, ad: string) => { const key = p.name + ' ' + ad; if (!done.has(key)) { done.add(key); work.push([p, ad]); } return predicate(key, p.arity, false); };

  const ad = question.args.map(a => a === null ? 'f' : 'b').join(''), values = question.args.filter((a): a is Value => a !== null).map(copyValue);
  const input = predicate('question', Math.max(1, values.length), true);
  const vars = values.map((_, i) => i);
  want(target, ad);
  rule(atom(asked(target, ad), some(vars), -1, nowhere), [atom(input, values.length ? vars : [0], 0, nowhere)], values.length ? values.map((_, i) => 'Q' + i) : ['Q']);
  for (let next; (next = work.shift());) {
    const [p, ad] = next;
    for (const r of rulesOf(p)) {
      const known = new Set<Operand>(given(r.head.args, ad)), body = [atom(asked(p, ad), some(given(r.head.args, ad)), 0, r.head)];
      for (const a of r.body) {
        if (stored(a.predicate)) body.push(atom(copy(a.predicate), a.args, 0, a));
        else {
          const inner = pattern(a.args, known), answers = want(a.predicate, inner);
          // A negated goal whose variables are not all known yet cannot be tested here. Then a little too much is asked for.
          const before = body.filter(g => !g.negated || g.args.every(x => typeof x !== 'number' || known.has(x)));
          rule(atom(asked(a.predicate, inner), some(given(a.args, inner)), -1, a), before, r.variables);
          body.push(atom(answers, a.args, 0, a));
        }
        if (!a.negated) for (const x of a.args) known.add(x);
      }
      rule(atom(want(p, ad), r.head.args, -1, r.head), body, r.variables);
    }
  }
  for (const p of whole) if (!p.input) for (const r of rulesFor(p))
    rule(atom(copy(p), r.head.args, -1, r.head), r.body.map(a => atom(copy(a.predicate), a.args, 0, a)), r.variables, r.sum);
  const facts: Fact[] = bound.facts.map(f => Object.freeze({ predicate: seen.get(f.predicate.name)!, row: f.row }));
  facts.push(Object.freeze({ predicate: input, row: Object.freeze(values.length ? [...values] : ['yes']) as Row }));
  return Object.freeze({ predicates: Object.freeze(predicates), rules: Object.freeze(rules), facts: Object.freeze(facts) });
}
/** The relation of the rewritten program that holds the answers. It may hold more: all rows that were asked for. */
export const answersOf = ({ name, args }: Question) => `${name} ${args.map(a => a === null ? 'f' : 'b').join('')}`;

/**
 * Put the question in front of the compiler's own stages. The input relation `question` holds the known values, so an
 * open database can be asked something else by an ordinary update, and keeps the work that both questions share.
 */
export function withQuestion(graph: ReturnType<typeof datalog.compiler>, question: Question) {
  const asked = graph
    .node('question', () => question)
    .node('asked', ['bound', 'question'], demand)
    .node('components', ['asked'], components)
    .node('program', ['asked', 'plans'], assemble);
  asked.stages().get('question').doc({ summary: 'A relation, with a constant or null for each column.' });
  asked.stages().get('asked').output('Asked').doc({ summary: 'The rules that the question needs, and what is asked of each relation.' });
  return asked;
}
