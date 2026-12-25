// Clauses that a program can change. They are terms in an area of their own, the store: copies that lead to nothing outside of
// themselves, so the collector does not look at them. A call sees the clauses that were there when it began. A clause that is
// removed is given back when no call can read it any more, by the next call or removal. Which calls still read is known from a stack of readers
// (Section 6 of the guide in CTK-PROLOG-003).
import type { AnyValue as V } from '@go-go-golems/compiler-toolkit';
import type { Label, ProgramBuilder } from '@go-go-golems/ctk-mid';
import { IMM, INT, LIS, REF, STR } from './cells.ts';
import type { Clause, Symbols, Term, Var } from './cells.ts';
import { args, asBody, isList } from './clauses.ts';
import { SourceError } from './errors.ts';
import { split } from './link.ts';
import { boxed, G, library, unboxed } from './machine.ts';
import type { areas, Emit, Runtime } from './machine.ts';

type Areas = ReturnType<typeof areas>;
/** the lower 56 bits of a number of changes, as two integers of the program */
const time = (c: Emit, p: V): V[] => {
  const { b } = c, low = c.load(p), high = c.load(p, 4);
  return [low, b['i32.or'](b['i32.shl'](high, c.i(4)), b['i32.shr_u'](low, c.i(28)))].map(x => b['i32.or'](b['i32.shl'](x, c.i(4)), c.i(INT)));
};
/** [L, H|P] at h: the number of changes so far, and the address of a PROC */
export function moment(c: Emit, at: Areas, h: V, proc: V): V {
  const [low, high] = time(c, c.i(at.store + STORE.now));
  for (const [i, x] of [low, c.add(h, 8 + LIS), high, boxed(c, proc)].entries()) c.store(h, x, 4 * i);
  return c.add(h, LIS);
}
/**
 * What the store knows about a predicate: 0 if it does not exist, 1 if it can change, 2 if it cannot; its first clause that is
 * not removed; its last record; and the newest call that can come back for more clauses. There is one for each row of the
 * symbol table, at the same distance from the first one.
 */
export const PROC = { kind: 0, first: 4, last: 8, reader: 12, size: 16 };
/** The area begins with the number of changes so far, the end of the readers, a bit for each list of free blocks that is not empty, and these lists. */
export const STORE = { now: 0, readers: 8, classes: 12, lists: 16, blocks: 144 };
/**
 * Then come blocks without gaps between them. A block knows its bytes, + 1 if it is used, and the block to its left. A used one
 * is a clause: its neighbours in the predicate, the changes that added and removed it, the kind of its first argument, its
 * PROC, the next clause that waits for the same reader, the bytes of the copy, and the copy: two cells for the head and the
 * body, and their blocks. A free one has its neighbours in the list of its size at `next` and `prev`.
 */
export const REC = { size: 0, left: 4, next: 8, prev: 12, born: 16, died: 24, key: 32, proc: 36, wait: 40, bytes: 44, copy: 48 };
/**
 * A call that has left a choice point behind and can come back for the next clause: the number of changes when it began; the
 * address of its choice point, and the word `alt` there; its PROC; the next older reader of the predicate; one that is much
 * older; how many there are up to this one; and removed clauses that go when this reader is gone.
 */
export const READER = { now: 0, choice: 8, alt: 12, proc: 16, before: 20, jump: 24, depth: 28, waiting: 32, size: 40 };
/** the smallest block that can be free */
const LEAST = 16;

export interface Store {
  /** (goal) -> the first clause that the goal can match, for a new call that is described at the end of the readers; or 0 */
  first: number;
  /** (clause, reader, goal) -> the next one for this call; or 0 */
  next: number;
  /** (reader) -> 0: the newest choice point belongs to this call */
  open: number;
  /** (clause) -> the distance from its place in the store to its copy, which is at the top of the heap now */
  bring: number;
  /** (head, body, at the end?) -> 1; or 0 if there is no room, and the error is thrown. The predicate can change */
  insert: number;
  /** (clause) -> 0: it is removed, if no other goal was faster */
  erase: number;
  /** (address, [L, H|P] of `moment`) -> 1 if the clause that was at this address at that moment has not been given back; or 0. Only if goals can wait */
  still: number;
  /** (goal) -> the address of its PROC */
  proc: number;

  settle: number; pop: number; drop: number; visible: number; key: number; allocate: number; release: number; link: number; unlink: number;
}

/**
 * `row`: the function that finds the row of a goal in the symbol table. `index`: pass over the clauses that the first argument
 * rules out. `stress`: overwrite what is given back, such that a later use shows.
 */
export function store(p: ProgramBuilder, rt: Runtime, at: Areas, goals: { readonly row: number }, side: { readonly copy: number; readonly full: number }, { index, stress }: { index: boolean; stress: boolean }): Store {
  const { f, define } = library<Store>(p, rt, {
    first: ['$first_clause', 1], next: ['$next_clause', 3], open: ['$open', 1], bring: ['$bring', 1], insert: ['$insert', 3], erase: ['$erase', 1], still: ['$still', 2], proc: ['$proc', 1],
    settle: ['$settle', 0], pop: ['$pop', 1], drop: ['$drop', 1], visible: ['$visible', 3], key: ['$key', 1], allocate: ['$allocate', 1], release: ['$release', 1], link: ['$link', 2], unlink: ['$unlink', 1],
  });
  const NOW = at.store + STORE.now, READERS = at.store + STORE.readers, CLASSES = at.store + STORE.classes;
  const long = (c: Emit, p: V, offset: number): V => c.b['i64.load'](p, { offset, align: 3 }), setLong = (c: Emit, p: V, v: V, offset: number) => c.b['i64.store'](p, v, { offset, align: 3 });
  const tick = (c: Emit): V => { const now = c.b['i64.add'](long(c, c.i(NOW), 0), c.b['i64.const'](1n)); setLong(c, c.i(NOW), now, 0); return now; };
  const kind = (c: Emit, goal: V): V => index ? c.call(f.key, goal) : c.i(0);
  const spoil = (c: Emit, from: V, end: V) => { if (stress) c.loop('spoil', [from], ([a], out) => { c.branchOut(c.eq(a, end), out); c.store(a, c.i(-1)); return [c.add(a, 4)]; }); };
  const never = (c: Emit) => c.b['i64.const'](-1n);
  const when = (c: Emit, x: V, yes: () => void, no = () => {}) => {
    const [l, m, done] = ['then', 'else', 'done'].map(n => c.label(n));
    c.branch(x, l, m);
    c.bind(l); yes(); c.goto(done);
    c.bind(m); no(); c.goto(done);
    c.bind(done);
  };

  define('proc', (c, goal) => c.ret(c.add(c.call(goals.row, goal), at.procs - at.symbols)));
  // The cell of a constant, the functor of a structure, 2 for a list, and 0 if any clause can match.
  define('key', (c, goal) => {
    const { b } = c, any = c.label('any'), tag = c.tag(goal);
    c.branchOut(c.eq(tag, IMM), any);
    const x = c.deref(c.load(b.select(c.add(goal, -LIS), c.add(goal, 4 - STR), c.eq(tag, LIS)))), str = c.label('structure'), other = c.label('other');
    c.branch(c.eq(c.tag(x), STR), str, other);
    c.bind(str); c.ret(c.load(x, -STR));
    c.bind(other);
    c.branchOut(c.eq(c.tag(x), REF), any);
    c.ret(b.select(c.i(LIS), x, c.eq(c.tag(x), LIS)));
    c.bind(any); c.ret(c.i(0));
  });
  define('visible', (c, first, reader, key) => {
    const { b } = c, now = long(c, reader, READER.now);
    const [r] = c.loop('clause', [first], ([r], out) => {
      c.need(r, out);
      const other = c.load(r, REC.key), may = b['i32.or'](b['i32.or'](b['i32.eqz'](key), b['i32.eqz'](other)), c.eq(key, other));
      c.branchOut(b['i32.and'](b['i32.and'](b['i64.le_u'](long(c, r, REC.born), now), b['i64.lt_u'](now, long(c, r, REC.died))), may), out);
      return [c.load(r, REC.next)];
    });
    c.ret(r);
  });

  // ---------------------------------------------------------------------------------------------- calls that read
  define('first', (c, goal0) => {
    const { b } = c, no = c.label('no'), goal = c.deref(goal0);
    c.need(c.tag(goal), no);
    c.branchOut(c.eq(b['i32.and'](goal, c.i(15)), INT), no);
    const proc = c.call(f.proc, goal);
    c.need(c.eq(c.load(proc, PROC.kind), 1), no);
    c.call(f.settle);
    const reader = c.word(READERS);
    setLong(c, reader, long(c, c.i(NOW), 0), READER.now);
    c.store(reader, proc, READER.proc);
    c.ret(c.call(f.visible, c.load(proc, PROC.first), reader, kind(c, goal)));
    c.bind(no); c.ret(c.i(0));
  });
  define('next', (c, r, reader, goal) => c.ret(c.call(f.visible, c.load(r, REC.next), reader, kind(c, c.deref(goal)))));

  // If the call goes on with its next clause, it keeps its reader, and with it what waits for it: that can be the clause which it reads now.
  // Newer readers are over then, and `settle` will find them.
  define('open', (c, reader) => {
    const { b } = c, choice = c.get(G.b);
    when(c, c.eq(reader, c.word(READERS)), () => {
      const proc = c.load(reader, READER.proc), before = c.load(proc, PROC.reader), done = c.label('jump', ['i32', 'i32']), first = c.label('first'), other = c.label('other');
      const depthOf = (x: V) => { const depth = c.label('depth', ['i32']); c.branchOut(b['i32.eqz'](x), depth, c.i(0)); c.goto(depth, c.load(x, READER.depth)); return c.bind(depth)[0]; };
      c.branch(before, other, first);
      c.bind(first); c.goto(done, c.i(0), c.i(1));
      c.bind(other);
      // Links over many readers, such that a search takes the logarithm of their number (Myers 1983).
      const depth = c.load(before, READER.depth), jump = c.load(before, READER.jump), far = c.label('far'), near = c.label('near');
      c.need(jump, near);
      const there = c.load(jump, READER.depth), further = c.load(jump, READER.jump);
      c.branch(c.eq(b['i32.sub'](depth, there), b['i32.sub'](there, depthOf(further))), far, near);
      c.bind(far); c.goto(done, further, c.add(depth, 1));
      c.bind(near); c.goto(done, before, c.add(depth, 1));
      const [to, n] = c.bind(done);
      for (const [x, o] of [[before, READER.before], [to, READER.jump], [n, READER.depth], [c.i(0), READER.waiting]] as const) c.store(reader, x, o);
      c.store(proc, reader, PROC.reader);
      c.setWord(READERS, c.add(reader, READER.size));
    });
    c.store(reader, choice, READER.choice);
    c.store(reader, c.load(choice), READER.alt);
    c.ret(c.i(0));
  });
  // Forget the readers whose choice point is gone: they are the newest ones.
  define('settle', c => {
    c.loop('reader', [], (_, out) => {
      const end = c.word(READERS), last = c.add(end, -READER.size), over = c.label('over'), below = c.label('below');
      c.branchOut(c.eq(end, at.readers), out);
      const choice = c.load(last, READER.choice);
      c.branch(c.b['i32.gt_u'](choice, c.get(G.b)), over, below);
      c.bind(below);
      c.branchOut(c.eq(c.load(choice), c.load(last, READER.alt)), out);
      c.goto(over);
      c.bind(over);
      c.call(f.pop, last);
      return [];
    });
    c.ret(c.i(0));
  });
  define('pop', (c, reader) => {
    c.store(c.load(reader, READER.proc), c.load(reader, READER.before), PROC.reader);
    c.setWord(READERS, reader);
    c.loop('waiting', [c.load(reader, READER.waiting)], ([r], out) => {
      c.need(r, out);
      const next = c.load(r, REC.wait);
      c.call(f.drop, r);
      return [next];
    });
    spoil(c, reader, c.add(reader, READER.size));
    c.ret(c.i(0));
  });

  // ---------------------------------------------------------------------------------------------- changes
  /** the cells of a copy, at another place */
  const move = (c: Emit, from: V, end: V, by: V) => c.loop('cell', [from], ([a], out) => {
    c.branchOut(c.eq(a, end), out);
    const x = c.load(a);
    c.store(c.add(a, by), c.b.select(x, c.add(x, by), c.eq(c.tag(x), IMM)));
    return [c.add(a, 4)];
  });
  define('bring', (c, r) => {
    const from = c.add(r, REC.copy + 8), end = c.add(c.add(r, REC.copy), c.load(r, REC.bytes)), by = c.b['i32.sub'](c.get(G.h), from);
    move(c, from, end, by);
    c.set(G.h, c.add(end, by));
    c.ret(by);
  });
  // The size of a copy is not known before it is made. So it is made at the end of the side area, and moved. What can fail comes first.
  define('insert', (c, head, body, atEnd) => {
    const { b } = c, start = c.word(at.side), full = c.cold(() => c.label('full')), have = c.label('have', ['i32']);
    c.need(c.call(side.copy, head, body), full);
    const bytes = b['i32.sub'](c.word(at.side), start), size = b['i32.and'](c.add(bytes, REC.copy + 7), c.i(-8));
    c.setWord(at.side, start);
    const quick = c.call(f.allocate, size);
    c.branchOut(quick, have, quick);
    c.call(f.settle);
    const slow = c.call(f.allocate, size);
    c.need(slow, full);
    c.goto(have, slow);
    const [r] = c.bind(have), by = b['i32.sub'](c.add(r, REC.copy), start), goal = c.deref(head), proc = c.call(f.proc, goal);
    move(c, start, c.add(start, bytes), by);
    c.store(proc, c.i(1), PROC.kind);
    setLong(c, r, tick(c), REC.born);
    setLong(c, r, never(c), REC.died);
    for (const [x, o] of [[c.call(f.key, goal), REC.key], [proc, REC.proc], [bytes, REC.bytes]] as const) c.store(r, x, o);
    // A new first clause stands directly in front of the first one that is not removed. Calls that stand further in front do not see it.
    const first = c.load(proc, PROC.first), front = c.label('front'), end = c.label('end'), done = c.label('done');
    c.branch(b['i32.or'](atEnd, b['i32.eqz'](first)), end, front);
    c.bind(front);
    const prev = c.load(first, REC.prev);
    c.store(r, first, REC.next);
    c.store(r, prev, REC.prev);
    when(c, prev, () => c.store(prev, r, REC.next));
    c.store(first, r, REC.prev);
    c.store(proc, r, PROC.first);
    c.goto(done);
    c.bind(end);
    const last = c.load(proc, PROC.last);
    c.store(r, c.i(0), REC.next);
    c.store(r, last, REC.prev);
    when(c, last, () => c.store(last, r, REC.next));
    c.store(proc, r, PROC.last);
    when(c, first, () => {}, () => c.store(proc, r, PROC.first));
    c.goto(done);
    c.bind(done);
    c.ret(c.i(1));
    c.bind(full);
    c.call(side.full);
    c.ret(c.i(0));
  });

  // Every call that reads now began before this change. So those that can read the clause are the newest ones, down to one that
  // began after the clause was added. That one goes last, and the clause with it. A clause that is removed already may wait for a
  // reader that is over, and `settle` would give it back: so that is asked first.
  define('erase', (c, r) => {
    const { b } = c, done = c.label('done'), now = c.label('now'), proc = c.load(r, REC.proc), born = long(c, r, REC.born);
    c.branchOut(b['i64.ne'](long(c, r, REC.died), never(c)), done);
    setLong(c, r, tick(c), REC.died);
    when(c, c.eq(c.load(proc, PROC.first), r), () => {
      const [next] = c.loop('removed', [c.load(r, REC.next)], ([x], out) => { c.need(x, out); c.branchOut(b['i64.eq'](long(c, x, REC.died), never(c)), out); return [c.load(x, REC.next)]; });
      c.store(proc, next, PROC.first);
    });
    c.call(f.settle);
    /** go on if x is a reader that began after the clause was added */
    const reads = (x: V, no: Label) => { c.need(x, no); c.need(b['i64.ge_u'](long(c, x, READER.now), born), no); };
    const newest = c.load(proc, PROC.reader);
    reads(newest, now);
    const [oldest] = c.loop('older', [newest], ([x], out) => {
      const next = c.label('next', ['i32']), step = c.label('step'), jump = c.load(x, READER.jump), before = c.load(x, READER.before);
      reads(jump, step);
      c.goto(next, jump);
      c.bind(step);
      reads(before, out);
      c.goto(next, before);
      return [...c.bind(next)];
    });
    c.store(r, c.load(oldest, READER.waiting), REC.wait);
    c.store(oldest, r, READER.waiting);
    c.goto(done);
    c.bind(now); c.call(f.drop, r); c.goto(done);
    c.bind(done); c.ret(c.i(0));
  });
  // The number of changes is unique. So nothing has happened if it is the same, and otherwise the clause is in the list of its
  // predicate, at this address and older than that moment. A block that was used again has a younger one.
  define('still', (c, r, moment) => {
    const { b } = c, rest = b['i32.sub'](c.load(moment, 4 - LIS), c.i(LIS)), then = [c.load(moment, -LIS), c.load(rest)], same = c.label('same'), gone = c.label('gone');
    const [low, high] = time(c, c.i(NOW));
    c.branchOut(b['i32.and'](c.eq(low, then[0]), c.eq(high, then[1])), same);
    const [x] = c.loop('clause', [c.load(unboxed(c, c.load(rest, 4)), PROC.first)], ([x], out) => { c.need(x, out); c.branchOut(c.eq(x, r), out); return [c.load(x, REC.next)]; });
    c.need(x, gone);
    const born = time(c, c.add(x, REC.born));
    c.branch(b['i32.or'](b['i32.lt_u'](born[1], then[1]), b['i32.and'](c.eq(born[1], then[1]), b['i32.le_u'](born[0], then[0]))), same, gone);
    c.bind(same); c.ret(c.i(1));
    c.bind(gone); c.ret(c.i(0));
  });
  define('drop', (c, r) => {
    const next = c.load(r, REC.next), prev = c.load(r, REC.prev);
    when(c, prev, () => c.store(prev, next, REC.next));
    when(c, next, () => c.store(next, prev, REC.prev), () => c.store(c.load(r, REC.proc), prev, PROC.last));
    c.ret(c.call(f.release, r));
  });

  // ---------------------------------------------------------------------------------------------- blocks
  const isUsed = (c: Emit, x: V) => c.b['i32.and'](c.load(x, REC.size), c.i(1)), classOf = (c: Emit, n: V) => c.b['i32.sub'](c.i(31), c.b['i32.clz'](n));
  const listOf = (c: Emit, k: V) => c.add(c.b['i32.shl'](k, c.i(2)), at.store + STORE.lists), bit = (c: Emit, k: V) => c.b['i32.shl'](c.i(1), k);
  define('link', (c, x, n) => {
    const k = classOf(c, n), list = listOf(c, k), first = c.load(list);
    c.store(x, n, REC.size);
    c.store(x, first, REC.next);
    c.store(x, c.i(0), REC.prev);
    when(c, first, () => c.store(first, x, REC.prev));
    c.store(list, x);
    c.setWord(CLASSES, c.b['i32.or'](c.word(CLASSES), bit(c, k)));
    c.ret(c.i(0));
  });
  define('unlink', (c, x) => {
    const k = classOf(c, c.load(x, REC.size)), next = c.load(x, REC.next), prev = c.load(x, REC.prev);
    when(c, next, () => c.store(next, prev, REC.prev));
    when(c, prev, () => c.store(prev, next, REC.next), () => {
      c.store(listOf(c, k), next);
      when(c, next, () => {}, () => c.setWord(CLASSES, c.b['i32.xor'](c.word(CLASSES), bit(c, k))));
    });
    c.ret(c.i(0));
  });
  // Every block of a larger class fits. Those of the own class are looked at one by one only if there is no larger one.
  define('allocate', (c, n) => {
    const { b } = c, k = classOf(c, n), take = c.label('take', ['i32']), other = c.label('other'), larger = c.label('larger'), search = c.label('search'), none = c.label('none');
    const first = c.load(listOf(c, k)), fits = (x: V) => b['i32.ge_u'](c.load(x, REC.size), n);
    c.need(first, other);
    c.branchOut(fits(first), take, first);
    c.goto(other);
    c.bind(other);
    const classes = b['i32.and'](c.word(CLASSES), b['i32.shl'](c.i(-2), k));
    c.branch(classes, larger, search);
    c.bind(larger);
    c.goto(take, c.load(listOf(c, b['i32.ctz'](classes))));
    c.bind(search);
    c.loop('block', [first], ([x], out) => { c.need(x, out); c.branchOut(fits(x), take, x); return [c.load(x, REC.next)]; });
    c.goto(none);
    c.bind(none); c.ret(c.i(0));
    const [x] = c.bind(take), size = c.load(x, REC.size), rest = b['i32.sub'](size, n);
    c.call(f.unlink, x);
    when(c, b['i32.ge_u'](rest, c.i(LEAST)), () => {
      const y = c.add(x, n);
      c.store(x, c.add(n, 1), REC.size);
      c.store(y, x, REC.left);
      c.store(c.add(y, rest), y, REC.left);
      c.call(f.link, y, rest);
    }, () => c.store(x, c.add(size, 1), REC.size));
    c.ret(x);
  });
  // Two free blocks never stand side by side.
  define('release', (c, x) => {
    const { b } = c, right = c.label('right', ['i32']), left = c.label('left', ['i32', 'i32']), size = c.add(c.load(x, REC.size), -1), y = c.add(x, size), z = c.load(x, REC.left);
    spoil(c, c.add(x, LEAST), y);
    c.branchOut(isUsed(c, y), right, size);
    const more = c.load(y, REC.size);
    c.call(f.unlink, y);
    c.goto(right, c.add(size, more));
    const [n] = c.bind(right);
    c.branchOut(b['i32.eqz'](z), left, x, n);
    c.branchOut(isUsed(c, z), left, x, n);
    const before = c.load(z, REC.size);
    c.call(f.unlink, z);
    c.goto(left, z, c.add(n, before));
    const [start, all] = c.bind(left);
    c.store(c.add(start, all), start, REC.left);
    c.ret(c.call(f.link, start, all));
  });
  return f;
}

/**
 * The store with the clauses of a program text, and what it knows about the names, both as they are when a run begins.
 * `fixed`: the predicates that cannot change. Each gets a row in the symbol table. `procs` counts on all other names to be there, too.
 */
export function image(clauses: ReadonlyMap<string, readonly Clause[]>, fixed: ReadonlySet<string>, symbols: Symbols, at: Areas): { store: Uint8Array; procs(): Uint8Array } {
  const words: number[] = Array(STORE.blocks / 4).fill(0), address = (i: number) => at.store + 4 * i, known = new Map<string, number[]>();
  for (const key of fixed) { const { name, arity } = split(key); symbols.intern(name, arity); }
  let left = 0;
  for (const [key, list] of clauses) {
    const { name, arity } = split(key), proc = at.procs + PROC.size * symbols.intern(name, arity);
    let first = 0, last = 0;
    for (const { head, body, at: place } of list) {
      const i = words.length, copy = i + REC.copy / 4, x = address(i), vars = new Map<Var, number>();
      words.push(...Array(REC.copy / 4 + 2).fill(0));
      try {
        // the terms that still have to be written, with their places
        for (const work: [Term, number][] = [[asBody(body), copy + 1], [head, copy]]; work.length;) {
          const [t, k] = work.pop()!;
          if (t.type === 'var') { if (!vars.has(t)) vars.set(t, address(k)); words[k] = vars.get(t)!; }
          else if (t.type === 'con') words[k] = symbols.constant(t.value);
          else {
            words[k] = address(words.length) + (isList(t) ? LIS : STR);
            if (!isList(t)) words.push(symbols.functor(t.name, t.args.length));
            const from = words.length;
            words.push(...t.args.map(() => 0));
            for (let n = t.args.length; n--;) work.push([t.args[n], from + n]);
          }
        }
      } catch (e) { throw e instanceof SourceError && place ? new SourceError(e.message, place) : e; }
      const bytes = 4 * (words.length - copy), a = args(head)[0];
      if (words.length % 2) words.push(0);
      const kind = !a || a.type === 'var' ? 0 : a.type === 'con' ? symbols.constant(a.value) : isList(a) ? LIS : symbols.functor(a.name, a.args.length);
      for (const [field, value] of [['size', 4 * (words.length - i) + 1], ['left', left], ['prev', last], ['died', -1], ['key', kind], ['proc', proc], ['bytes', bytes]] as const) words[i + REC[field] / 4] = value;
      words[i + REC.died / 4 + 1] = -1;
      if (last) words[(last - at.store + REC.next) / 4] = x;
      first ||= x;
      last = left = x;
    }
    known.set(key, [1, first, last, 0]);
  }
  const free = address(words.length), size = at.readers - LAST - free, k = 31 - Math.clz32(size);
  if (size < LEAST) throw Error(`the clauses that can change need ${4 * words.length} bytes: more than storeBytes has room for`);
  words[STORE.readers / 4] = at.readers;
  words[STORE.classes / 4] = 1 << k;
  words[STORE.lists / 4 + k] = free;
  words.push(size, left, 0, 0);
  return {
    store: new Uint8Array(new Int32Array(words).buffer),
    procs() {
      const procs = new Int32Array(symbols.names.length * PROC.size / 4);
      symbols.names.forEach(({ name, arity }, n) => { const key = `${name}/${arity}`; procs.set(known.get(key) ?? [fixed.has(key) ? 2 : 0], n * PROC.size / 4); });
      return new Uint8Array(procs.buffer);
    },
  };
}
/** bytes of the block at the end of the area, which is always used, and of the free one at the end of the image */
export const LAST = 8, FREE = LEAST;
