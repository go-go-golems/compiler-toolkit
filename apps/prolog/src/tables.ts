// Tables of answers: what the machine does for `:- table`. A table has the different answers of one question, and the goals that
// wait for more of them. Everything stands in blocks of the store (store.ts), as copies that lead to nothing outside of their
// block. The order of the work is in library.ts, from '$asked'/3 on (Sections 5 to 10 of the guide in CTK-PROLOG-004).
import type { AnyValue as V } from '@go-go-golems/compiler-toolkit';
import type { Label, ProgramBuilder } from '@go-go-golems/ctk-mid';
import { FRAME, KIND, raise } from './capture.ts';
import type { Capture } from './capture.ts';
import { IMM, INT, LIS } from './cells.ts';
import type { Symbols } from './cells.ts';
import { CHOICE, G, isNumbered, isRecord, library, MARGIN, TABLES, unboxed } from './machine.ts';
import type { areas, Emit, Runtime } from './machine.ts';
import { ROOTS } from './side.ts';
import type { Side } from './side.ts';
import { REC } from './store.ts';
import type { Store } from './store.ts';
import { mix } from './walk.ts';
import type { Walks } from './walk.ts';

/** Things with a hash: how many there are, the address of the first bucket, and the number of buckets - 1. A few need one bucket only, which stands here. */
export const HASHED = { count: 0, buckets: 4, mask: 8, one: 12, size: 16 };
/** What a question and a row have in common, behind the two words of a block: the next one in the bucket, and the hash. */
const ITEM = { chain: 8, hash: 12 };
/**
 * A table: OPEN, COMPLETE or OLD; how many variables the question has; the hash table of its rows; the first one, and the address
 * of the word where the next one has to be linked; the goals that wait for rows, and the first of them that may not have seen all;
 * the table behind it on the agenda, 0 if it is not there, 1 at the end; the open table that was made before, and how many there
 * are up to this one; the leader of the next older group, if it leads one; the newest choice point when it was asked for, and the
 * evaluation around its own; and the question, which has the constants `numbered` in the places of its variables.
 */
export const TABLE = { ...ITEM, state: 16, vars: 20, rows: 24, first: 40, end: 44, waiting: 48, turn: 52, agenda: 56, below: 60, order: 64, outer: 68, base: 72, around: 76, goal: 80 };
/** OLD: complete, but forgotten. It is there because a call may still read it */
export const STATE = { open: 0, complete: 1, old: 2, read: 3 };
/** a row: the one that was added next, and the values of the variables of the question */
export const ROW = { ...ITEM, next: 16, cells: 20 };
/** A goal that waits: the next one; the address of the word that has, or will have, the next row for it; the table that its own answers go to; and three cells: the variables of the question it has asked, its frames, and what becomes a row */
export const WAIT = { next: 8, cursor: 12, into: 16, cells: 20 };

export interface Tables {
  /** (goal) -> the atom new, open or complete; 0 after an error; 1 if there is no room, see TABLES.need. TABLES.table, TABLES.list: the table, and the list of the variables of the goal */
  table: number;
  /** (table, list) -> 1: the values of the elements are a row of the table; or 0 after an error */
  answer: number;
  /** (table, list) -> 1: the goal that runs waits for rows of the table, which are values for the elements; 0 after an error; 3 if there is no room */
  suspend: number;
  /** (table) -> a goal that has not seen all rows it waits for, if this table leads and there is one; or 0 */
  behind: number;
  /** (table) -> 1 if it leads, and `behind` may find more */
  more: number;
  /** (waiting goal) -> the address of its three cells in the heap */
  waiting: number;
  /** (waiting goal, list) -> 0: the elements have the values of the next row */
  give: number;
  /** (row, list) -> 0: the elements have these values */
  take: number;
  /** (table) -> 0: it and all younger ones have all their rows */
  complete: number;
  /** (choice point) -> 0: the evaluations that began after it will never end, so their tables go */
  abandon: number;
  /** () -> 0: forget all complete tables */
  abolish: number;
  /** (table) -> its question, in the heap, with new variables */
  question: number;
  /** (table) -> the same. TABLES.list: the list of the variables */
  begin: number;

  block: number; place: number; clear: number; same: number; bring: number; forget: number; free: number;
}

/** `walks` is a function, because `$unify`, which is made with them, can throw an error, and that gives tables up. */
export function tables(p: ProgramBuilder, rt: Runtime, at: ReturnType<typeof areas>, symbols: Symbols, side: Side, store: Store, walks: () => Walks, captured: Capture): Tables {
  const { f, define } = library<Tables>(p, rt, {
    table: ['$table', 1], answer: ['$answer_of', 2], suspend: ['$suspend', 2], behind: ['$behind', 1], more: ['$more', 1], waiting: ['$waiting_goal', 1], give: ['$give', 2], take: ['$take', 2],
    complete: ['$complete', 1], abandon: ['$abandon', 1], abolish: ['$abolish', 0], question: ['$question_of', 1], begin: ['$begin_table', 1],
    block: ['$block', 1], place: ['$place', 2], clear: ['$clear', 1], same: ['$same_row', 2], bring: ['$bring_cells', 2], forget: ['$forget', 1], free: ['$free_table', 1],
  });
  const word = Object.fromEntries(Object.entries(TABLES).map(([name, offset]) => [name, at.tables + offset])) as Record<keyof typeof TABLES, number>;
  const LIMIT = at.env - MARGIN;
  const count = (c: Emit, address: number) => c.setWord(address, c.add(c.word(address), 1));
  const isNumber = (c: Emit, x: V) => isNumbered(c, x, at);
  /** the cell x of a block that moves by so many bytes. A variable with goals has its own address in the upper bits */
  const moved = (c: Emit, x: V, by: V) => c.b.select(rt.waits ? c.b.select(c.add(x, c.b['i32.shl'](by, c.i(2))), x, isRecord(c, x, at)) : x, c.add(x, by), c.eq(c.tag(x), IMM));
  const endOf = (c: Emit, x: V) => c.add(c.add(x, c.load(x, REC.size)), -1);
  const when = (c: Emit, x: V, yes: () => void) => { const l = c.label('then'), done = c.label('done'); c.branch(x, l, done); c.bind(l); yes(); c.goto(done); c.bind(done); };
  /** do something with each element of a list, which may leave the loop, and with the number that it has given for the one in front */
  const elements = (c: Emit, list: V, first: V, each: (x: V, n: V, out: Label) => V): V => c.loop('element', [c.deref(list), first], ([l, n], out) => {
    c.need(c.eq(c.tag(l), LIS), out);
    const next = each(c.load(l, -LIS), n, out);
    return [c.load(l, 4 - LIS), next];
  })[1];
  /** the address of the bucket for a hash */
  const bucket = (c: Emit, d: V, hash: V) => c.add(c.load(d, HASHED.buckets), c.b['i32.shl'](c.b['i32.and'](c.b['i32.xor'](hash, c.b['i32.shr_u'](hash, c.i(16))), c.load(d, HASHED.mask)), c.i(2)));
  /** Look for an equal thing: `same` is 1, 0, or 2 after an error. Go on behind if there is none. */
  const search = (c: Emit, d: V, hash: V, same: (x: V) => V, found: Label, thrown: Label) => c.loop('chain', [c.load(bucket(c, d, hash))], ([x], out) => {
    const like = c.label('same_hash'), next = c.label('next');
    c.need(x, out);
    c.branch(c.eq(c.load(x, ITEM.hash), hash), like, next);
    c.bind(like);
    const n = same(x);
    c.branchOut(c.eq(n, 1), found, x);
    c.branchOut(n, thrown);
    c.goto(next);
    c.bind(next);
    return [c.load(x, ITEM.chain)];
  });
  /** the constants for its variables are taken out of a term again */
  const undo = (c: Emit, mark: V) => when(c, mark, () => { c.call(rt.undo, mark); });
  const numberOf = (c: Emit, mark: V, many: Label) => {
    const n = c.b['i32.shr_u'](c.b['i32.sub'](c.get(G.tr), mark), c.i(2));
    c.branchOut(c.b['i32.gt_u'](n, c.i(at.heap / 4 - 1)), many);
    return n;
  };
  const tooMany = (c: Emit, many: Label) => { c.bind(many); raise(c, side, c.i(symbols.functor('representation_error', 1)), c.i(symbols.constant('table_variables'))); c.ret(c.i(0)); };
  /** A copy of `bytes` of cells, which `put` writes, and of all they lead to, in a new block behind `front` bytes for other words. */
  const kept = (c: Emit, bytes: V, front: number, put: (to: V) => void, full: Label): V => {
    const { b } = c, start = c.word(at.side);
    c.branchOut(b['i32.gt_u'](c.add(start, bytes), c.i(at.bits - ROOTS)), full);
    put(start);
    c.need(c.call(side.gather, bytes), full);
    const end = c.word(at.side), x = c.call(f.block, c.add(b['i32.sub'](end, start), front));
    c.setWord(at.side, start);
    c.need(x, full);
    const by = b['i32.sub'](c.add(x, front), start);
    c.loop('cell', [start], ([a], out) => {
      c.branchOut(c.eq(a, end), out);
      c.store(c.add(a, by), moved(c, c.load(a), by));
      return [c.add(a, 4)];
    });
    return x;
  };

  // A block with room for so many bytes, or 0. What is too much at its end holds constants, because a walk through its cells goes to the end.
  define('block', (c, bytes) => {
    const size = c.b['i32.and'](c.add(bytes, 7), c.i(-8)), have = c.label('have', ['i32']), none = c.label('none'), quick = c.call(store.allocate, size);
    c.branchOut(quick, have, quick);
    c.call(store.settle);                                 // clauses that are removed can wait there for calls that are over
    const slow = c.call(store.allocate, size);
    c.need(slow, none);
    c.goto(have, slow);
    const [x] = c.bind(have), end = endOf(c, x);
    c.loop('rest', [c.add(x, bytes)], ([a], out) => { c.branchOut(c.eq(a, end), out); c.store(a, c.i(INT)); return [c.add(a, 4)]; });
    c.ret(x);
    c.bind(none); c.ret(c.i(0));
  });
  // Put a thing with its hash into its bucket. If there is no room for more buckets, the chains grow longer.
  define('place', (c, d, x) => {
    const { b } = c, n = c.add(c.load(d, HASHED.count), 1), mask = c.load(d, HASHED.mask), grow = c.cold(() => c.label('grow')), ready = c.label('ready');
    c.store(d, n, HASHED.count);
    c.branchOut(b['i32.gt_u'](n, b.select(b['i32.shl'](c.add(mask, 1), c.i(1)), c.i(8), mask)), grow);
    c.goto(ready);
    c.bind(grow);
    const buckets = b.select(b['i32.shl'](c.add(mask, 1), c.i(2)), c.i(32), mask), bytes = b['i32.shl'](buckets, c.i(2)), y = c.call(f.block, c.add(bytes, 8));
    c.need(y, ready);
    const to = c.add(y, 8), from = c.load(d, HASHED.buckets), end = c.add(c.add(from, b['i32.shl'](mask, c.i(2))), 4);
    c.loop('empty', [c.i(0)], ([o], out) => { c.branchOut(c.eq(o, bytes), out); c.store(c.add(to, o), c.i(0)); return [c.add(o, 4)]; });
    c.store(d, to, HASHED.buckets);
    c.store(d, c.add(buckets, -1), HASHED.mask);
    c.loop('bucket', [from], ([a], out) => {
      c.branchOut(c.eq(a, end), out);
      c.loop('item', [c.load(a)], ([x], out) => {
        c.need(x, out);
        const next = c.load(x, ITEM.chain), home = bucket(c, d, c.load(x, ITEM.hash));
        c.store(x, c.load(home), ITEM.chain);
        c.store(home, x);
        return [next];
      });
      return [c.add(a, 4)];
    });
    when(c, mask, () => { c.call(store.release, c.add(from, -8)); });
    c.goto(ready);
    c.bind(ready);
    const home = bucket(c, d, c.load(x, ITEM.hash));
    c.store(x, c.load(home), ITEM.chain);
    c.store(home, x);
    c.ret(c.i(0));
  });
  /** an empty hash table */
  const empty = (c: Emit, d: V) => { c.store(d, c.add(d, HASHED.one), HASHED.buckets); c.store(d, c.i(0), HASHED.mask); c.store(d, c.i(0), HASHED.one); };
  define('clear', (c, d) => {
    when(c, c.load(d, HASHED.mask), () => { c.call(store.release, c.add(c.load(d, HASHED.buckets), -8)); empty(c, d); });
    c.ret(c.i(0));
  });

  // ---------------------------------------------------------------------------------------------- questions and rows
  define('table', (c, goal) => {
    const { b } = c, [thrown, many, large, full] = ['thrown', 'many', 'large', 'full'].map(n => c.cold(() => c.label(n))), h = c.get(G.h), d = c.i(word.goals), S = (s: string) => c.i(symbols.atom(s));
    const mark = c.call(walks().number, goal), found = c.label('found', ['i32']), done = c.label('done', ['i32', 'i32']);
    c.need(mark, thrown);
    const top = c.get(G.tr), n = numberOf(c, mark, many), bytes = b['i32.shl'](n, c.i(3));
    c.branchOut(b['i32.gt_u'](c.add(h, bytes), c.i(LIMIT)), large);
    const hash = c.call(walks().hash, goal, c.i(0));
    c.branchOut(c.word(at.error), thrown);
    search(c, d, hash, x => c.call(walks().same, c.load(x, TABLE.goal), goal), found, thrown);
    // Nothing behind this can fail. So a table that has been made is on the list of open ones, and its evaluation runs.
    const t = kept(c, c.i(4), TABLE.goal, to => c.store(to, goal), full), open = c.word(word.open), order = c.label('order', ['i32']), first = c.label('first'), other = c.label('other');
    c.branch(open, other, first);
    c.bind(first); c.goto(order, c.i(1));
    c.bind(other); c.goto(order, c.add(c.load(open, TABLE.order), 1));
    const [k] = c.bind(order), rows = c.add(t, TABLE.rows);
    empty(c, rows);
    for (const [field, x] of [['hash', hash], ['state', c.i(STATE.open)], ['vars', n], ['rows', c.i(0)], ['first', c.i(0)], ['end', c.add(t, TABLE.first)], ['waiting', c.i(0)], ['turn', c.i(0)], ['agenda', c.i(0)],
      ['below', open], ['order', k], ['outer', c.word(word.leader)], ['base', c.get(G.b)], ['around', c.word(word.running)]] as const) c.store(t, x, TABLE[field]);
    c.call(f.place, d, t);
    for (const w of ['open', 'leader', 'running'] as const) c.setWord(word[w], t);
    c.goto(done, t, S('new'));
    const [x] = c.bind(found);
    c.goto(done, x, b.select(S('complete'), S('open'), c.load(x, TABLE.state)));
    const [t1, s] = c.bind(done), nil = c.i(symbols.constant('[]'));
    c.setWord(word.table, t1);
    c.setWord(word.list, b.select(c.add(h, LIS), nil, n));
    c.loop('variable', [mark, h], ([a, h], out) => {      // the trail has them in order
      c.branchOut(c.eq(a, top), out);
      c.store(h, rt.waits ? b['i32.and'](c.load(a), c.i(-4)) : c.load(a));
      c.store(h, b.select(c.add(h, 8 + LIS), nil, b['i32.lt_u'](c.add(a, 4), top)), 4);
      return [c.add(a, 4), c.add(h, 8)];
    });
    c.set(G.h, c.add(h, bytes));
    c.call(rt.undo, mark);
    c.ret(s);
    c.bind(large); c.call(rt.undo, mark); c.setWord(word.need, bytes); c.ret(c.i(1));
    c.bind(full); c.call(side.full); c.ret(c.i(0));
    c.bind(thrown); c.ret(c.i(0));
    tooMany(c, many);
  });
  define('same', (c, row, list) => {
    const no = c.label('no'), other = c.label('no_or_error', ['i32']);
    elements(c, list, c.add(row, ROW.cells), (y0, a) => {
      const x = c.load(a), y = c.deref(y0), same = c.label('same'), differ = c.label('differ');
      c.branch(c.eq(x, y), same, differ);
      c.bind(differ);
      c.branchOut(c.eq(c.tag(x), IMM), no);
      c.branchOut(c.eq(c.tag(y), IMM), no);
      const n = c.call(walks().same, x, y);
      c.branchOut(c.b['i32.ne'](n, c.i(1)), other, n);
      c.goto(same);
      c.bind(same);
      return c.add(a, 4);
    });
    c.ret(c.i(1));
    c.bind(no); c.ret(c.i(0));
    c.ret(c.bind(other)[0]);
  });
  define('answer', (c, t, list) => {
    const { b } = c, [thrown, many, full] = ['thrown', 'many', 'full'].map(n => c.cold(() => c.label(n))), hashed = c.label('hashed', ['i32', 'i32']), terms = c.label('terms'), known = c.label('known', ['i32']);
    // Most rows have constants only. `mark` is the trail before the variables of the others got numbers, or 0.
    c.goto(hashed, elements(c, list, c.i(0), (x0, h) => { const x = c.deref(x0); c.need(c.eq(c.tag(x), IMM), terms); return mix(c, h, x); }), c.i(0));
    c.bind(terms);
    const m = c.call(walks().number, list);
    c.need(m, thrown);
    numberOf(c, m, many);
    c.goto(hashed, elements(c, list, c.i(0), (x, h) => { const n = c.call(walks().hash, x, h); c.branchOut(c.word(at.error), thrown); return n; }), m);
    const [hash, mark] = c.bind(hashed), rows = c.add(t, TABLE.rows), bytes = b['i32.shl'](c.load(t, TABLE.vars), c.i(2));
    search(c, rows, hash, x => c.call(f.same, x, list), known, thrown);
    const put = (to: V) => { elements(c, list, to, (x, a) => { c.store(a, c.deref(x)); return c.add(a, 4); }); };
    const plain = c.label('plain'), other = c.label('other'), made = c.label('made', ['i32']), done = c.label('done');
    c.branch(mark, other, plain);
    c.bind(plain);
    const r0 = c.call(f.block, c.add(bytes, ROW.cells));
    c.need(r0, full);
    put(c.add(r0, ROW.cells));
    c.goto(made, r0);
    c.bind(other);
    c.goto(made, kept(c, bytes, ROW.cells, put, full));
    const [r] = c.bind(made);
    c.store(r, hash, ROW.hash);
    c.store(r, c.i(0), ROW.next);
    c.store(c.load(t, TABLE.end), r);
    c.store(t, c.add(r, ROW.next), TABLE.end);
    c.call(f.place, rows, r);
    when(c, c.load(t, TABLE.waiting), () => wake(c, t));
    undo(c, mark);
    c.goto(done);
    c.bind(known);
    undo(c, mark);
    c.goto(done);
    c.bind(done); c.ret(c.i(1));
    c.bind(full); c.call(side.full); c.ret(c.i(0));
    c.bind(thrown); c.ret(c.i(0));
    tooMany(c, many);
  });
  /** Goals that wait for this table may be behind now: it goes to the front of the agenda, unless it is there. */
  const wake = (c: Emit, t: V) => {
    c.store(t, c.load(t, TABLE.waiting), TABLE.turn);
    when(c, c.b['i32.eqz'](c.load(t, TABLE.agenda)), () => { c.store(t, c.word(word.agenda), TABLE.agenda); c.setWord(word.agenda, t); });
  };
  // Cells of the store come to the heap. A variable that has a number is a new one there, and those come first.
  define('bring', (c, from, end) => {
    const { b } = c, h = c.get(G.h), [n] = c.loop('number', [c.i(0), from], ([n, a], out) => {
      c.branchOut(c.eq(a, end), out);
      const x = c.load(a), k = b['i32.shr_u'](x, c.i(4));
      return [b.select(k, n, b['i32.and'](isNumber(c, x), b['i32.gt_u'](k, n))), c.add(a, 4)];
    }), to = c.add(h, b['i32.shl'](n, c.i(2))), by = b['i32.sub'](to, from);
    c.loop('variable', [h], ([a], out) => { c.branchOut(c.eq(a, to), out); c.store(a, a); return [c.add(a, 4)]; });
    c.loop('cell', [from], ([a], out) => {
      c.branchOut(c.eq(a, end), out);
      const x = c.load(a), variable = c.add(c.add(h, b['i32.shl'](b['i32.shr_u'](x, c.i(4)), c.i(2))), -4);
      c.store(c.add(a, by), b.select(variable, moved(c, x, by), isNumber(c, x)));
      return [c.add(a, 4)];
    });
    c.set(G.h, c.add(end, by));
    c.ret(to);
  });
  define('question', (c, t) => c.ret(c.load(c.call(f.bring, c.add(t, TABLE.goal), endOf(c, t)))));
  // The evaluation gets terms of its own: nothing that hangs on the variables of the caller runs inside of it.
  define('begin', (c, t) => {
    const { b } = c, first = c.get(G.h), goal = c.call(f.question, t), list = c.get(G.h), end = c.add(first, b['i32.shl'](c.load(t, TABLE.vars), c.i(2))), nil = c.i(symbols.constant('[]'));
    c.setWord(word.list, b.select(c.add(list, LIS), nil, c.load(t, TABLE.vars)));
    c.set(G.h, c.loop('variable', [first, list], ([a, h], out) => {
      c.branchOut(c.eq(a, end), out);
      c.store(h, a);
      c.store(h, b.select(c.add(h, 8 + LIS), nil, b['i32.lt_u'](c.add(a, 4), end)), 4);
      return [c.add(a, 4), c.add(h, 8)];
    })[1]);
    c.ret(goal);
  });
  define('take', (c, row, list) => {
    const from = c.add(row, ROW.cells), terms = c.label('terms');
    const bind = (list: V, first: V, value: (a: V) => V) => { elements(c, list, first, (x, a) => { c.assign(c.deref(x), value(a)); return c.add(a, 4); }); };
    // Constants need no room in the heap. The variables get them as they stand in the store, if there is no other cell.
    elements(c, list, from, (_, a) => { const x = c.load(a); c.need(c.eq(c.tag(x), IMM), terms); c.branchOut(isNumber(c, x), terms); return c.add(a, 4); });
    bind(list, from, a => c.load(a));
    c.ret(c.i(0));
    c.bind(terms);
    bind(list, c.call(f.bring, from, endOf(c, row)), a => c.load(a));
    c.ret(c.i(0));
  });

  // ---------------------------------------------------------------------------------------------- goals that wait
  define('suspend', (c, t, list) => {
    const { b } = c, [refused, large, full, thrown] = ['refused', 'large', 'full', 'thrown'].map(n => c.cold(() => c.label(n))), h = c.get(G.h), size = (x: V) => b['i32.shl'](c.load(x, REC.size), c.i(1));
    const stop = c.call(captured.evaluation), into = c.word(word.table), row = c.word(word.list), order = c.load(t, TABLE.order);
    c.branchOut(c.word(word.rest), refused);
    c.branchOut(b['i32.gt_u'](c.add(h, c.word(word.need)), c.i(LIMIT)), large);
    const frames = c.call(captured.frames, stop);
    c.set(G.h, h);                                        // the frames go to the store, and nobody needs them here
    const w = kept(c, c.i(12), WAIT.cells, to => [list, frames, row].forEach((x, i) => c.store(to, x, 4 * i)), full);
    for (const [field, x] of [['next', c.load(t, TABLE.waiting)], ['cursor', c.add(t, TABLE.first)], ['into', into]] as const) c.store(w, x, WAIT[field]);
    c.store(t, w, TABLE.waiting);
    count(c, word.waits);
    // All groups down to the one of this table become one: its members may need rows of each other.
    const [leader] = c.loop('leader', [c.word(word.leader)], ([x], out) => { c.need(b['i32.gt_u'](c.load(x, TABLE.order), order), out); return [c.load(x, TABLE.outer)]; });
    c.setWord(word.leader, leader);
    when(c, c.load(t, TABLE.first), () => wake(c, t));
    c.ret(c.i(1));
    c.bind(refused);
    const bytes = c.add(size(t), size(into));
    c.setWord(word.need, bytes);
    c.branchOut(b['i32.gt_u'](c.add(h, bytes), c.i(LIMIT)), large);
    const asked = c.call(f.question, t), needed = c.call(f.question, into);
    raise(c, side, c.i(symbols.functor('incomplete_table', 2)), asked, needed);
    c.goto(thrown);
    c.bind(thrown); c.ret(c.i(0));
    c.bind(large); c.ret(c.i(3));
    c.bind(full); c.call(side.full); c.ret(c.i(0));
  });
  /** the first table on the agenda, if `t` leads and is not younger */
  const next = (c: Emit, t: V, none: Label): V => {
    const x = c.word(word.agenda);
    c.need(c.eq(c.word(word.leader), t), none);
    c.branchOut(c.eq(x, 1), none);
    c.branchOut(c.b['i32.lt_u'](c.load(x, TABLE.order), c.load(t, TABLE.order)), none);
    return x;
  };
  define('more', (c, t) => { const none = c.label('none'); next(c, t, none); c.ret(c.i(1)); c.bind(none); c.ret(c.i(0)); });
  define('behind', (c, t) => {
    const none = c.label('none'), found = c.label('found', ['i32', 'i32']);
    c.loop('table', [], (_, out) => {
      const x = next(c, t, out);
      c.loop('goal', [c.load(x, TABLE.turn)], ([w], out) => {
        c.need(w, out);
        count(c, word.steps);
        c.branchOut(c.load(c.load(w, WAIT.cursor)), found, x, w);
        return [c.load(w, WAIT.next)];
      });
      c.setWord(word.agenda, c.load(x, TABLE.agenda));
      c.store(x, c.i(0), TABLE.agenda);
      return [];
    });
    c.goto(none);
    const [x, w] = c.bind(found);
    c.store(x, w, TABLE.turn);
    c.ret(w);
    c.bind(none); c.ret(c.i(0));
  });
  define('waiting', (c, w) => { count(c, word.brought); c.ret(c.call(f.bring, c.add(w, WAIT.cells), endOf(c, w))); });
  define('give', (c, w, list) => {
    const r = c.load(c.load(w, WAIT.cursor));
    c.store(w, c.add(r, ROW.next), WAIT.cursor);
    count(c, word.handed);
    c.ret(c.call(f.take, r, list));
  });

  // ---------------------------------------------------------------------------------------------- the end of a table
  /** Give back the blocks of a list, as long as `goes` holds. The rest of the list. */
  const release = (c: Emit, first: V, link: number, goes: (x: V, out: Label) => void = () => {}): V => c.loop('block', [first], ([x], out) => {
    c.need(x, out);
    goes(x, out);
    const next = c.load(x, link);
    c.call(store.release, x);
    return [next];
  })[0];
  define('complete', (c, t) => {
    c.loop('table', [c.word(word.open)], ([x], out) => {
      c.store(x, c.i(STATE.complete), TABLE.state);
      release(c, c.load(x, TABLE.waiting), WAIT.next);
      c.store(x, c.i(0), TABLE.waiting);
      c.call(f.clear, c.add(x, TABLE.rows));
      c.branchOut(c.eq(x, t), out);
      return [c.load(x, TABLE.below)];
    });
    c.setWord(word.open, c.load(t, TABLE.below));
    c.setWord(word.leader, c.load(t, TABLE.outer));
    c.setWord(word.running, c.load(t, TABLE.around));
    c.ret(c.i(0));
  });
  // Take a question out of its bucket.
  define('forget', (c, t) => {
    const d = c.i(word.goals), [a] = c.loop('chain', [bucket(c, d, c.load(t, TABLE.hash))], ([a], out) => { const x = c.load(a); c.branchOut(c.eq(x, t), out); return [c.add(x, TABLE.chain)]; });
    c.store(a, c.load(t, TABLE.chain));
    c.store(d, c.add(c.load(d, HASHED.count), -1), HASHED.count);
    c.ret(c.i(0));
  });
  define('free', (c, t) => {
    release(c, c.load(t, TABLE.first), ROW.next);
    release(c, c.load(t, TABLE.waiting), WAIT.next);
    c.call(f.clear, c.add(t, TABLE.rows));
    c.ret(c.call(store.release, t));
  });
  define('abandon', (c, choice) => {
    const { b } = c, done = c.label('done');
    const [running, oldest] = c.loop('evaluation', [c.word(word.running), c.i(0)], ([x, oldest], out) => {
      void oldest;
      c.need(x, out);
      c.branchOut(b['i32.lt_u'](c.load(x, TABLE.base), choice), out);
      return [c.load(x, TABLE.around), x];
    });
    c.need(oldest, done);
    const order = c.load(oldest, TABLE.order), stays = (x: V) => b['i32.lt_u'](c.load(x, TABLE.order), order);
    c.setWord(word.running, running);
    c.setWord(word.leader, c.loop('leader', [c.word(word.leader)], ([x], out) => { c.need(x, out); c.branchOut(stays(x), out); return [c.load(x, TABLE.outer)]; })[0]);
    c.loop('agenda', [c.i(word.agenda)], ([a], out) => {  // `a` has the address of a table, or 1
      const x = c.load(a), keep = c.label('keep'), drop = c.label('drop'), next = c.label('next', ['i32']);
      c.branchOut(c.eq(x, 1), out);
      c.branch(stays(x), keep, drop);
      c.bind(keep); c.goto(next, c.add(x, TABLE.agenda));
      c.bind(drop); c.store(a, c.load(x, TABLE.agenda)); c.goto(next, a);
      return [...c.bind(next)];
    });
    // Goals that work for a table which goes came after all others. The word `into` is read before that table is given back.
    c.loop('older', [c.load(oldest, TABLE.below)], ([x], out) => {
      c.need(x, out);
      const rest = release(c, c.load(x, TABLE.waiting), WAIT.next, (w, out) => c.branchOut(stays(c.load(w, WAIT.into)), out));
      c.store(x, rest, TABLE.waiting);
      c.store(x, rest, TABLE.turn);
      return [c.load(x, TABLE.below)];
    });
    c.setWord(word.open, c.loop('table', [c.word(word.open)], ([x], out) => {
      c.need(x, out);
      c.branchOut(stays(x), out);
      const next = c.load(x, TABLE.below);
      c.call(f.forget, x);
      c.call(f.free, x);
      return [next];
    })[0]);
    c.goto(done);
    c.bind(done); c.ret(c.i(0));
  });
  // A call that reads the rows of a table has left a choice point of '$row'/3 behind, whose last argument is the table.
  define('abolish', c => {
    const { b } = c, d = c.i(word.goals), first = c.load(d, HASHED.buckets), end = c.add(c.add(first, b['i32.shl'](c.load(d, HASHED.mask), c.i(2))), 4);
    c.loop('bucket', [first], ([a], out) => {
      c.branchOut(c.eq(a, end), out);
      c.loop('table', [c.load(a)], ([x], out) => {
        c.need(x, out);
        const next = c.load(x, TABLE.chain);
        when(c, c.load(x, TABLE.state), () => {
          c.call(f.forget, x);
          c.store(x, c.i(STATE.old), TABLE.state);
          c.store(x, c.word(word.old), TABLE.chain);
          c.setWord(word.old, x);
        });
        return [next];
      });
      return [c.add(a, 4)];
    });
    c.loop('choice', [c.get(G.b)], ([x], out) => {
      const record = c.load(c.add(b['i32.shl'](c.load(x, CHOICE.alt), c.i(2)), at.info));
      c.branchOut(c.eq(x, at.choice), out);
      when(c, c.eq(c.load(record, FRAME.kind), KIND.rows), () => c.store(unboxed(c, c.load(x, -12)), c.i(STATE.read), TABLE.state));
      return [c.add(b['i32.sub'](x, c.load(record)), -CHOICE.size)];
    });
    c.setWord(word.old, c.loop('old', [c.word(word.old), c.i(0)], ([x, kept], out) => {
      c.need(x, out);
      const next = c.load(x, TABLE.chain), read = c.label('read'), free = c.label('free'), done = c.label('done', ['i32']);
      c.branch(c.eq(c.load(x, TABLE.state), STATE.read), read, free);
      c.bind(read);
      c.store(x, c.i(STATE.old), TABLE.state);
      c.store(x, kept, TABLE.chain);
      c.goto(done, x);
      c.bind(free); c.call(f.free, x); c.goto(done, kept);
      const [now] = c.bind(done);
      return [next, now];
    })[1]);
    c.ret(c.i(0));
  });
  return f;
}
/** the words behind the arguments when a run begins */
export const begin = (c: Emit, at: ReturnType<typeof areas>): void => {
  for (const [name, offset] of Object.entries(TABLES)) if (name !== 'slots') c.setWord(at.tables + offset, c.i(name === 'agenda' ? 1 : 0));
  const d = at.tables + TABLES.goals;
  for (const [offset, x] of [[HASHED.count, 0], [HASHED.buckets, d + HASHED.one], [HASHED.mask, 0], [HASHED.one, 0]]) c.setWord(d + offset, c.i(x));
};
