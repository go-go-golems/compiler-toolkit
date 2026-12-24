// Goals that are terms: the functions of the compiled program that check them, find their predicates, add arguments and
// compute expressions, and the symbol table that they read. The walk through control constructs is library.ts.
import type { AnyValue as V } from '@go-go-golems/compiler-toolkit';
import type { Label, ProgramBuilder } from '@go-go-golems/ctk-mid';
import { FUNCTIONS } from './arithmetic.ts';
import { FUN, INT, LIS, REF, STR } from './cells.ts';
import type { Symbols } from './cells.ts';
import { split } from './link.ts';
import { arityOf, G, isNoName, library, MARGIN } from './machine.ts';
import type { areas, Emit, Runtime } from './machine.ts';
import { SYM } from './names.ts';
import { apart } from './walk.ts';

export interface Goals {
  /** (term, dest) -> 1 and the goal, ready for `$goal`, in the cell at dest; or 0 if a constant that is no name stands in the place of a goal; or 2 if the heap has no room */
  body: number;
  /** (goal) -> the address of its row. The goal is an atom or a structure */
  row: number;
  /** (goal, k, h) -> the functor of the goal with k more arguments, written with the old arguments at h; or 0 if it has no row */
  extend: number;
  /** (goal, k, h) -> the term Name / (number of arguments + k), written at h */
  indicator: number;
  /** (term) -> the value of an expression. If it has none of 32 bits, the error is thrown, and the word at.error says so. New cells come from G.h */
  eval: number;
  /** () -> 0: throw the error for a result that is too large */
  overflow: number;
}

/** `all`: can an expression have a function that is not in the program? */
export function goals(p: ProgramBuilder, rt: Runtime, at: ReturnType<typeof areas>, symbols: Symbols, side: { readonly error: number; readonly full: number }, all: boolean): Goals {
  const { f, define } = library<Goals>(p, rt, { body: ['$body', 2], row: ['$row', 1], extend: ['$extend', 3], indicator: ['$indicator', 3], eval: ['$eval', 1], overflow: ['$overflow', 0] });
  const isFunctor = (c: Emit, cell: V) => c.eq(c.b['i32.and'](cell, c.i(15)), FUN);

  // A control construct is copied, with call(X) for a variable X in the place of a goal. New cells come from G.h. The right side
  // of a construct waits on the work stack (walk.ts) with the place of its copy. That needs no test: a construct takes 12 bytes
  // of the heap, an entry has 8, and the trail has at most 4 for each cell that was in use. Together they fit in the trail's area.
  define('body', (c, x0, dest0) => {
    const { b } = c, loop = c.label('goal', ['i32', 'i32', 'i32'], true), full = c.cold(() => c.label('full')), next = c.label('next'), bottom = c.i(at.end);
    const variable = c.label('variable'), str = c.label('structure'), control = c.label('control'), other = c.label('other'), no = c.label('no'), done = c.label('done');
    const take = (words: number) => { const h = c.get(G.h); c.branchOut(b['i32.gt_u'](h, c.i(at.env - MARGIN)), full); c.set(G.h, c.add(h, 4 * words)); return h; };
    c.goto(loop, x0, dest0, bottom);
    const [x1, dest, sp] = c.bind(loop), x = c.deref(x1);
    c.branchOut(c.eq(c.tag(x), REF), variable);
    c.branchOut(isNoName(c, x), no);
    c.branch(c.eq(c.tag(x), STR), str, other);
    c.bind(str);
    const functor = c.load(x, -STR);
    for (const name of [',', ';', '->']) c.branchOut(c.eq(functor, symbols.functor(name, 2)), control);
    c.goto(other);
    c.bind(control);
    const pair = take(3), top = c.add(sp, -8);
    c.store(pair, functor);
    c.store(dest, c.add(pair, STR));
    c.store(top, c.load(x, 8 - STR)); c.store(top, c.add(pair, 8), 4);
    c.goto(loop, c.load(x, 4 - STR), c.add(pair, 4), top);
    c.bind(variable);
    const call = take(2);
    c.store(call, c.i(symbols.functor('call', 1)));
    c.store(call, x, 4);
    c.store(dest, c.add(call, STR));
    c.goto(next);
    c.bind(other);
    c.store(dest, x);
    c.goto(next);
    c.bind(next);
    c.branchOut(c.eq(sp, bottom), done);
    c.goto(loop, c.load(sp), c.load(sp, 4), c.add(sp, 8));
    c.seal(loop);
    c.bind(done); c.ret(c.i(1));
    c.bind(no); c.ret(c.i(0));
    c.bind(full); c.ret(c.i(2));
  });

  define('row', (c, x) => {
    const { b } = c, list = c.label('list'), str = c.label('structure'), atom = c.label('atom');
    c.branchOut(c.eq(c.tag(x), LIS), list);
    c.branch(c.eq(c.tag(x), STR), str, atom);
    c.bind(list); c.ret(c.i(at.symbols + SYM.size * symbols.intern('.', 2)));
    c.bind(str); c.ret(c.add(b['i32.shl'](b['i32.shr_u'](c.load(x, -STR), c.i(12)), c.i(4)), at.symbols));
    c.bind(atom); c.ret(c.add(b['i32.and'](x, c.i(-16)), at.symbols));
  });

  define('extend', (c, x, k, h) => {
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

  define('indicator', (c, x, k, h) => {
    const { b } = c, row = c.call(f.row, x), own = c.load(row, SYM.cell), n = c.add(k, b.select(arityOf(c, own), c.i(0), isFunctor(c, own)));
    c.store(h, c.i(symbols.functor('/', 2)));
    c.store(h, c.load(row, SYM.name), 4);
    c.store(h, b['i32.or'](b['i32.shl'](n, c.i(4)), c.i(INT)), 8);
    c.ret(c.add(h, STR));
  });

  // The arguments from left to right, and the first error counts. An expression waits on the work stack (walk.ts) for its operands:
  // first its address, and with the bit LEFT and the value of the left operand, when it needs the right one.
  const LEFT = 2;
  define('eval', (c, x0) => {
    const { b } = c, term = c.label('term', ['i32', 'i32'], true), value = c.label('value', ['i32', 'i32'], true), bottom = c.i(at.end);
    let zero: Label | undefined;
    const [full, overflow] = ['full', 'overflow'].map(n => c.cold(() => c.label(n))), [free, int, other, str] = ['instantiation', 'integer', 'other', 'structure'].map(n => c.label(n));
    const unknown = c.cold(() => c.label('no_function', ['i32']));
    /** a power that is no integer, with its base. Only a program with powers has the label */
    let fraction: Label | undefined;
    const functions = Object.keys(FUNCTIONS).map(split).filter(({ name, arity }) => all || symbols.has(name, arity));
    const is = (f: V, { name, arity }: { name: string; arity: number }) => c.eq(f, symbols.functor(name, arity)), any = (xs: V[]) => xs.length ? xs.reduce((x, y) => b['i32.or'](x, y)) : c.i(0);
    c.goto(term, x0, bottom);
    const [t, sp] = c.bind(term), x = c.deref(t);
    c.branchOut(c.eq(b['i32.and'](x, c.i(15)), INT), int);
    c.branchOut(c.eq(c.tag(x), REF), free);
    c.branch(c.eq(c.tag(x), STR), str, other);
    c.bind(other); c.goto(unknown, x);
    c.bind(int); c.goto(value, b['i32.shr_s'](x, c.i(4)), sp);
    c.bind(str);
    const known = c.label('function'), top = c.add(sp, -8), f0 = c.load(x, -STR);
    c.branch(any(functions.map(f => is(f0, f))), known, other);
    c.bind(known);
    apart(c, top, full);
    c.store(top, x);
    c.goto(term, c.load(x, 4 - STR), top);

    const [v, sp1] = c.bind(value), done = c.label('done'), [first, second, unary, binary] = ['first', 'second', 'unary', 'binary'].map(n => c.label(n));
    c.branchOut(c.eq(sp1, bottom), done);
    const entry = c.load(sp1), up = c.add(sp1, 8);
    c.branch(b['i32.and'](entry, c.i(LEFT)), second, first);
    c.bind(first);
    const f1 = c.load(entry, -STR);
    c.branch(c.eq(arityOf(c, f1), 1), unary, binary);
    c.bind(binary);
    c.store(sp1, c.add(entry, LEFT)); c.store(sp1, v, 4);
    c.goto(term, c.load(entry, 8 - STR), sp1);
    c.seal(term);
    /** the functions with so many arguments, one test after the other. The last one needs none */
    const choose = (n: number, f: V, x: V, y: V, term: () => V) => {
      const mine = functions.filter(({ arity }) => arity === n);
      mine.forEach((g, i) => {
        const no = i < mine.length - 1 ? c.label('no') : undefined;
        if (no) { const yes = c.label('is'); c.branch(is(f, g), yes, no); c.bind(yes); }
        let out: Label | undefined;
        const exact = (op: 'add' | 'sub' | 'mul', x: V, y: V) => { c.branchOut(b[`i32.${op}_overflow`](x, y), overflow); return b[`i32.${op}`](x, y); };
        c.goto(value, FUNCTIONS[`${g.name}/${n}`].code(c, { exact, least: true, overflow, get zero() { zero ??= c.cold(() => c.label('zero')); return zero; }, get fraction() { return out ??= c.cold(() => c.label('no_integer')); } }, x, y), up);
        if (out) { c.bind(out); c.goto(fraction ??= c.cold(() => c.label('fraction', ['i32'])), x); }
        if (no) c.bind(no);
      });
      if (!mine.length) { c.goto(unknown, term()); }
    };
    c.bind(unary); choose(1, f1, v, v, () => entry);
    c.bind(second);
    const whole = c.add(entry, -LEFT);
    choose(2, c.load(whole, -STR), c.load(sp1, 4), v, () => whole);
    c.seal(value);
    c.bind(done); c.ret(v);

    // the error's first argument, built at the top of the heap
    const raise = (formal: (h: V) => [V, number]) => { const h = c.get(G.h), [cell, words] = formal(h); c.set(G.h, c.add(h, 4 * words)); c.ret(c.call(side.error, cell)); };
    c.bind(free); raise(() => [c.i(symbols.constant('instantiation_error')), 0]);
    const [culprit] = c.bind(unknown); raise(h => {
      c.store(h, c.i(symbols.functor('type_error', 2)));
      c.store(h, c.i(symbols.constant('evaluable')), 4);
      c.store(h, c.call(f.indicator, culprit, c.i(0), c.add(h, 12)), 8);
      return [c.add(h, STR), 6];
    });
    if (fraction) {
      const [base] = c.bind(fraction), large = c.label('large'), small = c.label('small'), up = b['i32.shl'](base, c.i(4));      // 2 ^ -1 is no integer
      c.branch(c.eq(b['i32.shr_s'](up, c.i(4)), base), small, large);
      c.bind(large); c.goto(overflow);
      c.bind(small); raise(h => {
        c.store(h, c.i(symbols.functor('type_error', 2)));
        c.store(h, c.i(symbols.constant('float')), 4);
        c.store(h, b['i32.or'](up, c.i(INT)), 8);
        return [c.add(h, STR), 3];
      });
    }
    c.bind(overflow); c.ret(c.call(f.overflow));
    if (zero) c.bind(zero), raise(h => { c.store(h, c.i(symbols.functor('evaluation_error', 1))); c.store(h, c.i(symbols.constant('zero_divisor')), 4); return [c.add(h, STR), 2]; });
    c.bind(full); c.ret(c.call(side.full));
  });
  define('overflow', c => {
    const h = c.get(G.h);
    c.store(h, c.i(symbols.functor('evaluation_error', 1)));
    c.store(h, c.i(symbols.constant('int_overflow')), 4);
    c.set(G.h, c.add(h, 8));
    c.ret(c.call(side.error, c.add(h, STR)));
  });
  return f;
}
