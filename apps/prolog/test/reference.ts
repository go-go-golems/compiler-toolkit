// The textbook's engines: its reader, and its compiled machine as the reference for answers.
import { createRequire } from 'node:module';
import type { Clause, Term, Var } from '../src/index.ts';

createRequire(import.meta.url)('@go-go-golems/ctk-logic-textbook/engines')(9);
interface Machine { next(): boolean; values(vars: Var[]): Term[] }
interface Loaded { clauses: Clause[]; goals: Term[]; vars: Var[]; machine: Machine }
const { Index, Prolog, L } = globalThis as unknown as {
  Index: { load(program: string, query: string, opts?: object): Loaded; Machine: new (clauses: object[], goals: Term[], opts: object) => Machine };
  Prolog: { canonical(t: Term, opts: { name(v: Var): string }): string };
  L: { hasCycle(t: Term): boolean; showClause(c: object): string };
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
export const load = (program: string, query: string) => Index.load(program, query, { limit: 1e8 });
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
