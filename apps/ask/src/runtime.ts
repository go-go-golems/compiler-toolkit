// runtime.ts — the functions behind the rows IR's operations, written in Mid: memory, hash tables, lists, sorting, and
// the scheduler that decides which row goes on next. A function is added to a program when it is first used, and those
// that depend on types (a hash of two texts, a comparison by three keys) are made for the types at hand.
//
// The scheduler's rules, in the order it tries them (mid.ts writes the loop):
//
//   ready   a row whose answer is there
//   seat    a row that stands for a seat that has become free, the earliest first
//   turn    a row whose turn it is: all rows before it are decided, as far as this turn goes
//   sure    a row that passed ahead of time, once it is certain that it is among the first
//
// A row is resumed by calling the function its line names, which runs until the row waits again or is done. Nothing
// ever waits on the stack, so there is no other state than the lines and the queues they are in.
import type { AnyValue as V } from '@go-go-golems/compiler-toolkit';
import type { MidType, ProgramBuilder } from '@go-go-golems/ctk-mid';
import { define, midType } from './code.ts';
import type { Code, X } from './code.ts';
import {
  AFTER, ANSWERED, ASKED, CALL, DONE, ENTRY, H, KEPT, LINE, LIST, NEW, PASSED, QUEUED, SEAT, SITE, TABLE, TURN, TURNS, WAITS, holds, isNumber, took,
} from './layout.ts';
import type { Fields } from './layout.ts';
import type { RowType } from './rows.ts';

export type Pair = readonly [type: RowType, value: V];
type HWord = keyof typeof H;

export class Runtime {
  readonly p: ProgramBuilder;
  /** the addresses of the header's words */
  readonly h: Readonly<Record<HWord, number>>;
  /** what is at an address of the header, for people who read the generated code */
  readonly names = new Map<number, string>();
  /** a word for each turn a row can wait for: the first line that has not had it */
  readonly turns: number[] = [];
  private end: number;

  constructor(p: ProgramBuilder, header: number) {
    this.p = p;
    this.h = Object.fromEntries(Object.entries(H).map(([k, at]) => [k, header + at])) as Record<HWord, number>;
    for (const [k, at] of Object.entries(this.h)) if (k !== 'end') this.names.set(at, k);
    this.end = this.h.end;
  }
  /** Room in the header for an object. */
  words(bytes: number, name: string, parts: Readonly<Record<string, number>> = {}): number {
    const at = (this.end + 7) & ~7;
    this.end = at + bytes;
    for (const [part, offset] of Object.entries(parts)) if (part !== 'end') this.names.set(at + offset, `${name}.${part}`);
    if (!Object.keys(parts).length) this.names.set(at, name);
    return at;
  }
  /** where the heap starts */
  get heap(): number { return (this.end + 7) & ~7; }

  /** Calls a function of the runtime. Its body is needed the first time only. */
  private lib(c: Code, name: string, params: readonly MidType[], results: readonly MidType[], args: readonly X[], body: (c: Code, ...args: V[]) => void): V {
    if (!this.p.has(name)) define(this.p, name, params, results, body);
    return c.call(name, ...args);
  }

  // ---------------------------------------------------------------- memory
  fail(c: Code, error: number): void {
    c.set(this.h.error, error);
    c.b.unreachable();
  }
  /** Zeroed memory. The size is a multiple of 8. */
  alloc(c: Code, bytes: X): V {
    return this.lib(c, 'alloc', ['i32'], ['i32'], [bytes], (c, n) => {
      const at = c.get(this.h.heap), end = c.add(at, n), pages = c.b['memory.size']();
      c.if(c.lt(c.shl(pages, 16), end), () => {
        // twice as much, or as much as it takes
        const need = c.sub(c.shr(c.add(end, 0xffff), 16), pages);
        c.if(c.eq(c.b['memory.grow'](c.select(c.lt(need, pages), pages, need)), -1), () =>
          c.if(c.eq(c.b['memory.grow'](need), -1), () => this.fail(c, 2)));
      });
      c.set(this.h.heap, end);
      c.ret(at);
    });
  }
  private array(c: Code, words: X): V { return this.alloc(c, c.and(c.add(c.shl(words, 2), 7), -8)); }
  /** Give back everything from `at` on, zeroed again. */
  private release(c: Code, at: V): void {
    c.b['memory.fill'](at, c.value(0, 'i32'), c.sub(c.get(this.h.heap), at));
    c.set(this.h.heap, at);
  }

  // ---------------------------------------------------------------- values
  /** Equal keys have equal hashes: all NULLs are one number, and so are 0 and -0. */
  hash(c: Code, keys: readonly Pair[]): V {
    let h = c.value(keys.length, 'i32');
    for (const [type, x] of keys) {
      let word = x;
      if (isNumber(type)) {
        const wide = c.op('i64.reinterpret_f64', c.select(c.op('f64.eq', x, x), c.op('f64.add', x, 0), NaN, 'f64'));
        word = c.xor(c.op('i32.wrap_i64', wide), c.op('i32.wrap_i64', c.b['i64.shr_u'](wide, c.b['i64.const'](32n))));
      }
      h = c.mul(c.xor(h, word), 0x9e3779b1);
      h = c.xor(h, c.shr(h, 15));
    }
    return h;
  }
  /** Whether two keys are the same, where NULL is NULL. */
  same(c: Code, type: RowType, x: V, y: V): V {
    return isNumber(type) ? c.or(c.op('f64.eq', x, y), c.and(c.op('f64.ne', x, x), c.op('f64.ne', y, y))) : c.eq(x, y);
  }
  /** Whether two keys are equal as `=` has it: NULL is equal to nothing. */
  private equal(c: Code, type: RowType, x: V, y: V): V {
    return isNumber(type) ? c.op('f64.eq', x, y) : c.and(c.eq(x, y), c.ne(x, type === 'boolean' ? -1 : 0));
  }
  private all = (c: Code, tests: readonly V[]): V => tests.reduce((a, b) => c.and(a, b), c.value(1, 'i32'));

  /** Below, equal or above 0, in the order of the UTF-8 bytes. */
  compareText(c: Code, x: V, y: V): V {
    return this.lib(c, 'compare_text', ['i32', 'i32'], ['i32'], [x, y], (c, x, y) => {
      c.if(c.eq(x, y), () => c.ret(c.value(0, 'i32')));
      const n = c.load(x), m = c.load(y), end = c.select(c.lt(n, m), n, m), i = c.let('i32', 0);
      c.while(() => c.lt(i.v, end), () => {
        const a = c.byte(c.add(x, i.v), 4), b = c.byte(c.add(y, i.v), 4);
        c.if(c.ne(a, b), () => c.ret(c.sub(a, b)));
        i.v = c.add(i.v, 1);
      });
      c.ret(c.sub(n, m));
    });
  }
  /** ORDER BY's order: NULL comes first. */
  order(c: Code, type: RowType, x: V, y: V): V {
    if (type === 'text') {
      const some = c.sub(c.ne(x, 0), c.ne(y, 0));
      return c.select(some, some, this.compareText(c, x, y));
    }
    if (!isNumber(type)) return c.sub(c.op('i32.gt_s', x, y), c.op('i32.lt_s', x, y));
    const some = c.sub(c.op('f64.eq', x, x), c.op('f64.eq', y, y));
    return c.add(c.sub(c.op('f64.gt', x, y), c.op('f64.lt', x, y)), some);
  }

  /** How many characters a text has: its bytes without those that continue one. */
  textLength(c: Code, x: V): V {
    return this.lib(c, 'text_length', ['i32'], ['f64'], [x], (c, x) => {
      const i = c.let('i32', x), end = c.add(x, c.load(x)), n = c.let('i32', 0);
      c.while(() => c.lt(i.v, end), () => {
        n.v = c.add(n.v, c.ne(c.and(c.byte(i.v, 4), 0xc0), 0x80));
        i.v = c.add(i.v, 1);
      });
      c.ret(c.op('f64.convert_i32_u', n.v));
    });
  }
  /** group_concat: a group's texts are linked, and become one text when somebody reads it: first, last, all in one. */
  addText(c: Code, group: V, at: number, text: V): void {
    this.lib(c, 'add_text', ['i32', 'i32'], [], [c.add(group, at), text], (c, word, text) => {
      c.if(c.not(c.load(word)), () => c.store(word, this.alloc(c, 16)));
      const all = c.load(word), node = this.alloc(c, 8), last = c.load(all, 4);
      c.store(node, text, 4);
      c.if(last, () => c.store(last, node), () => c.store(all, node));
      c.store(all, node, 4);
      c.store(all, 0, 8);
    });
  }
  joined(c: Code, group: V, at: number, between: number): V {
    return this.lib(c, 'joined', ['i32', 'i32'], ['i32'], [c.load(group, at), between], (c, all, between) => {
      c.if(c.not(all), () => c.ret(c.value(0, 'i32')));
      c.if(c.not(c.load(all, 8)), () => c.store(all, c.call('join', c.load(all), between), 8));
      c.ret(c.load(all, 8));
    });
  }

  // ---------------------------------------------------------------- hash tables
  /**
   * The record with this key, made if there is none. `fields` says where the key is in it, and `made` fills in the
   * rest. Calls of all slow functions are in one table: `kind` tells them apart.
   */
  entry(c: Code, name: string, words: number, fields: Fields, keys: readonly Pair[], made?: (c: Code, e: V) => void, kind?: number): V {
    const types = keys.map(k => k[0]);
    return this.lib(c, name, types.map(midType), ['i32'], keys.map(k => k[1]), (c, ...values) => {
      const h = this.hash(c, [...types.map((t, i): Pair => [t, values[i]]), ...(kind === undefined ? [] : [['row', c.value(kind, 'i32')] as const])]), e = c.let('i32', c.load(c.add(c.get(words + TABLE.heads), c.shl(c.and(h, c.get(words + TABLE.mask)), 2))));
      c.while(() => e.v, () => {
        c.if(this.all(c, [c.eq(c.load(e.v, ENTRY.hash), h), ...(kind === undefined ? [] : [c.eq(c.load(e.v, CALL.fn), kind)]), ...types.map((t, i) => this.same(c, t, c.load(e.v, fields.at[i], midType(t)), values[i]))]), () => c.ret(e.v));
        e.v = c.load(e.v, ENTRY.next);
      });
      const r = this.alloc(c, fields.size);
      c.store(r, h, ENTRY.hash);
      types.forEach((t, i) => c.store(r, values[i], fields.at[i], midType(t)));
      made?.(c, r);
      this.enter(c, words, r);
      c.ret(r);
    });
  }
  private enter(c: Code, words: number, r: V): void {
    this.lib(c, 'enter', ['i32', 'i32'], [], [words, r], (c, t, r) => {
      const put = (e: V) => {
        const bucket = c.add(c.load(t, TABLE.heads), c.shl(c.and(c.load(e, ENTRY.hash), c.load(t, TABLE.mask)), 2));
        c.store(e, c.load(bucket), ENTRY.next);
        c.store(bucket, e);
      };
      const last = c.load(t, TABLE.last);
      c.if(last, () => c.store(last, r, ENTRY.after), () => c.store(t, r, TABLE.first));
      c.store(t, r, TABLE.last);
      c.bump(t, 1, TABLE.count);
      const buckets = c.select(c.load(t, TABLE.heads), c.add(c.load(t, TABLE.mask), 1), 0);
      c.if(c.lt(buckets, c.load(t, TABLE.count)), () => {
        const n = c.select(buckets, c.shl(buckets, 1), 16), e = c.let('i32', c.load(t, TABLE.first));
        c.store(t, this.array(c, n), TABLE.heads);
        c.store(t, c.sub(n, 1), TABLE.mask);
        c.while(() => e.v, () => {
          put(e.v);
          e.v = c.load(e.v, ENTRY.after);
        });
      }, () => put(r));
    });
  }

  // ---------------------------------------------------------------- lists
  append(c: Code, list: X, row: V): void {
    this.lib(c, 'append', ['i32', 'i32'], [], [list, row], (c, list, row) => {
      const last = c.load(list, LIST.last);
      c.if(last, () => c.store(last, row, AFTER), () => c.store(list, row, LIST.first));
      c.store(list, row, LIST.last);
      c.bump(list, 1, LIST.count);
    });
  }
  /** Every row of a finished list. Of a ledger, those that were kept. */
  rows(c: Code, list: number, isLedger: boolean, body: (row: V) => void): void {
    const x = c.let('i32', c.get(list + LIST.first));
    c.while(() => x.v, () => {
      const row = x.v;
      if (isLedger) c.if(c.and(c.load(row, LINE.state), KEPT), () => body(row));
      else body(row);
      x.v = c.load(row, AFTER);
    });
  }
  /** Makes a list searchable. The rows of a bucket stay in the list's order. */
  index(c: Code, name: string, list: number, isLedger: boolean, keysOf: (c: Code, row: V) => Pair[]): void {
    this.lib(c, name, [], [], [], c => {
      const n = c.get(list + LIST.count), buckets = c.shl(1, c.sub(32, c.op('i32.clz', n))), mask = c.sub(buckets, 1);
      const starts = this.array(c, c.add(buckets, 2)), rows = this.array(c, n);
      const bucket = (row: V) => c.add(starts, c.shl(c.and(this.hash(c, keysOf(c, row)), mask), 2));
      // how many rows each bucket has, then where it starts, then the rows themselves
      this.rows(c, list, isLedger, row => c.bump(bucket(row), 1, 8));
      const i = c.let('i32', c.add(starts, 4)), end = c.add(i.v, c.shl(buckets, 2));
      c.while(() => c.lt(i.v, end), () => {
        c.bump(i.v, c.load(i.v), 4);
        i.v = c.add(i.v, 4);
      });
      this.rows(c, list, isLedger, row => {
        const at = bucket(row), k = c.load(at, 4);
        c.store(at, c.add(k, 1), 4);
        c.store(c.add(rows, c.shl(k, 2)), row);
      });
      c.set(list + LIST.starts, starts);
      c.set(list + LIST.rows, rows);
      c.set(list + LIST.mask, mask);
    });
  }
  /** The rows of an indexed list with this key, in order. */
  matches(c: Code, list: number, keys: readonly Pair[], keysOf: (c: Code, row: V) => Pair[], body: (row: V) => void): void {
    const bucket = c.add(c.get(list + LIST.starts), c.shl(c.and(this.hash(c, keys), c.get(list + LIST.mask)), 2));
    const i = c.let('i32', c.load(bucket)), end = c.load(bucket, 4);
    c.while(() => c.lt(i.v, end), () => {
      const row = c.load(c.add(c.get(list + LIST.rows), c.shl(i.v, 2)));
      c.if(this.all(c, keysOf(c, row).map(([t, x], k) => this.equal(c, t, keys[k][1], x))), () => body(row));
      i.v = c.add(i.v, 1);
    });
  }
  /** The row of an indexed list with this key, or none. */
  find(c: Code, name: string, list: number, keys: readonly Pair[], keysOf: (c: Code, row: V) => Pair[]): V {
    return this.lib(c, name, keys.map(k => midType(k[0])), ['i32'], keys.map(k => k[1]), (c, ...values) => {
      this.matches(c, list, keys.map(([t], i) => [t, values[i]]), keysOf, row => c.ret(row));
      c.ret(c.value(0, 'i32'));
    });
  }
  /** A stable merge sort of the rows' addresses. The list is linked in the new order afterwards. */
  sort(c: Code, name: string, list: number, isLedger: boolean, keysOf: (c: Code, row: V) => Pair[], desc: readonly boolean[]): void {
    const above = (c: Code, x: V, y: V) => this.lib(c, `${name}_above`, ['i32', 'i32'], ['i32'], [x, y], (c, x, y) => {
      const xs = keysOf(c, x), ys = keysOf(c, y);
      xs.forEach(([type, a], i) => {
        const o = desc[i] ? this.order(c, type, ys[i][1], a) : this.order(c, type, a, ys[i][1]);
        if (i === xs.length - 1) c.ret(c.op('i32.gt_s', o, 0));
        else c.if(o, () => c.ret(c.op('i32.gt_s', o, 0)));
      });
    });
    this.lib(c, name, [], [], [], c => {
      const room = this.array(c, c.shl(c.get(list + LIST.count), 1)), end = c.let('i32', room), before = c.let('i32', 0), mixed = c.let('i32', 0);
      this.rows(c, list, isLedger, row => {
        c.if(before.v, () => { mixed.v = c.or(mixed.v, above(c, before.v, row)); });
        before.v = row;
        c.store(end.v, row);
        end.v = c.add(end.v, 4);
      });
      c.if(mixed.v, () => {
        // `from` and `to` are the two halves of the room, in bytes
        const bytes = c.sub(end.v, room), from = c.let('i32', room), to = c.let('i32', end.v), width = c.let('i32', 4);
        const least = (x: V, y: V) => c.select(c.lt(x, y), x, y);
        c.while(() => c.lt(width.v, bytes), () => {
          const low = c.let('i32', 0);
          c.while(() => c.lt(low.v, bytes), () => {
            const middle = least(c.add(low.v, width.v), bytes), high = least(c.add(middle, width.v), bytes);
            const i = c.let('i32', low.v), j = c.let('i32', middle), k = c.let('i32', low.v);
            const move = (x: typeof i) => {
              c.store(c.add(to.v, k.v), c.load(c.add(from.v, x.v)));
              x.v = c.add(x.v, 4);
              k.v = c.add(k.v, 4);
            };
            c.while(() => c.and(c.lt(i.v, middle), c.lt(j.v, high)), () =>
              c.if(above(c, c.load(c.add(from.v, i.v)), c.load(c.add(from.v, j.v))), () => move(j), () => move(i)));
            c.while(() => c.lt(i.v, middle), () => move(i));
            c.while(() => c.lt(j.v, high), () => move(j));
            low.v = high;
          });
          const t = from.v;
          from.v = to.v;
          to.v = t;
          width.v = c.shl(width.v, 1);
        });
        const at = c.let('i32', from.v), stop = c.add(from.v, bytes);
        c.set(list + LIST.first, 0);
        c.set(list + LIST.last, 0);
        c.set(list + LIST.count, 0);
        c.while(() => c.lt(at.v, stop), () => {
          this.append(c, list, c.load(at.v));
          at.v = c.add(at.v, 4);
        });
        c.store(c.get(list + LIST.last), 0, AFTER);
      });
      this.release(c, room);
    });
  }

  // ---------------------------------------------------------------- lines
  flag(c: Code, line: V, on: X, off = 0): void {
    const state = c.load(line, LINE.state);
    c.store(line, c.or(off ? c.and(state, ~off) : state, on), LINE.state);
  }
  line(c: Code, list: number, size: number): V {
    return this.lib(c, 'line', ['i32', 'i32'], ['i32'], [list, size], (c, list, size) => {
      const l = this.alloc(c, size);
      this.append(c, list, l);
      for (const turn of this.turns) c.if(c.not(c.get(turn)), () => c.set(turn, l));
      c.set(this.h.open, c.add(c.get(this.h.open), 1));
      c.ret(l);
    });
  }
  /** The function a line goes on with. */
  goOn(c: Code, line: V, site: number, flags = 0): void {
    c.store(line, c.or(c.and(c.load(line, LINE.state), ~SITE), site | flags), LINE.state);
  }
  close(c: Code, line: V, kept = false): void {
    this.lib(c, kept ? 'keep' : 'close', ['i32'], [], [line], (c, line) =>
      c.if(c.not(c.and(c.load(line, LINE.state), DONE)), () => {
        if (!kept) c.if(c.and(c.load(line, LINE.state), PASSED), () => c.set(this.h.passed, c.sub(c.get(this.h.passed), 1)));
        this.flag(c, line, kept ? DONE | KEPT : DONE);
        c.set(this.h.open, c.sub(c.get(this.h.open), 1));
        if (kept) return;
        c.set(this.h.check, 1);
        c.set(this.h.out, c.add(c.get(this.h.out), 1));
      }));
  }
  /** Puts a line at the end of a queue: two words, its first and its last. */
  private push(c: Code, queue: X, line: V): void {
    this.lib(c, 'push', ['i32', 'i32'], [], [queue, line], (c, queue, line) => {
      const last = c.load(queue, 4);
      c.store(line, 0, LINE.link);
      c.if(c.load(queue), () => c.store(last, line, LINE.link), () => c.store(queue, line));
      c.store(queue, line, 4);
    });
  }
  /** All other rows are out: the seats of kind `flag` are used up. */
  full(c: Code, flag: number): void {
    c.set(this.h.full, 1);
    this.lib(c, 'end_others', ['i32'], [], [flag], (c, flag) => {
      const l = c.let('i32', c.load(c.get(this.h.ledger), LIST.first));
      c.while(() => l.v, () => {
        c.if(c.not(c.and(c.load(l.v, LINE.state), flag)), () => this.close(c, l.v));
        l.v = c.load(l.v, LINE.after);
      });
    });
  }

  // ---------------------------------------------------------------- seats
  /** Puts seats on the list of those with one to give, if they have and somebody stands. */
  offer(c: Code, seat: X, work: X, count: X): void {
    this.lib(c, 'offer', ['i32', 'i32', 'i32'], [], [seat, work, count], (c, seat, work, count) =>
      c.if(c.and(c.and(c.ne(c.load(seat, SEAT.queue), 0), c.not(c.load(seat, SEAT.listed))), c.lt(c.add(c.load(seat, SEAT.taken), c.load(seat, SEAT.live)), count)), () => {
        c.store(seat, 1, SEAT.listed);
        c.store(seat, c.load(work), SEAT.next);
        c.store(work, seat);
      }));
  }
  /** The row gets no seat any more. If it has seats of another kind, there is a function that gives them back. */
  private shut(c: Code, line: V): void {
    if (this.p.has('shut')) c.call('shut', line);
    else this.close(c, line);
  }
  /** Lines up behind the rows that come before this one. If all seats are used up, the row is out. */
  stand(c: Code, line: V, seat: X, work: X, count: number, room: X): void {
    this.lib(c, 'stand', ['i32', 'i32', 'i32', 'i32', 'i32'], [], [line, seat, work, count, room], (c, line, seat, work, count, room) => {
      c.if(c.ge(c.load(seat, SEAT.taken), count), () => {
        this.shut(c, line);
        c.ret();
      });
      c.if(c.lt(c.load(seat, SEAT.queueEnd), line), () => this.push(c, c.add(seat, SEAT.queue), line), () => {
        // a row that waited for something else first can come before rows that stand here
        const at = c.let('i32', c.add(seat, SEAT.queue - LINE.link));
        c.while(() => c.lt(c.sub(c.load(at.v, LINE.link), 1), line), () => { at.v = c.load(at.v, LINE.link); });
        const next = c.load(at.v, LINE.link);
        c.store(line, next, LINE.link);
        c.store(at.v, line, LINE.link);
        c.if(c.not(next), () => c.store(seat, line, SEAT.queueEnd));
      });
      this.offer(c, seat, work, room);
    });
  }
  /** Gives a free seat to the first row that stands for one. */
  grant(c: Code, name: string, work: number, room: (c: Code) => X, flag: number): V {
    return this.lib(c, name, [], ['i32'], [], c => {
      const seat = c.get(work);
      c.if(c.not(seat), () => c.ret(c.value(0, 'i32')));
      c.set(work, c.load(seat, SEAT.next));
      c.store(seat, 0, SEAT.listed);
      const line = c.load(seat, SEAT.queue);
      c.if(c.not(line), () => c.ret(c.value(1, 'i32'))); // the last seat was used up meanwhile
      c.store(seat, c.load(line, LINE.link), SEAT.queue);
      const out = c.and(c.load(line, LINE.state), DONE);
      c.if(c.not(out), () => {
        c.bump(seat, 1, SEAT.live);
        if (flag) this.flag(c, line, flag);
      });
      this.offer(c, seat, work, room(c));
      c.if(c.not(out), () => this.resume(c, line));
      c.ret(c.value(1, 'i32'));
    });
  }
  leave(c: Code, seat: X, work: X, room: X): void {
    c.bump(seat, -1, SEAT.live);
    this.offer(c, seat, work, room);
    c.set(this.h.check, 1);
  }
  /** Uses a seat up. With the last one, whoever still stands is out. */
  take(c: Code, seat: X, count: number): V {
    return this.lib(c, 'take', ['i32', 'i32'], ['i32'], [seat, count], (c, seat, count) => {
      c.bump(seat, -1, SEAT.live);
      c.bump(seat, 1, SEAT.taken);
      const all = c.ge(c.load(seat, SEAT.taken), count);
      c.if(all, () => {
        const l = c.let('i32', c.load(seat, SEAT.queue));
        c.while(() => l.v, () => {
          this.shut(c, l.v);
          l.v = c.load(l.v, LINE.link);
        });
        c.store(seat, 0, SEAT.queue);
      });
      c.ret(all);
    });
  }

  // ---------------------------------------------------------------- whose turn it is, and who is certain
  private resume(c: Code, line: V): void {
    c.call('resume', line);
    c.set(this.h.resumed, c.add(c.get(this.h.resumed), 1));
  }
  /** The first line that has not had this turn goes on, if that is what it waits for. */
  turn(c: Code, nth: number): V {
    return this.lib(c, `turn${nth}`, [], ['i32'], [], c => {
      const word = this.turns[nth - 1], l = c.let('i32', c.get(word)), had = (nth - 1) * TURN;
      c.while(() => l.v, () => {
        const state = c.load(l.v, LINE.state);
        c.if(c.and(c.not(c.and(state, DONE)), c.lt(c.and(state, TURNS), nth * TURN)), () => {
          c.set(word, l.v);
          c.if(c.ne(c.and(state, TURNS | WAITS), had | WAITS), () => c.ret(c.value(0, 'i32')));
          c.store(l.v, c.add(c.and(state, ~WAITS), TURN), LINE.state);
          c.set(word, c.load(l.v, LINE.after));
          this.resume(c, l.v);
          c.ret(c.value(1, 'i32'));
        });
        l.v = c.load(l.v, LINE.after);
      });
      c.set(word, 0);
      c.ret(c.value(0, 'i32'));
    });
  }
  /**
   * A row that passed is certain if fewer rows than there are seats come before it, counting those that are certain
   * and those that may still pass. `site`: where it goes on then, because a row can wait for this at several limits.
   */
  sure(c: Code, kind: number, count: number, site: number): V {
    return this.lib(c, `sure${site}`, [], ['i32'], [], c => {
      c.if(c.not(c.and(c.get(this.h.check), c.ne(c.get(this.h.passed), 0))), () => c.ret(c.value(0, 'i32')));
      const l = c.let('i32', c.load(c.get(this.h.ledger), LIST.first)), n = c.let('i32', 0);
      c.while(() => c.and(c.ne(l.v, 0), c.lt(n.v, count)), () => {
        const state = c.load(l.v, LINE.state), holding = c.and(c.ne(c.and(state, holds(kind)), 0), c.not(c.and(state, DONE)));
        c.if(c.and(holding, c.eq(c.and(state, PASSED | SITE), PASSED | site)), () => {
          c.store(l.v, c.and(state, ~PASSED), LINE.state);
          c.set(this.h.passed, c.sub(c.get(this.h.passed), 1));
          this.resume(c, l.v);
          c.ret(c.value(1, 'i32'));
        });
        n.v = c.add(n.v, c.or(holding, c.ne(c.and(state, took(kind)), 0)));
        l.v = c.load(l.v, LINE.after);
      });
      c.ret(c.value(0, 'i32'));
    });
  }
  /** A row whose answer is there. */
  ready(c: Code): V {
    return this.lib(c, 'ready', [], ['i32'], [], c => {
      const line = c.get(this.h.ready);
      c.if(c.not(line), () => c.ret(c.value(0, 'i32')));
      c.set(this.h.ready, c.load(line, LINE.link));
      c.if(c.not(c.and(c.load(line, LINE.state), DONE)), () => this.resume(c, line));
      c.ret(c.value(1, 'i32'));
    });
  }

  // ---------------------------------------------------------------- calls
  /** The line goes on when the call is answered. The first line that wants the call makes it. */
  wantAnswer(c: Code, line: V, call: V): void {
    this.lib(c, 'want', ['i32', 'i32'], [], [line, call], (c, line, call) => {
      c.store(line, call, LINE.call);
      const state = c.load(call, CALL.state);
      c.if(c.eq(state, ANSWERED), () => {
        this.push(c, this.h.ready, line);
        c.set(this.h.reused, c.add(c.get(this.h.reused), 1));
        c.ret();
      });
      this.push(c, c.add(call, CALL.first), line);
      c.if(c.eq(state, NEW), () => {
        c.store(call, QUEUED, CALL.state);
        c.store(call, 0, CALL.link);
        c.if(c.get(this.h.ask), () => c.store(c.get(this.h.askEnd), call, CALL.link), () => c.set(this.h.ask, call));
        c.set(this.h.askEnd, call);
        c.set(this.h.unanswered, c.add(c.get(this.h.unanswered), 1));
      });
    });
  }
  /** What the engine calls: the next call to make, whether one is still wanted, and that its answer has been written. */
  forEngine(): void {
    const { p, h } = this;
    const fewer = (c: Code) => c.set(h.unanswered, c.sub(c.get(h.unanswered), 1));
    define(p, 'wanted', ['i32'], ['i32'], (c, call) => {
      const l = c.let('i32', c.load(call, CALL.first));
      c.while(() => l.v, () => {
        c.if(c.not(c.and(c.load(l.v, LINE.state), DONE)), () => c.ret(c.value(1, 'i32')));
        l.v = c.load(l.v, LINE.link);
      });
      c.ret(c.value(0, 'i32'));
    });
    // nobody waits any more: the call is as if it had never been wanted
    define(p, 'forget', ['i32'], [], (c, call) => {
      c.store(call, NEW, CALL.state);
      c.store(call, 0, CALL.first);
      fewer(c);
    });
    define(p, 'next_call', [], ['i32'], c => {
      const call = c.let('i32', c.get(h.ask));
      c.while(() => call.v, () => {
        c.set(h.ask, c.load(call.v, CALL.link));
        c.if(c.call('wanted', call.v), () => {
          c.store(call.v, ASKED, CALL.state);
          c.ret(call.v);
        });
        c.call('forget', call.v);
        call.v = c.get(h.ask);
      });
      c.ret(c.value(0, 'i32'));
    });
    define(p, 'answered', ['i32'], [], (c, call) => {
      const first = c.load(call, CALL.first), last = c.load(call, CALL.last);
      c.store(call, ANSWERED, CALL.state);
      fewer(c);
      c.if(first, () => {
        c.if(c.get(h.ready), () => c.store(c.get(h.readyEnd), first, LINE.link), () => c.set(h.ready, first));
        c.set(h.readyEnd, last);
        c.store(call, 0, CALL.first);
      });
    });
    for (const name of ['wanted', 'forget', 'next_call', 'answered']) p.exportFunction(name, p.index(name));
  }
}
