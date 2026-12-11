// gc.ts — the collector's part of the runtime (CTK-JS-005 design-doc/01): what a module needs so that compiled code can
// allocate under a precise, moving collector. The algorithm is rtq (runtime/gc.rtq); this file gives it what rtq
// cannot say: the memory layout, the globals, and the code generated from rtq's class declarations.
//
//   marks             `tagged(v)` marks a mid value as holding a tagged value (mid's GC_ROOT side table): the rtq
//                     lowering marks its expressions of tagged types and its tagged parameters, the tjs lowerings
//                     (lower.ts, whole.ts) every value of representation `tagged`; the root pass closes the set under
//                     block parameters and select
//   the root pass     `keepRoots(ir, m)`: keepGcRoots's precise mode over the module's root stack (globals root_sp
//                     and root_limit), before mid's optimizer
//   the layout        `finishGc(m)` at RuntimeModule.finish: after the root stack, the card table of the image (one
//                     byte per 512 bytes), the first-object table (an i32 per card: the first object that intersects
//                     it, a data segment), a scratch area (messages written without allocating), then two semispaces
//   generated code    from the class declarations, for every concrete class: its size (HeapObjectSize: the map's
//                     instanceSize, or the class's formula over its length field) and its tagged fields
//                     (`visitTaggedFields`: the fixed ones, the indexed ones, and for a JSObject every in-object word
//                     up to the map's instanceSize); bound to gc.rtq's extern macros
//   the barrier       `WriteBarrier(slot)`, called after every store of a tagged field into an existing object (rtq's
//                     field and element assignments): it marks the card of the field written when it is in the image
//
// A module without a root stack (the probes, the rtq tests) has no collector: AllocateRawSlow grows memory or aborts.
// The collector supports the runtime's i64 tagging (heap.ts TAGGING) only: it reads every tagged field as a 64-bit word.

import type { AnyValue, ModuleOf } from '@go-go-golems/compiler-toolkit';
import { GC_ROOT, keepCollectorsCalled, keepGcRoots } from '@go-go-golems/ctk-mid';
import type { GcRootsStats, MidIR } from '@go-go-golems/ctk-mid';
import { tk } from '@go-go-golems/compiler-toolkit';
import { checkedRuntime, classLayout, fieldOffset } from './classes.ts';
import { LAYOUT, ROOT_ADDRESS } from './heap.ts';
import { ABORT, GLOBAL, PAGE } from './lib.ts';
import type { MemoryPlan, Rt, RuntimeModule } from './lib.ts';
import { lineage } from './types.ts';
import type { ClassType } from './types.ts';

type V = AnyValue;
type B = Record<string, (...a: unknown[]) => V>;

export const ALLOCATE_RAW_SLOW = 'AllocateRawSlow';
/** the function every collection runs in: the root pass finds the calls that may collect by this name */
export const COLLECTOR = 'CollectGarbage';
export const ROOT_STACK_OVERFLOW = 'RootStackOverflow';
export const WRITE_BARRIER = 'WriteBarrier';

/** the bytes of a card of the image */
export const CARD_BYTES = 512;
/** the first semispace's size */
export const SEMISPACE_BYTES = 4 << 20;
/**
 * The collector's descriptor: the addresses of its parts, at a fixed address in the free bytes after the roots
 * (heap.ts), written as a data segment when the module is finished (the runtime is lowered before the memory is laid
 * out). Zero in a module without a collector. Fields (i32): flags (1: the module collects), the root stack's base, the
 * image's start and end, the card table, the number of cards, the first-object table, the scratch area.
 */
export function gcDescriptor(): number {
  // a function, not a constant: heap.ts and this file import each other
  const at = Math.ceil(LAYOUT.rootsEnd / 64) * 64;
  if (at + DESCRIPTOR.bytes > LAYOUT.hostSpace) throw new Error('the collector descriptor overlaps the host space');
  return at;
}
const DESCRIPTOR = { flags: 0, rootStackBase: 4, imageStart: 8, imageEnd: 12, cards: 16, cardCount: 20, firstObjects: 24, scratch: 28, bytes: 32 } as const;
/** the bytes of the scratch area */
const SCRATCH_BYTES = 256;
/** the byte every byte of an abandoned semispace is set to: a word of them is a tagged pointer (low bits 01) to an
 * address past linear memory's 1 GiB maximum, so a stale pointer traps at its first use (design-doc/01 §5.6) */
export const ZAP_BYTE = 0xf1;

export interface GcOptions {
  /** collect at every `interval`-th allocation, each taking the slow path (0, the default: when the space is full) */
  interval?: number;
  /** run the heap verifier before and after each collection (default: under TK_CHECKS) */
  verify?: boolean;
  /** the first semispace's size in bytes (a multiple of 8) */
  semispace?: number;
  /** the image the card table covers: [LAYOUT.allocationStart, end), and where each of its objects starts (none: the
   * module's memory has no image whose objects may change) */
  image?: { end: number; objects: number[] };
}

/** where the collector's parts are (MemoryPlan.gc) */
export interface GcLayout {
  interval: number;
  verify: boolean;
  imageStart: number;
  imageEnd: number;
  cards: number;
  cardCount: number;
  firstObjects: number;
  scratch: number;
  space: number;
  semispace: number;
}

/** mark a mid value as a tagged value (a root for the precise pass); returns it */
export function tagged<T extends V>(v: T): T {
  GC_ROOT.set(v, true);
  return v;
}

/** whether a module has a collector: it has a root stack */
export const collects = (m: { memory: MemoryPlan }): boolean => !!m.memory.rootStack;

/** the first values of the collector's globals, and `limit` and `gc_interval` (lib.ts moduleGlobals) */
export function gcGlobals(memory: MemoryPlan): { limit: number; interval: number; values: number[] } {
  const g = memory.gc;
  if (!g) {
    // no collector: one space from start to the end of memory
    const end = memory.pages * PAGE;
    return { limit: end, interval: 0, values: [memory.start, end, end, end, 0] };
  }
  const end = g.space + g.semispace;
  return { limit: g.interval ? g.space : end, interval: g.interval, values: [g.space, end, end, end + g.semispace, g.interval] };
}

/** what a module needs at `finish` (lib.ts): with a root stack the collector's layout, the overflow function the root
 * pass calls and the write barrier; the allocator's slow path when something allocates and the runtime's gc.rtq is
 * not in the module */
export function finishGc(m: RuntimeModule): void {
  const defined = (n: string) => m.ir.fns.some(f => f.name === n);
  if (collects(m)) {
    layOut(m);
    if (!defined(ROOT_STACK_OVERFLOW)) defineRootStackOverflow(m);
  } else if (m.has(ROOT_STACK_OVERFLOW) && !defined(ROOT_STACK_OVERFLOW)) m.define(ROOT_STACK_OVERFLOW, ['i32'], [], rt => rt.abort(ABORT.rootStackOverflow));
  if (m.has(WRITE_BARRIER) && !defined(WRITE_BARRIER)) defineWriteBarrier(m);
  if (m.has(ALLOCATE_RAW_SLOW) && !defined(ALLOCATE_RAW_SLOW)) defineGrowingAllocator(m);
}

/** the collector's layout from `memory.start` on, and the memory's size */
function layOut(m: RuntimeModule): void {
  const o = m.gc;
  const align = (n: number, k: number) => Math.ceil(n / k) * k;
  const imageStart = LAYOUT.allocationStart;
  const imageEnd = Math.max(imageStart, o.image?.end ?? imageStart);
  const cardCount = Math.ceil((imageEnd - imageStart) / CARD_BYTES);
  const cards = align(m.memory.start, 8);
  const firstObjects = align(cards + cardCount, 8);
  const scratch = align(firstObjects + 4 * cardCount, 8);
  const space = align(scratch + SCRATCH_BYTES, 8);
  const semispace = o.semispace ?? SEMISPACE_BYTES;
  m.memory.gc = { interval: o.interval ?? 0, verify: o.verify ?? tk.checks(), imageStart, imageEnd, cards, cardCount, firstObjects, scratch, space, semispace };
  const d = new DataView(new ArrayBuffer(DESCRIPTOR.bytes));
  const fields: [number, number][] = [
    [DESCRIPTOR.flags, 1],
    [DESCRIPTOR.rootStackBase, m.memory.rootStack!.base],
    [DESCRIPTOR.imageStart, imageStart],
    [DESCRIPTOR.imageEnd, imageEnd],
    [DESCRIPTOR.cards, cards],
    [DESCRIPTOR.cardCount, cardCount],
    [DESCRIPTOR.firstObjects, firstObjects],
    [DESCRIPTOR.scratch, scratch],
  ];
  for (const [at, v] of fields) d.setInt32(at, v, true);
  m.datas.push({ at: gcDescriptor(), bytes: new Uint8Array(d.buffer) });
  m.memory.start = space;
  m.memory.pages = Math.max(m.memory.pages, Math.ceil((space + 2 * semispace) / PAGE));
  if (m.memory.maxPages !== undefined) m.memory.maxPages = Math.max(m.memory.maxPages, m.memory.pages);
  // the first-object table: for each card, the last object that starts at or before the card's start
  if (cardCount) {
    const starts = [...(o.image?.objects ?? [])].filter(a => a >= imageStart && a < imageEnd).sort((a, b) => a - b);
    const table = new DataView(new ArrayBuffer(4 * cardCount));
    let k = 0;
    for (let i = 0; i < cardCount; i++) {
      const at = imageStart + i * CARD_BYTES;
      while (k + 1 < starts.length && starts[k + 1] <= at) k++;
      table.setInt32(4 * i, starts[k] ?? imageStart, true);
    }
    m.datas.push({ at: firstObjects, bytes: new Uint8Array(table.buffer) });
  }
}

/** the room RootStackOverflow gives beyond the top it was asked for: one call per this many bytes of growth after each
 * collection */
export const ROOT_STACK_SLACK = 8 << 10;

/** RootStackOverflow(top): a reservation would end at `top`, past root_limit. Past the root stack's end it aborts;
 * otherwise root_limit goes up to top + ROOT_STACK_SLACK (the end at most), which keeps every word at or above it zero:
 * the words between are zero already (CTK-JS-017 design-doc/01 §2.2) */
function defineRootStackOverflow(m: RuntimeModule): void {
  const rs = m.memory.rootStack!;
  const end = rs.base + rs.size;
  m.define(ROOT_STACK_OVERFLOW, ['i32'], [], (rt, top) => {
    const b = rt.b as unknown as B;
    const full = rt.label('root_stack_full');
    rt.branchOut(b['i32.gt_u'](top, rt.int32(end)), full);
    const raised = b['i32.add'](top, rt.int32(ROOT_STACK_SLACK));
    b['global.set'](b.select(raised, rt.int32(end), b['i32.lt_u'](raised, rt.int32(end))), { global: GLOBAL.root_limit });
    rt.ret();
    rt.bind(full);
    rt.abort(ABORT.rootStackOverflow);
  });
}

/** WriteBarrier(slot): the card of the field at address `slot` is dirty when the field is in the image (one unsigned
 * comparison otherwise) */
function defineWriteBarrier(m: RuntimeModule): void {
  m.define(WRITE_BARRIER, ['i32'], [], (rt, slot) => {
    const g = m.memory.gc;
    const b = rt.b as unknown as B;
    if (g && g.cardCount) {
      const d = b['i32.sub'](slot, rt.int32(g.imageStart));
      const out = rt.label('not_image');
      rt.branchOut(b['i32.ge_u'](d, rt.int32(g.imageEnd - g.imageStart)), out);
      b['i32.store8'](b['i32.shr_u'](d, rt.int32(9)), rt.int32(1), { offset: g.cards, align: 0 });
      rt.ret();
      rt.bind(out);
    }
    rt.ret();
  });
}

/** after a store of a tagged value into a field of an object that may be in the image, at `where` (an address and a
 * constant offset): the write barrier */
export function writeBarrier(rt: Rt, where: { addr: V; offset: number }): void {
  rt.module.declare(WRITE_BARRIER, ['i32'], []);
  const b = rt.b as unknown as B;
  rt.call(WRITE_BARRIER, where.offset ? b['i32.add'](where.addr, rt.int32(where.offset)) : where.addr);
}

/** AllocateRawSlow(size) → address in a module whose runtime has no gc.rtq: take the bytes below the space's end, else
 * grow memory by at least the shortfall and at least 1 MiB when it may grow, else abort */
function defineGrowingAllocator(m: RuntimeModule): void {
  const grows = (m.memory.maxPages ?? m.memory.pages) > m.memory.pages;
  m.define(ALLOCATE_RAW_SLOW, ['i32'], ['i32'], (rt, size) => {
    const b = rt.b as unknown as B;
    const top = b['global.get']({ global: GLOBAL.top, ty: 'i32' });
    const next = b['i32.add'](top, size);
    const limit = b['global.get']({ global: GLOBAL.limit, ty: 'i32' });
    const short = rt.label('short');
    const wrapped = b['i32.lt_u'](next, top);
    rt.branchOut(b['i32.or'](b['i32.gt_u'](next, limit), wrapped), short);
    b['global.set'](next, { global: GLOBAL.top });
    rt.ret(top);
    rt.bind(short);
    if (!grows) {
      rt.abort(ABORT.heapExhausted);
      return;
    }
    const want = b['i32.shr_u'](b['i32.add'](b['i32.sub'](next, limit), rt.int32(PAGE - 1)), rt.int32(16));
    const pages = b.select(want, rt.int32(16), b['i32.gt_u'](want, rt.int32(16)));
    const failed = rt.label('grow_failed');
    rt.branchOut(b['i32.or'](wrapped, b['i32.eq'](b['memory.grow'](pages), rt.int32(-1))), failed);
    b['global.set'](b['i32.add'](limit, b['i32.shl'](pages, rt.int32(16))), { global: GLOBAL.limit });
    b['global.set'](next, { global: GLOBAL.top });
    rt.ret(top);
    rt.bind(failed);
    rt.abort(ABORT.heapExhausted);
  });
}

/** the precise root pass over a finished module, before mid's optimizer (nothing without a root stack) */
export function keepRoots(ir: ModuleOf<MidIR>, m: RuntimeModule): GcRootsStats | null {
  if (!collects(m)) return null;
  keepCollectorsCalled(ir, [COLLECTOR]);
  return keepGcRoots(ir, { mode: 'precise', collectors: [COLLECTOR], rootStack: { sp: GLOBAL.root_sp, limit: GLOBAL.root_limit, overflow: ROOT_STACK_OVERFLOW } });
}

/** set the heap back to empty: a boundary entry of CTK-JS-002's mixed mode (no heap value outlives its call). The root
 * stack's words point into the heap emptied, so they are cleared from the base (the entry's own words included, which
 * it has not written yet) to root_limit, which goes down to root_sp (CTK-JS-017 design-doc/01 §2.2) */
export function resetHeap(rt: Rt): void {
  const b = rt.b as unknown as B;
  const space = b['global.get']({ global: GLOBAL.gc_space, ty: 'i32' });
  b['global.set'](space, { global: GLOBAL.top });
  b['global.set'](rt.module.gc.interval ? space : b['global.get']({ global: GLOBAL.gc_space_end, ty: 'i32' }), { global: GLOBAL.limit });
  const rs = rt.module.memory.rootStack;
  if (rs) {
    const limit = b['global.get']({ global: GLOBAL.root_limit, ty: 'i32' });
    b['memory.fill'](rt.int32(rs.base), rt.int32(0), b['i32.sub'](limit, rt.int32(rs.base)));
    b['global.set'](b['global.get']({ global: GLOBAL.root_sp, ty: 'i32' }), { global: GLOBAL.root_limit });
  }
}

// ---------------------------------------------------------------- generated from the class declarations
/** what the collector needs of a concrete class: its instance type, its fixed tagged fields' offsets, its indexed
 * field (when it has one: its offset, element size, length field's offset, whether the elements are tagged), whether
 * its size is its map's instanceSize (a JSObject: in-object words up to it are tagged) */
interface ClassShape {
  name: string;
  type: number;
  tagged: number[];
  size: number;
  indexed: { offset: number; elementSize: number; length: number; tagged: boolean } | null;
  object: boolean;
}

let shapes: ClassShape[] | null = null;
/** every concrete class's shape, from the runtime's class declarations (runtime/*.rtq) */
export function classShapes(): ClassShape[] {
  if (shapes) return shapes;
  const out: ClassShape[] = [];
  for (const c of checkedRuntime().classes.values()) {
    if (c.types.own === null) continue;
    const l = classLayout(c.name);
    const taggedFields: number[] = [];
    for (const k of lineage(c)) for (const f of k.fields) if (f.type.kind === 'tagged') taggedFields.push(l.offsets.get(f.name)!);
    const ix = l.indexed;
    out.push({
      name: c.name,
      type: c.types.own,
      tagged: taggedFields.sort((a, b) => a - b),
      size: l.size,
      indexed: ix ? { offset: ix.offset, elementSize: ix.elementSize, length: fieldOffset(c.name, ix.length), tagged: ix.type.kind === 'tagged' } : null,
      object: lineage(c).some((k: ClassType) => k.name === 'JSObject'),
    });
  }
  return (shapes = out);
}

const mapField = (field: string) => fieldOffset('Map', field);

/** the address (i32) of the map of the object at address a */
function mapOf(rt: Rt, a: V): V {
  const b = rt.b as unknown as B;
  return b['i32.sub'](b['i32.wrap_i64'](b['i64.load'](a, { offset: 0, align: 3 })), rt.int32(1));
}

/** HeapObjectSize(a): the bytes of the object at address a. A class of fixed size has its size in its map's
 * instanceSize; a class with an indexed field (instanceSize 0) by its formula: header + length × element, 8-aligned */
export function heapObjectSize(rt: Rt, a: V): V {
  const b = rt.b as unknown as B;
  const map = mapOf(rt, a);
  const size = b['i32.load'](map, { offset: mapField('instanceSize'), align: 2 });
  const done = rt.label('size', ['i32']);
  const variable = rt.label('variable_size');
  const fixed = rt.label('fixed_size');
  rt.branch(b['i32.eqz'](size), variable, fixed);
  rt.bind(fixed);
  rt.goto(done, size);
  rt.bind(variable);
  const type = b['i32.load'](map, { offset: mapField('instanceType'), align: 2 });
  for (const s of classShapes()) {
    if (!s.indexed) continue;
    const no = rt.label(`not_${s.name}`);
    const yes = rt.label(s.name);
    rt.branch(b['i32.eq'](type, rt.int32(s.type)), yes, no);
    rt.bind(yes);
    const n = b['i32.load'](a, { offset: s.indexed.length, align: 2 });
    const bytes = b['i32.add'](rt.int32(s.indexed.offset + 7), s.indexed.elementSize === 1 ? n : b['i32.shl'](n, rt.int32(Math.log2(s.indexed.elementSize))));
    rt.goto(done, b['i32.and'](bytes, rt.int32(-8)));
    rt.bind(no);
  }
  quietAbort(rt, ABORT.heapVerify);
  return rt.bind(done)[0];
}

/** stop inside generated code (an object of no known class): the reason in `abort`, and a trap, with no message */
function quietAbort(rt: Rt, reason: number): void {
  const b = rt.b as unknown as B;
  b['global.set'](rt.int32(reason), { global: GLOBAL.abort });
  b.unreachable();
}

/** a loop over addresses from `from` (inclusive) to `to` (exclusive) by `step`, building `body(address)` */
function forRange(rt: Rt, from: V, to: V, step: number, body: (at: V) => void): void {
  const b = rt.b as unknown as B;
  const head = rt.label('visit_loop', ['i32'], true);
  const each = rt.label('visit_each');
  const exit = rt.label('visit_done');
  rt.goto(head, from);
  const [at] = rt.bind(head);
  rt.branch(b['i32.lt_u'](at, to), each, exit);
  rt.bind(each);
  body(at);
  rt.goto(head, b['i32.add'](at, rt.int32(step)));
  rt.seal(head);
  rt.bind(exit);
}

/**
 * visit the address of every tagged field of the object at address a: its fixed tagged fields (the map first), its
 * indexed field's elements when they are tagged, and for a JSObject every word from its class's size up to its map's
 * instanceSize (in-object properties). Classes with the same fields share one case; an unknown instance type aborts.
 */
export function visitTaggedFields(rt: Rt, a: V, visit: (slot: V) => void): void {
  const b = rt.b as unknown as B;
  const map = mapOf(rt, a);
  const type = b['i32.load'](map, { offset: mapField('instanceType'), align: 2 });
  const groups = new Map<string, ClassShape[]>();
  for (const s of classShapes()) {
    const key = JSON.stringify([s.tagged, s.indexed?.tagged ? s.indexed : null, s.object ? s.size : null]);
    groups.set(key, [...(groups.get(key) ?? []), s]);
  }
  const done = rt.label('visited');
  for (const group of groups.values()) {
    const s = group[0];
    const yes = rt.label(`visit_${s.name}`);
    const no = rt.label(`not_${s.name}`);
    const test = group.map(g => b['i32.eq'](type, rt.int32(g.type))).reduce((x, y) => b['i32.or'](x, y));
    rt.branch(test, yes, no);
    rt.bind(yes);
    for (const off of s.tagged) visit(off === 0 ? a : b['i32.add'](a, rt.int32(off)));
    if (s.indexed?.tagged) {
      const n = b['i32.load'](a, { offset: s.indexed.length, align: 2 });
      const first = b['i32.add'](a, rt.int32(s.indexed.offset));
      forRange(rt, first, b['i32.add'](first, b['i32.shl'](n, rt.int32(3))), 8, visit);
    }
    if (s.object) {
      const end = b['i32.add'](a, b['i32.load'](mapOf(rt, a), { offset: mapField('instanceSize'), align: 2 }));
      forRange(rt, b['i32.add'](a, rt.int32(s.size)), end, 8, visit);
    }
    rt.goto(done);
    rt.bind(no);
  }
  quietAbort(rt, ABORT.heapVerify);
  rt.bind(done);
}

/** the addresses of the roots region's objects (heap.ts ROOT_ADDRESS), for the verifier */
export const rootObjects = (): number[] => Object.values(ROOT_ADDRESS).sort((x, y) => x - y);

// ---------------------------------------------------------------- gc.rtq's extern macros
type Extern = (rt: Rt, args: V[]) => V | undefined;
// globals by name: GLOBAL is read when a binding runs (lib.ts and this file import each other)
type GlobalName = keyof typeof GLOBAL;
const g32 = (name: GlobalName): Extern => rt => (rt.b as unknown as B)['global.get']({ global: GLOBAL[name], ty: 'i32' });
const s32 =
  (name: GlobalName): Extern =>
  (rt, [x]) => {
    (rt.b as unknown as B)['global.set'](x, { global: GLOBAL[name] });
    return undefined;
  };
/** a field of the collector's descriptor (0 in a module without a collector) */
const descriptor =
  (field: keyof typeof DESCRIPTOR): Extern =>
  rt =>
    (rt.b as unknown as B)['i32.load'](rt.int32(gcDescriptor() + DESCRIPTOR[field]), { offset: 0, align: 2 });

export const GC_EXTERNS: Readonly<Record<string, Extern>> = {
  // raw memory
  LoadWord: (rt, [a]) => (rt.b as unknown as B)['i64.load'](a, { offset: 0, align: 3 }),
  StoreWord: (rt, [a, w]) => void (rt.b as unknown as B)['i64.store'](a, w, { offset: 0, align: 3 }),
  LoadInt32: (rt, [a]) => (rt.b as unknown as B)['i32.load'](a, { offset: 0, align: 2 }),
  StoreInt32: (rt, [a, x]) => void (rt.b as unknown as B)['i32.store'](a, x, { offset: 0, align: 2 }),
  LoadByte: (rt, [a]) => (rt.b as unknown as B)['i32.load8_u'](a, { offset: 0, align: 0 }),
  StoreByte: (rt, [a, x]) => void (rt.b as unknown as B)['i32.store8'](a, x, { offset: 0, align: 0 }),
  MemoryCopy: (rt, [d, s, n]) => void (rt.b as unknown as B)['memory.copy'](d, s, n),
  MemoryFill: (rt, [d, x, n]) => void (rt.b as unknown as B)['memory.fill'](d, x, n),
  MemoryGrow: (rt, [pages]) => (rt.b as unknown as B)['memory.grow'](pages),
  WordToAddress: (rt, [w]) => (rt.b as unknown as B)['i32.wrap_i64'](w),
  AddressToWord: (rt, [a]) => (rt.b as unknown as B)['i64.extend_i32_u'](a),
  ObjectAt: (rt, [a]) => rt.tagPointer(a),
  AddressOf: (rt, [o]) => (rt.b as unknown as B)['i32.sub'](rt.address(o), rt.int32(1)),
  StringCharsAddress: (rt, [s]) => (rt.b as unknown as B)['i32.add'](rt.address(s), rt.int32(fieldOffset('SeqOneByteString', 'chars') - 1)),
  // the heap's globals
  HeapTop: g32('top'),
  SetHeapTop: s32('top'),
  SetHeapLimit: s32('limit'),
  GcSpace: g32('gc_space'),
  SetGcSpace: s32('gc_space'),
  GcSpaceEnd: g32('gc_space_end'),
  SetGcSpaceEnd: s32('gc_space_end'),
  GcOther: g32('gc_other'),
  SetGcOther: s32('gc_other'),
  GcOtherEnd: g32('gc_other_end'),
  SetGcOtherEnd: s32('gc_other_end'),
  GcCount: g32('gc_count'),
  SetGcCount: s32('gc_count'),
  GcCountdown: g32('gc_countdown'),
  SetGcCountdown: s32('gc_countdown'),
  GcInterval: g32('gc_interval'),
  RootStackBase: descriptor('rootStackBase'),
  RootStackTop: g32('root_sp'),
  RootStackLimit: g32('root_limit'),
  SetRootStackLimit: s32('root_limit'),
  // the pending exception as a word (the i32 tagging, which has no collector, still lowers the runtime)
  PendingWord: rt => {
    const b = rt.b as unknown as B;
    const g = b['global.get']({ global: GLOBAL.pending_exception, ty: rt.module.tagged });
    return rt.module.tagged === 'i64' ? g : b['i64.extend_i32_u'](g);
  },
  SetPendingWord: (rt, [w]) => {
    const b = rt.b as unknown as B;
    b['global.set'](rt.module.tagged === 'i64' ? w : b['i32.wrap_i64'](w), { global: GLOBAL.pending_exception });
    return undefined;
  },
  // the layout
  CollectorEnabled: descriptor('flags'),
  // options known while the runtime is lowered: the verifier, and messages (a module with an image and WASI output)
  VerifyHeapEnabled: rt => rt.int32(rt.module.gc.verify ?? tk.checks() ? 1 : 0),
  ImageStart: descriptor('imageStart'),
  ImageEnd: descriptor('imageEnd'),
  CardTable: descriptor('cards'),
  CardCount: descriptor('cardCount'),
  FirstObjectTable: descriptor('firstObjects'),
  GcScratch: descriptor('scratch'),
  MetaMapWord: rt => (rt.b as unknown as B)['i64.const'](BigInt(ROOT_ADDRESS.Map + 1)),
  MessagesEnabled: rt => rt.int32(rt.module.image && rt.module.has('fd_write') ? 1 : 0),
  // generated from the class declarations
  HeapObjectSize: (rt, [a]) => heapObjectSize(rt, a),
  EvacuateObjectFields: (rt, [a]) => void visitTaggedFields(rt, a, slot => rt.call('EvacuateSlot', slot)),
  EvacuateImageObjectFields: (rt, [a]) => void visitTaggedFields(rt, a, slot => rt.call('EvacuateImageSlot', slot)),
  VerifyObjectFields: (rt, [a]) => void visitTaggedFields(rt, a, slot => rt.call('VerifySlot', slot)),
  VerifyImageObjectFields: (rt, [a]) => void visitTaggedFields(rt, a, slot => rt.call('VerifyImageSlot', slot)),
  // rule 7's count of the references to boxes (CTK-JS-015 design-doc/01 §3.5), in image and heap objects alike
  CountBoxReferences: (rt, [a]) => void visitTaggedFields(rt, a, slot => rt.call('CountBoxSlot', slot)),
  ForEachRootObject: (rt, [which]) => {
    // which: 0 mark each root's start, 1 verify each root's fields, 2 each root's invariants
    for (const at of rootObjects()) rt.call('VerifyRootObject', rt.int32(at), which);
    return undefined;
  },
  // stopping inside the collector: its own message first (gc.rtq's RawMessage, which writes the rule and the address as
  // digits; ReportAbort allocates nothing either since CTK-JS-003's WriteRaw, but says only the reason)
  GcAbort: (rt, [reason]) => {
    (rt.b as unknown as B)['global.set'](reason, { global: GLOBAL.abort });
    return undefined;
  },
};
