// Garbage collection: mark the cells that the run can still read, count them, and slide them together. The cells keep
// their order, because an address says how old a variable is, and the top of the heap in a choice point where a run goes back to.
import type { AnyValue as V } from '@go-go-golems/compiler-toolkit';
import type { ProgramBuilder } from '@go-go-golems/ctk-mid';
import { IMM, LIS, STR } from './cells.ts';
import { FRAME } from './capture.ts';
import type { Frame } from './capture.ts';
import { CHOICE, Emit, ENV, G, hop, MARGIN, own, unboxed } from './machine.ts';
import type { areas, Runtime } from './machine.ts';
import type { Waiting } from './wait.ts';

/** What a table slot needs that a choice point or an environment can hold. */
export interface Slot {
  /** arguments in a choice point */
  arity: number;
  /** words with cells that the code behind the slot can read: distances below B, or below E */
  live: number[];
  /** words below E that it can read and that are no cells */
  raw: number[];
  /** what stands in front of the record if the program can take goals out of the stacks (capture.ts) */
  frame?: Frame;
}
/**
 * The slots as they stand in memory: for each one the address of a record with the bytes of its arguments, its live words,
 * and 0. Equal records are stored once. In the stress mode a record also has the raw words, as odd numbers. `frames`: the words of
 * FRAME stand in front of each record.
 */
export function slotTable(slots: ReadonlyMap<number, Slot>, count: number, base: number, stress: boolean, frames: boolean): Uint8Array {
  const words: number[] = Array(count).fill(0), known = new Map<string, number>();
  const names = (frames ? Object.keys(FRAME) : []) as (keyof Frame)[];
  for (const [slot, { arity, live, raw, frame }] of slots) {
    const list = [...names.map(name => frame?.[name] ?? 0), 4 * arity, ...live, ...stress ? raw.map(x => x | 1) : [], 0], key = list.join();
    if (!known.has(key)) { known.set(key, base + 4 * (words.length + names.length)); words.push(...list); }
    words[slot] = known.get(key)!;
  }
  return new Uint8Array(new Int32Array(words).buffer);
}

/** what the stress mode writes into every word that is given up: a reference far outside of the memory */
const POISON = 0x7ffffffc;

export interface CollectorOptions {
  /** what is different if goals can wait for the value of a variable */
  waiting?: Waiting;
  /** the function to define: (number of arguments) -> 1, or 0 if memory is full and the error is thrown. The arguments stand at at.args, the top of the heap in G.h */
  collect: number;
  /** how many variables of the query stand at the bottom of the heap */
  query: number;
  /** the function that throws the error for full memory */
  full: number;
  /** cells of new terms before the next collection, at least */
  first: number;
  stress: boolean;
  /** an import that is called before, during and after each collection: (0, 1 or 2; number of arguments; E; CP; B; TR; HB) */
  watch: number | undefined;
}
export function collector(p: ProgramBuilder, rt: Runtime, at: ReturnType<typeof areas>, { waiting, collect, query, full, first, stress, watch }: CollectorOptions): void {
  const declare = (name: string, params: number) => p.declare(name, Array(params).fill('i32'), ['i32']);
  const f = { set: declare('$set', 1), mark: declare('$mark', 1), forward: declare('$forward', 1), moved: declare('$moved', 1), markFrames: declare('$mark_frames', 2), moveFrames: declare('$move_frames', 2) };
  const define = (func: number, body: (c: Emit, ...xs: V[]) => void) => p.define(func, (b, ...xs) => body(new Emit(b, rt), ...xs));
  /** the bit of the word at an address: the word of the table that has it, and a mask */
  const bit = (c: Emit, a: V): [V, V] => {
    const k = c.b['i32.shr_u'](c.add(a, -at.heap), c.i(2));
    return [c.add(c.b['i32.shl'](c.b['i32.shr_u'](k, c.i(5)), c.i(2)), at.bits), c.b['i32.shl'](c.i(1), c.b['i32.and'](k, c.i(31)))];
  };
  const isMarked = (c: Emit, a: V) => { const [w, m] = bit(c, a); return c.b['i32.and'](c.load(w), m); };
  /** Clear the bit. The result says whether it was set. */
  const clear = (c: Emit, a: V) => { const [w, m] = bit(c, a), x = c.load(w); c.store(w, c.b['i32.and'](x, c.b['i32.xor'](m, c.i(-1)))); return c.b['i32.and'](x, m); };
  const recordOf = (c: Emit, slot: V) => c.load(c.add(c.b['i32.shl'](slot, c.i(2)), at.info));
  /** the bytes of a structure's arguments */
  const size = (c: Emit, functor: V) => c.b['i32.shl'](c.b['i32.and'](c.b['i32.shr_u'](functor, c.i(4)), c.i(255)), c.i(2));
  const when = (c: Emit, x: V, yes: () => void, no = () => {}) => {
    const [l, m, done] = ['then', 'else', 'done'].map(n => c.label(n));
    c.branch(x, l, m);
    c.bind(l); yes(); c.goto(done);
    c.bind(m); no(); c.goto(done);
    c.bind(done);
  };
  const each = (c: Emit, name: string, from: V, to: V, body: (a: V) => void) =>
    c.loop(name, [from], ([a], out) => { c.branchOut(c.b['i32.ge_u'](a, to), out); body(a); return [c.add(a, 4)]; });
  /** the words below `base` that a record names */
  const lives = (c: Emit, base: V, record: V, cell: (a: V) => void, raw = (_: V) => {}) => c.loop('live', [c.add(record, 4)], ([q], out) => {
    const x = c.load(q), below = (x: V) => c.b['i32.sub'](base, x);
    c.need(x, out);
    if (stress) when(c, c.b['i32.and'](x, c.i(1)), () => raw(below(c.add(x, -1))), () => cell(below(x))); else cell(below(x));
    return [c.add(q, 4)];
  });

  // Mark a word. The result says whether it was marked before.
  define(f.set, (c, a) => { const [w, m] = bit(c, a), x = c.load(w); c.store(w, c.b['i32.or'](x, m)); c.ret(c.b['i32.and'](x, m)); });

  // Mark every cell that the value v leads to. The stack behind the trail holds blocks: the cells of a block are marked before it
  // is pushed. So a block is pushed once, and there are never more on the stack than a third of the cells in use.
  define(f.mark, (c, v0) => {
    const { b } = c, value = c.label('value', ['i32', 'i32', 'i32', 'i32'], true), next = c.label('next', ['i32', 'i32', 'i32'], true), done = c.label('done');
    const base = c.get(G.tr);
    c.goto(value, v0, base, c.i(0), c.i(0));              // the cells from a to the end of a block are still to be looked at
    const [v, sp, a, end] = c.bind(value), tag = c.tag(v), [ref, block, list, str] = ['reference', 'block', 'list', 'structure'].map(n => c.label(n));
    if (waiting) {
      const constant = c.label('constant'), other = c.label('other'), goals = c.cold(() => c.label('goals'));
      c.branch(c.eq(tag, IMM), constant, other);
      c.bind(constant);
      c.branch(waiting.isOwn(c, v), goals, hop(c, next, sp, a, end));
      c.bind(goals);
      c.goto(value, waiting.record(c, unboxed(c, v)), sp, a, end);
      c.bind(other);
    } else c.branchOut(c.eq(tag, IMM), next, sp, a, end);
    c.branch(tag, block, ref);
    c.bind(ref);
    c.branchOut(c.call(f.set, v), next, sp, a, end);
    c.goto(value, c.load(v), sp, a, end);                 // a variable leads to itself, and is marked by then
    c.bind(block);
    const push = c.label('push');
    c.branch(c.eq(tag, LIS), list, str);
    c.bind(list);
    const l = c.add(v, -LIS), one = c.call(f.set, l), two = c.call(f.set, c.add(l, 4));
    c.branchOut(b.select(two, c.i(0), one), next, sp, a, end);
    c.goto(push);
    c.bind(str);
    const s = c.add(v, -STR), firstArgument = c.add(s, 4);
    c.branchOut(c.call(f.set, s), next, sp, a, end);
    each(c, 'argument', firstArgument, c.add(firstArgument, size(c, c.load(s))), x => { c.call(f.set, x); });
    c.goto(push);
    c.bind(push);
    c.store(sp, v);
    c.goto(next, c.add(sp, 4), a, end);
    const [sp1, a1, end1] = c.bind(next), [more, pop, popList, popStr] = ['more', 'pop', 'pop_list', 'pop_structure'].map(n => c.label(n));
    c.branch(b['i32.lt_u'](a1, end1), more, pop);
    c.bind(more);
    c.goto(value, c.load(a1), sp1, c.add(a1, 4), end1);
    c.bind(pop);
    c.branchOut(c.eq(sp1, base), done);
    const top = c.add(sp1, -4), x = c.load(top);
    c.branch(c.eq(c.tag(x), LIS), popList, popStr);
    c.bind(popList);
    c.goto(next, top, c.add(x, -LIS), c.add(x, 8 - LIS));
    c.bind(popStr);
    const from = c.add(x, 4 - STR);
    c.goto(next, top, from, c.add(from, size(c, c.load(x, -STR))));
    c.seal(value);
    c.seal(next);
    c.bind(done);
    c.ret(c.i(0));
  });

  // The new address of a cell, or of a boundary between cells: as many words above the bottom as there are marked ones below it.
  define(f.forward, (c, a) => {
    const [w, m] = bit(c, a), below = c.b['i32.and'](c.load(w), c.add(m, -1));
    c.ret(c.add(c.b['i32.shl'](c.add(c.load(c.add(w, at.counts - at.bits)), c.b['i32.popcnt'](below)), c.i(2)), at.heap));
  });
  define(f.moved, (c, v) => {
    const tag = c.tag(v), same = c.label('constant');
    c.branchOut(c.eq(tag, IMM), same);
    c.ret(c.add(c.call(f.forward, c.b['i32.xor'](v, tag)), tag));
    c.bind(same);
    if (waiting) {
      const goals = c.cold(() => c.label('goals'));
      c.branchOut(waiting.isOwn(c, v), goals);
      c.ret(v);
      c.bind(goals);
      c.ret(own(c, c.call(f.forward, unboxed(c, v))));
    } else c.ret(v);
  });
  /** Correct a cell outside of the heap, or one that has just been moved. */
  const correct = (c: Emit, a: V, from = a) => c.store(a, c.call(f.moved, c.load(from)));

  // The environments that code at the slot cp can read, from e outwards. Several choice points lead to the same ones, with
  // different live words in the first of them. `enter` says that this environment was reached before: those further out are done.
  const frames = (func: number, enter: (c: Emit, e: V) => V, cell: (c: Emit, a: V) => void, raw?: (c: Emit, a: V) => void) => define(func, (c, cp0, e0) => {
    c.loop('frame', [cp0, e0], ([cp, e], out) => {
      c.branchOut(c.eq(e, at.env), out);
      lives(c, e, recordOf(c, cp), a => cell(c, a), raw && (a => raw(c, a)));
      c.branchOut(enter(c, e), out);
      return [c.load(e, ENV.cp), c.load(e, ENV.prev)];
    });
    c.ret(c.i(0));
  });
  frames(f.markFrames, (c, e) => { if (stress) c.call(f.set, c.add(e, 4)); return c.call(f.set, e); }, (c, a) => { c.call(f.set, a); c.call(f.mark, c.load(a)); }, (c, a) => { c.call(f.set, a); });
  frames(f.moveFrames, (c, e) => c.b['i32.eqz'](clear(c, e)), (c, a) => when(c, clear(c, a), () => correct(c, a)));      // each word once

  define(collect, (c, n) => {
    const { b } = c, zero = c.i(0), top = c.get(G.h), newest = c.get(G.b), args = c.i(at.args), argsEnd = c.add(args, b['i32.shl'](n, c.i(2)));
    const larger = (x: V, y: V) => b.select(x, y, b['i32.gt_u'](x, y)), envTop = larger(c.add(c.get(G.e), ENV.size), c.load(newest, CHOICE.env));
    const show = (phase: number) => { if (watch !== undefined) c.call(watch, c.i(phase), n, c.get(G.e), c.get(G.cp), c.get(G.b), c.get(G.tr), c.get(G.hb)); };
    const word = (a: V) => bit(c, a)[0], last = word(top), older = (x: V, record: V) => c.add(b['i32.sub'](x, c.load(record)), -CHOICE.size);
    show(0);
    each(c, 'clear_heap', c.i(at.bits), c.add(last, 4), a => c.store(a, zero));
    each(c, 'clear_env', word(c.i(at.env)), c.add(word(envTop), 4), a => c.store(a, zero));

    // Mark: first what the call can reach, then each choice point from the newest to the oldest.
    for (let i = 0; i < query; i++) { const a = c.i(at.heap + 4 * i); c.call(f.set, a); c.call(f.mark, c.load(a)); }
    each(c, 'argument', args, argsEnd, a => { c.call(f.mark, c.load(a)); });
    c.call(f.markFrames, c.get(G.cp), c.get(G.e));
    // The entries of the trail behind a choice point are the variables that got a value since. Going back resets them. An entry
    // younger than the choice point goes, and so does one whose cell nobody younger has reached: it is reset now. `kept` counts the rest.
    const trail = (from: V, to: V, h: V, kept: V) => c.loop('entry', [to, kept], ([t, kept], out) => {
      c.branchOut(b['i32.le_u'](t, from), out);
      const a = c.add(t, -4), entry = c.load(a), r = waiting ? b['i32.and'](entry, c.i(-4)) : entry, next = c.label('next', ['i32']), [stays, drop, reset] = ['stays', 'drop', 'reset'].map(n => c.label(n));
      c.need(b['i32.lt_u'](r, h), drop);
      c.branch(isMarked(c, r), stays, reset);
      c.bind(stays); waiting?.stays(c, entry, r, x => c.call(f.mark, x)); c.goto(next, c.add(kept, 1));
      c.bind(reset); if (waiting) waiting.back(c, entry); else c.store(r, r); c.goto(drop);
      c.bind(drop); c.store(a, zero); c.goto(next, kept);
      return [a, c.bind(next)[0]];
    });
    const [, front] = c.loop('choice', [newest, c.get(G.tr), zero], ([x, end, kept], out) => {
      c.branchOut(c.eq(x, at.choice), out);
      const record = recordOf(c, c.load(x, CHOICE.alt)), tr = c.load(x, CHOICE.tr), [, kept1] = trail(tr, end, c.load(x, CHOICE.h), kept);
      if (stress) each(c, 'poison_dead', b['i32.sub'](x, c.load(record)), x, a => {        // an argument that is not in the record is never read
        const [, found] = c.loop('find', [c.add(record, 4), zero], ([q, hit], out) => { const o = c.load(q); c.need(o, out); return [c.add(q, 4), b['i32.or'](hit, c.eq(b['i32.sub'](x, o), a))]; });
        when(c, found, () => {}, () => c.store(a, c.i(POISON)));
      });
      lives(c, x, record, a => { c.call(f.mark, c.load(a)); });
      c.call(f.markFrames, c.load(x, CHOICE.cp), c.load(x, CHOICE.e));
      c.store(x, kept1, CHOICE.tr);                       // for now: how many entries stay behind it
      return [older(x, record), tr, kept1];
    });
    each(c, 'front', c.i(at.trail), front, a => c.store(a, zero));                  // nothing is older than the last choice point
    show(1);
    if (stress) each(c, 'poison_env', c.i(at.env + ENV.size), envTop, a => when(c, isMarked(c, a), () => {}, () => c.store(a, c.i(POISON))));

    // Count: how many marked words lie in front of each word of the table.
    c.loop('count', [c.i(at.bits), zero], ([w, n], out) => {
      c.branchOut(b['i32.gt_u'](w, last), out);
      c.store(w, n, at.counts - at.bits);
      return [c.add(w, 4), c.add(n, b['i32.popcnt'](c.load(w)))];
    });

    // Correct every address outside of the heap.
    const [, end] = c.loop('trail', [c.i(at.trail), c.i(at.trail)], ([t, to], out) => {
      c.branchOut(b['i32.ge_u'](t, c.get(G.tr)), out);
      const r = c.load(t), next = c.label('next', ['i32']);
      c.need(r, hop(c, next, to));
      c.store(to, waiting ? c.add(c.call(f.forward, r), c.tag(r)) : c.call(f.forward, r));
      c.goto(next, c.add(to, 4));
      const [to1] = c.bind(next);
      return [c.add(t, 4), to1];
    });
    each(c, 'argument', args, argsEnd, a => correct(c, a));
    c.call(f.moveFrames, c.get(G.cp), c.get(G.e));
    c.loop('choice', [newest], ([x], out) => {
      c.branchOut(c.eq(x, at.choice), out);
      const record = recordOf(c, c.load(x, CHOICE.alt));
      lives(c, x, record, a => correct(c, a));
      c.call(f.moveFrames, c.load(x, CHOICE.cp), c.load(x, CHOICE.e));
      c.store(x, c.call(f.forward, c.load(x, CHOICE.h)), CHOICE.h);
      c.store(x, b['i32.sub'](end, b['i32.shl'](c.load(x, CHOICE.tr), c.i(2))), CHOICE.tr);
      return [older(x, record)];
    });

    // Slide. The target is never above the source.
    const [, to] = c.loop('slide', [c.i(at.bits), c.i(at.heap), c.i(at.heap)], ([w, to, from], out) => {
      c.branchOut(b['i32.gt_u'](w, last), out);
      const [, , to1] = c.loop('cell', [c.load(w), from, to], ([bits, from, to], out) => {
        c.need(bits, out);
        const next = c.label('next', ['i32']);
        c.need(b['i32.and'](bits, c.i(1)), hop(c, next, to));
        correct(c, to, from);
        c.goto(next, c.add(to, 4));
        const [to1] = c.bind(next);
        return [b['i32.shr_u'](bits, c.i(1)), c.add(from, 4), to1];
      });
      return [c.add(w, 4), to1, c.add(from, 128)];
    });
    if (stress) {
      each(c, 'poison_heap', to, top, a => c.store(a, c.i(POISON)));
      each(c, 'poison_trail', end, c.get(G.tr), a => c.store(a, c.i(POISON)));
      c.set(G.goal, c.i(POISON));
    }
    c.set(G.h, to);
    c.set(G.tr, end);
    c.set(G.hb, c.load(newest, CHOICE.h));
    c.setWord(at.collections, c.add(c.word(at.collections), 1));
    show(2);

    // Is there enough room now? With less than a sixteenth of the heap there would be a collection for every few cells.
    const hard = c.i(at.env - MARGIN), want = c.word(at.want), no = c.cold(() => c.label('full'));
    c.setWord(at.want, zero);
    c.branchOut(b['i32.gt_u'](larger(want, c.i(at.env - at.heap >>> 4)), b['i32.sub'](c.i(at.env), to)), no);
    c.branchOut(b['i32.gt_u'](c.add(to, want), hard), no);
    const next = c.add(to, larger(larger(c.add(to, -at.heap), c.i(4 * first)), want));
    c.set(G.max, b.select(next, hard, b['i32.lt_u'](next, hard)));
    c.ret(c.i(1));
    c.bind(no);
    c.set(G.max, hard);
    c.ret(c.call(full));
  });
}
