// The host's side of a run: start, look at the answer in memory, go back for the next one.
import type { Term } from './cells.ts';
import type { Compiled } from './compile.ts';
import type { Engine } from './engines.ts';
import { Uncaught } from './errors.ts';

/** The answers one after the other, each as the values of the query's variables. The next one is searched when it is asked for. */
export function* solutions(c: Compiled, e: Engine): Generator<Term[], void, void> {
  for (let more = e.start(); more; more = e.redo()) {
    const dv = e.memory();
    if (more === 2) throw new Uncaught(c.symbols.read(dv, dv.getInt32(c.at.error, true)));
    yield c.query.map((_, i) => c.symbols.read(dv, c.at.heap + 4 * i));
  }
}

/** Up to `limit` answers. Nothing is searched behind the last of them. */
export function answers(c: Compiled, e: Engine, limit = 1000): Term[][] {
  const out: Term[][] = [];
  if (limit <= 0) return out;
  try { for (const values of solutions(c, e)) if (out.push(values) === limit) break; }
  catch (x) { if (x instanceof Uncaught) x.found.push(...out); throw x; }
  return out;
}
