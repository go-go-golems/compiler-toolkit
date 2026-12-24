// Goals in line that are a call of one function of the machine. The library uses those whose names begin with $, and
// programs the comparisons. The functions are in terms.ts, walk.ts, names.ts and goals.ts.
import type { AnyValue as V } from '@go-go-golems/compiler-toolkit';
import type { Emit } from './machine.ts';
import type { Names } from './names.ts';
import type { Terms } from './terms.ts';
import type { Wait } from './wait.ts';
import type { Walks } from './walk.ts';

export type Func = keyof Names | keyof Terms | keyof Walks | Exclude<keyof Wait, 'woken'>;
export interface Direct {
  /**
   * test: the goal only looks, and the function says 1 if it holds, 0 if not, and 2 after an error.
   * act: the same results, but the goal gives values to variables.
   * value: the function has one argument less than the goal, and its result is the cell that the first argument is made equal to. 0: there is none, or an error
   */
  readonly kind: 'test' | 'act' | 'value';
  readonly func: Func;
  /** Does the function take cells from the heap? */
  readonly writes?: true;
  /** what it reads: the rows of the symbol table, or the characters of the names, too */
  readonly needs?: 'rows' | 'texts';
  /** the results for which a test holds. Default: 1. An error never does */
  readonly holds?: (c: Emit, n: V) => V;
}
const compare = (holds: Direct['holds']): Direct => ({ kind: 'test', func: 'compare', needs: 'texts', holds });

export const DIRECT: Readonly<Record<string, Direct>> = {
  '==/2': { kind: 'test', func: 'same' },
  '\\==/2': { kind: 'test', func: 'same', holds: (c, n) => c.b['i32.eqz'](n) },
  '@</2': compare((c, n) => c.eq(n, -1)),
  '@>/2': compare((c, n) => c.eq(n, 1)),
  '@=</2': compare((c, n) => c.b['i32.le_s'](n, c.i(0))),
  '@>=/2': compare((c, n) => c.b['i32.lt_u'](n, c.i(2))),
  '$order/3': { kind: 'value', func: 'order', needs: 'texts' },
  '$ground/1': { kind: 'test', func: 'ground' },
  '$unify_checked/2': { kind: 'act', func: 'unify_checked' },
  '$free/2': { kind: 'value', func: 'free' },
  '$variables/2': { kind: 'value', func: 'variables', writes: true },
  '$wait/2': { kind: 'test', func: 'wait', writes: true },
  '$waiting/2': { kind: 'value', func: 'waiting' },
  '$unifier/3': { kind: 'value', func: 'unifier', writes: true },

  '$no_list/1': { kind: 'test', func: 'no_list' },
  '$count/2': { kind: 'value', func: 'count' },
  '$name/2': { kind: 'value', func: 'name', needs: 'rows' },
  '$arity/2': { kind: 'value', func: 'arity' },
  '$arg/3': { kind: 'value', func: 'arg' },
  '$functor/3': { kind: 'value', func: 'functor', writes: true, needs: 'rows' },

  '$length/2': { kind: 'value', func: 'length', needs: 'texts' },
  '$char/3': { kind: 'value', func: 'char', needs: 'texts' },
  '$code/3': { kind: 'value', func: 'code', needs: 'texts' },
  '$text/0': { kind: 'test', func: 'begin', needs: 'texts' },
  '$put/1': { kind: 'test', func: 'put', needs: 'texts' },
  '$put_code/1': { kind: 'test', func: 'put_code', needs: 'texts' },
  '$put_atom/3': { kind: 'test', func: 'put_atom', needs: 'texts' },
  '$found/3': { kind: 'test', func: 'found', needs: 'texts' },
  '$atom/1': { kind: 'value', func: 'atom', needs: 'texts' },
};
/** goals that make a name that may be missing in the program */
export const NAMING: ReadonlySet<string> = new Set(['$atom/1', '$char/3']);
