// The host's side of a run: start, look at the answer in memory, go back for the next one.
import type { Con, Term } from './cells.ts';
import type { Compiled } from './compile.ts';
import type { Engine } from './engines.ts';
import { Uncaught } from './errors.ts';

/** Gets what a program writes: the name of the predicate, `write`, `writeq` or `write_canonical`, and the term. The run goes on when it returns, and ends there if it returns false. */
export type Tell = (how: string, term: Term) => boolean | void;

/** The answers one after the other, each as the values of the query's variables. The next one is searched when it is asked for. */
export function* solutions(c: Compiled, e: Engine, tell?: Tell): Generator<Term[], void, void> {
  for (let more = e.start(); more; more = more === 3 ? e.resume!() : e.redo()) {
    const dv = e.memory(), read = (at: number) => c.symbols.read(dv, dv.getInt32(at, true));
    if (more === 2) throw new Uncaught(read(c.at.error));
    if (more === 1) yield c.query.map((_, i) => c.symbols.read(dv, c.at.heap + 4 * i));
    else if (tell) { if (tell((read(c.at.args) as Con).value as string, read(c.at.args + 4)) === false) return; }
    else throw Error('the program writes, and nobody listens: solutions needs `tell`');
  }
}

/** Up to `limit` answers. Nothing is searched behind the last of them. */
export function answers(c: Compiled, e: Engine, limit = 1000, tell?: Tell): Term[][] {
  const out: Term[][] = [];
  if (limit <= 0) return out;
  try { for (const values of solutions(c, e, tell)) if (out.push(values) === limit) break; }
  catch (x) { if (x instanceof Uncaught) x.found.push(...out); throw x; }
  return out;
}
