// The textbook's engines: its reader, and its compiled machine as the reference for answers.
import { createRequire } from 'node:module';
import type { Clause, Term, Var } from '../src/index.ts';

// Once for all tests of a process: the chapters find each other through globals, and loading them again replaces these.
createRequire(import.meta.url)('@go-go-golems/ctk-logic-textbook/engines')(16);
interface System { load(text: string): void; ask(goal: string, opts: { answers: number }): { answers: [string, Term][][]; end: 'stopped' | 'error' | 'no'; error: Term; output: string } }
interface Machine { next(): boolean; values(vars: Var[]): Term[] }
interface Loaded { clauses: Clause[]; goals: Term[]; vars: Var[]; machine: Machine }
export interface Row { group: string; goal: string; expect: string; program?: string }
export const { Index, Attend, Prolog, Tabling, L } = globalThis as unknown as {
  Index: {
    load(program: string, query: string, opts?: object): Loaded;
    /** up to `answers` answers as text, and the error */
    solve(program: string, query: string, opts: { answers: number }): { answers: string[]; end: string; error?: string };
    Machine: new (clauses: object[], goals: Term[], opts: object) => Machine;
  };
  /** the machine with goals that wait. `Left` reads an answer: the values, and the goals that are left */
  Attend: { load(program: string, query: string, opts: { limit: number }): Loaded; Left: new (m: object) => { value(v: Var): Term; goals(): Term[] } };
  Prolog: {
    canonical(t: Term, opts: { name(v: Var): string }): string;
    /** the complete system of Chapter 5 */
    System: new (opts: { limit: number }) => System;
    /** the outcome of a goal on that system as a line of text, such as `X = 1 ; X = 2` or `error a` */
    runner(): (program: string, goal: string) => string;
    TABLE: readonly Row[];
    /** a run that took too many steps */
    Stopped: new () => Error;
  };
  /** the machine of Chapter 16, with reset/3, shift/1 and tables */
  Tabling: { solve(program: string, query: string, opts?: { answers?: number; limit?: number }): { answers: string[]; end: 'finished' | 'more' | 'error' | 'stopped'; error?: string } };
  L: { hasCycle(t: Term): boolean; deref(t: Term): Term; showClause(c: object): string };
};

/** answers as text, with unbound variables numbered in the order in which they appear */
export function text(terms: Term[]): string {
  const seen = new Map<unknown, string>();
  const name = (v: Var) => {
    const key = v.name.startsWith('_G') ? v.name : v;                    // a variable read back from memory has only its address
    if (!seen.has(key)) seen.set(key, '_' + seen.size);
    return seen.get(key)!;
  };
  return terms.map(t => Prolog.canonical(t, { name })).join(', ');
}
export const hasCycle = (t: Term): boolean => L.hasCycle(t);
export const load = (program: string, query: string, opts: object = { limit: 1e8 }) => Index.load(program, query, opts);
export const show = (clauses: Clause[]) => clauses.map(c => L.showClause(c)).join('\n');

/** the first answers of the book's machine, or null if it gives up: too many steps, or a term that contains itself */
export function reference(clauses: Clause[], goals: Term[], vars: Var[], most: number): string[] | null {
  const found: string[] = [], numbered = clauses.map((c, i) => ({ ...c, n: i + 1, text: '' }));
  try {
    const machine = new Index.Machine(numbered, goals, { heap: 60000, stack: 20000, limit: 100000 });
    while (found.length < most && machine.next()) {
      const values = machine.values(vars);
      if (values.some(v => L.hasCycle(v))) return null;
      found.push(text(values));
    }
  } catch { return null; }
  return found;
}
