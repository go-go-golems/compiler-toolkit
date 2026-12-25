// Terms outside of the heap: they stay when the program goes back. The answers of findall/3 and the term that is thrown stand
// in the side area. A copy there leads to nothing outside of itself, so the collector does not look at it, and it comes
// back into the heap by adding one number to each address.
import type { AnyValue as V } from '@go-go-golems/compiler-toolkit';
import type { ProgramBuilder } from '@go-go-golems/ctk-mid';
import { IMM, LIS, STR } from './cells.ts';
import type { Symbols } from './cells.ts';
import { CHOICE, ENV, FINDALL, G, library, own, unboxed } from './machine.ts';
import type { areas, Emit, Runtime } from './machine.ts';

export interface Side {
  /** (term, term) -> the address of two cells at the end of the side area, with copies of both terms; or 0 if there is no room */
  copy: number;
  /** (bytes) -> the end of the side area as it was. There stand cells of so many bytes, and now also copies of all they lead to; or 0 if there is no room. The variables keep the goals that wait for them */
  gather: number;
  /** (term) -> 0. The run goes on in the choice point that is the newest one then */
  throw: number;
  /** () -> 0: throw the error for full memory */
  full: number;
  /** (formal) -> 0: throw error(Formal, _) */
  error: number;
  /** (term, S) -> 1: the answer is the last one of the findall/3 at S; or 0 if there is no room, and the error is thrown */
  push: number;
  /** (from, end) -> what stands from `from` to the end of the side area is in the heap now, at the old top, and the area ends at `end` */
  fetch: number;
}
/** words that are always free behind the side area, for the error that it is full */
const LAST = 64;
/** so many bytes in front of the end, the cells for `gather` have to end */
export const ROOTS = LAST;

/**
 * `catcher`: the table slot of the code behind the goal of catch/3, and the word of its environment that has the choice point.
 * `abandon`: the function that gets the choice point where the run goes on after an error, if the program has tables.
 */
export function side(p: ProgramBuilder, rt: Runtime, at: ReturnType<typeof areas>, symbols: Symbols, catcher?: { slot: number; word: number }, abandon?: () => number): Side {
  const { f, define } = library<Side>(p, rt, { copy: ['$copy', 2], gather: ['$gather', 1], throw: ['$throw', 1], full: ['$full', 0], error: ['$error', 1], push: ['$push', 2], fetch: ['$fetch', 2] });
  const NIL = symbols.constant('[]');

  // Copy breadth first, without a stack: `scan` runs over the cells that are copied and not yet corrected. A block or a variable
  // that has been copied leads to its copy until the end, so what is there twice is copied once, and a term that contains itself
  // becomes one that contains itself. The notes behind the trail say what stood there.
  const copies = (c: Emit, bytes: V, put: (start: V) => void, goals = false) => {
    const { b } = c, start = c.word(at.side), limit = c.i(at.bits - LAST), base = c.get(G.tr);
    const above = (x: V) => b['i32.ge_u'](x, c.i(at.sides)), isMoved = (x: V, tag: number) => b['i32.and'](c.eq(c.tag(x), tag), above(x));
    const full = c.cold(() => c.label('full', ['i32']));
    c.branchOut(b['i32.gt_u'](c.add(start, bytes), limit), full, base);
    put(start);
    /** put back what stood there, the last note first */
    const back = (notes: V) => c.loop('note', [notes], ([n], out) => {
      c.branchOut(c.eq(n, base), out);
      c.store(c.load(n, -8), c.load(n, -4));
      return [c.add(n, -8)];
    });
    const [end, , notes] = c.loop('cell', [start, c.add(start, bytes), base], ([scan, top, notes], out) => {
      c.branchOut(c.eq(scan, top), out);
      c.branchOut(b['i32.ge_u'](c.add(notes, 8), c.i(at.end)), full, notes);
      const next = c.label('next', ['i32', 'i32']), known = c.label('known', ['i32']), take = c.label('take', ['i32', 'i32', 'i32']);
      const [ref, other, free, bound, follow, moved, block, list, str] = ['reference', 'other', 'free', 'bound', 'follow', 'moved', 'block', 'list', 'structure'].map(n => c.label(n));
      const value = c.label('value', ['i32'], true);
      c.goto(value, c.load(scan));
      const [x] = c.bind(value);
      c.branch(c.tag(x), other, ref);
      c.bind(ref);                                        // x is an address
      c.branchOut(above(x), known, x);                    // the copy of a variable
      const y = c.load(x);
      c.branch(rt.waits ? b['i32.or'](c.eq(x, y), c.eq(y, own(c, x))) : c.eq(x, y), free, bound);
      c.bind(free);
      if (goals) {                                        // the whole record is copied, and what its goals lead to follows when `scan` comes there
        const plain = c.label('plain'), record = c.label('record');
        c.branch(c.eq(x, y), plain, record);
        c.bind(record);
        const functor = c.load(x, -4), home = c.add(top, 4), after = c.add(top, 16);
        c.branchOut(c.eq(c.tag(functor), STR), known, c.add(functor, 4 - STR));
        c.branchOut(b['i32.gt_u'](after, limit), full, notes);
        [functor, own(c, home), c.load(x, 4), c.load(x, 8)].forEach((word, i) => c.store(top, word, 4 * i));
        c.store(notes, c.add(x, -4)); c.store(notes, functor, 4);
        c.store(x, c.add(top, STR), -4);
        c.store(scan, home);
        c.goto(next, after, c.add(notes, 8));
        c.bind(plain);
      }                                                   // the variable lives in this cell from now on, without goals
      c.store(scan, scan);
      c.store(notes, x); c.store(notes, y, 4);
      c.store(x, scan);
      c.goto(next, top, c.add(notes, 8));
      c.bind(bound);
      c.branch(isMoved(y, LIS), moved, follow);
      c.bind(moved);                                      // x is the first cell of a list cell that has been copied
      c.goto(known, c.add(y, -LIS));
      c.bind(follow);
      c.goto(value, y);
      c.seal(value);
      c.bind(other);
      c.branchOut(c.eq(c.tag(x), IMM), known, x);
      c.goto(block);
      c.bind(block);
      c.branch(c.eq(c.tag(x), LIS), list, str);
      c.bind(list);
      const l = c.add(x, -LIS), first = c.load(l);
      c.branchOut(isMoved(first, LIS), known, first);
      c.goto(take, l, c.i(8), c.i(LIS));
      c.bind(str);
      const s = c.add(x, -STR), functor = c.load(s);
      c.branchOut(c.eq(c.tag(functor), STR), known, functor);
      c.goto(take, s, c.add(b['i32.and'](b['i32.shr_u'](functor, c.i(2)), c.i(255 << 2)), 4), c.i(STR));
      const [from, bytes, tag] = c.bind(take), after = c.add(top, bytes);
      c.branchOut(b['i32.gt_u'](after, limit), full, notes);
      c.loop('word', [c.i(0)], ([o], out) => { c.branchOut(c.eq(o, bytes), out); c.store(c.add(top, o), c.load(c.add(from, o))); return [c.add(o, 4)]; });
      const to = c.add(top, tag);
      c.store(notes, from); c.store(notes, c.load(from), 4);
      c.store(from, to);
      c.store(scan, to);
      c.goto(next, after, c.add(notes, 8));
      const [k] = c.bind(known);
      c.store(scan, k);
      c.goto(next, top, notes);
      const [top1, notes1] = c.bind(next);
      return [c.add(scan, 4), top1, notes1];
    });
    back(notes);
    c.setWord(at.side, end);
    c.ret(start);
    back(c.bind(full)[0]);
    c.ret(c.i(0));
  };
  define('copy', (c, x0, y0) => copies(c, c.i(8), start => { c.store(start, x0); c.store(start, y0, 4); }));
  define('gather', (c, bytes) => copies(c, bytes, () => {}, rt.waits));

  /** Go back to the catch/3 that still runs and began last: the one whose rest is next in the chain of continuations. */
  const unwind = (c: Emit, ball: V) => {
    const found = c.label('catcher', ['i32']);
    c.setWord(at.error, ball);
    if (catcher) {
      const here = c.label('here'), [, e] = c.loop('frame', [c.get(G.cp), c.get(G.e)], ([cp, e], out) => {
        c.branchOut(c.eq(e, at.env), out);
        c.branchOut(c.eq(cp, catcher.slot), here);
        return [c.load(e, ENV.cp), c.load(e, ENV.prev)];
      });
      c.goto(found, c.i(at.choice));
      c.bind(here);
      c.goto(found, unboxed(c, c.load(e, -4 * (catcher.word + 1))));
    } else c.goto(found, c.i(at.choice));
    const [choice] = c.bind(found);
    c.set(G.b, choice);
    c.set(G.hb, c.load(choice, CHOICE.h));
    if (abandon) c.call(abandon(), choice);
    c.ret(c.i(0));
  };
  define('throw', (c, x) => {
    const ball = c.call(f.copy, x, c.i(NIL)), full = c.cold(() => c.label('full'));
    c.need(ball, full);
    unwind(c, ball);
    c.bind(full);
    c.ret(c.call(f.full));
  });
  // [error(resource_error(memory), _)] behind what is there, or in place of a term that is being thrown: if one catch/3 after
  // the other has no room to take the error, that needs no more words than one of them.
  define('full', c => {
    const thrown = c.word(at.error), s = c.b.select(thrown, c.word(at.side), thrown), words = [c.add(s, 8 + STR), c.i(NIL), c.i(symbols.functor('error', 2)), c.add(s, 20 + STR), c.add(s, 16), c.i(symbols.functor('resource_error', 1)), c.i(symbols.constant('memory'))];
    words.forEach((x, i) => c.store(s, x, 4 * i));
    c.setWord(at.side, c.add(s, 4 * words.length));
    unwind(c, s);
  });
  define('error', (c, formal) => {
    const h = c.get(G.h);
    c.store(h, c.i(symbols.functor('error', 2)));
    c.store(h, formal, 4);
    c.store(h, c.add(h, 8), 8);
    c.ret(c.call(f.throw, c.add(h, STR)));
  });

  define('push', (c, x, s) => {
    const cell = c.call(f.copy, x, c.i(NIL)), full = c.cold(() => c.label('full'));
    c.need(cell, full);
    c.store(c.load(s, FINDALL.last), c.add(cell, LIS));
    c.store(s, c.add(cell, 4), FINDALL.last);
    c.store(s, c.word(at.side), FINDALL.end);
    c.ret(c.i(1));
    c.bind(full);
    c.ret(c.call(f.full));
  });
  define('fetch', (c, from, last) => {
    const { b } = c, to = c.get(G.h), end = c.word(at.side), by = b['i32.sub'](to, from);
    c.loop('cell', [from], ([a], out) => {
      c.branchOut(c.eq(a, end), out);
      const x = c.load(a);
      c.store(c.add(a, by), b.select(x, c.add(x, by), c.eq(c.tag(x), IMM)));
      return [c.add(a, 4)];
    });
    c.set(G.h, c.add(end, by));
    c.setWord(at.side, last);
    c.ret(to);
  });
  return f;
}
