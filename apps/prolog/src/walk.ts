// Walks through terms: unification, equality, order, and the variables of a term. None of them calls itself for an argument:
// what is left to do stands on a work stack at the end of the trail's area, which grows down, towards the trail. So a term
// may be nested as deeply as the heap has room for it. A walk need not end if a term contains itself: when each turn leaves
// something on the work stack, the walk ends with an error for full memory, but the last argument leaves nothing there, and
// `X = f(X), Y = f(Y), X = Y` goes on for ever. The standard leaves such terms open; unify_with_occurs_check/2 makes none.
import type { AnyValue as V } from '@go-go-golems/compiler-toolkit';
import type { Label, ProgramBuilder } from '@go-go-golems/ctk-mid';
import { BAR, IMM, INT, LIS, REF, STR } from './cells.ts';
import type { Symbols } from './cells.ts';
import { SYM } from './names.ts';
import { Emit, G, library } from './machine.ts';
import type { areas, Runtime } from './machine.ts';

/** bytes that stay free between the trail and the work stack */
const GAP = 64;
/**
 * Go to `full` if the work stack may not reach down to sp. Each push does this first. An entry of the trail needs no test, although
 * $unify and $note write some during a walk: for each entry of 8 or 12 bytes that a walk takes from the work stack it writes at
 * most one of 4 bytes, and one more for the argument that it has in hand, and a push leaves 64 bytes free. With an empty work
 * stack the whole area belongs to the trail, and it is larger than the heap.
 */
export const apart = (c: Emit, sp: V, full: Label) => c.branchOut(c.b['i32.lt_u'](sp, c.add(c.get(G.tr), GAP)), full);
/** The variable number n of a term. For the ranges of this kind of cell see `isNumbered` in machine.ts. */
export const numbered = (c: Emit, n: V): V => c.b['i32.or'](c.b['i32.shl'](c.add(n, 1), c.i(4)), c.i(BAR));
/** one more word for a hash. The upper half of the result depends on all bits (Fibonacci hashing, Knuth volume 3, 6.4) */
export const mix = (c: Emit, h: V, x: V): V => c.b['i32.mul'](c.b['i32.xor'](c.b['i32.rotl'](h, c.i(5)), x), c.i(0x9E3779B1 | 0));

/** the arguments of a structure behind the first one */
const others = (c: Emit, functor: V) => c.add(c.b['i32.and'](c.b['i32.shr_u'](functor, c.i(4)), c.i(255)), -1);

export interface Walks {
  /** (term, term) -> 1 if they are the same term, 0 if not, 2 if the work stack is full and the error is thrown */
  same: number;
  /** (term, term) -> -1, 0 or 1: the standard order; or 2, as above */
  compare: number;
  /** (term, term) -> the atom <, = or >; or 0 after an error */
  order: number;
  /** (term) -> 1 if it has no variables, 0 if it has some; or 2 */
  ground: number;
  /** (variable, term, sp) -> 1 if the variable is in the term, 0 if not; or 2. The work stack is in use from sp on */
  occurs: number;
  /** (term, term) -> 1: like $unify, but a variable never gets a term as value that contains it; or 0 */
  unify_checked: number;
  /** (term) -> the length that the trail had. Behind it stand the variables of the term, in the order in which they appear, and each of them holds a constant for now; or 0 after an error */
  note: number;
  /** (term) -> how many variables it has, as an integer of the program; or 0 */
  free: number;
  /** (term) -> the list of its variables, at G.h; or 0 */
  variables: number;
  /** (term) -> the trail before every variable in it, from left to right, got one of the constants `numbered`; or 0 after an error. $undo makes them free again */
  number: number;
  /** (term, number) -> a number that is the same for the same term without variables, and depends on the second one; or 0 after an error, with `error` set */
  hash: number;
}

/** `text`: (atom, atom) -> -1, 0 or 1, by their characters */
export function walks(p: ProgramBuilder, rt: Runtime, at: ReturnType<typeof areas>, symbols: Symbols, out: { readonly full: number }, text: { readonly order: number }): Walks {
  const { f, define } = library<Walks>(p, rt, {
    same: ['$same', 2], compare: ['$compare', 2], order: ['$order', 2], ground: ['$ground', 1], occurs: ['$occurs', 3],
    unify_checked: ['$unify_checked', 2], note: ['$note', 1], free: ['$free', 1], variables: ['$variables', 1], number: ['$number', 1], hash: ['$hash_form', 2],
  });

  /**
   * Walk through two terms from left to right. `leaf` gets two different cells. It ends the walk, goes on at `next`, or comes back
   * for two lists or two structures. `functors` gets two functors that differ, and ends the walk. Behind the call, everything was equal.
   */
  function pairs(c: Emit, l0: V, r0: V, full: Label, leaf: (x: V, y: V, sp: V, next: () => void) => void, functors: (f: V, g: V) => void) {
    const { b } = c, i32 = (n: number) => Array(n).fill('i32'), end = c.i(at.end);
    const pair = c.label('pair', i32(3), true), args = c.label('arguments', i32(4), true), next = c.label('next', i32(1)), done = c.label('equal');
    c.goto(pair, l0, r0, end);
    const [l, r, sp] = c.bind(pair), x = c.deref(l), y = c.deref(r);
    c.branchOut(c.eq(x, y), next, sp);
    leaf(x, y, sp, () => c.goto(next, sp));
    const list = c.label('list'), str = c.label('structure'), differ = c.label('functors'), same = c.label('same_functor');
    c.branch(c.eq(c.tag(x), LIS), list, str);
    c.bind(list);
    c.goto(args, c.add(x, -LIS), c.add(y, -LIS), c.i(1), sp);
    c.bind(str);
    const f = c.load(x, -STR), g = c.load(y, -STR);
    c.branch(c.eq(f, g), same, differ);
    c.bind(differ);
    functors(f, g);
    c.bind(same);
    c.goto(args, c.add(x, 4 - STR), c.add(y, 4 - STR), others(c, f), sp);
    // One argument of each term, and k more behind it. The last one leaves nothing to do, so a long list needs one entry at a time.
    const [p1, q1, k, sp1] = c.bind(args), u = c.load(p1), v = c.load(q1), equal = c.label('same_cell'), other = c.label('other');
    c.branch(c.eq(u, v), equal, other);
    c.bind(equal);
    c.branchOut(b['i32.eqz'](k), next, sp1);
    c.goto(args, c.add(p1, 4), c.add(q1, 4), c.add(k, -1), sp1);
    c.bind(other);
    c.branchOut(b['i32.eqz'](k), pair, u, v, sp1);
    const top = c.add(sp1, -12);
    apart(c, top, full);
    c.store(top, c.add(p1, 4)); c.store(top, c.add(q1, 4), 4); c.store(top, c.add(k, -1), 8);
    c.goto(pair, u, v, top);
    c.seal(pair);
    const [sp2] = c.bind(next);
    c.branchOut(c.eq(sp2, end), done);
    c.goto(args, c.load(sp2), c.load(sp2, 4), c.load(sp2, 8), c.add(sp2, 12));
    c.seal(args);
    c.bind(done);
  }
  /** Walk through the variables of one term, also through those that are there twice. `leaf` comes back, or it ends the walk and says so with true. */
  function variables(c: Emit, x0: V, bottom: V, full: Label, leaf: (x: V, sp: V) => boolean | void) {
    const { b } = c, i32 = (n: number) => Array(n).fill('i32');
    const term = c.label('term', i32(2), true), args = c.label('arguments', i32(3), true), next = c.label('next', i32(1)), done = c.label('done');
    c.goto(term, x0, bottom);
    const [t, sp] = c.bind(term), x = c.deref(t), [ref, other, list, compound, str] = ['variable', 'other', 'list', 'compound', 'structure'].map(n => c.label(n));
    c.branch(c.tag(x), other, ref);
    c.bind(ref);
    if (!leaf(x, sp)) c.goto(next, sp);
    c.bind(other);
    c.branchOut(c.eq(c.tag(x), IMM), next, sp);
    c.goto(compound);
    c.bind(compound);
    c.branch(c.eq(c.tag(x), LIS), list, str);
    c.bind(list);
    c.goto(args, c.add(x, -LIS), c.i(1), sp);
    c.bind(str);
    c.goto(args, c.add(x, 4 - STR), others(c, c.load(x, -STR)), sp);
    const [a, k, sp1] = c.bind(args), u = c.load(a), constant = c.label('constant'), rest = c.label('rest');
    c.branch(c.eq(c.tag(u), IMM), constant, rest);
    c.bind(constant);
    c.branchOut(b['i32.eqz'](k), next, sp1);
    c.goto(args, c.add(a, 4), c.add(k, -1), sp1);
    c.bind(rest);
    c.branchOut(b['i32.eqz'](k), term, u, sp1);
    const top = c.add(sp1, -8);
    apart(c, top, full);
    c.store(top, c.add(a, 4)); c.store(top, c.add(k, -1), 4);
    c.goto(term, u, top);
    c.seal(term);
    const [sp2] = c.bind(next);
    c.branchOut(c.eq(sp2, bottom), done);
    c.goto(args, c.load(sp2), c.load(sp2, 4), c.add(sp2, 8));
    c.seal(args);
    c.bind(done);
  }
  /** a label for a full work stack: the error is thrown, and the function returns `result` */
  const overflow = (c: Emit) => c.cold(() => c.label('full')), close = (c: Emit, full: Label, result: number) => { c.bind(full); c.call(out.full); c.ret(c.i(result)); };

  const unify = (c: Emit, l: V, r: V, checked: boolean) => {
    const { b } = c, no = c.label('no'), full = overflow(c);
    pairs(c, l, r, full, (x, y, sp, next) => {
      const xv = c.label('left_variable'), yv = c.label('right_variable'), both = c.label('both'), one = c.label('one', ['i32', 'i32']), go = c.label('compound');
      c.branchOut(c.eq(c.tag(x), REF), xv);
      c.branchOut(c.eq(c.tag(y), REF), yv);
      c.need(c.eq(c.tag(x), c.tag(y)), no);
      c.branch(c.eq(c.tag(x), IMM), no, go);
      c.bind(xv);
      c.branchOut(c.eq(c.tag(y), REF), both);
      c.goto(one, x, y);
      c.bind(both);                                       // the younger variable refers to the older one, and a plain one to one with goals
      const younger = b['i32.gt_u'](x, y), plain = (v: V) => c.eq(c.load(v), v), left = rt.waits ? b.select(younger, plain(x), c.eq(plain(x), plain(y))) : younger;
      c.goto(one, b.select(x, y, left), b.select(y, x, left));
      c.bind(yv);
      c.goto(one, y, x);
      const [v, t] = c.bind(one);
      if (checked) c.branchOut(c.call(f.occurs, v, t, sp), no);
      c.assign(v, t);
      next();
      c.bind(go);
    }, () => c.goto(no));
    c.ret(c.i(1));
    c.bind(no); c.ret(c.i(0));
    close(c, full, 0);
  };
  p.define(rt.unify, (b, l, r) => unify(new Emit(b, rt), l, r, false));
  define('unify_checked', (c, l, r) => unify(c, l, r, true));

  define('same', (c, l, r) => {
    const no = c.label('no'), full = overflow(c);
    pairs(c, l, r, full, (x, y) => {
      c.need(c.eq(c.tag(x), c.tag(y)), no);
      c.need(c.tag(x), no);
      c.branchOut(c.eq(c.tag(x), IMM), no);
    }, () => c.goto(no));
    c.ret(c.i(1));
    c.bind(no); c.ret(c.i(0));
    close(c, full, 2);
  });

  // Variables, integers, atoms, structures. A variable is older the lower its address is, and a collection keeps that order.
  define('compare', (c, l, r) => {
    const { b } = c, full = overflow(c), sign = (less: V) => c.ret(b.select(c.i(-1), c.i(1), less)), DOT = symbols.functor('.', 2);
    const nameOf = (functor: V) => c.load(c.add(b['i32.shl'](b['i32.shr_u'](functor, c.i(12)), c.i(4)), at.symbols), SYM.name);
    const functors = c.label('functors', ['i32', 'i32']);
    pairs(c, l, r, full, (x, y) => {
      const rank = (x: V) => { const t = c.tag(x); return b.select(b.select(c.i(1), c.i(2), c.eq(b['i32.and'](x, c.i(15)), INT)), b.select(c.i(3), c.i(0), t), c.eq(t, IMM)); };
      const rx = rank(x), ry = rank(y), [same, other, compound, constant, integer, atom, mixed, left, right, go] = ['same_kind', 'other_kind', 'compound', 'constant', 'integer', 'atom', 'mixed', 'left_list', 'right_list', 'go'].map(n => c.label(n));
      c.branch(c.eq(rx, ry), same, other);
      c.bind(other); sign(b['i32.lt_u'](rx, ry));
      c.bind(same);
      c.branch(c.eq(rx, 3), compound, constant);
      c.bind(constant);
      c.branch(c.eq(rx, 2), atom, integer);
      c.bind(atom); c.ret(c.call(text.order, x, y));
      c.bind(integer); sign(b['i32.lt_s'](x, y));         // or two variables: their addresses are below 2 ** 30
      c.bind(compound);
      c.branch(c.eq(c.tag(x), c.tag(y)), go, mixed);
      c.bind(mixed);                                      // a list cell has no functor cell
      c.branch(c.eq(c.tag(x), LIS), left, right);
      c.bind(left); c.goto(functors, c.i(DOT), c.load(y, -STR));
      c.bind(right); c.goto(functors, c.load(x, -STR), c.i(DOT));
      c.bind(go);
    }, (f, g) => c.goto(functors, f, g));
    c.ret(c.i(0));
    const [x, y] = c.bind(functors), n = others(c, x), m = others(c, y), names = c.label('names'), arities = c.label('arities');
    c.branch(c.eq(n, m), names, arities);
    c.bind(arities); sign(b['i32.lt_s'](n, m));
    c.bind(names); c.ret(c.call(text.order, nameOf(x), nameOf(y)));
    close(c, full, 2);
  });
  define('order', (c, l, r) => {
    const { b } = c, n = c.call(f.compare, l, r), full = c.label('thrown'), atom = (s: string) => c.i(symbols.atom(s));
    c.branchOut(c.eq(n, 2), full);
    c.ret(b.select(b.select(atom('<'), atom('>'), b['i32.lt_s'](n, c.i(0))), atom('='), n));
    c.bind(full); c.ret(c.i(0));
  });

  define('ground', (c, x) => {
    const no = c.label('no'), full = overflow(c);
    variables(c, x, c.i(at.end), full, () => { c.goto(no); return true; });
    c.ret(c.i(1));
    c.bind(no); c.ret(c.i(0));
    close(c, full, 2);
  });
  define('occurs', (c, v, x, sp) => {
    const yes = c.label('yes'), full = overflow(c);
    variables(c, x, sp, full, y => { c.branchOut(c.eq(y, v), yes); });
    c.ret(c.i(0));
    c.bind(yes); c.ret(c.i(1));
    close(c, full, 2);
  });
  // A variable that has been noted holds a constant, so it is noted once. The note has the mark that $undo needs.
  const note = (c: Emit, x: V, value: (tr: V, mark: V) => V) => {
    const { b } = c, mark = c.get(G.tr), full = overflow(c);
    variables(c, x, c.i(at.end), full, v => {
      const tr = c.get(G.tr);
      c.store(tr, rt.waits ? c.add(v, b['i32.ne'](c.load(v), v)) : v);
      c.set(G.tr, c.add(tr, 4));
      c.store(v, value(tr, mark));
    });
    c.ret(mark);
    c.bind(full); c.call(rt.undo, mark); c.call(out.full); c.ret(c.i(0));
  };
  define('note', (c, x) => note(c, x, () => c.i(INT)));
  define('number', (c, x) => note(c, x, (tr, mark) => numbered(c, c.b['i32.shr_u'](c.b['i32.sub'](tr, mark), c.i(2)))));
  define('free', (c, x) => {
    const { b } = c, mark = c.call(f.note, x), none = c.label('thrown');
    c.need(mark, none);
    const n = b['i32.shr_u'](b['i32.sub'](c.get(G.tr), mark), c.i(2));
    c.call(rt.undo, mark);
    c.ret(b['i32.or'](b['i32.shl'](n, c.i(4)), c.i(INT)));
    c.bind(none); c.ret(c.i(0));
  });
  define('variables', (c, x) => {
    const { b } = c, mark = c.call(f.note, x), none = c.label('thrown'), h = c.get(G.h);
    c.need(mark, none);
    const end = c.get(G.tr), nil = c.i(symbols.constant('[]'));
    const [, top] = c.loop('variable', [mark, h], ([t, h], out) => {
      c.branchOut(c.eq(t, end), out);
      c.store(h, rt.waits ? b['i32.and'](c.load(t), c.i(-4)) : c.load(t));
      c.store(h, b.select(c.add(h, 8 + LIS), nil, b['i32.lt_u'](c.add(t, 4), end)), 4);
      return [c.add(t, 4), c.add(h, 8)];
    });
    c.set(G.h, top);
    c.call(rt.undo, mark);
    c.ret(b.select(nil, c.add(h, LIS), c.eq(top, h)));
    c.bind(none); c.ret(c.i(0));
  });
  // A list cell counts as a functor. So [a] and '.'(a, []) differ here, but a term never has the second one.
  define('hash', (c, x0, h0) => {
    const { b } = c, i32 = (n: number) => Array(n).fill('i32'), end = c.i(at.end), full = overflow(c);
    const term = c.label('term', i32(3), true), args = c.label('arguments', i32(4), true), next = c.label('next', i32(2)), [compound, list, str, done] = ['compound', 'list', 'structure', 'done'].map(n => c.label(n));
    c.goto(term, x0, end, h0);
    const [t, sp, h] = c.bind(term), x = c.deref(t);
    c.branchOut(b['i32.or'](c.eq(c.tag(x), IMM), c.eq(c.tag(x), REF)), next, sp, mix(c, h, x));
    c.goto(compound);
    c.bind(compound);
    c.branch(c.eq(c.tag(x), LIS), list, str);
    c.bind(list); c.goto(args, c.add(x, -LIS), c.i(1), sp, mix(c, h, c.i(LIS)));
    c.bind(str);
    const f0 = c.load(x, -STR);
    c.goto(args, c.add(x, 4 - STR), others(c, f0), sp, mix(c, h, f0));
    const [a, k, sp1, h1] = c.bind(args), u = c.load(a), constant = c.label('constant'), rest = c.label('rest');
    c.branch(c.eq(c.tag(u), IMM), constant, rest);
    c.bind(constant);
    const h2 = mix(c, h1, u);
    c.branchOut(b['i32.eqz'](k), next, sp1, h2);
    c.goto(args, c.add(a, 4), c.add(k, -1), sp1, h2);
    c.bind(rest);
    c.branchOut(b['i32.eqz'](k), term, u, sp1, h1);
    const top = c.add(sp1, -8);
    apart(c, top, full);
    c.store(top, c.add(a, 4)); c.store(top, c.add(k, -1), 4);
    c.goto(term, u, top, h1);
    c.seal(term);
    const [sp2, h3] = c.bind(next);
    c.branchOut(c.eq(sp2, end), done);
    c.goto(args, c.load(sp2), c.load(sp2, 4), c.add(sp2, 8), h3);
    c.seal(args);
    c.bind(done);
    c.ret(h3);
    close(c, full, 0);
  });
  return f;
}
