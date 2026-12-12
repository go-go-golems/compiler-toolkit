// spec/specialize.ts — the interpreter specializer (CTK-045; the design is the ticket's design-doc/01): a direct call
// of a function that carries a `spec.key` marker (an interpreter, annotated with ctk/specialize.h), made with a constant
// argument (its bytecode), is replaced by the interpreter's work for that argument with everything that depends only
// on the constants done: the first Futamura projection.
//
// The pass evaluates the interpreter's mid on abstract states (§3.1): a value is a constant, an address into a private
// region (a frame slot whose address does not escape, or memory `spec.private` declares), or dynamic (computed by the
// emitted code). Private regions are kept as entries (offset, width, value), so the interpreter's operand stack and
// frame arrays become SSA values; loads from a range `spec.const` declared fold to the module's data.
//
// A node is (interpreter block, context, entry state); the context is the value the last `spec.key` saw. Phase 1
// computes the nodes and their states on tokens without code (a worklist to a fixed point: a state only gets more
// general), phase 2 emits one block per node, a block parameter per dynamic slot, into the caller (§3.2–3.3). Paths
// with different constants are kept apart at a block up to `split` copies, except at the marker of a key value two
// others reach (a leader: a loop header of the bytecode), where they join, which keeps the bytecode's loops loops and
// bounds the work (§3.4). Branches refine: an equality makes a value a constant on its edge, an order puts a `refine`
// with a range fact (values.ts) on its edge (§3.5).
//
// What the pass cannot do (a key that is not constant, an address into a region that is not constant, a region's
// address passed to a call, more nodes than `maxCopies`) leaves the call alone and is reported, never a wrong result.

import { tk } from '@go-go-golems/compiler-toolkit';
import type { AnyBuilder, AnyValue, Block, Fn, ModuleOf } from '@go-go-golems/compiler-toolkit';
import type { MidIR, MidType } from '../ir.ts';
import { typedParams } from '../ir.ts';
import type { Data } from '../module.ts';
import { LOADS, STORES, accessBytes } from '../opcodes.ts';
import { POISON } from '../facts.ts';
import { VALUE_FACTS } from '../values.ts';
import { makeConst } from '../opt/util.ts';
import { inlineCalls } from '../opt/inline.ts';

type V = AnyValue;
type B = Block<any>;
type F = Fn<any>;

// ------------------------------------------------------------------ the API

export interface SpecializeOptions {
  /** the module's data segments: where loads from constant memory read */
  data?: readonly Data[];
  /** false: only remove the markers */
  enabled?: boolean;
  /** the most nodes for one call (default 20 000) */
  maxCopies?: number;
  /** the most copies of one block per context that differ in their constants (default 8, and 64 when
   * that refuses the call) */
  split?: number;
  /** why a call was left alone */
  log?: (message: string) => void;
  /**
   * the parameters to specialize on, by interpreter name (indices); the others are dynamic even where a call passes a
   * constant. Default: every constant argument. A call that passes none of the named ones as a constant is skipped.
   */
  on?: Readonly<Record<string, readonly number[]>>;
  /**
   * inline small and always_inline callees into each interpreter first (opt/inline.ts, limited to the interpreters as
   * callers), so that its helpers (`get_u16`, `JS_DupValue`) are code the pass sees through, not calls. Default true.
   */
  inline?: boolean;
}

/** an abstract value */
export type Abs =
  | { k: 'const'; t: string; c: unknown; re?: V }
  | { k: 'ptr'; r: number; off: number }
  | { k: 'dyn'; t: string; x: object; nz?: true }
  /** the address of a stack slot that is not private: memory, one slot for every copy (Spec.slotOf) */
  | { k: 'slot'; v: V }
  | { k: 'frame' };

/** a slot of a state that is a block parameter of its node's block when dynamic */
export type Slot = { env: V } | { r: number; off: number; w: number };

/** a node: an interpreter block in a context, with its entry state */
export interface SpecNode {
  id: number;
  block: B;
  /** the key value of its context (undefined before the first marker) */
  key: unknown;
  /** the node at the marker that opened its context (itself for a marker node); null before the first marker */
  ctx: SpecNode | null;
  state: State;
  /** how often its state was made more general (phase 1) */
  version: number;
  /** phase 2: the emitted block, its slots in parameter order and their parameters */
  emitted?: B;
  slots?: Slot[];
  /** phase 2: its entry state with the emitted code's values (parameters, or its one predecessor's values) */
  entry?: State;
  /** phase 2: for each parameter, every slot that holds its value (the first is `slots`' entry) */
  alias?: Slot[][];
  params?: V[];
}

export interface Specialization {
  caller: F;
  callee: F;
  /** every emitted node, the entry first */
  nodes: SpecNode[];
  /** the key values reached */
  keys: unknown[];
  /** the keys where paths join */
  leaders: unknown[];
  /** the block after the call, whose parameters are the results */
  after: B;
  /** the refines made on edges, with their facts (values.ts VALUE_FACTS) */
  refines: V[];
  /** emitted block → the node it belongs to (an edge block: the node it leaves) */
  owner: Map<B, SpecNode>;
  /** the private regions by id: their size, and the frame slot each one is (none: memory `spec.private` declared) */
  regions: { size: number; slot?: V }[];
  /** the interpreter's stack slots that stayed memory → the caller's slot each became */
  slots: Map<V, V>;
  /** the slots of a node's block's state in order (its live-in values, then its parameters) */
  order: (block: B) => V[];
  /** how many calls took a private region's address, so that the region was written to memory around them */
  materialized: number;
}

export interface SpecializeReport {
  specialized: Specialization[];
  /** calls left alone, and why */
  refused: { caller: string; callee: string; reason: string }[];
}

/** a value of one type read back as another of the same width: the reinterpreting op (CTK-JS-020: a union's store
 * and load) */
const REINTERPRET: Record<string, string> = { 'ptr>i32': 'ptr.toint', 'i32>ptr': 'ptr.fromint', 'f64>i64': 'i64.reinterpret_f64', 'i64>f64': 'f64.reinterpret_i64', 'f32>i32': 'i32.reinterpret_f32', 'i32>f32': 'f32.reinterpret_i32' };

class Refuse extends Error {}
/** too many nodes: more copies per block would not help */
class TooLarge extends Refuse {}
const refuse = (m: string): never => {
  throw new Refuse(m);
};

// ------------------------------------------------------------------ abstract state

interface Entry {
  off: number;
  w: number;
  /** constant bytes, or a dynamic or pointer value of type t */
  bytes?: Uint8Array;
  val?: Abs;
  t?: string;
}

export interface State {
  env: Map<V, Abs>;
  /** region id → its known entries, sorted by offset, not overlapping */
  mem: Map<number, Entry[]>;
  /** the ranges [lo, hi) declared constant on the path */
  consts: [number, number][];
}

const cloneState = (s: State): State => ({
  env: new Map(s.env),
  mem: new Map([...s.mem].map(([r, es]) => [r, es.map(e => ({ ...e }))])),
  consts: s.consts.slice(),
});

const hex = (b: Uint8Array) => Array.from(b, x => x.toString(16).padStart(2, '0')).join('');
function absKey(a: Abs | undefined): string {
  if (!a) return '?';
  switch (a.k) {
    case 'const':
      return `c${a.t}:${String(a.c)}`;
    case 'ptr':
      return `p${a.r}+${a.off}`;
    case 'dyn':
      return `d${a.t}${a.nz ? '!' : ''}`;
    case 'slot':
      return `s${a.v.ref}`;
    case 'frame':
      return 'f';
  }
}
/** a state's shape: its constants, pointers and dynamic positions (not which dynamic values) */
function shapeOf(s: State, order: V[]): string {
  // dynamic slots are numbered by their value: two slots holding one value are part of the shape (a local and its copy
  // on the operand stack), so a branch that proves something about one of them proves it about the other
  const ids = new Map<object, number>();
  const key = (a: Abs | undefined) => {
    if (a?.k !== 'dyn') return absKey(a);
    if (!ids.has(a.x)) ids.set(a.x, ids.size);
    return `${absKey(a)}#${ids.get(a.x)}`;
  };
  const parts = order.map(v => key(s.env.get(v)));
  for (const r of [...s.mem.keys()].sort((a, b) => a - b))
    for (const e of s.mem.get(r)!) parts.push(`${r}@${e.off}/${e.w}=${e.bytes ? hex(e.bytes) : key(e.val)}`);
  parts.push(s.consts.map(([a, b]) => `${a}-${b}`).join(','));
  return parts.join('|');
}

/** the region addresses a state holds, and where */
function addressesOf(s: State, order: V[]): string {
  const parts: string[] = [];
  order.forEach((v, i) => {
    const a = s.env.get(v);
    if (a?.k === 'ptr') parts.push(`${i}:${a.r}+${a.off}`);
  });
  for (const [r, es] of s.mem) for (const e of es) if (e.val?.k === 'ptr') parts.push(`${r}@${e.off}:${e.val.r}+${e.val.off}`);
  return parts.join(',');
}

// ------------------------------------------------------------------ the interpreter's facts: markers, liveness, privacy

const MARKERS: ReadonlySet<string> = new Set(['spec.key', 'spec.const', 'spec.private']);
const LOAD_SET: ReadonlySet<string> = new Set(LOADS);
const STORE_SET: ReadonlySet<string> = new Set(STORES);
const isMarkerBlock = (b: B): V | null => {
  const v = (b.values() as V[]).find(x => x.kind !== 'arg');
  return v && v.kind === 'spec.key' ? v : null;
};

/** live-in values of each block (defined elsewhere, read here or after), sorted by id */
function liveness(fn: F): Map<B, V[]> {
  const blocks = fn.blocks as B[];
  const use = new Map<B, Set<V>>(),
    def = new Map<B, Set<V>>();
  for (const b of blocks) {
    const d = new Set<V>(),
      u = new Set<V>();
    for (const v of b.values() as V[]) {
      for (const a of v.args as V[]) if (!d.has(a)) u.add(a);
      d.add(v);
    }
    use.set(b, u);
    def.set(b, d);
  }
  const live = new Map<B, Set<V>>(blocks.map(b => [b, new Set(use.get(b))]));
  for (let changed = true; changed; ) {
    changed = false;
    for (const b of [...blocks].reverse()) {
      const l = live.get(b)!;
      for (const s of b.succs as B[])
        for (const v of live.get(s)!)
          if (!def.get(b)!.has(v) && !l.has(v)) {
            l.add(v);
            changed = true;
          }
    }
  }
  return new Map([...live].map(([b, s]) => [b, [...s].sort((x, y) => (x.id ?? 0) - (y.id ?? 0))]));
}

/** the frame slots that stay abstract: those whose address reaches only accesses, bulk ops, markers, call arguments,
 * block parameters and ptr.add; and those `spec.private` names */
function privateSlots(fn: F): Set<V> {
  const out = new Set<V>();
  for (const s of fn.values('stack.slot') as V[]) {
    const work: V[] = [s],
      seen = new Set<V>();
    let ok = true;
    while (work.length && ok) {
      const p = work.pop()!;
      if (seen.has(p)) continue;
      seen.add(p);
      for (const u of p.uses as V[]) {
        if (u.kind === 'ptr.add' && u.args[0] === p && u.args[1] !== p) work.push(u);
        else if ((LOAD_SET.has(u.kind) || STORE_SET.has(u.kind)) && u.args[0] === p && u.args[1] !== p) continue;
        else if (u.kind === 'memory.copy' && u.args[2] !== p) continue;
        else if (u.kind === 'memory.fill' && u.args[0] === p && u.args[1] !== p && u.args[2] !== p) continue;
        else if (MARKERS.has(u.kind)) continue;
        // an argument of a call: the region is written to memory around that call (Spec.callWithRegions)
        else if ((u.kind === 'call' || u.kind === 'call_indirect') && (u.kind === 'call' || u.args[u.args.length - 1] !== p)) continue;
        else if (u.op.terminator && u.edges && !(u.own as V[]).includes(p)) {
          // a block parameter that receives it
          for (const e of u.edges as { block: B; args: V[] }[]) e.args.forEach((a, i) => a === p && work.push((e.block.params as V[])[i]!));
        } else ok = false;
      }
    }
    if (ok) out.add(s);
  }
  for (const m of fn.values('spec.private') as V[]) {
    let p = m.args[0] as V;
    while (p.kind === 'ptr.add' || p.kind === 'ptr.fromint' || p.kind === 'ptr.toint') p = p.args[0] as V;
    if (p.kind === 'stack.slot') out.add(p);
  }
  return out;
}

// ------------------------------------------------------------------ constant memory and byte-level evaluation

class Image {
  declare segs: { at: number; bytes: Uint8Array }[];
  constructor(data: readonly Data[]) {
    this.segs = [];
    for (const d of data) {
      if (d.mode !== 'active' || d.memory !== 0) continue;
      const o = d.offset?.[0];
      if (o?.op !== 'i32.const') continue;
      this.segs.push({ at: (o.value as number) >>> 0, bytes: d.bytes });
    }
  }
  /** n bytes at a (zero where no segment is: static data the program did not initialize) */
  read(a: number, n: number): Uint8Array {
    const out = new Uint8Array(n);
    for (const s of this.segs) {
      const lo = Math.max(a, s.at),
        hi = Math.min(a + n, s.at + s.bytes.length);
      for (let i = lo; i < hi; i++) out[i - a] = s.bytes[i - s.at]!;
    }
    return out;
  }
}

/** a little memory for running one load or store's eval on bytes */
function scratch(bytes: Uint8Array): any {
  const u8 = new Uint8Array(Math.max(16, bytes.length + 16));
  u8.set(bytes);
  const dv = new DataView(u8.buffer);
  const mem = { u8, dv, size: u8.length, pages: 1 };
  return { mem0: () => mem, strictBounds: false };
}
/** what a load of kind v reads from these bytes (at offset 0) */
function loadFrom(v: V, bytes: Uint8Array): unknown {
  return (v.op.spec.eval as any)([0], { ...v.attrs, offset: 0 }, scratch(bytes));
}
/** the w bytes a store of kind v writes for value x */
function storeBytes(v: V, x: unknown, w: number): Uint8Array {
  const ctx = scratch(new Uint8Array(w));
  (v.op.spec.eval as any)([0, x], { ...v.attrs, offset: 0 }, ctx);
  return ctx.mem0().u8.slice(0, w);
}
/** the bytes of a constant of type t, w wide (little-endian) */
function constBytes(t: string, c: unknown, w: number): Uint8Array {
  const u8 = new Uint8Array(8),
    dv = new DataView(u8.buffer);
  if (t === 'i64' || t === 'f64') dv.setBigUint64(0, BigInt.asUintN(64, c as bigint), true);
  else dv.setUint32(0, (c as number) >>> 0, true);
  return u8.slice(0, w);
}
/** a constant of type t from w bytes (an integer of fewer bytes is zero-extended) */
function bytesConst(t: string, b: Uint8Array): unknown {
  const u8 = new Uint8Array(8);
  u8.set(b);
  const dv = new DataView(u8.buffer);
  if (t === 'i64' || t === 'f64') return t === 'i64' ? dv.getBigInt64(0, true) : dv.getBigUint64(0, true);
  return t === 'f32' ? dv.getUint32(0, true) : dv.getInt32(0, true);
}
const typeOfWidth = (w: number) => (w === 8 ? 'i64' : 'i32');

// narrow reads of a dynamic value stored narrower or as wide: the op that makes the loaded value from the stored one
const NARROW: Record<string, (w: number) => [string, unknown] | null> = {
  'i32.load8_u': w => (w === 1 ? ['i32.and', 0xff] : null),
  'i32.load8_s': w => (w === 1 ? ['i32.extend8_s', null] : null),
  'i32.load16_u': w => (w === 2 ? ['i32.and', 0xffff] : null),
  'i32.load16_s': w => (w === 2 ? ['i32.extend16_s', null] : null),
  'i64.load8_u': w => (w === 1 ? ['i64.and', 0xffn] : null),
  'i64.load8_s': w => (w === 1 ? ['i64.extend8_s', null] : null),
  'i64.load16_u': w => (w === 2 ? ['i64.and', 0xffffn] : null),
  'i64.load16_s': w => (w === 2 ? ['i64.extend16_s', null] : null),
  'i64.load32_u': w => (w === 4 ? ['i64.and', 0xffffffffn] : null),
  'i64.load32_s': w => (w === 4 ? ['i64.extend32_s', null] : null),
};

// ------------------------------------------------------------------ evaluation of one node (both phases)

interface Exit {
  /** the target block of the interpreter, and the state on the edge; or a return */
  to?: B;
  state?: State;
  ret?: Abs[];
  /** phase 2: refines to place on this edge: [value, range, condition, edge index] */
  refines?: { x: V; lo: bigint; hi: bigint; cond: V; edge: number }[];
}

interface Emit {
  /** phase 2: the builder of the block being emitted; null in phase 1 */
  b: AnyBuilder | null;
}

const I32_MIN = -(2n ** 31n),
  I32_MAX = 2n ** 31n - 1n;

class Spec {
  declare callee: F;
  declare live: Map<B, V[]>;
  declare priv: Set<V>;
  /** phase 2: the emitted slot of each interpreter slot that is not private, made when first used: in one frame around
   * the whole specialization, since the interpreter holds each of its slots once at a time (a frame per copy would
   * pass its handle between blocks where copies join, which legalize refuses: CTK-JS-020's corpus) */
  declare slotOf: (v: V) => V;
  declare image: Image;
  declare regionOf: Map<V, number>;
  declare regionSize: Map<number, number>;
  declare nextRegion: number;
  declare split: number;
  declare maxCopies: number;
  declare leaders: Set<unknown> | null;
  declare nodes: SpecNode[];
  declare table: Map<string, { merge: SpecNode | null; splits: SpecNode[] }>;
  declare out: Map<SpecNode, SpecNode[]>;
  declare keyPreds: Map<unknown, Set<unknown>>;

  constructor(callee: F, image: Image, split: number, maxCopies: number, leaders: Set<unknown> | null) {
    this.callee = callee;
    this.live = liveness(callee);
    this.priv = privateSlots(callee);
    this.image = image;
    this.regionOf = new Map();
    this.regionSize = new Map();
    this.nextRegion = 0;
    this.split = split;
    this.maxCopies = maxCopies;
    this.leaders = leaders;
    this.nodes = [];
    this.table = new Map();
    this.out = new Map();
    this.keyPreds = new Map();
    this.materialized = 0;
    for (const b of callee.blocks as B[])
      for (const v of b.values() as V[]) if (v.kind === 'spec.key' && isMarkerBlock(b) !== v) refuse(`a spec.key marker that does not start its block (${b.name})`);
  }

  /** the slots of a block's state, in order: its live-in values, then its parameters */
  order(b: B): V[] {
    return [...this.live.get(b)!, ...(b.params as V[])];
  }

  // ---------------------------------------------------------------- nodes

  /** the node an edge with state s enters at block `to`, from a node in context `from` */
  enter(to: B, s: State, from: SpecNode | null): SpecNode {
    const marker = isMarkerBlock(to);
    let key: unknown, ctx: SpecNode | null;
    if (marker) {
      const a = s.env.get(marker.args[0] as V);
      if (!a || a.k !== 'const') return refuse(`the key at ${to.name} is not a constant (${absKey(a)}), from ${from?.block.name} key ${String(from?.key)}`);
      key = a.c;
      const pk = from?.key ?? '<entry>';
      if (!this.keyPreds.has(key)) this.keyPreds.set(key, new Set());
      this.keyPreds.get(key)!.add(pk);
      ctx = null;
    } else {
      key = from?.key;
      ctx = from?.ctx ?? null;
    }
    const bi = (this.callee.blocks as B[]).indexOf(to);
    const order = this.order(to);
    // a context's blocks are keyed by its marker node's state version: when that state gets more general, the copies
    // made for the older one are left behind (unreachable), not counted against `split`
    // addresses into regions never join (an address is a constant or the pass refuses): states with different ones are
    // told apart before `split` counts them. QuickJS's exit frees its locals and stack in a loop over an address
    const tkey = `${marker ? `${bi}|k${String(key)}` : `${bi}|c${ctx ? `${ctx.id}.${ctx.version}` : 'pre'}`}|${addressesOf(s, order)}`;
    let t = this.table.get(tkey);
    if (!t) this.table.set(tkey, (t = { merge: null, splits: [] }));
    // at a marker, paths join at leaders (and everywhere in the first run, which finds them); elsewhere they split
    const join = !!marker && (!this.leaders || this.leaders.has(key));
    if (!join) {
      const sh = shapeOf(s, order);
      const hit = t.splits.find(n => shapeOf(n.state, order) === sh);
      if (hit) return hit;
      // before the first marker (the interpreter's prologue) there is no key to bound the copies: its loops with
      // constant trip counts unroll completely, within maxCopies
      if (t.splits.length < (ctx || marker ? this.split : Infinity)) {
        const n = this.make(to, key, ctx, this.fresh(s, order));
        t.splits.push(n);
        return n;
      }
    }
    if (!t.merge) {
      t.merge = this.make(to, key, ctx, this.fresh(s, order));
      return t.merge;
    }
    const j = this.join(t.merge.state, s, order);
    if (shapeOf(j, order) !== shapeOf(t.merge.state, order)) {
      t.merge.state = this.fresh(j, order);
      t.merge.version++;
      this.queue.push(t.merge);
    }
    return t.merge;
  }

  declare queue: SpecNode[];

  make(block: B, key: unknown, ctx: SpecNode | null, state: State): SpecNode {
    if (this.nodes.length >= this.maxCopies) throw new TooLarge(`more than ${this.maxCopies} nodes`);
    const n: SpecNode = { id: this.nodes.length, block, key, ctx, state, version: 0 };
    if (!ctx && isMarkerBlock(block)) n.ctx = n;
    this.nodes.push(n);
    this.queue.push(n);
    return n;
  }

  /** a state with a fresh token for each dynamic slot: what a node's block starts with */
  fresh(s: State, order: V[]): State {
    // one new token per old one: slots that held one value still do
    const map = new Map<object, object>();
    const tok = (x: object) => map.get(x) ?? (map.set(x, {}), map.get(x)!);
    const env = new Map<V, Abs>();
    for (const v of order) {
      const a = s.env.get(v);
      if (!a) continue;
      env.set(v, a.k === 'dyn' ? { ...a, x: tok(a.x) } : a);
    }
    const mem = new Map<number, Entry[]>();
    for (const [r, es] of s.mem) mem.set(r, es.map(e => (e.val?.k === 'dyn' ? { ...e, val: { ...e.val, x: tok(e.val.x) } } : { ...e })));
    return { env, mem, consts: s.consts.slice() };
  }

  /** the join of two states of one block */
  join(a: State, b: State, order: V[]): State {
    // slots that hold one value on both sides hold one value in the join
    this.pairs = new Map();
    const env = new Map<V, Abs>();
    for (const v of order) {
      const x = a.env.get(v),
        y = b.env.get(v);
      if (!x || !y) continue;
      env.set(v, this.joinAbs(x, y, () => (v.type as string) ?? 'i32', `value ${v.ref}`));
    }
    const mem = new Map<number, Entry[]>();
    for (const [r, es] of a.mem) {
      const other = b.mem.get(r);
      if (!other) continue;
      const out: Entry[] = [];
      for (const e of es) {
        const f = other.find(o => o.off === e.off && o.w === e.w);
        if (!f) continue;
        if (e.bytes && f.bytes && hex(e.bytes) === hex(f.bytes)) out.push({ ...e });
        else {
          const t = e.t ?? f.t ?? typeOfWidth(e.w);
          const ea: Abs = e.bytes ? { k: 'const', t, c: bytesConst(t, e.bytes) } : e.val!;
          const fa: Abs = f.bytes ? { k: 'const', t, c: bytesConst(t, f.bytes) } : f.val!;
          const j = this.joinAbs(ea, fa, () => t, `region ${r} at ${e.off}`);
          out.push(j.k === 'const' ? { off: e.off, w: e.w, bytes: constBytes(t, j.c, e.w) } : { off: e.off, w: e.w, val: j, t });
        }
      }
      mem.set(r, out);
    }
    const consts = a.consts.filter(([lo, hi]) => b.consts.some(([l, h]) => l === lo && h === hi));
    return { env, mem, consts };
  }

  joinAbs(x: Abs, y: Abs, t: () => string, what: string): Abs {
    if (x.k === 'const' && y.k === 'const' && x.t === y.t && x.c === y.c) return x;
    if (x.k === 'ptr' || y.k === 'ptr') {
      if (x.k === 'ptr' && y.k === 'ptr' && x.r === y.r && x.off === y.off) return x;
      return refuse(`${what}: addresses into a private region differ where paths join (a stack depth that is not a function of the key?)`);
    }
    if (x.k === 'frame' && y.k === 'frame') return x;
    if (x.k === 'slot' && y.k === 'slot' && x.v === y.v) return x;
    if (x.k === 'frame' || y.k === 'frame') return refuse(`${what}: a frame joins another value`);
    const pk = `${pairKey(x)}/${pairKey(y)}`;
    let tok = this.pairs.get(pk);
    if (!tok) this.pairs.set(pk, (tok = {}));
    const nz = x.k === 'dyn' && y.k === 'dyn' && x.nz && y.nz;
    return nz ? { k: 'dyn', t: x.t, x: tok, nz } : { k: 'dyn', t: x.k === 'dyn' ? x.t : y.k === 'dyn' ? y.t : t(), x: tok };
  }
  declare pairs: Map<string, object>;

  // ---------------------------------------------------------------- phase 1

  /** phase 1 from the entry state; then the nodes reached and their out edges are final */
  explore(entryState: State): SpecNode {
    this.queue = [];
    const entry = this.make(this.callee.entry as B, undefined, null, this.fresh(entryState, this.order(this.callee.entry as B)));
    while (this.queue.length) {
      const n = this.queue.shift()!;
      const exits = this.evalNode(n, n.state, { b: null });
      this.out.set(n, exits.filter(e => e.to).map(e => this.enter(e.to!, e.state!, n)));
    }
    return entry;
  }

  // ---------------------------------------------------------------- evaluation

  /** evaluate a node's block on state s (copied); phase 2 emits with e.b. Returns the exits in edge order */
  evalNode(n: SpecNode, s0: State, e: Emit): Exit[] {
    const s = cloneState(s0);
    const env = s.env;
    const get = (v: V): Abs => {
      const a = env.get(v);
      if (!a) return refuse(`${v.ref} (${v.kind}) is read in ${n.block.name} without a value`);
      return a;
    };
    for (const v of n.block.values() as V[]) {
      if (v.kind === 'arg') continue;
      if (v.op.terminator) return this.terminator(v, s, get, e);
      const r = this.value(v, s, get, e);
      if (r) env.set(v, r);
    }
    return refuse(`block ${n.block.name} has no terminator`);
  }

  /** a dynamic value: in phase 1 a token, in phase 2 the emitted op */
  emit(v: V, args: Abs[], e: Emit, kind = v.kind, attrs: Record<string, unknown> | null = null): Abs {
    if (!v.hasResult && !e.b) return { k: 'dyn', t: 'none', x: {} };
    if (!e.b) return { k: 'dyn', t: (v.type as string) ?? 'none', x: {} };
    const xs = args.map((a, i) => this.mat(a, e.b!, (v.args[i] as V | undefined)?.type as string));
    const at = attrs ?? attrsOfV(v);
    const r: V = Object.keys(at).length ? (e.b as any)[kind](...xs, at) : (e.b as any)[kind](...xs);
    return { k: 'dyn', t: (r?.type as string) ?? 'none', x: r };
  }

  /** phase 2: an abstract value as a value of the emitted code */
  mat(a: Abs, b: AnyBuilder, t?: string): V {
    switch (a.k) {
      case 'dyn':
        return a.x as V;
      case 'const': {
        if (a.re) return (b as any)[a.re.kind](attrsOfV(a.re));
        if (a.t === 'ptr') return b['ptr.fromint'](b['i32.const'](a.c as number));
        const c = makeConst(b, a.t, a.c);
        if (!c) return refuse(`no constant of type ${a.t}`);
        return c;
      }
      case 'slot':
        return this.slotOf(a.v);
      case 'ptr':
        return refuse(`the address of private region ${a.r} escapes (as a ${t ?? 'value'})`);
      case 'frame':
        return refuse('the frame handle escapes');
    }
  }

  value(v: V, s: State, get: (v: V) => Abs, e: Emit): Abs | null {
    const k = v.kind;
    const args = (v.args as V[]).map(get);
    // markers
    if (k === 'spec.key') return null;
    if (k === 'spec.const') {
      const [p, n] = args;
      if (p.k === 'const' && n.k === 'const') {
        const lo = (p.c as number) >>> 0,
          hi = lo + ((n.c as number) >>> 0);
        if (!s.consts.some(([a, b]) => a === lo && b === hi)) s.consts.push([lo, hi]);
      }
      return null;
    }
    if (k === 'spec.private') {
      const [p, n] = args;
      if (p.k === 'dyn' && n.k === 'const') {
        // memory that was dynamic (alloca's) becomes a region from here on; one region per marker, the same on every
        // evaluation of its node (phase 2 evaluates it again, and the states it reaches name the region phase 1 made)
        let r = this.regionOf.get(v);
        if (r === undefined) {
          this.regionOf.set(v, (r = this.nextRegion++));
          this.regionSize.set(r, (n.c as number) >>> 0);
        }
        this.substitute(s, p.x, { k: 'ptr', r, off: 0 });
        s.mem.set(r, []);
      }
      return null;
    }
    // frames and regions
    if (k === 'frame.enter') return { k: 'frame' };
    if (k === 'frame.leave') {
      // the frame's slots end here: their regions leave the state, so that what an inlined helper left in its locals
      // neither tells two paths apart nor becomes a parameter
      for (const [slot, r] of this.regionOf) if (slot.kind === 'stack.slot' && slot.args[0] === v.args[0]) s.mem.delete(r);
      return null;
    }
    if (k === 'stack.slot') {
      if (!this.priv.has(v)) return { k: 'slot', v };
      let r = this.regionOf.get(v);
      if (r === undefined) {
        this.regionOf.set(v, (r = this.nextRegion++));
        this.regionSize.set(r, v.attrs.size as number);
      }
      s.mem.set(r, []);
      return { k: 'ptr', r, off: 0 };
    }
    if (k === 'ptr.add') {
      const [p, o] = args;
      if (p.k === 'ptr') {
        if (o.k !== 'const') return refuse(`an address into private region ${p.r} at an offset that is not constant`);
        return { k: 'ptr', r: p.r, off: p.off + (o.c as number) };
      }
      // a constant address: its fact (inbounds) is the program's to keep, the sum is known
      if (p.k === 'const' && o.k === 'const') return { k: 'const', t: 'ptr', c: ((p.c as number) + (o.c as number)) | 0 };
    }
    if ((k === 'ptr.fromint' || k === 'ptr.toint') && args[0].k === 'ptr') return args[0];
    if (k === 'global.addr') return { k: 'const', t: 'ptr', c: v.attrs.addr | 0, re: v };
    // memory
    if (LOAD_SET.has(k)) return this.load(v, args[0], s, e);
    if (STORE_SET.has(k)) {
      this.store(v, args[0], args[1], s, e);
      return null;
    }
    if (k === 'memory.copy' || k === 'memory.fill') {
      this.bulk(v, args, s, e);
      return null;
    }
    // a call that takes a region's address: the region in memory for the call (§3.7)
    if ((k === 'call' || k === 'call_indirect') && args.some(a => a.k === 'ptr')) return this.callWithRegions(v, args, s, e);
    // two addresses into one region: compared, or subtracted, by their offsets (a region does not wrap). CTK-JS-020's
    // QuickJS frees its operand stack with `while (sp > stack_buf)` and `for (pval = local_buf; pval < sp; pval++)`
    if (args.length === 2 && args[0].k === 'ptr' && args[1].k === 'ptr' && args[0].r === args[1].r) {
      const [a, b] = [args[0].off, args[1].off];
      const cmp: Record<string, boolean> = { 'i32.eq': a === b, 'i32.ne': a !== b, 'i32.lt_u': a < b, 'i32.lt_s': a < b, 'i32.gt_u': a > b, 'i32.gt_s': a > b, 'i32.le_u': a <= b, 'i32.le_s': a <= b, 'i32.ge_u': a >= b, 'i32.ge_s': a >= b };
      if (k in cmp) return { k: 'const', t: 'i32', c: cmp[k] ? 1 : 0 };
      if (k === 'i32.sub') return { k: 'const', t: 'i32', c: (a - b) | 0 };
    }
    // everything else: computed when its operands are constants and it is pure, else emitted
    for (const a of args) if (a.k === 'ptr' || a.k === 'frame') return refuse(`the address of a private region reaches ${k} (${v.ref})`);
    if (k === 'select' && args[2].k === 'const') return (args[2].c as number) !== 0 ? args[0] : args[1];
    // a value known not to be zero, tested against zero
    if (/^i(32|64)\.(eqz|eq|ne)$/.test(k)) {
      const [a, b] = args;
      const zero = (x: Abs | undefined) => x?.k === 'const' && (x.c === 0 || x.c === 0n);
      const nz = (x: Abs | undefined) => x?.k === 'dyn' && !!x.nz;
      if (k.endsWith('eqz') ? nz(a) : (nz(a) && zero(b)) || (zero(a) && nz(b))) return { k: 'const', t: 'i32', c: k.endsWith('ne') ? 1 : 0 };
    }
    if ((v.pure || v.spec.effect === 'trap') && v.op.spec.eval && v.hasResult && args.every(a => a.k === 'const')) {
      let r: unknown;
      try {
        r = (v.op.spec.eval as any)(args.map(a => (a as { c: unknown }).c), v.attrs, null);
      } catch {
        r = POISON; // it traps: emitted, to trap at run time
      }
      if (r !== POISON) return { k: 'const', t: v.type as string, c: r };
    }
    return this.emit(v, args, e);
  }

  /**
   * A call that takes the address of private regions (a runtime function reading the operand stack through `sp`): each
   * region is written to a frame slot of its own made for the call, the call gets the slots' addresses, and afterwards
   * every entry the state knew, and the word at each address passed, is read back as a new dynamic value (the callee may
   * have written any of them).
   */
  callWithRegions(v: V, args: Abs[], s: State, e: Emit): Abs {
    const regions = [...new Set(args.filter(a => a.k === 'ptr').map(a => (a as { r: number }).r))];
    for (const r of regions)
      for (const en of s.mem.get(r) ?? []) if (en.val && en.val.k !== 'dyn' && en.val.k !== 'slot') refuse(`region ${r} holds an address and is passed to ${v.kind} (${v.ref})`);
    if (e.b) this.materialized++;
    const kindOf = (t: string, w: number, store: boolean): string => {
      const base = t === 'ptr' ? 'i32' : t;
      if (w === 8 || base === 'f32' || base === 'f64' || (w === 4 && base === 'i32')) return `${base}.${store ? 'store' : 'load'}`;
      return store ? `${base}.store${8 * w}` : `${base}.load${8 * w}_u`;
    };
    const b = e.b;
    const fp = b ? (b as any)['frame.enter']() : null;
    const slot = new Map<number, V>();
    if (b)
      for (const r of regions) {
        const p: V = (b as any)['stack.slot'](fp, { size: this.regionSize.get(r)!, align: 8 });
        slot.set(r, p);
        for (const en of s.mem.get(r) ?? []) {
          const t = en.bytes ? typeOfWidth(en.w) : en.t!;
          const x = en.bytes ? this.mat({ k: 'const', t, c: bytesConst(t, en.bytes) }, b) : this.mat(en.val!, b);
          (b as any)[kindOf(t, en.w, true)](p, t === 'ptr' ? b['ptr.toint'](x) : x, { offset: en.off, align: 0 });
        }
      }
    let r: Abs;
    if (b) {
      const xs = args.map((a, i) => (a.k === 'ptr' ? b['ptr.add'](slot.get(a.r)!, b['i32.const'](a.off)) : this.mat(a, b, (v.args[i] as V).type as string)));
      const at = attrsOfV(v);
      const c: V = (b as any)[v.kind](...xs, at);
      r = { k: 'dyn', t: (c?.type as string) ?? 'none', x: c };
    } else r = { k: 'dyn', t: (v.type as string) ?? 'none', x: {} };
    // a word at an address passed that the state knows nothing of is the callee's to write (a result it leaves there:
    // QuickJS's js_post_inc_slow above the stack's top, an uninitialized local's address): read back as well
    for (const a of args) {
      if (a.k !== 'ptr') continue;
      const es = s.mem.get(a.r) ?? [];
      const w = [8, 4].find(w => a.off >= 0 && a.off + w <= this.regionSize.get(a.r)! && !es.some(x => x.off < a.off + w && x.off + x.w > a.off));
      if (w) s.mem.set(a.r, [...es, { off: a.off, w, val: undefined, t: typeOfWidth(w) } as Entry].sort((x, y) => x.off - y.off));
    }
    // read back what the callee may have changed
    for (const rg of regions) {
      const es = (s.mem.get(rg) ?? []).map(en => {
        const t = en.bytes ? typeOfWidth(en.w) : en.t!;
        const x = b ? (b as any)[kindOf(t, en.w, false)](slot.get(rg)!, { offset: en.off, align: 0 }) : {};
        const y = b && t === 'ptr' ? b['ptr.fromint'](x) : x;
        return { off: en.off, w: en.w, val: { k: 'dyn', t, x: y } as Abs, t };
      });
      s.mem.set(rg, es);
    }
    if (b) (b as any)['frame.leave'](fp);
    return r;
  }
  declare materialized: number;

  load(v: V, p: Abs, s: State, e: Emit): Abs {
    const w = accessBytes(v.kind);
    const off = (v.attrs.offset as number) ?? 0;
    if (p.k === 'ptr') {
      const es = s.mem.get(p.r) ?? [];
      const at = p.off + off;
      const hit = es.find(x => x.off === at && x.w === w);
      if (hit?.val) {
        if (hit.val.k === 'dyn' && hit.t === v.type) return hit.val;
        if ((hit.val.k === 'ptr' || hit.val.k === 'slot') && v.type === 'ptr') return hit.val;
        // the bits of a value stored as another type of the same width (a union: QuickJS's NaN-boxed doubles)
        const pun = REINTERPRET[`${hit.t}>${v.type as string}`];
        if (hit.val.k === 'dyn' && pun) return { k: 'dyn', t: v.type as string, x: e.b ? (e.b as any)[pun](hit.val.x as V) : {} };
        return refuse(`a ${v.kind} of private region ${p.r} at ${at} reads a value stored as ${hit.t}`);
      }
      // a narrow read of a wider-stored dynamic value
      const wider = es.find(x => x.val && x.off === at && x.w > w);
      if (wider) return refuse(`a ${w}-byte read of a ${wider.w}-byte value in region ${p.r} at ${at}`);
      // constant bytes
      const bytes = new Uint8Array(w);
      let have = 0;
      for (const x of es)
        if (x.bytes)
          for (let i = 0; i < x.w; i++) {
            const a = x.off + i;
            if (a >= at && a < at + w) {
              bytes[a - at] = x.bytes[i]!;
              have++;
            }
          }
      if (have === w) return { k: 'const', t: v.type as string, c: loadFrom(v, bytes) };
      // a narrow load of a dynamic value stored at this width
      const same = es.find(x => x.val && x.off === at);
      if (same && same.val!.k === 'dyn') {
        const nr = NARROW[v.kind]?.(same.w);
        if (nr) {
          const [op, mask] = nr;
          if (!e.b) return { k: 'dyn', t: v.type as string, x: {} };
          const x = same.val!.x as V;
          const r = mask === null ? (e.b as any)[op](x) : (e.b as any)[op](x, makeConst(e.b, v.type as string, mask)!);
          return { k: 'dyn', t: v.type as string, x: r };
        }
      }
      return refuse(`a ${v.kind} of private region ${p.r} at ${at} reads memory the pass does not know`);
    }
    if (p.k === 'const') {
      const a = ((p.c as number) >>> 0) + off;
      if (s.consts.some(([lo, hi]) => a >= lo && a + w <= hi)) return { k: 'const', t: v.type as string, c: loadFrom(v, this.image.read(a, w)) };
    }
    return this.emit(v, [p], e);
  }

  store(v: V, p: Abs, x: Abs, s: State, e: Emit): void {
    const w = accessBytes(v.kind);
    const off = (v.attrs.offset as number) ?? 0;
    if (p.k !== 'ptr') {
      if (x.k === 'ptr' || x.k === 'frame') refuse(`the address of private region ${x.k === 'ptr' ? x.r : '(frame)'} is stored to memory`);
      this.emit(v, [p, x], e);
      return;
    }
    const at = p.off + off;
    const size = this.regionSize.get(p.r)!;
    if (at < 0 || at + w > size) refuse(`a store outside private region ${p.r} (${at}+${w} of ${size})`);
    const es = s.mem.get(p.r) ?? [];
    const kept: Entry[] = [];
    for (const y of es) {
      if (y.off + y.w <= at || y.off >= at + w) kept.push(y);
      else if (y.bytes)
        // keep the bytes of a constant this store does not cover
        for (let i = 0; i < y.w; i++) {
          const a = y.off + i;
          if (a < at || a >= at + w) kept.push({ off: a, w: 1, bytes: y.bytes.slice(i, i + 1) });
        }
      // a dynamic value partly overwritten is unknown from here on
    }
    let n: Entry;
    if (x.k === 'const') n = { off: at, w, bytes: storeBytes(v, x.c, w) };
    else if (x.k === 'dyn') n = { off: at, w, val: x, t: x.t };
    else if ((x.k === 'ptr' || x.k === 'slot') && w === 4) n = { off: at, w, val: x, t: 'ptr' };
    else return void refuse(`a frame handle stored into region ${p.r}`);
    kept.push(n);
    kept.sort((a, b) => a.off - b.off);
    s.mem.set(p.r, kept);
  }

  bulk(v: V, args: Abs[], s: State, e: Emit): void {
    const [d, x, n] = args;
    const regionArg = args.some(a => a.k === 'ptr');
    if (!regionArg) {
      for (const a of args) if (a.k === 'frame') refuse('the frame handle reaches a bulk op');
      this.emit(v, args, e);
      return;
    }
    if (n.k !== 'const') return void refuse(`${v.kind} of a private region with a length that is not constant`);
    const len = (n.c as number) >>> 0;
    if (d.k !== 'ptr') return void refuse(`${v.kind} from a private region into memory`);
    let bytes: Uint8Array;
    if (v.kind === 'memory.fill') {
      if (x.k !== 'const') return void refuse('memory.fill of a private region with a value that is not constant');
      bytes = new Uint8Array(len).fill((x.c as number) & 0xff);
    } else if (x.k === 'const') {
      const a = (x.c as number) >>> 0;
      if (!s.consts.some(([lo, hi]) => a >= lo && a + len <= hi)) return void refuse('memory.copy into a private region from memory not declared constant');
      bytes = this.image.read(a, len);
    } else return void refuse('memory.copy into a private region from a source the pass does not know');
    const es = (s.mem.get(d.r) ?? []).filter(y => y.off + y.w <= d.off || y.off >= d.off + len);
    for (let i = 0; i < len; i++) es.push({ off: d.off + i, w: 1, bytes: bytes.slice(i, i + 1) });
    es.sort((a, b) => a.off - b.off);
    s.mem.set(d.r, es);
  }

  /** mark a dynamic value known not to be zero everywhere in a state (the edge on which a test of it was not zero) */
  nonZero(s: State, x: object): void {
    for (const [v, a] of s.env) if (a.k === 'dyn' && a.x === x) s.env.set(v, { ...a, nz: true });
    for (const es of s.mem.values()) for (const en of es) if (en.val?.k === 'dyn' && en.val.x === x) en.val = { ...en.val, nz: true };
  }

  /** replace a dynamic value (a token, or an emitted value) by another abstract value everywhere in a state */
  substitute(s: State, x: object, by: Abs): void {
    for (const [v, a] of s.env) if (a.k === 'dyn' && a.x === x) s.env.set(v, by);
    for (const es of s.mem.values())
      for (const en of es)
        if (en.val?.k === 'dyn' && en.val.x === x) {
          if (by.k === 'const') {
            en.bytes = constBytes(en.t!, by.c, en.w);
            delete en.val;
          } else en.val = by;
        }
  }

  // ---------------------------------------------------------------- terminators

  /** the abstract value of the last terminator's own operand (its condition), for phase 2 */
  declare cond: Abs | undefined;

  terminator(t: V, s: State, get: (v: V) => Abs, e: Emit): Exit[] {
    const edges = (t.edges as { block: B; args: V[] }[] | undefined) ?? [];
    const own = ((t.own as V[] | undefined) ?? []).map(get);
    this.cond = own[0];
    const along = (k: number, st: State = s): Exit => {
      const ed = edges[k]!;
      const ns = cloneState(st);
      const env = new Map<V, Abs>();
      for (const v of this.live.get(ed.block)!) env.set(v, st.env.get(v) ?? refuse(`${v.ref} is live into ${ed.block.name} without a value`));
      (ed.block.params as V[]).forEach((p, i) => env.set(p, st.env.get(ed.args[i]!) ?? refuse(`edge argument ${ed.args[i]!.ref} without a value`)));
      ns.env = env;
      return { to: ed.block, state: ns };
    };
    switch (t.kind) {
      case 'jump':
        return [along(0)];
      case 'br': {
        const c = own[0];
        if (c.k === 'const') return [along((c.c as number) !== 0 ? 0 : 1)];
        if (c.k === 'dyn' && c.nz) return [along(0)];
        if (c.k !== 'dyn') return refuse('a branch on an address');
        const cond = t.own[0] as V;
        const ss = [cloneState(s), cloneState(s)];
        // the edge taken when the condition is zero knows it is
        this.substitute(ss[1]!, c.x, { k: 'const', t: 'i32', c: 0 });
        this.nonZero(ss[0]!, c.x);
        this.refineEq(cond, s, get, ss);
        const out = [along(0, ss[0]), along(1, ss[1])];
        if (e.b) this.refineOrder(c.x as V, out);
        return out;
      }
      case 'switch': {
        const x = own[0];
        const cases: number[] = t.attrs.cases;
        if (x.k === 'const') {
          const i = cases.indexOf(x.c as number);
          return [along(i < 0 ? cases.length : i)];
        }
        if (x.k !== 'dyn') return refuse('a switch on an address');
        return edges.map((_, i) => {
          const ns = cloneState(s);
          if (i < cases.length) this.substitute(ns, x.x, { k: 'const', t: 'i32', c: cases[i] });
          return along(i, ns);
        });
      }
      case 'ret':
        return [{ ret: (t.args as V[]).map(get) }];
      case 'unreachable':
      case 'trap':
        return [];
    }
    return refuse(`no specialization of terminator ${t.kind}`);
  }

  /** equalities a branch condition proves on its edges (§3.5): x == c on the edge where it holds */
  refineEq(cond: V, s: State, get: (v: V) => Abs, ss: State[]): void {
    const k = cond.kind;
    const at = (v: V) => s.env.get(v);
    if (k === 'i32.eqz' || k === 'i64.eqz') {
      const x = at(cond.args[0] as V);
      if (x?.k === 'dyn') {
        this.substitute(ss[0]!, x.x, { k: 'const', t: x.t, c: k === 'i64.eqz' ? 0n : 0 });
        this.nonZero(ss[1]!, x.x);
      }
      return;
    }
    if (k === 'i32.eq' || k === 'i32.ne' || k === 'i64.eq' || k === 'i64.ne') {
      const a = at(cond.args[0] as V),
        b = at(cond.args[1] as V);
      const [x, c] = a?.k === 'dyn' && b?.k === 'const' ? [a, b] : b?.k === 'dyn' && a?.k === 'const' ? [b, a] : [null, null];
      if (x && c && x.k === 'dyn') {
        this.substitute(ss[k.endsWith('eq') ? 0 : 1]!, x.x, c);
        if (c.k === 'const' && (c.c === 0 || c.c === 0n)) this.nonZero(ss[k.endsWith('eq') ? 1 : 0]!, x.x);
      }
    }
    void get;
  }

  /** phase 2: the orders a condition (an emitted value) proves on its edges become refines with range facts (§3.5) */
  refineOrder(c: V, out: Exit[]): void {
    let cmp = c,
      sense = 0; // the edge on which cmp holds
    if (c.kind === 'i32.eqz') {
      cmp = c.args[0] as V;
      sense = 1;
    } else if (c.kind === 'i32.ne' && (c.args[1] as V).kind === 'i32.const' && (c.args[1] as V).attrs.value === 0) cmp = c.args[0] as V;
    const m = /^i32\.([lg][te])_s$/.exec(cmp.kind);
    if (!m) return;
    const [x, y] = cmp.args as V[];
    const cv = (v: V): bigint | null => (v.kind === 'i32.const' ? BigInt(v.attrs.value as number) : null);
    // on the edge where `x op y` holds, and on the other where its negation does
    const facts = (op: string): [[bigint, bigint], [bigint, bigint]] => {
      const yc = cv(y),
        xc = cv(x);
      switch (op) {
        case 'lt': // x < y: x <= y.hi - 1, y >= x.lo + 1
          return [[I32_MIN, (yc ?? I32_MAX) - 1n], [(xc ?? I32_MIN) + 1n, I32_MAX]];
        case 'le':
          return [[I32_MIN, yc ?? I32_MAX], [xc ?? I32_MIN, I32_MAX]];
        case 'gt': // x > y
          return [[(yc ?? I32_MIN) + 1n, I32_MAX], [I32_MIN, (xc ?? I32_MAX) - 1n]];
        default: // ge
          return [[yc ?? I32_MIN, I32_MAX], [I32_MIN, xc ?? I32_MAX]];
      }
    };
    const neg: Record<string, string> = { lt: 'ge', le: 'gt', gt: 'le', ge: 'lt' };
    for (let edge = 0; edge < 2; edge++) {
      const op = edge === sense ? m[1]! : neg[m[1]!]!;
      const [fx, fy] = facts(op);
      const ex = out[edge]!;
      ex.refines ??= [];
      for (const [v, [lo, hi]] of [[x, fx], [y, fy]] as [V, [bigint, bigint]][]) {
        if (v.kind === 'i32.const' || lo > hi || (lo === I32_MIN && hi === I32_MAX)) continue;
        ex.refines.push({ x: v, lo, hi, cond: c, edge });
      }
    }
  }
}

const objIds = new WeakMap<object, number>();
let nextObj = 0;
const pairKey = (a: Abs): string => {
  if (a.k !== 'dyn') return absKey(a);
  if (!objIds.has(a.x)) objIds.set(a.x, nextObj++);
  return `d${objIds.get(a.x)}`;
};

/** the attributes of v that are set */
function attrsOfV(v: V): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const n of v.op.attrNames as string[]) if ((v.attrs as Record<string, unknown>)[n] !== undefined) out[n] = (v.attrs as Record<string, unknown>)[n];
  return out;
}

// ------------------------------------------------------------------ phase 2: emission into the caller

function emitInto(sp: Spec, entry: SpecNode, call: V, entryArgs: Abs[]): Specialization {
  const fn = call.fn as F;
  const B0 = call.block as B;
  // the nodes the final out edges reach from the entry
  const reached: SpecNode[] = [];
  const seen = new Set<SpecNode>();
  const work = [entry];
  while (work.length) {
    const n = work.pop()!;
    if (seen.has(n)) continue;
    seen.add(n);
    reached.push(n);
    for (const m of sp.out.get(n) ?? []) work.push(m);
  }
  reached.sort((a, b) => a.id - b.id);
  // a node one edge enters takes that edge's values directly, without parameters (its one predecessor dominates it);
  // so the nodes are filled in reverse postorder
  const incoming = new Map<SpecNode, number>();
  for (const n of reached) for (const m of sp.out.get(n)!) incoming.set(m, (incoming.get(m) ?? 0) + 1);
  const direct = (n: SpecNode) => n !== entry && incoming.get(n) === 1;
  const post: SpecNode[] = [];
  const visited = new Set<SpecNode>();
  const dfs = (n: SpecNode) => {
    visited.add(n);
    for (const m of sp.out.get(n)!) if (!visited.has(m)) dfs(m);
    post.push(n);
  };
  dfs(entry);
  const rpo = post.reverse();
  const inState = new Map<SpecNode, State>();
  let frame: V | null = null;
  const slots = new Map<V, V>();
  sp.slotOf = v => {
    const b = fn.builder(call) as any;
    frame ??= b['frame.enter']() as V;
    if (!slots.has(v)) slots.set(v, b['stack.slot'](frame, attrsOfV(v)));
    return slots.get(v)!;
  };
  // blocks and parameters
  let last = B0;
  for (const n of reached) {
    n.emitted = fn.addBlock(`${sp.callee.name}.${n.block.name}.k${n.key === undefined ? '_' : String(n.key)}.n${n.id}`, { after: last });
    last = n.emitted;
    // one parameter per dynamic value of the state; the slots that hold it share it
    const slots: Slot[] = [];
    const types: MidType[] = [];
    const groups = new Map<object, Slot[]>();
    const add = (x: object, sl: Slot, t: string) => {
      const g = groups.get(x);
      if (g) return void g.push(sl);
      groups.set(x, [sl]);
      slots.push(sl);
      types.push(t as MidType);
    };
    if (!direct(n)) {
      for (const v of sp.order(n.block)) {
        const a = n.state.env.get(v);
        if (a?.k === 'dyn') add(a.x, { env: v }, a.t);
      }
      for (const r of [...n.state.mem.keys()].sort((a, b) => a - b))
        for (const en of n.state.mem.get(r)!) if (en.val?.k === 'dyn') add(en.val.x, { r, off: en.off, w: en.w }, en.t!);
    }
    n.slots = slots;
    n.alias = [...groups.values()];
    n.params = typedParams(fn.builder(n.emitted) as unknown as AnyBuilder, n.emitted, types);
  }
  const results: MidType[] = (sp.callee.meta.results as MidType[]) ?? [];
  const after = fn.addBlock(`${B0.name}.spec`, { after: last });
  const rs = typedParams(fn.builder(after) as unknown as AnyBuilder, after, results);
  const owner = new Map<B, SpecNode>();
  const refines: V[] = [];
  // the slot values of a state for a target node's parameters
  const argsFor = (t: SpecNode, s: State, b: AnyBuilder): V[] => {
    if (direct(t)) {
      inState.set(t, cloneState(s));
      return [];
    }
    return t.slots!.map(sl => {
      if ('env' in sl) return sp.mat(s.env.get(sl.env)!, b, sl.env.type as string);
      const en = (s.mem.get(sl.r) ?? []).find(x => x.off === sl.off && x.w === sl.w);
      if (!en) return refuse(`internal: region ${sl.r} at ${sl.off} missing on an edge into node ${t.id}`);
      const tt = t.state.mem.get(sl.r)!.find(x => x.off === sl.off)!.t!;
      if (en.bytes) {
        return sp.mat({ k: 'const', t: tt, c: bytesConst(tt, en.bytes) }, b);
      }
      // paths that stored values of different types there (both sides of a union) join as the node's type
      const x = sp.mat(en.val!, b);
      if (x.type === tt) return x;
      const pun = REINTERPRET[`${x.type as string}>${tt}`];
      return pun ? (b as any)[pun](x) : refuse(`region ${sl.r} at ${sl.off} holds a ${x.type as string} on one path and a ${tt} on another`);
    });
  };
  for (const n of reached) owner.set(n.emitted!, n);
  for (const n of rpo) {
    // the node's state: its one edge's, or its own with its parameters for its dynamic slots
    if (direct(n) && !inState.has(n)) return refuse(`internal: node ${n.id} is filled before its one predecessor`);
    const s = direct(n) ? inState.get(n)! : cloneState(n.state);
    n.alias!.forEach((group, i) => {
      const p = n.params![i]!;
      for (const sl of group)
        if ('env' in sl) {
          const a = s.env.get(sl.env) as Abs & { k: 'dyn' };
          s.env.set(sl.env, { ...a, x: p });
        } else {
          const en = s.mem.get(sl.r)!.find(x => x.off === sl.off && x.w === sl.w)!;
          en.val = { ...(en.val as Abs & { k: 'dyn' }), x: p };
        }
    });
    n.entry = cloneState(s);
    const b = fn.builder(n.emitted!) as unknown as AnyBuilder;
    const exits = sp.evalNode(n, s, { b });
    const targets = sp.out.get(n)!;
    let ti = 0;
    const edgeTo = (ex: Exit): { block: B; args: V[] } => {
      if (ex.ret) return { block: after, args: ex.ret.map((a, i) => sp.mat(a, b, results[i])) };
      const t = targets[ti++]!;
      if (!t || t.block !== ex.to) return refuse(`internal: node ${n.id}'s edges differ between the phases`);
      if (!ex.refines?.length) return { block: t.emitted!, args: argsFor(t, ex.state!, b) };
      // an edge block with the refines, then the jump
      const E = fn.addBlock(`${n.emitted!.name}.e${ti}`, { after: n.emitted! });
      owner.set(E, n);
      const eb = fn.builder(E) as unknown as AnyBuilder;
      const st = ex.state!;
      for (const r of ex.refines) {
        if (!mentions(st, r.x)) continue;
        const x2 = eb.refine(r.x);
        VALUE_FACTS.set(x2, { range: { lo: r.lo, hi: r.hi }, from: { cond: r.cond, edge: r.edge } });
        refines.push(x2);
        sp.substitute(st, r.x, { k: 'dyn', t: r.x.type as string, x: x2 });
      }
      eb.jump(t.emitted!.to(...argsFor(t, st, eb)));
      return { block: E, args: [] };
    };
    const t = n.block.terminator as V;
    if (t.kind === 'unreachable' || t.kind === 'trap') {
      (b as any)[t.kind]();
      continue;
    }
    const es = exits.map(edgeTo);
    const cond = sp.cond;
    if (t.kind === 'br' && es.length === 2) b.br(sp.mat(cond!, b), es[0]!.block.to(...es[0]!.args), es[1]!.block.to(...es[1]!.args));
    else if (t.kind === 'switch' && es.length > 1) {
      const cases: number[] = t.attrs.cases;
      b.switch(sp.mat(cond!, b), cases.map((k, i) => [k, es[i]!.block.to(...es[i]!.args)]), es[es.length - 1]!.block.to(...es[es.length - 1]!.args));
    } else if (es.length) b.jump(es[0]!.block.to(...es[0]!.args));
    else (b as any).unreachable();
  }
  // the call becomes a jump to the entry node; what followed it moves to `after`
  if (frame) (fn.builder(after) as any)['frame.leave'](frame);
  const vs = B0.values() as V[];
  for (const v of vs.slice(vs.indexOf(call) + 1)) v.moveTo(after);
  const cb = fn.builder(call) as unknown as AnyBuilder;
  const es = entry.state;
  const eargs = entry.slots!.map(sl => {
    if (!('env' in sl)) return refuse('internal: the entry state has memory');
    const i = (sp.callee.params as V[]).indexOf(sl.env);
    void es;
    return sp.mat(entryArgs[i]!, cb);
  });
  if (results.length === 1) call.replaceUses(rs[0]!);
  else if (results.length > 1) refuse('a callee with several results');
  call.erase();
  (fn.builder(B0) as unknown as AnyBuilder).jump(entry.emitted!.to(...eargs));
  return {
    caller: fn,
    callee: sp.callee,
    nodes: reached,
    keys: [...new Set(reached.filter(n => n.ctx === n).map(n => n.key))],
    leaders: [...(sp.leaders ?? [])],
    after,
    refines,
    owner,
    regions: [...sp.regionSize].sort((a, b) => a[0] - b[0]).map(([r, size]) => ({ size, slot: [...sp.regionOf].find(([, x]) => x === r)?.[0] })),
    slots,
    order: b => sp.order(b),
    materialized: sp.materialized,
  };
}

/** whether a state holds the dynamic value x somewhere */
function mentions(s: State, x: V): boolean {
  for (const a of s.env.values()) if (a.k === 'dyn' && a.x === x) return true;
  for (const es of s.mem.values()) for (const e of es) if (e.val?.k === 'dyn' && e.val.x === x) return true;
  return false;
}

// ------------------------------------------------------------------ the module pass

/** the constant an argument of a call is, or a dynamic value */
function argAbs(a: V): Abs {
  if (a.kind === 'i32.const') return { k: 'const', t: 'i32', c: a.attrs.value };
  if (a.kind === 'i64.const') return { k: 'const', t: 'i64', c: a.attrs.value };
  if (a.kind === 'global.addr') return { k: 'const', t: 'ptr', c: a.attrs.addr | 0, re: a };
  if (a.kind === 'ptr.fromint' && (a.args[0] as V).kind === 'i32.const') return { k: 'const', t: 'ptr', c: (a.args[0] as V).attrs.value };
  return { k: 'dyn', t: a.type as string, x: a };
}

/**
 * Specialize every direct call of an annotated interpreter (a function with a `spec.key` marker) made with a constant
 * argument, from a function without markers, at the call (CTK-045 §0.2); then remove every marker of the module.
 */
export function specializeMid(ir: ModuleOf<MidIR>, opts: SpecializeOptions = {}): SpecializeReport {
  const report: SpecializeReport = { specialized: [], refused: [] };
  const fns = ir.fns as unknown as F[];
  const interps = new Set(fns.filter(f => (f.values('spec.key') as V[]).length));
  if (opts.enabled !== false && interps.size) {
    // no caller-size limit: an interpreter is as large as it is (QuickJS's js_call_bytecode is far over the inliner's
    // 4,000 values), and its helpers must be code the pass sees through (CTK-JS-020's R0)
    if (opts.inline !== false) inlineCalls(ir as never, { selfLevels: 0, callers: f => interps.has(f as F), maxCaller: Infinity });
    const byIndex = new Map(fns.map(f => [f.meta.index as number, f]));
    const image = new Image(opts.data ?? []);
    for (const caller of fns) {
      if (interps.has(caller)) continue;
      for (const call of [...(caller.values('call') as V[])]) {
        const callee = byIndex.get(call.attrs.func as number);
        if (!callee || !interps.has(callee)) continue;
        const on = opts.on?.[callee.name];
        const args = (call.args as V[]).map((a, i) => (on && !on.includes(i) ? ({ k: 'dyn', t: a.type as string, x: a } as Abs) : argAbs(a)));
        if (!args.some(a => a.k === 'const')) continue;
        try {
          let done: Specialization;
          try {
            done = specializeCall(call, callee, args, image, opts.split ?? 8, opts);
          } catch (e) {
            if (!(e instanceof Refuse) || e instanceof TooLarge || opts.split) throw e;
            // a loop inside one key's code whose counter must stay constant (QuickJS frees a call's arguments by index)
            // may turn more often than the copies a block gets: once more, with more of them
            done = specializeCall(call, callee, args, image, 64, opts);
          }
          report.specialized.push(done);
        } catch (e) {
          if (!(e instanceof Refuse)) throw e;
          report.refused.push({ caller: caller.name, callee: callee.name, reason: e.message });
          opts.log?.(`specialize: the call of ${callee.name} in ${caller.name} is left alone: ${e.message}`);
        }
      }
    }
  }
  for (const f of fns) for (const v of [...(f.values() as V[])]) if (MARKERS.has(v.kind)) v.erase();
  return report;
}

function specializeCall(call: V, callee: F, args: Abs[], image: Image, split: number, opts: SpecializeOptions): Specialization {
  const entryState = (): State => ({ env: new Map((callee.params as V[]).map((p, i) => [p, args[i]!])), mem: new Map(), consts: [] });
  const maxCopies = opts.maxCopies ?? 20000;
  // a first run without splitting finds the key values two or more others reach: the leaders (§3.4)
  const probe = new Spec(callee, image, split, maxCopies, null);
  probe.explore(entryState());
  const leaders = new Set<unknown>();
  for (const [k, preds] of probe.keyPreds) if (preds.size >= 2) leaders.add(k);
  const sp = new Spec(callee, image, split, maxCopies, leaders);
  const entry = sp.explore(entryState());
  // phase 2 on the caller: the dynamic arguments are the caller's own values
  const before = (call.fn as F).blocks.length;
  const had = new Set((call.block as B).values() as V[]);
  try {
    return emitInto(sp, entry, call, args);
  } catch (e) {
    // the pass refused while emitting: remove what it added
    const fn = call.fn as F;
    const added = (fn.blocks as B[]).slice(before);
    if (added.length) fn.removeBlocks(added);
    for (const v of ([...(call.block as B).values()] as V[]).reverse()) if (!had.has(v)) v.erase();
    throw e;
  }
}

export const specializePass = tk.pass('specialize').module(m => void specializeMid(m as unknown as ModuleOf<MidIR>));
