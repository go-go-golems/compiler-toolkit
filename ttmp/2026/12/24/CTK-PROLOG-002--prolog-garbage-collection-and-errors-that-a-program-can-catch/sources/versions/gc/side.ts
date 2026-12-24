// Terms outside of the heap: they stay when the program goes back. The error for full memory is written here, because the heap
// may have no room for it.
import type { AnyValue as V } from '@go-go-golems/compiler-toolkit';
import type { ProgramBuilder } from '@go-go-golems/ctk-mid';
import { STR } from './cells.ts';
import type { Symbols } from './cells.ts';
import { CHOICE, G, library } from './machine.ts';
import type { areas, Emit, Runtime } from './machine.ts';

export interface Side {
  /** (term) -> 0. The run goes on in the choice point that is the newest one then */
  throw: number;
  /** () -> 0: throw the error for full memory */
  full: number;
}

export function side(p: ProgramBuilder, rt: Runtime, at: ReturnType<typeof areas>, symbols: Symbols): Side {
  const { f, define } = library<Side>(p, rt, { throw: ['$throw', 1], full: ['$full', 0] });

  /** Go back to the first choice point, which ends the run. */
  const unwind = (c: Emit, ball: V) => {
    const oldest = c.i(at.choice);
    c.setWord(at.error, ball);
    c.set(G.b, oldest);
    c.set(G.hb, c.load(oldest, CHOICE.h));
    c.ret(c.i(0));
  };
  define('throw', unwind);
  define('full', c => {                                   // error(resource_error(memory), _), behind what is there
    const s = c.word(at.side), words = [c.add(s, 4 + STR), c.i(symbols.functor('error', 2)), c.add(s, 16 + STR), c.add(s, 12), c.i(symbols.functor('resource_error', 1)), c.i(symbols.constant('memory'))];
    words.forEach((x, i) => c.store(s, x, 4 * i));
    c.setWord(at.side, c.add(s, 4 * words.length));
    unwind(c, s);
  });
  return f;
}
