// Which predicates are compiled: those that the query can reach. A function from clauses to clauses, which knows nothing
// about the code that is made from them.
import { cmp, con, variable } from './cells.ts';
import type { Clause, Term, Var } from './cells.ts';
import { isCall, keyOf, plain, vars } from './clauses.ts';
import type { Options } from './machine.ts';

export interface Linked {
  /** the query as a clause `$query`, what it calls, and so on, in the order in which they were reached. No body has a control construct */
  readonly predicates: ReadonlyMap<string, readonly Clause[]>;
  /** the variables of the query, which are the arguments of `$query` */
  readonly query: readonly Var[];
  /** predicates that do not exist. A call to one of them throws the error for it */
  readonly unknown: ReadonlySet<string>;
}

export const split = (key: string) => { const i = key.lastIndexOf('/'); return { name: key.slice(0, i), arity: Number(key.slice(i + 1)) }; };

export function link(clauses: readonly Clause[], goals: readonly Term[], { library = [], dynamic = [] }: Pick<Options, 'library' | 'dynamic'> = {}): Linked {
  const query = [...new Set(goals.flatMap(g => [...vars(g)]))].filter(v => !v.name.startsWith('_'));
  const $query = cmp('$query', ...query), sources = new Map<string, Clause[]>(dynamic.map(key => [key, []]));
  const source = (c: Clause) => { const key = keyOf(c.head), list = sources.get(key); if (list) list.push(c); else sources.set(key, [c]); };
  clauses.forEach(source);
  const program = new Set(sources.keys());                // a definition of the program replaces that of the library
  library.filter(c => !program.has(keyOf(c.head))).forEach(source);
  source({ head: $query, body: [...goals] });

  const predicates = new Map<string, Clause[]>(), unknown = new Set<string>(), work: string[] = [];
  const reach = (key: string) => { if (!predicates.has(key)) { predicates.set(key, []); work.push(key); } };
  /** the goal as it is compiled */
  const follow = (g: Term): Term => {
    const key = keyOf(g);
    if (!isCall(g)) return g;
    if (sources.has(key)) { reach(key); return g; }
    const { name, arity } = split(key);
    unknown.add(key);
    return cmp('$throw', cmp('error', cmp('existence_error', con('procedure'), cmp('/', con(name), con(arity))), variable('_')));
  };
  let auxiliaries = 0;
  reach(keyOf($query));
  for (let key = work.shift(); key !== undefined; key = work.shift()) for (const { head, body, at } of sources.get(key)!) {
    const more: Clause[] = [], all = [{ head, body: plain(body, more, () => '$or' + ++auxiliaries) }, ...more];
    for (const c of more) predicates.set(keyOf(c.head), []);
    for (const c of all) predicates.get(keyOf(c.head))!.push({ head: c.head, body: c.body.map(g => predicates.has(keyOf(g)) ? g : follow(g)), at });
  }
  return { predicates, query, unknown };
}
