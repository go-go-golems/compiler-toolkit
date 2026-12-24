// Small functions that look into a term or make one, for the clauses of the library.
import type { ProgramBuilder } from '@go-go-golems/ctk-mid';
import { IMM, INT, LIS, STR } from './cells.ts';
import type { Symbols } from './cells.ts';
import { arityOf, G, library } from './machine.ts';
import type { areas, Runtime } from './machine.ts';
import { SYM } from './names.ts';

export interface Terms {
  /** (term) -> the number of its elements if it is a list, -1 if it could become one, or else -2: an integer of the program */
  count: number;
  /** (term) -> 1 if it is no list and cannot become one, or else 0 */
  no_list: number;
  /** (term) -> its name: of a constant the constant itself. The term has a value */
  name: number;
  /** (term) -> the number of its arguments */
  arity: number;
  /** (I, term) -> its argument number I, or 0 if there is none */
  arg: number;
  /** (atom, N) -> a new structure at G.h with N different variables, 0 < N < 256; or 0 after an error */
  functor: number;
}
export function terms(p: ProgramBuilder, rt: Runtime, at: ReturnType<typeof areas>, symbols: Symbols, names: { readonly symbol: number }): Terms {
  const { f, define } = library<Terms>(p, rt, { count: ['$count', 1], no_list: ['$no_list', 1], name: ['$name', 1], arity: ['$arity', 1], arg: ['$arg', 2], functor: ['$functor', 2] });
  const DOT = () => symbols.functor('.', 2);

  // A list in the heap has no more elements than the heap has pairs of cells: one that seems to have more contains itself.
  define('count', (c, x0) => {
    const { b } = c, no = c.label('no'), [last, n] = c.loop('list', [c.deref(x0), c.i(INT)], ([x, n], out) => {
      c.need(c.eq(c.tag(x), LIS), out);
      c.branchOut(b['i32.gt_u'](n, c.i((at.env - at.heap >>> 3) * 16 + INT)), no);
      return [c.deref(c.load(x, 4 - LIS)), c.add(n, 16)];
    });
    c.ret(b.select(b.select(n, c.i(-2 * 16 + INT), c.eq(last, symbols.constant('[]'))), c.i(-16 + INT), c.tag(last)));
    c.bind(no);
    c.ret(c.i(-2 * 16 + INT));
  });
  define('no_list', (c, x) => c.ret(c.eq(c.call(f.count, x), -2 * 16 + INT)));

  define('name', (c, x0) => {
    const x = c.deref(x0), [constant, compound, list, str] = ['constant', 'compound', 'list', 'structure'].map(n => c.label(n));
    c.branch(c.eq(c.tag(x), IMM), constant, compound);
    c.bind(constant); c.ret(x);
    c.bind(compound);
    c.branch(c.eq(c.tag(x), LIS), list, str);
    c.bind(list); c.ret(c.i(symbols.atom('.')));
    c.bind(str); c.ret(c.load(c.add(c.b['i32.shl'](c.b['i32.shr_u'](c.load(x, -STR), c.i(12)), c.i(4)), at.symbols), SYM.name));
  });
  define('arity', (c, x0) => {
    const x = c.deref(x0), [other, str] = ['other', 'structure'].map(n => c.label(n));
    c.branch(c.eq(c.tag(x), STR), str, other);
    c.bind(str); c.ret(c.add(c.b['i32.shl'](arityOf(c, c.load(x, -STR)), c.i(4)), INT));
    c.bind(other); c.ret(c.b.select(c.i(2 * 16 + INT), c.i(INT), c.eq(c.tag(x), LIS)));
  });
  define('arg', (c, i0, x0) => {
    const { b } = c, x = c.deref(x0), i = c.deref(i0), no = c.label('no'), list = c.eq(c.tag(x), LIS);
    c.branchOut(b['i32.lt_s'](i, c.i(16)), no);
    c.branchOut(b['i32.gt_s'](i, c.call(f.arity, x)), no);
    const offset = b['i32.shl'](b['i32.shr_u'](i, c.i(4)), c.i(2));
    c.ret(c.load(c.add(b['i32.and'](x, c.i(-4)), b['i32.sub'](offset, b['i32.shl'](list, c.i(2))))));
    c.bind(no); c.ret(c.i(0));
  });
  define('functor', (c, name, n0) => {
    const { b } = c, n = b['i32.shr_u'](c.deref(n0), c.i(4)), cell = c.call(names.symbol, c.deref(name), n), h = c.get(G.h), none = c.label('thrown');
    c.need(cell, none);
    c.store(h, cell);
    const [i] = c.loop('variable', [c.i(1)], ([i], out) => {
      const a = c.add(h, b['i32.shl'](i, c.i(2)));
      c.branchOut(b['i32.gt_u'](i, n), out);
      c.store(a, a);
      return [c.add(i, 1)];
    });
    c.set(G.h, c.add(h, b['i32.shl'](i, c.i(2))));
    c.ret(b.select(c.add(h, 4 + LIS), c.add(h, STR), c.eq(cell, DOT())));
    c.bind(none); c.ret(c.i(0));
  });
  return f;
}
