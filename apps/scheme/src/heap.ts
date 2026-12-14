import type { AnyBuilder, AnyValue as V } from '@go-go-golems/compiler-toolkit';
import { MidControl } from '@go-go-golems/ctk-mid';
import type { ProgramBuilder } from '@go-go-golems/ctk-mid';
import { CHARACTER, TRUE, WORD, word } from './values.ts';

const PAGE = 65536;
export interface HeapOptions {
  /** Bound the active heap including headers. The copy buffer can use as much again. */
  heapBytes?: number;
  /** Bytes for suspended callers, separate from the active heap. */
  rootBytes?: number;
  /** Collect on every entry with a nonempty heap and overwrite the discarded bytes. */
  stress?: boolean;
}

// The payload address in a Scheme word points one word past the header.
// Size includes the header. The second half gives the offset of the first
// traced word within the payload, or a negative value for untraced bytes.
export const FIELDS = 0, INDEXED = WORD, ATOMIC = -1, TEXT = -2;
const size = { offset: 0, align: 2 }, scan = { offset: 4, align: 2 };
const G = { top: 0, head: 1, sp: 2, limit: 3, trigger: 4, copied: 5, collections: 6, reclaimed: 7 };
export const rootStack = { sp: G.sp, limit: G.limit };

export function layout(fixed: number, sp: number, head: number, options: HeapOptions) {
  const base = sp + (options.rootBytes ?? PAGE);
  const maximum = Math.floor((0xffffffff - base) / (2 * WORD)) * WORD;
  const bytes = options.heapBytes ?? maximum;
  if (!Number.isSafeInteger(base) || base <= sp || base % WORD ||
      !Number.isSafeInteger(bytes) || bytes < WORD || bytes % WORD || bytes > maximum)
    throw Error('expected positive word-aligned Scheme root and heap sizes fitting linear memory');
  const interval = Math.min(PAGE, bytes / 2);
  const initial = [base, head, sp, base, base + interval, 0, 0, 0];
  const limits = { min: Math.ceil(base / PAGE), max: Math.ceil((base + 2 * bytes) / PAGE) };
  return { fixed, base, sp, head, bytes, initial, limits, interval, stress: !!options.stress };
}
type Layout = ReturnType<typeof layout>;

class Heap extends MidControl {
  i(n: number): V { return this.b['i32.const'](n | 0); }
  get(global: number): V { return this.b['global.get']({ global, ty: 'i32' }); }
  set(global: number, v: V) { this.b['global.set'](v, { global }); }
  add(x: V, y: V): V { return this.b['i32.add'](x, y); }
  sub(x: V, y: V): V { return this.b['i32.sub'](x, y); }
  at(x: V, offset: number) { return this.add(x, this.i(offset)); }
}

export function resetHeap(b: AnyBuilder, h: Layout) {
  const c = new Heap(b);
  // Mid has already reserved main's frame. Do not rewind its stack pointer.
  for (const g of [G.top, G.head, G.trigger, G.copied, G.collections, G.reclaimed]) c.set(g, c.i(h.initial[g]));
  if (h.fixed < h.sp) b['memory.fill'](c.i(h.fixed), c.i(0), c.i(h.sp - h.fixed));
}

export function pollHeap(b: AnyBuilder, h: Layout, collect: number) {
  const c = new Heap(b);
  const ready = c.label('available');
  const threshold = h.stress ? c.i(h.base + 1) : c.get(G.trigger);
  c.branchOut(b['i32.lt_u'](c.get(G.top), threshold), ready);
  b.call({ func: collect, ty: '' });
  c.goto(ready);
  c.bind(ready);
}

export function heapRuntime(p: ProgramBuilder, h: Layout) {
  const ensure = p.declare('ensure', ['i32'], []);
  const alloc = p.declare('alloc', ['i32', 'i32'], ['i32']);
  const forward = p.declare('forward', ['i64'], ['i64']);
  const collect = p.declare('collect', [], []);
  p.define(ensure, (b, end) => {
    const c = new Heap(b);
    const ready = c.label('available'), fail = c.label('full');
    const pages = b['memory.size']();
    const need = c.at(b['i32.shr_u'](c.at(end, -1), c.i(16)), 1);
    c.branchOut(b['i32.le_u'](need, pages), ready);
    // Geometric growth bounds the bytes recopied by the Mid interpreter.
    const exact = c.sub(need, pages);
    const extra = b.select(pages, exact, b['i32.gt_u'](pages, exact));
    c.branchOut(b['i32.ne'](b['memory.grow'](extra), c.i(-1)), ready);
    c.branch(b['i32.eq'](b['memory.grow'](exact), c.i(-1)), fail, ready);
    c.bind(fail);
    b.unreachable();
    c.bind(ready);
    c.ret();
  });
  p.define(alloc, (b, length, kind) => {
    const c = new Heap(b);
    const full = c.label('heap_full'), cursor = c.get(G.top);
    // Check the payload before adding the header. A large vector count
    // must not be able to wrap the total back to a small allocation.
    const payload = c.at(cursor, WORD);
    c.branchOut(b['i32.gt_u'](payload, c.i(h.base + h.bytes)), full);
    c.branchOut(b['i32.gt_u'](length, c.sub(c.i(h.base + h.bytes), payload)), full);
    const end = c.add(payload, length);
    b.call(end, { func: ensure, ty: '' });
    b['i32.store'](cursor, c.at(length, WORD), size);
    b['i32.store'](cursor, kind, scan);
    c.set(G.top, end);
    c.ret(payload);
    c.bind(full);
    b.unreachable();
  });
  p.define(forward, (b, x) => {
    const c = new Heap(b);
    const immediate = c.label('immediate'), existing = c.label('existing');
    const copied = c.label('copied', ['i32']);
    const low = b['i32.wrap_i64'](x);
    c.branchOut(b['i32.eqz'](b['i32.and'](low, c.i(3))), immediate);
    const tags = b['i64.and'](x, b['i64.const'](~0xfffffff8n));
    c.branchOut(b['i64.eq'](tags, b['i64.const'](CHARACTER | TRUE)), immediate);
    const addr = b['i32.and'](low, c.i(-WORD));
    // Includes static spellings, fixed cells, #f, #t, (), and the EOF value.
    c.branchOut(b['i32.le_u'](addr, c.i(h.base)), immediate);
    const src = c.at(addr, -WORD);
    const n = b['i32.load'](src, size);
    c.branchOut(b['i32.eqz'](n), existing);
    const offset = c.get(G.copied);
    const dest = c.add(c.get(G.top), offset);
    const final = c.at(offset, h.base + WORD);
    b['memory.copy'](dest, src, n);
    c.set(G.copied, c.add(offset, n));
    // A zero size is a forwarding record. Install it before visiting children.
    b['i32.store'](src, c.i(0), size);
    b['i32.store'](src, final, scan);
    c.branchOut(b['i32.ne'](b['i32.load'](dest, scan), c.i(TEXT)), copied, final);
    // Rebuild the weak spelling chain using addresses after compaction.
    b['i32.store'](c.at(dest, WORD), c.get(G.head), size);
    c.set(G.head, final);
    c.goto(copied, final);
    c.bind(existing);
    c.goto(copied, b['i32.load'](src, scan));
    const [ref] = c.bind(copied);
    c.ret(b['i64.or'](tags, b['i64.extend_i32_u'](ref)));
    c.bind(immediate);
    c.ret(x);
  });

  p.define(collect, b => {
    const c = new Heap(b), old = c.get(G.top);
    const used = c.at(old, -h.base);
    b.call(c.add(old, used), { func: ensure, ty: '' });
    c.set(G.copied, c.i(0));
    c.set(G.head, c.i(h.head));
    function trace(start: V, end: V) {
      const loop = c.label('field', ['i32']), done = c.label('done');
      c.goto(loop, start);
      const [at] = c.bind(loop);
      c.branchOut(b['i32.ge_u'](at, end), done);
      const value = b['i64.load'](at, word(0));
      b['i64.store'](at, b.call(value, { func: forward, ty: 'i64' }), word(0));
      c.goto(loop, c.at(at, WORD));
      c.bind(done);
    }
    trace(c.i(h.fixed), c.get(G.sp));
    const next = c.label('object', ['i32']), done = c.label('complete');
    c.goto(next, old);
    const [obj] = c.bind(next);
    c.branchOut(b['i32.ge_u'](obj, c.add(old, c.get(G.copied))), done);
    const end = c.add(obj, b['i32.load'](obj, size));
    const first = b['i32.load'](obj, scan);
    c.branchOut(b['i32.lt_s'](first, c.i(0)), next, end);
    trace(c.add(c.at(obj, WORD), first), end);
    c.goto(next, end);
    c.bind(done);
    const live = c.get(G.copied), top = c.at(live, h.base);
    b['memory.copy'](c.i(h.base), old, live);
    if (h.stress) b['memory.fill'](top, c.i(0xff), used);
    c.set(G.top, top);
    c.set(G.collections, c.at(c.get(G.collections), 1));
    c.set(G.reclaimed, c.add(c.get(G.reclaimed), c.sub(used, live)));
    const minimum = c.i(h.interval);
    const interval = b.select(live, minimum, b['i32.gt_u'](live, minimum));
    // With a bounded heap, poll before the remaining space is exhausted.
    const remaining = c.sub(c.i(h.bytes), live);
    const half = b['i32.shr_u'](remaining, c.i(1));
    c.set(G.trigger, c.add(top, b.select(half, interval, b['i32.lt_u'](half, interval))));
    c.ret();
  });
  for (const name of ['collections', 'reclaimed', 'copied'] as const) {
    const fn = p.declare('__' + name, [], ['i32']);
    p.define(fn, b => { const c = new Heap(b); c.ret(c.get(G[name])); });
    p.exportFunction('__' + name, fn);
  }
  return { alloc, collect };
}
