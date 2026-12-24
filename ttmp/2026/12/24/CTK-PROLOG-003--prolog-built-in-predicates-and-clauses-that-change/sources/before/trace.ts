// What a run did: the functions that it entered, with the machine's registers. The first tool for a wrong answer.
import type { Compiled } from './compile.ts';
import type { Engine } from './engines.ts';
import { NOTE } from './machine.ts';

/** One function that a run entered: a predicate `p/n`, a continuation `p/n 1.2` behind the second call of the first clause, or a retry `p/n or 2,3` with the clauses that are left. */
export interface Call {
  name: string;
  /** the continuation that CP holds */
  cp: string;
  /** E, B, TR and H, in words from the start of their areas */
  e: number;
  b: number;
  tr: number;
  h: number;
}
/** The first calls of the newest run of a program that was compiled with the option `trace`. */
export function trace({ at, names }: Compiled, engine: Engine): Call[] {
  if (at.log === at.sides) throw Error('there are no notes: compile the program with the option trace');
  const dv = engine.memory(), word = (a: number) => dv.getInt32(a, true), calls: Call[] = [];
  for (let a = at.log; a < word(at.noted); a += NOTE)
    calls.push({ name: names.functions[word(a)], cp: names.slots[word(a + 8)], e: (word(a + 4) - at.env) / 4, b: (word(a + 12) - at.choice) / 4, tr: (word(a + 16) - at.trail) / 4, h: (word(a + 20) - at.heap) / 4 });
  return calls;
}
