// One compiled program that answers many questions. Compiling and optimizing take a hundred times as long as most questions run.
import type { MidPlan } from '@go-go-golems/ctk-mid';
import { compile, optimize } from '../src/index.ts';
import type { Clause, Compiled, Engine, Options, Term, Var } from '../src/index.ts';
import { cmp, con, variable } from '../src/cells.ts';
import { keyOf, vars } from '../src/clauses.ts';

/** the variables of a goal that its answers show, in the order of a query */
export const shown = (goals: readonly Term[]): Var[] => [...new Set(goals.flatMap(g => [...vars(g)]))].filter(v => !v.name.startsWith('_'));

export interface Together {
  compiled: Compiled;
  /**
   * The engine for question k. Each start is a run of its own, from an empty heap and with the tables of names as they were compiled.
   * The memory of machine code can only be read: there the names stay that earlier questions have made.
   */
  ask(engine: Engine, k: number): Engine;
  /** the values of the variables of the question, `shown`, from an answer */
  values(answer: readonly Term[]): Term[];
}
/**
 * Question k is a predicate `goal k` whose argument is the list of its variables. The query is a tree of `( write(host) -> … ; … )`
 * over these calls. In the pause of each write/1 the host decides: `resume` goes on behind it, to the left, and `redo`
 * makes it fail, to the right. Behind the last one there is no choice point, and the question runs as if it were the query.
 */
export function together(clauses: readonly Clause[], questions: readonly (readonly Term[])[], options: Options, plan?: MidPlan | false): Together {
  const Values = variable('Values'), name = (k: number) => `goal ${k}`, depth = Math.ceil(Math.log2(questions.length));
  const list = (ts: Term[]) => ts.reduceRight<Term>((rest, t) => cmp('.', t, rest), con('[]'));
  const tree = (from: number, width: number): Term => width === 1 ? cmp(name(from), Values)
    : from + width / 2 >= questions.length ? tree(from, width / 2) : cmp(';', cmp('->', cmp('write', con('host')), tree(from, width / 2)), tree(from + width / 2, width / 2));
  const compiled = compile([...clauses, ...questions.map((goals, k) => ({ head: cmp(name(k), list(shown(goals))), body: [...goals], at: { line: k + 1, column: 1 } }))], [tree(0, 2 ** depth)], options);
  if (plan !== false) optimize(compiled, plan);
  // `start` leaves the names in the tables that the run before has made, because a query of this system has one run.
  // Without these rows it does not know that something has to be forgotten about them, so what the store knows about each name goes back, too.
  const { at } = compiled, first = new WeakMap<Engine, Uint8Array[]>();
  const fresh = (engine: Engine) => {
    const memory = engine.memory().buffer, areas = [[at.nextRow, at.nextRow + 12], [at.symbols, at.heap], [at.procs, at.store]].map(([from, to]) => new Uint8Array(memory, from, to - from));
    const saved = first.get(engine);
    if (saved) areas.forEach((area, i) => area.set(saved[i])); else first.set(engine, areas.map(area => area.slice()));
  };
  return {
    compiled,
    ask: (engine, k) => ({ ...engine, start() {
      fresh(engine);
      let more = engine.start();
      for (let from = 0, width = 2 ** depth; width > 1; width /= 2) if (from + width / 2 < questions.length) {
        if (k < from + width / 2) more = engine.resume!(); else { more = engine.redo(); from += width / 2; }
      }
      return more;
    } }),
    values: ([t]) => { const out: Term[] = []; for (; t.type === 'cmp'; t = t.args[1]) out.push(t.args[0]); return out; },
  };
}

/** The program and its goals with other names for all predicates that it defines, also where such a name is an atom or the name of a term. So several programs can be one. */
export function renamed(clauses: readonly Clause[], goals: readonly Term[], suffix: string): { clauses: Clause[]; goals: Term[] } {
  const own = new Set(clauses.map(c => keyOf(c.head).replace(/\/\d+$/, ''))), of = (name: string) => own.has(name) ? name + suffix : name;
  const change = (t: Term): Term => t.type === 'cmp' ? { ...t, name: of(t.name), args: t.args.map(change) } : t.type === 'con' && typeof t.value === 'string' ? con(of(t.value)) : t;
  return { clauses: clauses.map(c => ({ ...c, head: change(c.head), body: c.body.map(change) })), goals: goals.map(change) };
}
