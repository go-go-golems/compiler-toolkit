// Which predicates are compiled: those that the query can reach. A function from clauses to clauses, which knows nothing
// about the code that is made from them.
import { cmp, con, variable } from './cells.ts';
import type { Clause, Term, Var } from './cells.ts';
import { args, asBody, isCall, keyOf, LEAVES, parts, plain, STORED, vars } from './clauses.ts';
import { NAMING } from './direct.ts';
import { LATE, LIBRARY, SUMMARIES } from './library.ts';
import type { Options } from './machine.ts';
import { readProgram } from './reader.ts';

export interface Linked {
  /** the query as a clause `$query`, what it calls, and so on, in the order in which they were reached. No body has a control construct */
  readonly predicates: ReadonlyMap<string, readonly Clause[]>;
  /** the predicates that a goal can reach which is a term. Empty if there is no such goal */
  readonly callable: ReadonlySet<string>;
  /** the variables of the query, which are the arguments of `$query` */
  readonly query: readonly Var[];
  /** predicates that do not exist when the run begins. A call to one of them throws the error for it */
  readonly unknown: ReadonlySet<string>;
  /** The predicates that can change, with their clauses, if the program can reach a goal that changes or reads some. Nothing is compiled for them */
  readonly stored?: ReadonlyMap<string, readonly Clause[]>;
  /** the predicates that a program can name and that cannot change */
  readonly fixed: ReadonlySet<string>;
}

let read: readonly Clause[] | undefined;
/** the clauses of library.ts, read when they are needed for the first time */
export const library = (): readonly Clause[] => read ??= readProgram(LIBRARY).clauses;
export const split = (key: string) => { const i = key.lastIndexOf('/'); return { name: key.slice(0, i), arity: Number(key.slice(i + 1)) }; };

/** what a program does decides how parts of it are compiled: does it change clauses, and can a goal wait? */
interface Does { changes: boolean; waits: boolean }
/** Without a goal that changes clauses, a predicate that may change is compiled like any other. Without goals that wait, no row of a table is asked for them. */
export function link(clauses: readonly Clause[], goals: readonly Term[], options: Pick<Options, 'library' | 'dynamic' | 'tabled'> = {}): Linked {
  for (let does: Does = { changes: false, waits: false }; ;) {
    const linked = reached(clauses, goals, options, does), uses = (test: (key: string) => boolean) => [...linked.predicates.values()].some(clauses => clauses.some(({ body }) => body.some(g => test(keyOf(g)))));
    const now = { changes: does.changes || uses(key => STORED.has(key)), waits: does.waits || !!options.tabled?.length && uses(key => key === '$wait/2') };
    if (now.changes === does.changes && now.waits === does.waits) return linked;
    does = now;
  }
}
function reached(clauses: readonly Clause[], goals: readonly Term[], { library: standard = library(), dynamic = [], tabled = [] }: Pick<Options, 'library' | 'dynamic' | 'tabled'>, { changes, waits }: Does): Linked {
  const query = [...new Set(goals.flatMap(g => [...vars(g)]))].filter(v => !v.name.startsWith('_'));
  const $query = cmp('$query', ...query), sources = new Map<string, Clause[]>(dynamic.map(key => [key, []]));
  const source = (c: Clause) => { const key = keyOf(c.head), list = sources.get(key); if (list) list.push(c); else sources.set(key, [c]); };
  clauses.forEach(source);
  const program = new Set(sources.keys());                // a definition of the program replaces that of the library
  standard.filter(c => !program.has(keyOf(c.head))).forEach(source);
  source({ head: $query, body: [...goals] });
  // A predicate with tables asks for the table of its goal, and its own clauses have another name, by which '$asked'/3 enters them.
  const evaluate = new Map<string, Clause>();
  if (tabled.length) sources.set('$enter/1', []);
  for (const key of tabled) {
    const { name, arity } = split(key), own = sources.get(key) ?? [], inner = `$clauses ${key}`, at = own[0]?.at, [S, T, V] = ['S', 'T', 'V'].map(variable), xs = Array.from({ length: arity }, () => variable('X'));
    const goal = (name: string, xs: Term[]) => xs.length ? cmp(name, ...xs) : con(name);
    sources.set(`${inner}/${arity}`, own.map(c => ({ ...c, head: goal(inner, args(c.head)) })));
    sources.set(key, [{ head: goal(name, xs), body: [cmp('$table', S, T, V, goal(name, xs)), cmp('$asked', S, T, V)], at }]);
    evaluate.set(key, { head: cmp('$enter', goal(name, xs)), body: [goal(inner, xs)], at });
  }
  const stored = changes ? new Map(dynamic.map(key => [key, sources.get(key)!])) : undefined;
  stored?.forEach((_, key) => sources.delete(key));
  const fixed = new Set([...Object.keys(SUMMARIES), ':-/2', ...sources.keys()].filter(key => !key.startsWith('$') && !stored?.has(key)));

  const predicates = new Map<string, Clause[]>(), unknown = new Set<string>(), work: string[] = [];
  const reach = (key: string) => { if (!predicates.has(key)) { predicates.set(key, []); work.push(key); } };
  // `$run` calls a predicate that has the name of a term. If no goal of the program makes new names, the name is in some term of
  // the clauses that are compiled or stored. The number of arguments may be another one, because call/N, functor/3 and =.. choose it. A
  // program that does make names can call every predicate.
  let naming = false;
  const callable = new Set<string>(), named = new Set<string>(), keys = new Map<string, string[]>();
  for (const key of sources.keys()) { const { name } = split(key); keys.set(name, [...keys.get(name) ?? [], key]); }
  const offer = (name: string) => { if (callable.size && !name.startsWith('$')) for (const key of keys.get(name) ?? []) { callable.add(key); reach(key); } };
  /** the names that a run can make */
  const all = () => keys.forEach((owners, name) => { if (!LATE.has(name) || owners.some(key => program.has(key))) offer(name); });
  const mention = (term: Term): void => {
    for (const t of parts(term)) {
      const name = t.type === 'cmp' ? t.name : t.type === 'con' ? t.value : undefined;
      if (typeof name === 'string' && !named.has(name)) { named.add(name); offer(name); }
    }
  };
  /** what runs a goal whose predicate is not compiled */
  const none = changes ? '$stored/1' : '$none/1';
  /** the goal as it is compiled */
  const follow = (g: Term): Term => {
    const key = keyOf(g);
    if (key === '$run/1' && !callable.size) {
      for (const key of [none, 'call/1']) { callable.add(key); reach(key); }
      named.forEach(offer);
      if (naming) all();
    }
    if (NAMING.has(key) && !naming) { naming = true; all(); }
    if (key === '$resume/1') resumes = true;
    if (key === '$shift/1') mention(con('call_continuation'));       // the name of what it makes
    if (key === '$wait/2') reach('$wake/1');
    if (!isCall(g) || LEAVES.has(key)) return g;
    if (sources.has(key)) { reach(key); return g; }
    if (!stored?.has(key)) unknown.add(key);
    if (changes) { reach(none); return cmp('$stored', g); }
    const { name, arity } = split(key);
    return cmp('$throw', cmp('error', cmp('existence_error', con('procedure'), cmp('/', con(name), con(arity))), variable('_')));
  };
  stored?.forEach(clauses => clauses.forEach(({ head, body }) => [head, asBody(body)].forEach(mention)));
  let auxiliaries = 0, resumes = false;
  reach(keyOf($query));
  /** What `$resume` puts back may have been inside of a catch/3, which is called again then. */
  const guard = () => { if (resumes && predicates.has('$catch/4') && !predicates.has('$guarded/1')) { callable.add('$again/1'); ['$again/1', '$guarded/1'].forEach(reach); } };
  for (let key = work.shift(); key !== undefined; guard(), key = work.shift()) for (const { head, body, at } of [...sources.get(key)!, ...evaluate.has(key) ? [evaluate.get(key)!] : []]) {
    const more: Clause[] = [], all = [{ head, body: plain(waits ? body : body.filter(g => keyOf(g) !== '$settled/2'), more, () => '$or' + ++auxiliaries) }, ...more];
    if (keyOf(head) === '$enter/1') reach('$enter/1');
    for (const c of more) predicates.set(keyOf(c.head), []);
    for (const { head, body } of all) {
      const goals = body.map(g => predicates.has(keyOf(g)) ? g : follow(g));
      predicates.get(keyOf(head))!.push({ head, body: goals, at });
      [head, ...goals].flatMap(args).forEach(mention);
    }
  }
  return { predicates, callable, query, unknown, stored, fixed };
}
