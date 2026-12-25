// The interface for users: a program from text, its queries, and their answers as terms and as text.
import type { MidPlan } from '@go-go-golems/ctk-mid';
import { con, variable } from './cells.ts';
import type { Clause, Position, Term, Var } from './cells.ts';
import { args, check, keyOf } from './clauses.ts';
import { compile } from './compile.ts';
import type { Compiled } from './compile.ts';
import { engines, optimize } from './engines.ts';
import type { Engine, EngineFactory } from './engines.ts';
import { Uncaught } from './errors.ts';
import { EXTRAS, SUMMARIES } from './library.ts';
import type { Options } from './machine.ts';
import { conjuncts, readGoal, readProgram } from './reader.ts';
import type { Operator, Operators } from './reader.ts';
import { solutions } from './run.ts';
import type { Tell } from './run.ts';
import { waiting } from './wait.ts';
import { naming, write, writeBinding, writeCanonical, writeq } from './writer.ts';

export interface OpenOptions {
  /** a name in `engines`, or a function that makes an engine. Default: 'wasm' */
  engine?: 'mid' | 'wasm' | 'native' | EngineFactory;
  /** the plan that optimizes the program, or false for none. Default: mid.standard */
  plan?: MidPlan | false;
  /** sizes of the areas and switches of the compiler */
  compile?: Omit<Options, 'dynamic' | 'tabled' | 'library'>;
  /** Gets what a program writes, one text for each goal that writes, before the next goal runs. Default: the standard output of the process */
  write?: (text: string) => void;
}
export interface PredicateInfo {
  readonly key: string;
  readonly clauses: number;
  readonly dynamic: boolean;
  /** it keeps its answers in tables */
  readonly tabled: boolean;
  /** the first clause, or the directive in front of it */
  readonly at: Position;
}
export interface Program {
  readonly predicates: ReadonlyMap<string, PredicateInfo>;
  /** the operators that the text has added or changed */
  readonly operators: readonly Operator[];
  readonly clauses: readonly Clause[];
  /** Compile a goal with the program. Not optimized, not run. */
  compile(goal: string): Compiled;
  /** The answers of a goal. Compiled when the first one is asked for. */
  query(goal: string): Answers;
}
export interface Answer {
  /** the values of the goal's variables, in the order of their first occurrence. A variable without a value is one object in all of them */
  readonly bindings: ReadonlyMap<string, Term>;
  /** Goals that still wait for a value of some variable, such as `dif(X, 1)`. The answer holds for the values that make them true */
  readonly goals: readonly Term[];
  /** `X = 1, Y = f(_A), dif(_A, 2)`, which can be read as a goal, or `yes` if no variable of the goal has a value and no goal waits */
  toString(): string;
}
/** The next answer is searched when it is asked for. The end, an error, `close` and leaving a loop close the engine. */
export interface Answers extends IterableIterator<Answer> {
  /** the next answer, or undefined; then the run is closed */
  first(): Answer | undefined;
  /** up to `limit` answers, default 1000; then the run is closed */
  all(limit?: number): Answer[];
  close(): void;
}

/** a predicate that every program can call */
export interface LibraryInfo {
  readonly summary: string;
  /** It is not in the standard, and a definition in the program takes its place. */
  readonly replaceable: boolean;
}

export const prolog = {
  /** What a program can call without defining it, by functor. It can define only the replaceable ones itself. */
  library: new Map(Object.entries(SUMMARIES).map(([key, summary]) => [key, { summary, replaceable: key in EXTRAS }])) as ReadonlyMap<string, LibraryInfo>,
  /** Read a program. A mistake in the text is a SourceError with its place. */
  open(text: string, { engine = 'wasm', plan, compile: options = {}, write: put = text => { process.stdout.write(text); } }: OpenOptions = {}): Program {
    const make = typeof engine === 'string' ? engines[engine] : engine;
    if (!make) throw Error(`no engine ${engine}: ${Object.keys(engines).join(', ')}`);
    const source = readProgram(text), { clauses, operators } = source, dynamic = [...new Set(source.dynamic.map(d => d.key))], tabled = [...new Set(source.tabled.map(d => d.key))];
    check([...[...source.dynamic, ...source.tabled].map(({ key, at }) => ({ head: skeleton(key), body: [], at })), ...clauses]);
    const read = (goal: string): Term[] => {
      const goals = conjuncts(readGoal(goal, source));
      check([{ head: con('goal'), body: goals, at: { line: 1, column: 1 } }]);
      return goals;
    };
    const build = (goals: Term[]) => compile(clauses, goals, { ...options, dynamic, tabled });
    return {
      clauses, operators: operators.changed(), predicates: predicates(source),
      compile: goal => build(read(goal)),
      query(goal) {
        const goals = read(goal);
        return new Run(operators, (how, t) => put(told(how, t, operators)), () => {
          const compiled = build(goals);
          if (plan !== false) optimize(compiled, plan);
          return { compiled, engine: make(compiled.program, compiled.at.end) };
        });
      },
    };
  },
};
/** a head for a predicate that has no clause */
function skeleton(key: string): Term {
  const slash = key.lastIndexOf('/'), name = key.slice(0, slash), arity = Number(key.slice(slash + 1));
  return arity ? { type: 'cmp', name, args: Array.from({ length: arity }, () => variable('_')) } : con(name);
}
function predicates({ clauses, dynamic, tabled }: ReturnType<typeof readProgram>): Map<string, PredicateInfo> {
  const out = new Map<string, PredicateInfo>(), add = (key: string, at: Position, n: number, declared?: 'dynamic' | 'tabled') => {
    const old = out.get(key);
    out.set(key, { key, clauses: (old?.clauses ?? 0) + n, dynamic: declared === 'dynamic' || (old?.dynamic ?? false), tabled: declared === 'tabled' || (old?.tabled ?? false), at: old?.at ?? at });
  };
  for (const { head, at } of clauses) add(keyOf(head), at!, 1);
  for (const { key, at } of dynamic) add(key, at, 0, 'dynamic');
  for (const { key, at } of tabled) add(key, at, 0, 'tabled');
  return out;
}

const DONE = { done: true, value: undefined } as const;
class Run implements Answers {
  readonly #operators: Operators;
  readonly #tell: Tell;
  readonly #begin: () => { compiled: Compiled; engine: Engine };
  #run: { compiled: Compiled; engine: Engine; answers: Iterator<Term[], void> } | undefined;
  #closed = false;
  constructor(operators: Operators, tell: Tell, begin: () => { compiled: Compiled; engine: Engine }) { this.#operators = operators; this.#tell = (how, t) => { tell(how, t); return !this.#closed; }; this.#begin = begin; }

  next(): IteratorResult<Answer, undefined> { const found = this.#next(); return found ? { done: false, value: found.answer } : DONE; }
  #next(): { answer: Answer; terms: Term[] } | undefined {
    if (this.#closed) return undefined;
    let found: Term[] | void;
    try {
      if (!this.#run) { const { compiled, engine } = this.#begin(); this.#run = { compiled, engine, answers: solutions(compiled, engine, this.#tell) }; }
      found = this.#run.answers.next().value;
    } catch (e) {
      this.close();
      if (e instanceof Uncaught) e.message = `uncaught error: ${writeq(kindOf(e.term), { operators: this.#operators, name: naming() })}`;
      throw e;
    }
    if (!found) { this.close(); return undefined; }
    const { compiled, engine } = this.#run, { query } = compiled, all = named(query, [...found, ...waiting(compiled, engine)]), terms = all.slice(0, query.length);
    return { answer: answer(query, terms, this.#operators, all.slice(query.length)), terms };
  }
  first(): Answer | undefined { try { return this.#next()?.answer; } finally { this.close(); } }
  all(limit = 1000): Answer[] {
    const out: Answer[] = [], found: Term[][] = [];
    try {
      while (out.length < limit) { const x = this.#next(); if (!x) break; out.push(x.answer); found.push(x.terms); }
      return out;
    } catch (e) { if (e instanceof Uncaught) e.found.push(...found); throw e; }
    finally { this.close(); }
  }
  close(): void { this.#closed = true; const run = this.#run; this.#run = undefined; run?.engine.close(); }
  return(): IteratorResult<Answer, undefined> { this.close(); return DONE; }
  [Symbol.iterator](): this { return this; }
}
/** of the standard's error(Kind, Details) the first part, because this system puts nothing into the second */
const kindOf = (t: Term) => keyOf(t) === 'error/2' ? args(t)[0] : t;

/** the text that a goal writes, from what the engine tells */
export const told = (how: string, t: Term, operators: Operators): string => how === 'write' ? write(t, { operators }) : how === 'writeq' ? writeq(t, { operators }) : writeCanonical(t);

/**
 * The terms of an answer with one object for each variable. A variable of the goal keeps its name; of several that were
 * made equal the first one counts. All others are _A, _B … in the order in which they appear.
 */
export function named(query: readonly Var[], values: readonly Term[]): Term[] {
  const vars = new Map<string, Var>(), other = naming(), out = [...values];
  values.slice(0, query.length).forEach((v, i) => { if (v.type === 'var' && !vars.has(v.name)) vars.set(v.name, variable(query[i].name)); });
  // The terms were read from memory for this answer, so they can be changed. A list may be longer than the host's stack is deep.
  for (const work = [{ terms: out, i: 0 }]; work.length;) {
    const top = work.at(-1)!, t = top.terms[top.i];
    if (top.i++ === top.terms.length) work.pop();
    else if (t.type === 'cmp') work.push({ terms: t.args, i: 0 });
    else if (t.type === 'var') {
      let v = vars.get(t.name);
      if (!v) vars.set(t.name, v = variable(other(t)));
      top.terms[top.i - 1] = v;
    }
  }
  return out;
}
/** `goals`: those that still wait (wait.ts) */
export function answer(query: readonly Var[], terms: readonly Term[], operators: Operators, goals: readonly Term[] = []): Answer {
  return {
    bindings: new Map(query.map((v, i) => [v.name, terms[i]])), goals,
    toString: () => [...query.flatMap((v, i) => { const t = terms[i]; return t.type === 'var' && t.name === v.name ? [] : [writeBinding(v.name, t, { operators })]; }), ...goals.map(g => writeq(g, { operators }))].join(', ') || 'yes',
  };
}
