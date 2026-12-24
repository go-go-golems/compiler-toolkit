// Goals that are terms: the functions of the compiled program that check them, find their predicates, add arguments and
// compute expressions, and the symbol table that they read. The walk through control constructs is library.ts.
import type { AnyValue as V } from '@go-go-golems/compiler-toolkit';
import type { ProgramBuilder } from '@go-go-golems/ctk-mid';
import { FUN, INT, LIS, REF, STR } from './cells.ts';
import type { Symbols } from './cells.ts';
import { split } from './link.ts';
import { areas, Emit, G, MARGIN, modulo } from './machine.ts';
import type { Runtime } from './machine.ts';

/**
 * A row of the symbol table. Row n belongs to symbol n: the table slot of the function that runs a goal with this name and
 * number of arguments, the cell of the name, the row with the same name and another number of arguments above zero, and
 * the symbol's own cell. The chain of a name begins in the row of the plain name.
 */
export const SYM = { slot: 0, name: 4, next: 8, cell: 12, size: 16 };

export interface Goals {
  /** (term, dest) -> 1 and the goal, ready for `$goal`, in the cell at dest; or 0 if a number stands in the place of a goal; or 2 if the heap has no room */
  body: number;
  /** (goal) -> the address of its row. The goal is an atom or a structure */
  row: number;
  /** (goal, k, h) -> the functor of the goal with k more arguments, written with the old arguments at h; or 0 if it has no row */
  extend: number;
  /** (goal, k, h) -> the term Name / (number of arguments + k), written at h */
  indicator: number;
  /** (term) -> the value of an expression. What has none of 32 bits stops the run */
  eval: number;
}
export const arityOf = (c: Emit, functor: V): V => c.b['i32.and'](c.b['i32.shr_u'](functor, c.i(4)), c.i(255));

export function goals(p: ProgramBuilder, rt: Runtime, at: ReturnType<typeof areas>, symbols: Symbols): Goals {
  const declare = (name: string, params: number) => p.declare(name, Array(params).fill('i32'), ['i32']);
  const f: Goals = { body: declare('$body', 2), row: declare('$row', 1), extend: declare('$extend', 3), indicator: declare('$indicator', 3), eval: declare('$eval', 1) };
  const define = (func: number, body: (c: Emit, ...xs: V[]) => void) => p.define(func, (b, ...xs) => body(new Emit(b, rt), ...xs));
  const isFunctor = (c: Emit, cell: V) => c.eq(c.b['i32.and'](cell, c.i(15)), FUN);

  // A control construct is copied, with call(X) for a variable X in the place of a goal. New cells come from G.h.
  define(f.body, (c, x0, dest0) => {
    const { b } = c, loop = c.label('goal', ['i32', 'i32'], true), full = c.cold(() => c.label('full'));
    const variable = c.label('variable'), str = c.label('structure'), control = c.label('control'), other = c.label('other'), no = c.label('no');
    const take = (words: number) => { const h = c.get(G.h); c.branchOut(b['i32.gt_u'](h, c.i(at.env - MARGIN)), full); c.set(G.h, c.add(h, 4 * words)); return h; };
    c.goto(loop, x0, dest0);
    const [x1, dest] = c.bind(loop), x = c.deref(x1);
    c.branchOut(c.eq(c.tag(x), REF), variable);
    c.branchOut(c.eq(b['i32.and'](x, c.i(15)), INT), no);
    c.branch(c.eq(c.tag(x), STR), str, other);
    c.bind(str);
    const functor = c.load(x, -STR);
    for (const name of [',', ';', '->']) c.branchOut(c.eq(functor, symbols.functor(name, 2)), control);
    c.goto(other);
    c.bind(other);
    c.store(dest, x);
    c.ret(c.i(1));
    c.bind(control);                                      // the second argument is the long side of (a, b, c): no call for it
    const pair = take(3);
    c.store(pair, functor);
    c.store(dest, c.add(pair, STR));
    const left = c.call(f.body, c.load(x, 4 - STR), c.add(pair, 4)), stop = c.label('stop');
    c.branchOut(b['i32.ne'](left, c.i(1)), stop);
    c.goto(loop, c.load(x, 8 - STR), c.add(pair, 8));
    c.seal(loop);
    c.bind(variable);
    const call = take(2);
    c.store(call, c.i(symbols.functor('call', 1)));
    c.store(call, x, 4);
    c.store(dest, c.add(call, STR));
    c.ret(c.i(1));
    c.bind(stop); c.ret(left);
    c.bind(no); c.ret(c.i(0));
    c.bind(full); c.ret(c.i(2));
  });

  define(f.row, (c, x) => {
    const { b } = c, list = c.label('list'), str = c.label('structure'), atom = c.label('atom');
    c.branchOut(c.eq(c.tag(x), LIS), list);
    c.branch(c.eq(c.tag(x), STR), str, atom);
    c.bind(list); c.ret(c.i(at.symbols + SYM.size * symbols.intern('.', 2)));
    c.bind(str); c.ret(c.add(b['i32.shl'](b['i32.shr_u'](c.load(x, -STR), c.i(12)), c.i(4)), at.symbols));
    c.bind(atom); c.ret(c.add(b['i32.and'](x, c.i(-16)), at.symbols));
  });

  define(f.extend, (c, x, k, h) => {
    const { b } = c, row = c.call(f.row, x), own = c.load(row, SYM.cell), have = b.select(arityOf(c, own), c.i(0), isFunctor(c, own)), n = c.add(k, have);
    const rows = c.label('rows', ['i32'], true), none = c.label('none'), found = c.label('found');
    c.goto(rows, c.load(c.add(b['i32.and'](c.load(row, SYM.name), c.i(-16)), at.symbols), SYM.next));
    const [r] = c.bind(rows);
    c.need(r, none);
    const cell = c.load(r, SYM.cell);
    c.branchOut(c.eq(arityOf(c, cell), n), found);
    c.goto(rows, c.load(r, SYM.next));
    c.seal(rows);
    c.bind(none); c.ret(c.i(0));
    c.bind(found);
    const from = b.select(c.add(x, -LIS), c.add(x, 4 - STR), c.eq(c.tag(x), LIS)), copy = c.label('copy', ['i32'], true), out = c.label('copied');
    c.goto(copy, c.i(0));
    const [i] = c.bind(copy), o = b['i32.shl'](i, c.i(2));
    c.branchOut(b['i32.ge_u'](i, have), out);
    c.store(c.add(h, o), c.load(c.add(from, o)), 4);
    c.goto(copy, c.add(i, 1));
    c.seal(copy);
    c.bind(out);
    c.store(h, cell);
    c.ret(cell);
  });

  define(f.indicator, (c, x, k, h) => {
    const { b } = c, row = c.call(f.row, x), own = c.load(row, SYM.cell), n = c.add(k, b.select(arityOf(c, own), c.i(0), isFunctor(c, own)));
    c.store(h, c.i(symbols.functor('/', 2)));
    c.store(h, c.load(row, SYM.name), 4);
    c.store(h, b['i32.or'](b['i32.shl'](n, c.i(4)), c.i(INT)), 8);
    c.ret(c.add(h, STR));
  });

  define(f.eval, (c, x0) => {
    const { b } = c, x = c.deref(x0), int = c.label('integer'), wrong = c.cold(() => c.label('error'));
    c.branchOut(c.eq(b['i32.and'](x, c.i(15)), INT), int);
    c.need(c.eq(c.tag(x), STR), wrong);
    const functor = c.load(x, -STR), l = c.call(f.eval, c.load(x, 4 - STR));
    const exact = (op: 'add' | 'sub' | 'mul', x: V, y: V) => { c.branchOut(b[`i32.${op}_overflow`](x, y), wrong); return b[`i32.${op}`](x, y); };
    const when = (name: string, n: number, value: () => V) => {
      const yes = c.label('is'), no = c.label('not');
      c.branch(c.eq(functor, symbols.functor(name, n)), yes, no);
      c.bind(yes); c.ret(value()); c.bind(no);
    };
    when('-', 1, () => exact('sub', c.i(0), l));
    c.need(c.eq(arityOf(c, functor), 2), wrong);
    const r = c.call(f.eval, c.load(x, 8 - STR));
    when('+', 2, () => exact('add', l, r));
    when('-', 2, () => exact('sub', l, r));
    when('*', 2, () => exact('mul', l, r));
    c.need(r, wrong);
    when('//', 2, () => b['i32.div_s'](l, r));
    when('mod', 2, () => modulo(c, l, r));
    c.goto(wrong);
    c.bind(wrong); b.unreachable();
    c.bind(int); c.ret(b['i32.shr_s'](x, c.i(4)));
  });
  return f;
}

/** The symbol table as it stands in memory when the run begins. `slots` has the predicates that a goal can reach, and `$none/1` for all others. */
export function table(symbols: Symbols, slots: ReadonlyMap<string, number>, at: ReturnType<typeof areas>): Uint8Array {
  const { names } = symbols, row = (n: number) => at.symbols + SYM.size * n;
  for (const key of slots.keys()) { const { name, arity } = split(key); symbols.intern(name, arity); }
  for (const { name } of names) symbols.intern(name);     // the list grows while it is read: a name without a row gets one
  if (row(names.length) > at.heap) throw Error(`the program has ${names.length} names: more than symbolBytes has room for`);
  const words = new Int32Array(names.length * SYM.size / 4), last = new Map<string, number>(), none = slots.get('$none/1')!;
  names.forEach(({ name, arity }, n) => words.set([slots.get(`${name}/${arity}`) ?? none, symbols.atom(name), 0, arity ? symbols.functor(name, arity) : symbols.atom(name)], 4 * n));
  names.forEach(({ name, arity }, n) => {
    if (!arity) return;
    words[4 * (last.get(name) ?? symbols.intern(name)) + SYM.next / 4] = row(n);
    last.set(name, n);
  });
  return new Uint8Array(words.buffer);
}
