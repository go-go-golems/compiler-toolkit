// The rest of a running goal as a term, and back. A frame of this term is an environment: the slot of the function that goes on
// with it, and the words that this function and those behind it still read. shift/1 takes the frames up to a reset/3 off the
// chain of environments, and call_continuation/1 puts copies of them on top of the stack (Section 4 of the guide in CTK-PROLOG-004).
import type { AnyValue as V } from '@go-go-golems/compiler-toolkit';
import type { ProgramBuilder } from '@go-go-golems/ctk-mid';
import type { Rule } from './clauses.ts';
import { keyOf } from './clauses.ts';
import { BAR, CUT, INT, LIS, STR } from './cells.ts';
import type { Symbols, Var } from './cells.ts';
import { arityOf, boxed, CLAUSE, ENV, G, isBarrier, library, MARGIN, room, TABLES, unboxed } from './machine.ts';
import type { areas, Emit, Runtime } from './machine.ts';

/** What an environment is, apart from its words. A copy of a frame runs later and elsewhere, where the addresses in some words count no more. */
export const KIND = {
  plain: 0,
  /** behind the goal of reset/3. `a`: the ball, `b`: the rest */
  reset: 1,
  /** behind the goal of catch/3. `a`: its choice point. The frame is the catcher and the recovery, which stand there */
  catch: 2,
  /** behind the goal of findall/3: it cannot be run again */
  fixed: 3,
  /** in front of a goal that is a term: the second one of a conjunction, or the body of a stored clause whose head has woken goals. `a`: this goal. Its cuts go to the barrier in this environment, if it has some */
  goal: 4,
  /** the evaluation of a table. `a`: the table, `b`: the list of what will be a row */
  table: 5,
  /** not an environment but a choice point: a call that reads the rows of a table, its last argument */
  rows: 6,
} as const;
/** the environments of the library that are not plain: the continuation, and the variables of its clause that are `a` and `b` */
export const SPECIAL: Readonly<Record<string, readonly [kind: number, a?: string, b?: string]>> = {
  '$reset/3 1.1': [KIND.reset, 'B', 'R'], '$catch/4 1.1': [KIND.catch, 'Frame'], '$findall/4 1.1': [KIND.fixed],
  '$goal/2 2.1': [KIND.goal, 'Y'], '$goal/2 4.1': [KIND.goal, 'T'], '$run_clause/5 1.0@2': [KIND.goal, 'Body'], '$run_clause/5 2.0@2': [KIND.goal, 'Body'], '$asked/3 1.1': [KIND.table, 'T', 'V'], '$hand/5 1.1': [KIND.table, 'I', 'R'],
};
/** what a record of the slot table has in front if the program can capture (collect.ts). `level` is 0 if no cut is left to do */
export interface Frame { kind: number; size: number; level: number; a: number; b: number; functor: number }
export const READS: Frame = { kind: KIND.rows, size: 0, level: 0, a: 0, b: 0, functor: 0 };
export const FRAME = { kind: -24, size: -20, level: -16, a: -12, b: -8, functor: -4 };

/** `words`: how many words of the environment the code behind chunk k - 1 reads */
export function frameOf(name: string, r: Rule, k: number, words: number, symbols: Symbols): Frame {
  const cuts = r.chunks.slice(k).flat().some(g => ['!/0', '$barrier/1'].includes(keyOf(g)));
  return frame(name, 4 * r.size, cuts ? 4 * (r.level! + 1) : 0, words, [...r.slots], symbols);
}
/** The environment of a function that goes on behind woken goals (compile.ts, `resumed`): these words, and behind them the barrier for a cut that is still to come */
export const frameOfRest = (name: string, words: readonly Var[], barrier: boolean, symbols: Symbols): Frame =>
  frame(name, 4 * (words.length + +barrier), barrier ? 4 * (words.length + 1) : 0, words.length, words.map((v, i) => [v, i]), symbols);
function frame(name: string, size: number, level: number, words: number, slots: readonly (readonly [Var, number])[], symbols: Symbols): Frame {
  const [kind, ...names] = SPECIAL[name] ?? [KIND.plain], [a, b] = [0, 1].map(i => { const found = slots.find(([v]) => v.name === names[i]); return found ? 4 * (found[1] + 1) : 0; });
  return { kind, size, level, a, b, functor: symbols.functor('$frame', words + 1) };
}

export interface Capture {
  /** (ball) -> 1: E and CP are those behind the reset/3 that takes the ball. 0: an error is thrown, or the rest does not fit. 3: no room, see TABLES.need */
  shift: number;
  /** (list) -> 0: the frames are on the stack, and the run goes on at CP. 2: an error is thrown. Otherwise what is left of the list, with a catch/3 in front */
  resume: number;
  /** (goal) -> 1 if a cut in it reaches out of it, 0 if not */
  cuts: number;
  /** (ball) -> E of the reset/3 that takes the ball, or 0 after an error. TABLES.need: the bytes of the rest. TABLES.rest: the variable for it */
  measure: number;
  /** (E) -> the list of the frames up to this environment, at G.h */
  frames: number;
  /** () -> E of the evaluation of a table that the goal belongs to. TABLES.need: as above. TABLES.rest: 1 if the goal cannot go on later. TABLES.table, TABLES.list: `a` and `b` of the evaluation */
  evaluation: number;
}
/** throw error(Formal, _), whose cells are written at the top of the heap */
export function raise(c: Emit, side: { readonly error: number }, ...cells: V[]) {
  const h = c.get(G.h);
  cells.forEach((x, i) => c.store(h, x, 4 * i));
  c.set(G.h, c.add(h, 4 * cells.length));
  c.call(side.error, c.add(h, STR));
}

export function capture(p: ProgramBuilder, rt: Runtime, at: ReturnType<typeof areas>, symbols: Symbols, side: { readonly error: number; readonly full: number }, stress: boolean, question?: () => number): Capture {
  const { f, define } = library<Capture>(p, rt, { shift: ['$shift', 1], resume: ['$resume', 1], cuts: ['$cuts', 1], measure: ['$measure', 1], frames: ['$frames', 1], evaluation: ['$evaluation', 0] });
  const CATCH = () => symbols.functor('$catch', 2), NEED = at.tables + TABLES.need, REST = at.tables + TABLES.rest;
  const recordOf = (c: Emit, slot: V) => c.load(c.add(c.b['i32.shl'](slot, c.i(2)), at.info)), below = (c: Emit, e: V, distance: V) => c.load(c.b['i32.sub'](e, distance));
  /** the live words of an environment, in the order of its record */
  const words = (c: Emit, record: V, word: (distance: V, i: V) => void) => c.loop('word', [c.add(record, 4), c.i(0)], ([q, i], out) => {
    const x = c.load(q), next = c.label('next', ['i32']);
    c.need(x, out);
    if (stress) c.branchOut(c.b['i32.and'](x, c.i(1)), next, i);                    // only the collector reads it
    word(x, i);
    c.goto(next, c.add(i, 1));
    const [i1] = c.bind(next);
    return [c.add(q, 4), i1];
  });
  /** the bytes of an ordinary frame in the list */
  const frame = (c: Emit, record: V) => c.add(c.b['i32.shl'](arityOf(c, c.load(record, FRAME.functor)), c.i(2)), 12);

  define('cuts', (c, goal) => {
    const { b } = c, bottom = c.i(at.end), functor = (name: string) => c.i(symbols.functor(name, 2)), [yes, no, next] = ['yes', 'no', 'next'].map(n => c.label(n));
    const loop = c.label('goal', ['i32', 'i32'], true);
    c.goto(loop, goal, bottom);
    const [t, sp] = c.bind(loop), x = c.deref(t), [both, right, str, other] = ['both', 'right', 'structure', 'other'].map(n => c.label(n));
    c.branchOut(c.eq(x, symbols.atom('!')), yes);
    c.branch(c.eq(c.tag(x), STR), str, next);
    c.bind(str);
    const g = c.load(x, -STR);
    c.branch(b['i32.or'](c.eq(g, functor(',')), c.eq(g, functor(';'))), both, other);
    c.bind(other);
    c.branch(c.eq(g, functor('->')), right, next);
    c.bind(right);                                        // the condition keeps its cuts
    c.goto(loop, c.load(x, 8 - STR), sp);
    c.bind(both);                                         // needs no test, as in $body: goals.ts
    c.store(sp, c.load(x, 8 - STR), -4);
    c.goto(loop, c.load(x, 4 - STR), c.add(sp, -4));
    c.bind(next);
    c.branchOut(c.eq(sp, bottom), no);
    c.goto(loop, c.load(sp), c.add(sp, 4));
    c.seal(loop);
    c.bind(yes); c.ret(c.i(1));
    c.bind(no); c.ret(c.i(0));
  });

  define('measure', (c, ball) => {
    const { b } = c, [none, fixed, thrown] = ['none', 'fixed', 'thrown'].map(n => c.cold(() => c.label(n))), hb = c.get(G.hb), h = c.get(G.h);
    const loop = c.label('frame', ['i32', 'i32', 'i32', 'i32'], true), next = c.label('next', ['i32', 'i32']), [special, notReset, notCatch, reset, caught, plain, no] = ['special', 'not_reset', 'not_catch', 'reset', 'caught', 'plain', 'no'].map(n => c.label(n));
    c.goto(loop, c.get(G.cp), c.get(G.e), c.i(8), c.i(0));
    const [cp, e, bytes, collected] = c.bind(loop);              // `collected`: 1 if a findall/3 is between here and there, or the address of a table
    c.branchOut(c.eq(e, at.env), none);
    const record = recordOf(c, cp), kind = c.load(record, FRAME.kind);
    c.branch(kind, special, plain);
    c.bind(special);
    c.branch(c.eq(kind, KIND.reset), reset, notReset);
    c.bind(notReset);
    c.branch(c.eq(kind, KIND.catch), caught, notCatch);
    c.bind(caught); c.goto(next, c.i(20), collected);
    c.bind(notCatch);
    const table = c.eq(kind, KIND.table), why = b.select(unboxed(c, below(c, e, c.load(record, FRAME.a))), c.eq(kind, KIND.fixed), table);
    c.goto(next, frame(c, record), b.select(why, collected, why));
    // Does the ball fit? Until that is known, every variable that gets a value is noted, such that all can be reset.
    c.bind(reset);
    const mark = c.get(G.tr);
    c.set(G.hb, h);
    c.need(c.call(rt.unify, ball, below(c, e, c.load(record, FRAME.a))), no);
    c.set(G.hb, hb);
    c.branchOut(collected, fixed);
    c.setWord(NEED, bytes);
    c.setWord(REST, below(c, e, c.load(record, FRAME.b)));
    c.ret(e);
    c.bind(no);
    c.branchOut(c.word(at.error), thrown);                // the work stack was full: B and HB are those of the catcher
    c.call(rt.undo, mark);
    c.set(G.hb, hb);
    c.goto(plain);
    c.bind(plain);
    c.goto(next, frame(c, record), collected);
    const [more, now] = c.bind(next);
    c.goto(loop, c.load(e, ENV.cp), c.load(e, ENV.prev), c.add(bytes, more), now);
    c.seal(loop);
    c.bind(none);
    raise(c, side, c.i(symbols.functor('existence_error', 2)), c.i(symbols.constant('reset/3')), ball);
    c.ret(c.i(0));
    c.bind(fixed);
    const refuse = (culprit: V, ...cells: V[]) => { raise(c, side, c.i(symbols.functor('permission_error', 3)), c.i(symbols.constant('capture')), c.i(symbols.constant('goal')), culprit, ...cells); c.ret(c.i(0)); };
    if (question) {
      const list = c.label('findall'), table = c.label('table');
      c.branch(c.eq(collected, 1), list, table);
      c.bind(table); refuse(c.call(question(), collected));
      c.bind(list);
    }
    refuse(c.add(h, 16 + STR), c.i(symbols.functor('/', 2)), c.i(symbols.constant('findall')), c.i(symbols.constant(3)));
    c.bind(thrown); c.ret(c.i(0));
  });

  // The innermost environment is the first one of the chain and gets the last frame of the list, because the way back begins outside.
  define('frames', (c, stop) => {
    const { b } = c, [, , list] = c.loop('frame', [c.get(G.cp), c.get(G.e), c.i(symbols.constant('[]'))], ([cp, e, list], out) => {
      c.branchOut(c.eq(e, stop), out);
      const record = recordOf(c, cp), h = c.get(G.h), kind = c.load(record, FRAME.kind), functor = c.load(record, FRAME.functor), [caught, copy, done, goal] = ['caught', 'copy', 'done', 'goal'].map(n => c.label(n));
      c.store(h, c.add(h, 8 + STR));
      c.store(h, list, 4);
      c.branch(c.eq(kind, KIND.catch), caught, copy);
      c.bind(caught);                                     // $catch/4 has the catcher and the recovery as A2 and A3
      const choice = unboxed(c, below(c, e, c.load(record, FRAME.a)));
      [c.i(CATCH()), c.load(choice, -8), c.load(choice, -12)].forEach((x, i) => c.store(h, x, 8 + 4 * i));
      c.set(G.h, c.add(h, 20));
      c.goto(done);
      c.bind(copy);
      c.store(h, functor, 8);
      c.store(h, b['i32.or'](b['i32.shl'](cp, c.i(4)), c.i(INT)), 12);
      const mark = c.label('barrier', ['i32']);           // what a barrier becomes. Without a cut in the goal, it is no barrier at all
      c.need(c.eq(kind, KIND.goal), goal);
      c.goto(mark, b.select(c.i(CUT), c.i(INT), c.call(f.cuts, below(c, e, c.load(record, FRAME.a)))));
      c.bind(goal);
      c.goto(mark, c.i(CUT));
      const [barrier] = c.bind(mark);
      words(c, record, (distance, i) => {
        const x = c.deref(below(c, e, distance));
        c.store(c.add(h, b['i32.shl'](i, c.i(2))), b.select(barrier, x, isBarrier(c, x, at)), 16);
      });
      c.set(G.h, c.add(c.add(h, 12), b['i32.shl'](arityOf(c, functor), c.i(2))));
      c.goto(done);
      c.bind(done);
      return [c.load(e, ENV.cp), c.load(e, ENV.prev), c.add(h, LIS)];
    });
    c.ret(list);
  });

  define('shift', (c, ball) => {
    const { b } = c, no = c.label('no'), large = c.cold(() => c.label('no_room')), mark = c.get(G.tr), stop = c.call(f.measure, ball);
    c.need(stop, no);
    c.branchOut(b['i32.gt_u'](c.add(c.get(G.h), c.word(NEED)), c.i(at.env - MARGIN)), large);
    const list = c.call(f.frames, stop), h = c.get(G.h);
    c.store(h, c.i(symbols.functor('call_continuation', 1)));
    c.store(h, list, 4);
    c.set(G.h, c.add(h, 8));
    c.need(c.call(rt.unify, c.word(REST), c.add(h, STR)), no);
    c.set(G.cp, c.load(stop, ENV.cp));
    c.set(G.e, c.load(stop, ENV.prev));
    c.ret(c.i(1));
    c.bind(no); c.ret(c.i(0));
    c.bind(large); c.call(rt.undo, mark); c.ret(c.i(3)); // the ball gets its values again behind the collection
  });

  // A goal that waits begins again when a row comes. By then its caller has gone back beyond it, so a cut that is still to come would
  // have no choice point to go to, and a findall/3 would have no list for the answer.
  define('evaluation', c => {
    const { b } = c, never = c.label('never'), found = c.label('found', ['i32', 'i32', 'i32', 'i32']);
    c.loop('frame', [c.get(G.cp), c.get(G.e), c.i(8), c.i(0)], ([cp, e, bytes, refused], out) => {
      c.branchOut(c.eq(e, at.env), out);
      const record = recordOf(c, cp), kind = c.load(record, FRAME.kind), next = c.label('next', ['i32', 'i32']), [caught, other, goal, ordinary, cut] = ['caught', 'other', 'goal', 'ordinary', 'cut'].map(n => c.label(n));
      c.branchOut(c.eq(kind, KIND.table), found, e, record, bytes, refused);
      c.branch(c.eq(kind, KIND.catch), caught, other);
      c.bind(caught); c.goto(next, c.i(20), refused);
      c.bind(other);
      c.branchOut(b['i32.or'](c.eq(kind, KIND.fixed), c.load(record, FRAME.level)), cut);
      c.branch(c.eq(kind, KIND.goal), goal, ordinary);
      c.bind(goal); c.goto(next, frame(c, record), b['i32.or'](refused, c.call(f.cuts, below(c, e, c.load(record, FRAME.a)))));
      c.bind(ordinary);
      words(c, record, distance => c.branchOut(isBarrier(c, c.deref(below(c, e, distance)), at), cut));
      c.goto(next, frame(c, record), refused);
      c.bind(cut); c.goto(next, c.i(0), c.i(1));
      const [more, now] = c.bind(next);
      return [c.load(e, ENV.cp), c.load(e, ENV.prev), c.add(bytes, more), now];
    });
    c.goto(never);
    const [e, record, bytes, refused] = c.bind(found);
    c.setWord(NEED, bytes);
    c.setWord(REST, refused);
    c.setWord(at.tables + TABLES.table, unboxed(c, below(c, e, c.load(record, FRAME.a))));
    c.setWord(at.tables + TABLES.list, below(c, e, c.load(record, FRAME.b)));
    c.ret(e);
    c.bind(never); b.unreachable();                       // an open table has an evaluation on the stacks, or its leader has
  });

  define('resume', (c, list0) => {
    const { b } = c, [bad, full] = ['bad', 'full'].map(n => c.cold(() => c.label(n))), [done, handler, pair, frame, cut, after] = ['done', 'handler', 'pair', 'frame', 'cut', 'after'].map(n => c.label(n));
    const choice = c.get(G.b), barrier = boxed(c, choice, BAR), loop = c.label('element', ['i32'], true);
    c.goto(loop, list0);
    const l = c.deref(c.bind(loop)[0]);
    c.branchOut(c.eq(l, symbols.constant('[]')), done);
    c.need(c.eq(c.tag(l), LIS), bad);
    c.goto(pair);
    c.bind(pair);
    const x = c.deref(c.load(l, -LIS));
    c.need(c.eq(c.tag(x), STR), bad);
    const functor = c.load(x, -STR);
    c.branch(c.eq(functor, CATCH()), handler, frame);
    c.bind(frame);
    const slot = b['i32.shr_u'](c.load(x, 4 - STR), c.i(4));
    c.need(b['i32.lt_u'](slot, c.word(at.tables + TABLES.slots)), bad);
    const record = recordOf(c, slot);
    c.need(record, bad);
    c.need(c.eq(functor, c.load(record, FRAME.functor)), bad);
    const e = c.add(room(c), c.load(record, FRAME.size)), level = c.load(record, FRAME.level);
    c.branchOut(b['i32.gt_u'](e, c.i(at.choice - CLAUSE)), full);
    c.store(e, c.get(G.e), ENV.prev);
    c.store(e, c.get(G.cp), ENV.cp);
    words(c, record, (distance, i) => {
      const y = c.load(c.add(x, b['i32.shl'](i, c.i(2))), 8 - STR);
      c.store(b['i32.sub'](e, distance), b.select(barrier, y, c.eq(y, CUT)));
    });
    c.branch(level, cut, after);
    c.bind(cut); c.store(b['i32.sub'](e, level), choice); c.goto(after);
    c.bind(after);
    c.set(G.e, e);
    c.set(G.cp, slot);
    c.goto(loop, c.load(l, 4 - LIS));
    c.seal(loop);
    c.bind(done); c.ret(c.i(0));
    c.bind(handler); c.ret(l);
    c.bind(bad);
    raise(c, side, c.i(symbols.functor('type_error', 2)), c.i(symbols.constant('continuation')), list0);
    c.ret(c.i(2));
    c.bind(full); c.call(side.full); c.ret(c.i(2));
  });
  return f;
}
