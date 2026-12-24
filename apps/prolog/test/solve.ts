// A program and a goal as texts, read by the textbook's reader, and the outcome as a text.
import assert from 'node:assert/strict';
import { answers, compile, engines, optimize, Uncaught } from '../src/index.ts';
import type { Clause, Compiled, Options, Term, Var } from '../src/index.ts';
import { LIBRARY } from '../src/library.ts';
import './reference.ts';

interface Reader { ops: { add(p: number, type: string, name: string): void }; clause(): { term: any } | null; query(): { term: Term } }
interface System { load(text: string): void; ask(goal: string, opts: { answers: number }): { answers: [string, Term][][]; end: 'stopped' | 'error' | 'no'; error: Term } }
export const { Prolog } = globalThis as unknown as { Prolog: {
  Reader: new (text: string, opts?: object) => Reader;
  Writer: new (opts: object) => { operand(t: Term, most: number): string };
  System: new (opts: { limit: number }) => System;
  writeq(t: Term, opts: { name(v: Var): string }): string;
  /** the outcome of a goal on the textbook's complete system, such as `X = 1 ; X = 2` or `error a` */
  runner(): (program: string, goal: string) => string;
} };
const conjuncts = (t: any): Term[] => t.name === ',' ? t.args.flatMap(conjuncts) : [t];

export const small: Options = { heapBytes: 1 << 20, envBytes: 1 << 18, choiceBytes: 1 << 18, trailBytes: 1 << 17 };
export function read(text: string) {
  const r = new Prolog.Reader(text), clauses: Clause[] = [], dynamic: string[] = [];
  for (let c = r.clause(); c; c = r.clause()) {
    const { name, args } = c.term;
    if (name !== ':-') clauses.push({ head: c.term, body: [] });
    else if (args.length === 2) clauses.push({ head: args[0], body: conjuncts(args[1]) });
    else for (const d of conjuncts(args[0]) as any[]) {
      if (d.name === 'op') r.ops.add(d.args[0].value, d.args[1].value, d.args[2].value);
      else for (const i of conjuncts(d.args[0]) as any[]) dynamic.push(`${i.args[0].value}/${i.args[1].value}`);
    }
  }
  return { clauses, dynamic, ops: r.ops };
}
export const library = read(LIBRARY).clauses;
export function build(text: string, goal: string, options: Options = {}): { c: Compiled; ops: object } {
  const { clauses, dynamic, ops } = read(text);
  return { c: compile(clauses, conjuncts(new Prolog.Reader(goal, { ops }).query().term), { ...small, library, dynamic, ...options }), ops };
}
/** all answers in order, and then the error, if there is one: `X = 1 ; X = 2 ; error a` */
export function solve(text: string, goal: string, { engine = 'wasm', optimized = false, limit = 20, options = {} as Options } = {}): string {
  const { c, ops } = build(text, goal, options);
  if (optimized) optimize(c);
  const e = engines[engine](c.program, c.at.end), seen = new Map<string, string>();
  const name = (v: Var) => seen.get(v.name) ?? (seen.set(v.name, '_' + seen.size), seen.get(v.name)!);
  const show = (values: Term[]) => { seen.clear(); return c.query.map((v, i) => `${v.name} = ${new Prolog.Writer({ name, ops }).operand(values[i], 699)}`).join(', ') || 'yes'; };
  try { return answers(c, e, limit).map(show).join(' ; ') || 'no'; }
  catch (x) {
    if (!(x instanceof Uncaught)) throw x;
    seen.clear();
    return [...x.found.map(show), 'error ' + new Prolog.Writer({ name, ops }).operand(x.term, 1200)].join(' ; ');
  } finally { e.close(); }
}

/** the outcome as the textbook writes it: it leaves out the second argument of error/2 and numbers variables in its own way */
const same = (s: string) => s.replace(/error error\((.*),_\w*\)$/, 'error $1').replace(/_\w+/g, '_');
/** The outcomes are those of the textbook's system: on the interpreter, optimized on Wasm, and in turns in three other ways. */
export function agree(program: string, goals: readonly string[]): void {
  const reference = Prolog.runner(), turns = [{ optimized: true, engine: 'native' }, { options: { heapTop: 'global' } as Options }, {}];
  goals.forEach((goal, i) => { for (const how of [{ engine: 'mid' }, { optimized: true }, turns[i % 3]])
    assert.equal(same(solve(program, goal, { limit: 6, ...how })), same(reference(program, goal)), `${goal} ${JSON.stringify(how)}`); });
}
