// passes.ts — the book's HIR passes (its lib/hir/passes.js) as toolkit passes over the HIR of hir.js. Each port decides
// exactly as the book's pass does: in the lab, GBRV-011's scripts/03-pass-check.js ran both on every region of the
// three games, at every place the pipeline runs the pass, and compared the modules; here the golden tables hold it.
// From: lab hir/tk/passes.js (GBRV-011).
//
//   PORTED      { name: toolkit pass } for the passes ported so far, under the book's names (P.PASSES)
import { tk } from '@go-go-golems/compiler-toolkit';
import * as BIR from './ir.ts';
import type { AnyBuilder, AnyValue, Block, Edge, Fn, Module } from '@go-go-golems/compiler-toolkit';

// The toolkit hands a pass its functions untyped (Fn<any>), and tk.frag.edges types a terminator's operands and edges
// for any IR (Value<any>); so the passes work on values of any IR, as the toolkit's own passes and its wasm app do:
// AnyValue types the members every value has (id, args, block, kind, op, uses, …) and leaves an op's attributes and
// the fragments' members (own, edges) untyped. hir.ts's HValue is the HIR's own value type, for code that builds.
type HValue = AnyValue;
type HBlock = Block<any>;
type HFn = Fn<any>;
type HModule = Module<any>;
type HBuilder = AnyBuilder;
/** a value's number (null: a value without a result) */
type Id = number | null;
/** a value number -> the largest value it can take (bounds) */
type Bound = (id: Id) => number;
/** a value number -> its value if it is a constant (fold) */
type KOf = (id: Id) => number | undefined;

/** what a function may read and write (modref): globals by name, or anything (any); whom it calls */
export interface Summary { reads: Set<string>; writes: Set<string>; any: boolean; calls: Set<string>; indirect: boolean }
/** what the memory passes share: modref's summaries, the globals by name, the functions whose address is taken */
export interface MemCtx { S: Map<string, Summary>; gl: Map<string, BIR.Global>; taken: Set<string> }
/** the edges into a block: [terminator, edge index] */
export type Into = Map<HBlock, [HValue, number][]>;

/** every edge into each block, as [terminator, edge index], in block order */
function edgesInto(fn: HFn): Into {
  const into: Into = new Map(fn.blocks.map((b) => [b, []]));
  for (const b of fn.blocks) {
    const t = b.terminator;
    if (t) t.edges.forEach((e: Edge, k: number) => into.get(e.block)!.push([t, k]));
  }
  return into;
}

// ------------------------------------------------------------------ dce
// A value is live if something that must stay reads it: an instruction that is not removable, or a terminator's own
// operand (a branch condition, a switch value, a returned value). Liveness flows from a value to its operands, and from
// a block parameter to the argument every edge into its block passes it. What is not live goes: removable values, and
// block parameters with the arguments every edge passes them. An unused load other than from io changes nothing, so it
// is removable as a pure value is.
const removable = (v: HValue) => v.pure || (v.kind === 'load' && v.attrs.r !== 'io');

const dceFunctions = tk
  .pass('dce')
  .doc({ summary: 'remove values and block parameters nothing live needs' })
  .run((fn: HFn) => {
    const into = edgesInto(fn);
    const live = new Set<HValue>();
    const work: HValue[] = [];
    const need = (v: HValue) => {
      if (!live.has(v)) {
        live.add(v);
        work.push(v);
      }
    };
    for (const b of fn.blocks)
      for (const v of b.values()) {
        if (v.kind === 'arg') continue;
        if (v.op.terminator) v.own.forEach(need);
        else if (!removable(v)) v.args.forEach(need);
      }
    while (work.length) {
      const v = work.pop()!;
      if (v.kind === 'arg') {
        const k = v.block!.params.indexOf(v);
        for (const [t, e] of into.get(v.block!)!) need(t.edges[e].args[k]);
      } else if (v.kind !== 'param') v.args.forEach(need);
    }
    const dead: HValue[] = [];
    for (const b of fn.blocks)
      for (const v of b.values()) if (v.kind !== 'arg' && !v.op.terminator && removable(v) && !live.has(v)) dead.push(v);
    // a dead parameter goes, with the argument every edge passes it (the entry block has none)
    for (const b of fn.blocks) {
      const keep = b.params.map((p) => live.has(p));
      if (keep.every(Boolean)) continue;
      for (const [t, k] of into.get(b)!) t.setEdge(k, b.to(...t.edges[k].args.filter((_: HValue, j: number) => keep[j])));
      dead.push(...b.params.filter((_, j) => !keep[j]));
    }
    fn.eraseAll(dead);
  });

// the functions nothing calls any more, and the handler tables nothing reads (only in a module with an entry `run`;
// the region modules have none, so on our games this changes nothing)
function unusedModule(m: HModule) {
  if (!m.fns.some((f) => f.name === 'run')) return;
  const used = new Set(['run']);
  const read = new Set<string>();
  for (const f of m.fns)
    for (const v of f.values()) {
      if (v.kind === 'call' || v.kind === 'faddr') used.add(v.attrs.f);
      if (v.kind === 'gaddr') read.add(v.attrs.g);
    }
  for (const g of m.meta.globals) if (read.has(g.name)) for (const [, x] of g.refs || []) used.add(x);
  m.meta.globals = m.meta.globals.filter((g: BIR.Global) => read.has(g.name) || !(g.refs && g.refs.length));
  for (const f of m.fns) if (!used.has(f.name)) m.remove(f.name);
}
const unused = tk.pass('unused').module(unusedModule);

const dce = tk.seq(dceFunctions, unused);

// ------------------------------------------------------------------ shared analyses
/** the block graph with each successor once (the book's digraph) */
const graphOf = (fn: HFn) => ({ nodes: fn.blocks, entry: fn.entry, succ: (b: HBlock) => [...new Set(b.succs)] });

/** each use of a value in `sub` reads the value it maps to, followed to the end of a chain; the old values stay for dce */
function substitute(sub: Map<HValue, HValue>) {
  const r = (v: HValue) => {
    while (sub.has(v)) v = sub.get(v)!;
    return v;
  };
  for (const v of sub.keys()) v.replaceUses(r(v));
}

const defOp = (v: HValue, kind: string) => v.kind === kind;

/** the module's globals by name */
const globalMap = (m: HModule) => new Map<string, BIR.Global>(m.meta.globals.map((g: BIR.Global) => [g.name, g]));

/** the global an address is based on: { g, exact } for gaddr G or (add (gaddr G) x), else null */
function baseOf(v: HValue): { g: string; exact: boolean } | null {
  if (defOp(v, 'gaddr')) return { g: v.attrs.g, exact: true };
  if (defOp(v, 'add'))
    for (const x of v.args) if (defOp(x, 'gaddr')) return { g: x.attrs.g, exact: false };
  return null;
}

/** the functions whose address is taken: by faddr, or as a handler in a table */
function takenOf(m: HModule) {
  const taken = new Set<string>();
  for (const f of m.fns) for (const v of f.values('faddr')) taken.add(v.attrs.f);
  for (const g of m.meta.globals) for (const [, x] of g.refs || []) taken.add(x);
  return taken;
}

/** what each function may read and write (the globals; any: anything), with what its callees do, to a fixpoint */
function modref(m: HModule) {
  const S = new Map<string, Summary>();
  const taken = takenOf(m);
  for (const f of m.fns) {
    const s: Summary = { reads: new Set(), writes: new Set(), any: false, calls: new Set(), indirect: false };
    for (const v of f.values()) {
      if (v.kind === 'load' || v.kind === 'store') {
        const base = baseOf(v.args[0]);
        if (!base) s.any = true;
        else (v.kind === 'load' ? s.reads : s.writes).add(base.g);
      }
      if (v.kind === 'call') s.calls.add(v.attrs.f);
      if (v.kind === 'calli') s.indirect = true;
    }
    S.set(f.name, s);
  }
  for (const s of S.values()) if (s.indirect) for (const x of taken) s.calls.add(x);
  for (let changed = true; changed; ) {
    changed = false;
    for (const s of S.values())
      for (const c of s.calls) {
        const t = S.get(c);
        if (!t) continue;
        const before = s.reads.size + s.writes.size + (s.any ? 1 : 0);
        t.reads.forEach((g) => s.reads.add(g));
        t.writes.forEach((g) => s.writes.add(g));
        s.any = s.any || t.any;
        if (s.reads.size + s.writes.size + (s.any ? 1 : 0) !== before) changed = true;
      }
  }
  return S;
}

// ------------------------------------------------------------------ gvn
// A pure value is keyed by its op, its attributes and its operands (sorted by number for a commutative op); walking
// the dominator tree with a scoped table, a key already seen in a dominating block makes the later value read the
// earlier. Loads from rom (nothing writes it) are keyed the same way. Then forwardLoads numbers the other loads.
const COMM = new Set<string>(Object.entries(BIR.OPS).filter(([, d]) => d.comm).map(([k]) => k));

type Dom = ReturnType<typeof tk.std.dominators<HBlock>>;

function gvnFunction(f: HFn, ctx: MemCtx) {
  const dom = tk.std.dominators(graphOf(f));
  const children = new Map<HBlock, HBlock[]>([...dom.idom.keys()].map((b) => [b, []]));
  for (const [c, p] of dom.idom) if (c !== p) children.get(p!)!.push(c);
  const sub = new Map<HValue, HValue>();
  const table = new Map<string, HValue>();
  const r = (v: HValue) => {
    while (sub.has(v)) v = sub.get(v)!;
    return v;
  };
  const keyOf = (v: HValue) => {
    const a = v.args.map((x) => r(x).id!);
    if (COMM.has(v.kind)) a.sort((p, q) => p - q);
    return `${v.kind}|${v.attrs.k ?? ''}|${v.attrs.g ?? ''}|${v.attrs.f ?? ''}|${a.join(',')}`;
  };
  const visit = (b: HBlock) => {
    const added: string[] = [];
    for (const v of b.values()) {
      if (v.kind === 'arg' || v.op.terminator) continue;
      if (!v.pure && !(v.kind === 'load' && v.attrs.r === 'rom')) continue;
      const k =
        v.kind === 'load'
          ? `load|${v.attrs.r}|${r(v.args[0]).id}|${v.attrs.off || 0}|${v.attrs.w}|${v.attrs.s ? 1 : 0}`
          : keyOf(v);
      if (table.has(k)) sub.set(v, table.get(k)!);
      else {
        table.set(k, v);
        added.push(k);
      }
    }
    for (const c of children.get(b) || []) visit(c);
    for (const k of added) table.delete(k);
  };
  visit(f.entry);
  substitute(sub);
  forwardLoads(f, dom, ctx);
}

// Loads from any region but rom and io, numbered by a forward dataflow over the blocks. The state maps each field
// (region, base, offset, width, signedness; the base is the global when the address is its gaddr) to the value the next
// load of it would give. A load records its value, or reads the one recorded; a store forgets its region and, when 32
// bits wide, records its value; a call forgets what its callee may write. At a join a field is known if every
// predecessor knows a value the join can name: the same value, defined where it dominates the join, or the argument
// every edge passes to one of the join's parameters (the lowest-numbered such name wins).
/** a load's field (region, base, offset, width, signedness) -> the value the next load of it gives */
type LoadState = Map<string, HValue>;

function forwardLoads(f: HFn, dom: Dom, { S, gl, taken }: MemCtx) {
  const order = dom.rpo;
  const into = edgesInto(f);
  const reaches = (v: HValue, b: HBlock) => {
    const h = v.block; // a function parameter has none: it reaches everywhere
    return !h || (h !== b && dom.dominates(h, b));
  };
  const base = (v: HValue) => (v.kind === 'gaddr' ? `g:${v.attrs.g}` : `v${v.id}`);
  const keyOf = (v: HValue, w = v.attrs.w, sg = v.attrs.s) => `${v.attrs.r}|${base(v.args[0])}|${v.attrs.off || 0}|${w}|${sg ? 1 : 0}`;
  const callee = (v: HValue): { any: boolean; writes: Set<string> } => {
    if (v.kind === 'call') return S.get(v.attrs.f) || { any: true, writes: new Set() };
    const out = { any: false, writes: new Set<string>() };
    for (const [name, t] of S)
      if (taken.has(name)) {
        t.writes.forEach((x) => out.writes.add(x));
        out.any = out.any || t.any;
      }
    return out;
  };
  const transfer = (b: HBlock, state: LoadState, sub: Map<HValue, HValue> | null) => {
    for (const v of b.values()) {
      if (v.kind === 'load' && v.attrs.r !== 'io' && v.attrs.r !== 'rom') {
        const k = keyOf(v);
        if (sub && state.has(k) && state.get(k) !== v) sub.set(v, state.get(k)!);
        else if (!state.has(k)) state.set(k, v);
        continue;
      }
      if (v.kind === 'store') {
        for (const k of [...state.keys()]) if (k.startsWith(`${v.attrs.r}|`)) state.delete(k);
        if (v.attrs.w === 32 && v.attrs.r !== 'io') state.set(keyOf(v, 32, false), v.args[1]);
        continue;
      }
      if (v.kind === 'call' || v.kind === 'calli') {
        const w = callee(v);
        for (const k of [...state.keys()]) {
          const [region, bs] = k.split('|');
          const hit =
            w.any || (bs.startsWith('g:') ? w.writes.has(bs.slice(2)) : [...w.writes].some((x) => gl.get(x) && gl.get(x)!.region === region));
          if (hit) state.delete(k);
        }
      }
    }
    return state;
  };
  const OUT = new Map<HBlock, LoadState>();
  const inOf = (b: HBlock): LoadState => {
    if (b === f.entry) return new Map();
    let acc: Map<string, Set<HValue>> | null = null; // field -> the values that name it at b
    for (const [t, e] of into.get(b)!) {
      const o = OUT.get(t.block!);
      if (!o) continue;
      const args = t.edges[e].args;
      const mine = new Map<string, Set<HValue>>();
      for (const [k, v] of o) {
        const c = new Set<HValue>();
        if (reaches(v, b)) c.add(v);
        args.forEach((a: HValue, j: number) => {
          if (a === v) c.add(b.params[j]);
        });
        if (c.size) mine.set(k, c);
      }
      if (!acc) {
        acc = mine;
        continue;
      }
      for (const k of [...acc.keys()]) {
        const keep = mine.has(k) ? [...acc.get(k)!].filter((v) => mine.get(k)!.has(v)) : [];
        if (keep.length) acc.set(k, new Set(keep));
        else acc.delete(k);
      }
    }
    const state: LoadState = new Map();
    for (const [k, c] of acc || []) state.set(k, [...c].sort((x, y) => x.id! - y.id!)[0]);
    return state;
  };
  const same = (a: LoadState, b: LoadState | undefined) => a && b && a.size === b.size && [...a].every(([k, v]) => b.get(k) === v);
  for (let round = 0, changed = true; changed && round < 50; round++) {
    changed = false;
    for (const b of order) {
      const out = transfer(b, inOf(b), null);
      if (!same(out, OUT.get(b))) {
        OUT.set(b, out);
        changed = true;
      }
    }
  }
  const sub = new Map<HValue, HValue>();
  for (const b of order) transfer(b, inOf(b), sub);
  substitute(sub);
}

const gvn = tk
  .pass('gvn')
  .doc({ summary: 'global value numbering over the dominator tree, then load forwarding' })
  .module((m: HModule) => {
    const ctx: MemCtx = { S: modref(m), gl: globalMap(m), taken: takenOf(m) };
    for (const f of m.fns) gvnFunction(f, ctx);
  });

// ------------------------------------------------------------------ bounds (the book's flow.js)
// The largest value each value can take, unsigned, by value number: a byte load is at most 255, an and with a constant
// at most the constant, a block parameter at most the largest of its arguments. Parameters start from nothing and grow
// to what their arguments reach; one still growing after four rounds (a counter around a loop) is given up on. A call
// returns at most what `returns` says of its callee, else anything.
const MAX = 0xffffffff;
const isInst = (v: HValue) => v.kind !== 'arg' && !v.op.terminator;

function bounds(f: HFn, { returns }: { returns?: Map<string, number> } = {}): Bound {
  const b = new Map<Id, number>();
  const ofId = (id: Id) => (b.has(id) ? b.get(id)! : MAX);
  const of = (v: HValue) => ofId(v.id);
  const inst = (v: HValue): number => {
    const [x, y] = v.args.map(of);
    switch (v.kind) {
      case 'const':
        return v.attrs.k >>> 0;
      case 'load':
        return v.attrs.w === 8 && !v.attrs.s ? 0xff : v.attrs.w === 16 && !v.attrs.s ? 0xffff : MAX;
      case 'and':
        return Math.min(x, y);
      case 'shru': {
        const d = v.args[1];
        return d.kind === 'const' ? Math.floor(x / 2 ** (d.attrs.k & 31)) : x;
      }
      case 'remu':
        return x;
      case 'eq':
      case 'ne':
      case 'ltu':
      case 'lts':
      case 'leu':
      case 'les':
        return 1;
      case 'or':
      case 'xor':
        return 2 ** Math.ceil(Math.log2(Math.max(x, y) + 1)) - 1;
      case 'select':
        return Math.max(y, of(v.args[2]));
      case 'call':
        return returns && returns.has(v.attrs.f) ? returns.get(v.attrs.f)! : MAX;
      default:
        return MAX;
    }
  };
  for (const bl of f.blocks) {
    for (const p of bl.params) b.set(p.id, 0);
    for (const v of bl.values()) if (isInst(v) && v.hasResult) b.set(v.id, 0);
  }
  for (const p of f.params) b.set(p.id, MAX);
  for (let round = 0, changed = true; changed; round++) {
    changed = false;
    for (const bl of f.blocks) {
      for (const v of bl.values()) {
        if (!isInst(v) || !v.hasResult) continue;
        const w = inst(v);
        if (w !== b.get(v.id)) {
          b.set(v.id, w);
          changed = true;
        }
      }
      const t = bl.terminator;
      for (const e of t ? t.edges : []) {
        const ps = e.block.params;
        e.args.forEach((a: HValue, k: number) => {
          const p = ps[k];
          const w = Math.max(b.get(p.id)!, of(a));
          if (w !== b.get(p.id)) {
            b.set(p.id, round < 4 ? w : MAX);
            changed = true;
          }
        });
      }
    }
  }
  return ofId;
}

function returnBounds(m: HModule) {
  const returns = new Map<string, number>();
  for (let round = 0; round < 3; round++)
    for (const f of m.fns) {
      if (!f.meta.ret) continue;
      const of = bounds(f, { returns });
      let r = 0;
      for (const b of f.blocks) {
        const t = b.terminator;
        if (t && t.kind === 'ret') r = Math.max(r, of(t.own[0].id));
      }
      returns.set(f.name, r);
    }
  return returns;
}

/** the blocks the entry does not reach go, with everything in them */
function removeUnreachable(f: HFn) {
  const seen = new Set([f.entry]);
  const work = [f.entry];
  while (work.length) for (const s of work.pop()!.succs) if (!seen.has(s)) seen.add(s), work.push(s);
  return f.removeBlocks(f.blocks.filter((b) => !seen.has(b)));
}

// ------------------------------------------------------------------ fold
// Constant folding and algebraic identities, with what flow's bounds and the bit widths say about each value:
// - a rom load at a known place in a global with data is that data;
// - a pure value of constants is a constant; x+0, x|0, x^0, x*1, x<<0, … are x; x-x, x^x, x*0, x&0 are 0;
// - and(leu K1 a, ltu a K2) with K1 <= K2 is one comparison, ltu (sub a K1) (K2 - K1);
// - a mask that keeps every bit a value may have is the value;
// - a branch or switch on a constant is a jump, and the blocks no longer reached go.
// The book changes an instruction in place (it becomes a const, an and becomes an ltu); here the value is replaced by a
// new one that keeps its number and its place, so the numbering stays the book's. Values are therefore named by number
// (cur: number -> the value with it now), and substitutions (sub: number -> number) are applied at the end.
function bitsOf(v: HValue, bits: (id: Id) => number, K: KOf): number {
  const a = (n: number) => bits(v.args[n].id);
  const width = (k: number) => 32 - Math.clz32(k >>> 0);
  switch (v.kind) {
    case 'const':
      return width(v.attrs.k);
    case 'load':
      return v.attrs.s ? 32 : v.attrs.w;
    case 'eq':
    case 'ne':
    case 'ltu':
    case 'lts':
    case 'leu':
    case 'les':
      return 1;
    case 'and':
      return Math.min(a(0), a(1));
    case 'or':
    case 'xor':
      return Math.max(a(0), a(1));
    case 'add':
      return Math.min(32, Math.max(a(0), a(1)) + 1);
    case 'shru': {
      const k = K(v.args[1].id);
      return k !== undefined ? Math.max(0, a(0) - (k & 31)) : a(0);
    }
    case 'select':
      return Math.max(a(1), a(2));
    default:
      return 32;
  }
}

const bytesOf = new WeakMap<BIR.Global, Buffer>(); // a rom global -> its bytes
function romAt(v: HValue, cur: Map<Id, HValue>, r: (id: Id) => Id, K: KOf, gl: Map<string, BIR.Global>) {
  let a = cur.get(r(v.args[0].id));
  let off = v.attrs.off || 0;
  if (a && a.kind === 'add') {
    const [x, y] = a.args.map((u) => cur.get(r(u.id)));
    // (K(y && y.id): y may be missing; K of undefined is undefined, as K of a non-constant)
    if (x && x.kind === 'gaddr' && K((y && y.id) as Id) !== undefined) {
      off += K(y!.id)!;
      a = x;
    } else if (y && y.kind === 'gaddr' && K((x && x.id) as Id) !== undefined) {
      off += K(x!.id)!;
      a = y;
    } else return undefined;
  }
  if (!a || a.kind !== 'gaddr') return undefined;
  const g = gl.get(a.attrs.g);
  if (!g || g.region !== 'rom' || g.data === undefined) return undefined;
  const n = v.attrs.w / 8;
  off >>>= 0;
  if (off + n > BIR.sizeOf(g)) return undefined;
  if (!bytesOf.has(g)) {
    const sz = BIR.TYPES[g.type];
    const buf = Buffer.alloc(BIR.sizeOf(g));
    if (typeof g.data === 'string') Buffer.from(g.data, 'base64').copy(buf);
    else for (let k = 0; k < g.n; k++) buf.writeUIntLE(BIR.elementOf(g, k), k * sz, sz);
    bytesOf.set(g, buf);
  }
  const x = bytesOf.get(g)!.readUIntLE(off, n);
  return v.attrs.s ? (n === 1 ? (x << 24) >> 24 : n === 2 ? (x << 16) >> 16 : x) : x;
}

const whereOf = (v: HValue) => (v.loc ? v.loc.where : null);

function foldFunction(f: HFn, returns: Map<string, number>, gl: Map<string, BIR.Global>) {
  const cur = new Map<Id, HValue>();
  for (const p of f.params) cur.set(p.id, p);
  for (const b of f.blocks) for (const v of b.values()) if (v.hasResult) cur.set(v.id, v);
  const sub = new Map<Id, Id>();
  const known = new Map<Id, number>();
  const bound = bounds(f, { returns });
  const width = (id: Id) => 32 - Math.clz32(bound(id));
  for (const b of f.blocks) for (const p of b.params) known.set(p.id, width(p.id));
  const r = (id: Id) => {
    while (sub.has(id)) id = sub.get(id)!;
    return id;
  };
  const K: KOf = (id) => {
    const d = cur.get(r(id));
    return d && d.kind === 'const' ? d.attrs.k >>> 0 : undefined;
  };
  const bits = (id: Id) => {
    id = r(id);
    return known.has(id) ? known.get(id)! : 32;
  };
  const learn = (v: HValue) => known.set(v.id, Math.min(bitsOf(v, bits, K), width(v.id)));
  const keeps = (k: number, nb: number) => (nb >= 32 ? k >>> 0 === 0xffffffff : ((k >>> 0) & (2 ** nb - 1)) === 2 ** nb - 1);
  // v, in its place and with its number, becomes `const k`
  const become = (v: HValue, k: number) => {
    const c = v.replaceWith((b) => b.loc(whereOf(v)).id(v.id!).const(k >>> 0));
    cur.set(c.id, c);
    return c;
  };
  // and(leu K1 a, ltu a K2), in either order, with K1 <= K2: the and becomes ltu (sub a K1) (K2 - K1), the new values
  // just before it, numbered in the book's order (c1, d, c2, then the ltu keeps the and's number)
  const range = (v: HValue) => {
    const [p, q] = v.args.map((u) => cur.get(r(u.id)));
    for (const [lo, hi] of [[p, q], [q, p]]) {
      if (!lo || !hi || lo.kind !== 'leu' || hi.kind !== 'ltu') continue;
      const a = r(lo.args[1].id);
      const k1 = K(lo.args[0].id);
      const k2 = K(hi.args[1].id);
      if (r(hi.args[0].id) !== a || k1 === undefined || k2 === undefined || k1 > k2) continue;
      const made: HValue[] = [];
      const nu = v.replaceWith((b) => {
        b.loc(whereOf(v));
        const c1 = b.const(k1);
        const d = b.sub(cur.get(a), c1);
        const c2 = b.const((k2 - k1) >>> 0);
        made.push(c1, d, c2);
        return b.id(v.id!).ltu(d, c2);
      });
      for (const x of [...made, nu]) cur.set(x.id, x);
      return true;
    }
    return false;
  };
  for (const b of tk.std.depthFirst(graphOf(f)).rpo) {
    for (const v0 of b.values()) {
      if (!isInst(v0)) continue;
      const v = v0;
      if (v.kind === 'load' && v.attrs.r === 'rom') {
        const k = romAt(v, cur, r, K, gl);
        if (k !== undefined) {
          learn(become(v, k));
          continue;
        }
      }
      if (!v.pure || v.kind === 'const' || v.kind === 'gaddr' || v.kind === 'faddr') {
        if (v.hasResult) learn(v);
        continue;
      }
      const ids = v.args.map((u) => r(u.id));
      const ks = ids.map(K);
      if (ks.every((k) => k !== undefined)) {
        // (ks[1], ks[2]: undefined for an op with fewer operands, which fold does not read)
        learn(become(v, BIR.fold(v.kind, ks[0]!, ks[1] as number, ks[2] as number)));
        continue;
      }
      const [x, y] = ids;
      const [kx, ky] = ks;
      const same = (to: Id) => sub.set(v.id, to);
      switch (v.kind) {
        case 'add':
          if (ky === 0) same(x);
          else if (kx === 0) same(y);
          break;
        case 'sub':
          if (ky === 0) same(x);
          else if (x === y) become(v, 0);
          break;
        case 'or':
        case 'xor':
          if (ky === 0) same(x);
          else if (kx === 0) same(y);
          else if (x === y) {
            if (v.kind === 'or') same(x);
            else become(v, 0);
          }
          break;
        case 'and':
          if (ky === 0 || kx === 0) become(v, 0);
          else if (x === y) same(x);
          else if (range(v)) void 0;
          else if (ky !== undefined && keeps(ky, bits(x))) same(x);
          else if (kx !== undefined && keeps(kx, bits(y))) same(y);
          break;
        case 'shl':
        case 'shru':
        case 'shrs':
          if (ky !== undefined && (ky & 31) === 0) same(x);
          break;
        case 'mul':
          if (ky === 1) same(x);
          else if (kx === 1) same(y);
          else if (ky === 0 || kx === 0) become(v, 0);
          break;
        case 'select':
          if (kx !== undefined) same(kx ? ids[1] : ids[2]);
          else if (ids[1] === ids[2]) same(ids[1]);
          break;
        case 'eq':
        case 'leu':
        case 'les':
          if (x === y) become(v, 1);
          break;
        case 'ne':
        case 'ltu':
        case 'lts':
          if (x === y) become(v, 0);
          break;
      }
      if (v.hasResult && !sub.has(v.id)) learn(cur.get(v.id)!);
    }
    // a branch or switch on a constant is a jump (keeping the terminator's origin)
    const t = b.terminator!; // (k is undefined when there is none)
    const k = t && (t.kind === 'br' || t.kind === 'switch') ? K(t.own[0].id) : undefined;
    if (k !== undefined) {
      let e: Edge;
      if (t.kind === 'br') e = t.edges[k ? 0 : 1];
      else {
        const c = t.attrs.cases.indexOf(k);
        e = t.edges[c < 0 ? t.attrs.cases.length : c];
      }
      const where = whereOf(t);
      t.erase();
      f.builder(b).loc(where).jump(e.block.to(...e.args));
    }
  }
  for (const id of sub.keys()) cur.get(id)!.replaceUses(cur.get(r(id))!);
  removeUnreachable(f);
}

const fold = tk
  .pass('fold')
  .doc({ summary: 'constant folding, identities, rom loads, range tests, known bits; branches on constants become jumps' })
  .module((m: HModule) => {
    const returns = returnBounds(m);
    const gl = globalMap(m);
    for (const f of m.fns) foldFunction(f, returns, gl);
  });

// ------------------------------------------------------------------ cfg
// Rounds of block-level simplification until nothing changes. Each round removes the unreachable blocks, then for each
// block, as long as something applies:
// - a branch whose two edges are the same is a jump (without the branch's origin, as the book has it);
// - a jump to a block that nothing else enters (not the entry) takes that block in: its values move up, its
//   parameters become the jump's arguments;
// - a jump to a block that only jumps on, with parameters nothing else reads, goes straight on (not if that block took
//   one in this round: its jump may pass a value that is to become one of its parameters).
// A round's substitutions are applied, and its merged blocks removed, at its end.
function cfgFunction(f: HFn) {
  for (let changed = true; changed; ) {
    changed = false;
    removeUnreachable(f);
    const blocks = [...f.blocks];
    // (every block has its terminator here: the function is complete)
    const preds = new Map(blocks.map((b) => [b, 0]));
    for (const b of blocks) for (const e of b.terminator!.edges) preds.set(e.block, preds.get(e.block)! + 1);
    // the uses of each value, but not those in the terminator of the block whose parameter it is
    const owner = new Map<HValue, HBlock>();
    for (const b of blocks) for (const p of b.params) owner.set(p, b);
    const uses = new Map<HValue, number>();
    const use = (v: HValue) => uses.set(v, (uses.get(v) || 0) + 1);
    for (const b of blocks) {
      for (const v of b.values()) if (isInst(v)) v.args.forEach(use);
      for (const v of b.terminator!.args) if (owner.get(v) !== b) use(v);
    }
    const gone = new Set<HBlock>();
    const grew = new Set<HBlock>();
    const sub = new Map<HValue, HValue>();
    for (const b of blocks) {
      if (gone.has(b)) continue;
      for (let again = true; again; ) {
        again = false;
        const t = b.terminator!;
        if (t.kind === 'br') {
          const [e0, e1]: Edge[] = t.edges;
          if (e0.block === e1.block && e0.args.map((a) => a.id).join() === e1.args.map((a) => a.id).join()) {
            t.erase();
            f.builder(b).loc(null).jump(e0.block.to(...e0.args));
            preds.set(e0.block, preds.get(e0.block)! - 1);
            changed = again = true;
            continue;
          }
        }
        if (t.kind !== 'jump') break;
        const { block: s, args }: Edge = t.edges[0];
        if (s === b || gone.has(s)) break;
        if (s !== f.entry && preds.get(s) === 1) {
          s.params.forEach((p, k) => sub.set(p, args[k]));
          t.erase();
          for (const v of s.values()) if (v.kind !== 'arg') v.moveTo(b);
          gone.add(s);
          grew.add(b);
          changed = again = true;
          continue;
        }
        const st = s.terminator!;
        const next: Edge | null = st.kind === 'jump' ? st.edges[0] : null;
        if (
          !grew.has(s) &&
          s.values().every((v) => v.kind === 'arg' || v === st) &&
          next &&
          next.block !== s &&
          !gone.has(next.block) &&
          s.params.every((p) => !uses.get(p))
        ) {
          const local = new Map(s.params.map((p, k) => [p, args[k]]));
          t.setEdge(0, next.block.to(...next.args.map((a) => (local.has(a) ? local.get(a)! : a))));
          preds.set(s, preds.get(s)! - 1);
          preds.set(next.block, preds.get(next.block)! + 1);
          changed = again = true;
          continue;
        }
      }
    }
    substitute(sub);
    f.removeBlocks([...gone]);
  }
}

const cfg = tk
  .pass('cfg')
  .doc({ summary: 'merge blocks, thread jumps, branches with equal edges become jumps, unreachable blocks go' })
  .run((f: HFn) => cfgFunction(f));

// ------------------------------------------------------------------ ssa (the book's ssa.js)
// Every local (lget, lset) becomes values and block parameters, by Cytron et al.'s method: a local needs a parameter at
// the iterated dominance frontier of the blocks that assign it, where it is live (pruned SSA); a walk of the dominator
// tree gives every lget the value that reaches it and every edge the arguments for the new parameters. Locals start
// at 0: the entry assigns each a `const 0`. The new values are numbered as the book numbers them: the parameters (local
// by local, in worklist order), then the zero.
function ssaFunction(f: HFn) {
  if (!f.meta.locals.length) return;
  removeUnreachable(f);
  const blocks = [...f.blocks];
  const entry = f.entry;
  const dom = tk.std.dominators(graphOf(f));
  const idom = dom.idom;
  const succs = (b: HBlock) => [...new Set(b.succs)];
  const preds = new Map<HBlock, HBlock[]>(blocks.map((b) => [b, []]));
  for (const b of blocks) for (const s of succs(b)) preds.get(s)!.push(b);
  // dominance frontiers (Cooper, Harvey and Kennedy: walk up from each predecessor of a join)
  const DF = new Map(blocks.map((b) => [b, new Set<HBlock>()]));
  for (const b of blocks) {
    if (preds.get(b)!.length < 2) continue;
    for (const p of preds.get(b)!)
      for (let r: HBlock | null | undefined = p; r !== idom.get(b) && r !== undefined && r !== null; r = idom.get(r)) DF.get(r)!.add(b);
  }
  // liveness of the locals at block entry (the least fixpoint, unique whatever the order)
  const info = blocks.map((b) => {
    const uses = new Set<string>();
    const defs = new Set<string>();
    for (const v of b.values()) {
      if (v.kind === 'lget' && !defs.has(v.attrs.l)) uses.add(v.attrs.l);
      if (v.kind === 'lset') defs.add(v.attrs.l);
    }
    return { uses, defs, succ: succs(b) };
  });
  const liveIn = new Map(blocks.map((b, k) => [b, new Set(info[k].uses)]));
  for (let changed = true; changed; ) {
    changed = false;
    for (let k = blocks.length - 1; k >= 0; k--) {
      const inn = liveIn.get(blocks[k])!;
      const before = inn.size;
      for (const s of info[k].succ) for (const l of liveIn.get(s)!) if (!info[k].defs.has(l)) inn.add(l);
      if (inn.size !== before) changed = true;
    }
  }
  // where each local needs a parameter
  const params = new Map<HBlock, [string, HValue][]>(blocks.map((b) => [b, []])); // block -> [[local, parameter]]
  const b0 = f.builder(entry);
  for (const l of f.meta.locals as string[]) {
    const sites = new Set([entry, ...blocks.filter((b) => b.values().some((v) => v.kind === 'lset' && v.attrs.l === l))]);
    const work = [...sites];
    const has = new Set<HBlock>();
    while (work.length) {
      const b = work.pop()!;
      for (const d of DF.get(b)!) {
        if (has.has(d) || !liveIn.get(d)!.has(l)) continue;
        has.add(d);
        const [p] = b0.params(d, 1);
        params.get(d)!.push([l, p]);
        if (!sites.has(d)) {
          sites.add(d);
          work.push(d);
        }
      }
    }
  }
  // renaming along the dominator tree
  const children = new Map<HBlock, HBlock[]>(blocks.map((b) => [b, []]));
  for (const [c, p] of idom) if (c !== p) children.get(p!)!.push(c);
  const sub = new Map<HValue, HValue>(); // a removed lget -> the value it stood for
  const resolve = (v: HValue) => {
    while (sub.has(v)) v = sub.get(v)!;
    return v;
  };
  const zero = f.builder(entry.values().find((v) => v.kind !== 'arg')).const(0);
  const stacks = new Map<string, HValue[]>(f.meta.locals.map((l: string) => [l, [zero]]));
  const top = (l: string) => stacks.get(l)![stacks.get(l)!.length - 1];
  const removed: HValue[] = [];
  const visit = (b: HBlock) => {
    const pushed: string[] = [];
    const push = (l: string, v: HValue) => {
      stacks.get(l)!.push(v);
      pushed.push(l);
    };
    for (const [l, p] of params.get(b)!) push(l, p);
    for (const v of b.values()) {
      if (v.kind === 'lget') {
        sub.set(v, top(v.attrs.l));
        removed.push(v);
      } else if (v.kind === 'lset') {
        push(v.attrs.l, resolve(v.args[0]));
        removed.push(v);
      }
    }
    const t = b.terminator!;
    t.edges.forEach((e: Edge, k: number) => {
      const more = params.get(e.block)!.map(([l]) => top(l));
      if (more.length) t.setEdge(k, e.block.to(...e.args, ...more));
    });
    for (const c of children.get(b)!) visit(c);
    for (const l of pushed) stacks.get(l)!.pop();
  };
  visit(entry);
  for (const v of sub.keys()) v.replaceUses(resolve(v));
  f.eraseAll(removed);
  f.meta.locals = [];
}

const ssa = tk
  .pass('ssa')
  .doc({ summary: 'locals (lget, lset) become values and block parameters (pruned SSA)' })
  .run((f: HFn) => ssaFunction(f));

// ------------------------------------------------------------------ promote
// A field of a `state` global that a function reaches only at constant offsets (and that no other access in it
// overlaps) becomes a local of the function: loaded once at its entry, kept in the local while the function runs,
// written back before a call that may read the global and at each return, loaded again after a call that may write
// it. Only a field the function stores to is written back. A field is promoted only if its uses outweigh the loads and
// stores it adds; a use or a call in a loop counts ten times per level of nesting. The ssa pass then makes the locals
// values. New values are numbered in the book's order: block by block, a call's write-backs then its reloads, a
// return's write-backs; the entry's loads last.
/** a field of a state global: where, how wide, whether the function stores to it */
interface Field { g: string; off: number; w: number; stored: boolean }
/** what a call may read and write */
type Effects = Pick<Summary, 'any' | 'reads' | 'writes'>;

// (a call's callee is in S: the module holds every function it calls, the host's included)
function promoteFunction(f: HFn, S: Map<string, Summary>, gl: Map<string, BIR.Global>) {
  const shapes = new Map<string, Field>();
  const excluded = new Set<string>();
  const memAccesses = () => f.values().filter((v) => v.kind === 'load' || v.kind === 'store');
  for (const v of memAccesses()) {
    const base = baseOf(v.args[0]);
    if (!base) {
      for (const g of gl.keys()) excluded.add(g);
      continue;
    }
    if (!base.exact || gl.get(base.g)!.region !== 'state') {
      excluded.add(base.g);
      continue;
    }
    const key = `${base.g}:${v.attrs.off || 0}:${v.attrs.w}`;
    if (!shapes.has(key)) shapes.set(key, { g: base.g, off: v.attrs.off || 0, w: v.attrs.w, stored: false });
    if (v.kind === 'store') shapes.get(key)!.stored = true;
  }
  // two shapes that overlap in one global: that global stays in memory
  const byG = new Map<string, Field[]>();
  for (const sh of shapes.values()) {
    if (!byG.has(sh.g)) byG.set(sh.g, []);
    byG.get(sh.g)!.push(sh);
  }
  for (const [g, list] of byG)
    for (const a of list)
      for (const b of list) if (a !== b && a.off < b.off + b.w / 8 && b.off < a.off + a.w / 8) excluded.add(g);
  const loops = tk.std.loops(graphOf(f));
  const wOf = (b: HBlock) => 10 ** Math.min(loops.depthOf(b), 4);
  const calls: [HValue, number][] = [];
  for (const b of f.blocks) for (const v of b.values()) if (v.kind === 'call' || v.kind === 'calli') calls.push([v, wOf(b)]);
  const summaryOf = (v: HValue): Effects => {
    if (v.kind === 'call') return S.get(v.attrs.f)!;
    const s: Effects = { any: false, reads: new Set(), writes: new Set() };
    for (const t of S.values()) {
      t.reads.forEach((g) => s.reads.add(g));
      t.writes.forEach((g) => s.writes.add(g));
      s.any = s.any || t.any;
    }
    return s;
  };
  const uses = new Map<string, number>();
  for (const b of f.blocks)
    for (const v of b.values()) {
      if (v.kind !== 'load' && v.kind !== 'store') continue;
      const base = baseOf(v.args[0]);
      if (base && base.exact) {
        const k = `${base.g}:${v.attrs.off || 0}:${v.attrs.w}`;
        uses.set(k, (uses.get(k) || 0) + wOf(b));
      }
    }
  const cost = (sh: Field) =>
    calls.reduce((a, [v, w]) => {
      const s = summaryOf(v);
      return (
        a +
        w *
          ((s.any || s.writes.has(sh.g) ? 1 : 0) +
            (sh.stored && (s.any || s.reads.has(sh.g) || s.writes.has(sh.g)) ? 1 : 0))
      );
    }, 0);
  const rets = f.blocks.reduce((a, b) => a + (b.terminator!.kind === 'ret' ? wOf(b) : 0), 0);
  const slots = [...shapes.values()].filter(
    // (a shape's key is always in uses: every shape comes from an access uses counted)
    (sh) => !excluded.has(sh.g) && uses.get(`${sh.g}:${sh.off}:${sh.w}`)! > 1 + (sh.stored ? rets : 0) + 2 * cost(sh),
  );
  if (!slots.length) return;
  const name = (sh: Field) => `p_${sh.g}_${sh.off}_${sh.w}`;
  const key = (g: string, off: number, w: number) => `${g}:${off}:${w}`;
  const slotOf = new Map(slots.map((sh) => [key(sh.g, sh.off, sh.w), sh]));
  for (const sh of slots) f.meta.locals.push(name(sh));
  // a field to its local (load) or back to memory (store), with b before the place
  const memOps = (b: HBuilder, sh: Field, op: 'load' | 'store') => {
    const a = b.loc(null).gaddr({ g: sh.g });
    if (op === 'load') b.lset(b.load(a, { w: sh.w, r: 'state', off: sh.off }), { l: name(sh) });
    else b.store(a, b.lget({ l: name(sh) }), { w: sh.w, r: 'state', off: sh.off });
  };
  const touches = (s: Effects, sh: Field, what: 'reads' | 'writes') => s.any || s[what].has(sh.g);
  for (const blk of f.blocks) {
    const vs = blk.values();
    vs.forEach((v, idx) => {
      const base = v.kind === 'load' || v.kind === 'store' ? baseOf(v.args[0]) : null;
      const sh = base && base.exact ? slotOf.get(key(base.g, v.attrs.off || 0, v.attrs.w)) : null;
      const where = whereOf(v);
      if (sh && v.kind === 'load') {
        v.replaceWith((b) => {
          b.loc(where);
          if (!v.attrs.s) return b.id(v.id!).lget({ l: name(sh) });
          const x = b.lget({ l: name(sh) });
          return b.id(v.id!)[v.attrs.w === 8 ? 'sext8' : 'sext16'](x);
        });
        return;
      }
      if (sh && v.kind === 'store') {
        const b = f.builder(v);
        if (sh.w === 32) b.loc(where).lset(v.args[1], { l: name(sh) });
        else {
          const k = b.loc(null).const(sh.w === 8 ? 0xff : 0xffff);
          const x = b.and(v.args[1], k);
          b.loc(where).lset(x, { l: name(sh) });
        }
        v.erase();
        return;
      }
      if (v.kind === 'call' || v.kind === 'calli') {
        const s: Effects = v.kind === 'call' ? S.get(v.attrs.f)! : { any: false, reads: new Set(), writes: new Set() };
        if (v.kind === 'calli')
          for (const t of S.values())
            if (t !== S.get(f.name)) {
              t.reads.forEach((g) => s.reads.add(g));
              t.writes.forEach((g) => s.writes.add(g));
              s.any = s.any || t.any;
            }
        for (const x of slots) if (x.stored && (touches(s, x, 'reads') || touches(s, x, 'writes'))) memOps(f.builder(v), x, 'store');
        for (const x of slots) if (touches(s, x, 'writes')) memOps(f.builder(vs[idx + 1]), x, 'load');
      }
    });
    const t = blk.terminator!;
    if (t.kind === 'ret') for (const x of slots) if (x.stored) memOps(f.builder(t), x, 'store');
  }
  // the entry loads every field once, before everything else in it
  const first = f.entry.values().find((v) => v.kind !== 'arg');
  const b = f.builder(first);
  for (const x of slots) memOps(b, x, 'load');
}

const promote = tk
  .pass('promote')
  .doc({ summary: 'state fields reached at constant offsets become locals, written back around calls and at returns' })
  .module((m: HModule) => {
    const S = modref(m);
    const gl = globalMap(m);
    for (const f of m.fns) promoteFunction(f, S, gl);
  });

// ------------------------------------------------------------------ licm
// Loop-invariant code motion. A pure value inside a loop whose operands are all defined outside it, or are themselves
// moved, goes to the end of the loop's preheader. Loads stay. Loops innermost first (by body size), one header at a
// time, recomputed after each. A loop whose header has no single outside predecessor that leads only to it gets a
// preheader: a new block before the header, with the header's parameters, to which every edge from outside now goes;
// before the entry, it is the new entry.
function licmFunction(f: HFn) {
  const done = new Set<HBlock>(); // the headers already done
  for (;;) {
    const lps = tk.std.loops(graphOf(f)).all.filter((lp) => !done.has(lp.header));
    lps.sort((a, b) => a.body.length - b.body.length);
    if (!lps.length) break;
    const lp = lps[0];
    done.add(lp.header);
    const body = new Set(lp.body);
    const header = lp.header;
    let pre = lp.preheader;
    if (!pre) {
      pre = f.addBlock(`${header.name}.pre`, { before: header });
      const b = f.builder(pre);
      const params = b.params(pre, header.params.length);
      b.jump(header.to(...params));
      for (const blk of f.blocks) {
        if (body.has(blk) || blk === pre) continue;
        const t = blk.terminator!;
        t.edges.forEach((e: Edge, k: number) => {
          if (e.block === header) t.setEdge(k, pre!.to(...e.args));
        });
      }
    }
    const inLoop = new Set<HValue>();
    for (const blk of lp.body) for (const v of blk.values()) if (v.kind === 'arg' || (isInst(v) && v.hasResult)) inLoop.add(v);
    const moved = new Set<HValue>(); // in the order found, which is the order they take in the preheader
    for (let changed = true; changed; ) {
      changed = false;
      for (const blk of lp.body)
        for (const v of blk.values()) {
          if (!isInst(v) || moved.has(v)) continue;
          if (v.pure && v.args.every((a) => !inLoop.has(a))) {
            moved.add(v);
            inLoop.delete(v);
            changed = true;
          }
        }
    }
    for (const v of moved) v.moveTo(pre);
  }
}

const licm = tk
  .pass('licm')
  .doc({ summary: 'pure values whose operands come from outside a loop move to its preheader' })
  .run((f: HFn) => licmFunction(f));

// ------------------------------------------------------------------ dse
// A store of the value memory already holds goes. Forward, over the blocks in reverse postorder to a fixpoint: for
// each field (a global other than io, at a constant offset and width) the set of values memory is known to hold there.
// A load adds its value; a store of a field makes it the one value (and forgets overlapping fields of its global); a
// store through another address forgets the fields of its global, or of its region, or everything; a call forgets what
// its callee may write. At a join a value survives if every predecessor knows it and the join can name it (defined in a
// block that strictly dominates it, or a function parameter), or as the join's parameter that an edge passes it to.
/** a field (global:offset:width) -> the values memory is known to hold there */
type StoreState = Map<string, Set<HValue>>;

function dseFunction(f: HFn, { S, gl, taken }: MemCtx) {
  const keyOf = (v: HValue) => {
    const d = v.args[0];
    return d.kind === 'gaddr' && gl.get(d.attrs.g)!.region !== 'io' ? `${d.attrs.g}:${v.attrs.off || 0}:${v.attrs.w}` : null;
  };
  const span = (k: string): [string, number, number] => {
    const [g, off, w] = k.split(':');
    return [g, +off, +off + +w / 8]; // (w / 8 on the string: the same number)
  };
  const writesOf = (v: HValue): { any: boolean; writes: Set<string> } => {
    if (v.kind === 'call') return S.get(v.attrs.f) || { any: true, writes: new Set() };
    const out = { any: false, writes: new Set<string>() };
    for (const [name, t] of S)
      if (taken.has(name)) {
        t.writes.forEach((g) => out.writes.add(g));
        out.any = out.any || t.any;
      }
    return out;
  };
  const dom = tk.std.dominators(graphOf(f));
  const order = dom.rpo;
  const into = edgesInto(f);
  const OUT = new Map<HBlock, StoreState>();
  const reaches = (v: HValue, b: HBlock) => {
    const h = v.block; // a function parameter has none: it reaches everywhere
    return !h || (h !== b && dom.dominates(h, b));
  };
  const transfer = (b: HBlock, state: StoreState, remove: Set<HValue> | null) => {
    for (const v of b.values()) {
      if (v.kind === 'load' && v.attrs.r !== 'io') {
        const k = keyOf(v);
        if (k) {
          if (!state.has(k)) state.set(k, new Set());
          state.get(k)!.add(v);
        }
        continue;
      }
      if (v.kind === 'store') {
        const k = keyOf(v);
        if (k && state.has(k) && state.get(k)!.has(v.args[1])) {
          if (remove) remove.add(v);
          continue;
        }
        if (k) {
          const [g, lo, hi] = span(k);
          for (const x of [...state.keys()]) {
            const [g2, lo2, hi2] = span(x);
            if (g2 === g && lo2 < hi && lo < hi2) state.delete(x);
          }
          state.set(k, new Set([v.args[1]]));
        } else {
          const base = baseOf(v.args[0]);
          for (const x of [...state.keys()])
            if (!base || x.startsWith(base.g + ':') || gl.get(x.split(':')[0])!.region === v.attrs.r) state.delete(x);
        }
        continue;
      }
      if (v.kind === 'call' || v.kind === 'calli') {
        const w = writesOf(v);
        for (const x of [...state.keys()]) if (w.any || w.writes.has(x.split(':')[0])) state.delete(x);
      }
    }
    return state;
  };
  const inOf = (b: HBlock): StoreState => {
    if (b === f.entry) return new Map();
    let acc: StoreState | null = null;
    for (const [t, e] of into.get(b)!) {
      const o = OUT.get(t.block!);
      if (!o) continue; // not reached yet: assume it agrees
      const args = t.edges[e].args;
      const mine: StoreState = new Map();
      for (const [k, vs] of o) {
        const set = new Set([...vs].filter((v) => reaches(v, b)));
        args.forEach((a: HValue, j: number) => {
          if (vs.has(a)) set.add(b.params[j]);
        });
        if (set.size) mine.set(k, set);
      }
      if (!acc) {
        acc = mine;
        continue;
      }
      for (const k of [...acc.keys()]) {
        if (!mine.has(k)) {
          acc.delete(k);
          continue;
        }
        const keep = new Set([...acc.get(k)!].filter((v) => mine.get(k)!.has(v)));
        if (keep.size) acc.set(k, keep);
        else acc.delete(k);
      }
    }
    return acc || new Map();
  };
  const same = (a: StoreState, b: StoreState | undefined) =>
    a && b && a.size === b.size && [...a].every(([k, vs]) => b.has(k) && b.get(k)!.size === vs.size && [...vs].every((v) => b.get(k)!.has(v)));
  for (let round = 0, changed = true; changed && round < 50; round++) {
    changed = false;
    for (const b of order) {
      const out = transfer(b, inOf(b), null);
      if (!same(out, OUT.get(b))) {
        OUT.set(b, out);
        changed = true;
      }
    }
  }
  const remove = new Set<HValue>();
  for (const b of order) transfer(b, inOf(b), remove);
  if (remove.size) f.eraseAll(remove);
}

const dse = tk
  .pass('dse')
  .doc({ summary: 'a store of the value memory already holds goes' })
  .module((m: HModule) => {
    const ctx: MemCtx = { S: modref(m), gl: globalMap(m), taken: takenOf(m) };
    for (const f of m.fns) dseFunction(f, ctx);
  });

// ------------------------------------------------------------------ splitbr
// A branch on an `or` of two values branches on each in turn: br (or p q) T E is br p T B; B: br q T E. A branch on an
// `and` of two values that are each 0 or 1 does the same the other way: br p B E; B: br q T E. Only the branch may use
// the `or` or `and`. A pure value whose only uses are in the new block moves into it. The use counts are the book's:
// counted once, then adjusted only as the book adjusts them (the edges' arguments count once more after a split).
const CMP = new Set(['eq', 'ne', 'ltu', 'lts', 'leu', 'les']);
const termUses = (t: HValue): HValue[] => [...t.own, ...t.edges.flatMap((e: Edge) => e.args)];
function splitbrFunction(f: HFn) {
  const uses = new Map<HValue, number>();
  const use = (v: HValue) => uses.set(v, (uses.get(v) || 0) + 1);
  for (const b of f.blocks) {
    for (const v of b.values()) if (isInst(v)) v.args.forEach(use);
    termUses(b.terminator!).forEach(use);
  }
  const boolean = (v: HValue): boolean =>
    CMP.has(v.kind) || (v.kind === 'const' && v.attrs.k <= 1) || ((v.kind === 'and' || v.kind === 'or') && v.args.every(boolean));
  const work = [...f.blocks];
  let k = 0;
  while (work.length) {
    const b = work.shift()!;
    const t = b.terminator!;
    if (t.kind !== 'br') continue;
    const d = t.own[0];
    if (uses.get(d) !== 1 || !(d.kind === 'or' || (d.kind === 'and' && boolean(d.args[0]) && boolean(d.args[1])))) continue;
    const [p, q] = d.args;
    const [T, E]: Edge[] = t.edges;
    const hint = t.attrs.hint;
    const where = whereOf(t);
    const nb = f.addBlock(`${b.name}.${d.kind}${k++}`, { after: b });
    // a hint stays with the branches whose then edge is the original's; the first test of an `and` goes on to nb, and
    // says nothing of how often
    t.erase();
    const bb = f.builder(b).loc(where);
    if (d.kind === 'or') bb.br(p, T.block.to(...T.args), nb.to(), hint);
    else bb.br(p, nb.to(), E.block.to(...E.args));
    d.erase();
    f.builder(nb).loc(where).br(q, T.block.to(...T.args), E.block.to(...E.args), hint ? hint : undefined);
    uses.set(d, 0);
    [...T.args, ...E.args].forEach(use);
    // sink into nb, latest first, each pure value of b whose every use is in nb; then move them, in their order
    const inNb = new Map<HValue, number>();
    const count = (v: HValue) => inNb.set(v, (inNb.get(v) || 0) + 1);
    termUses(nb.terminator!).forEach(count);
    const sink: HValue[] = [];
    for (const v of b.values().reverse()) {
      if (!isInst(v) || !v.hasResult || !v.pure) continue;
      const u = inNb.get(v) || 0;
      if (u > 0 && u === uses.get(v)) {
        sink.push(v);
        v.args.forEach(count);
      }
    }
    for (const v of sink.reverse()) v.moveTo(nb);
    work.unshift(b, nb);
  }
}

const splitbr = tk
  .pass('splitbr')
  .doc({ summary: 'a branch on an or (or an and of booleans) becomes two branches; what only the second needs moves to it' })
  .run((f: HFn) => splitbrFunction(f));

// ------------------------------------------------------------------ cases
// Work a switch's block does only for its cases goes down into the cases, and in a case that one key alone reaches, the
// switch's value is that key. A case is a successor whose only predecessor is the switch's block, reached with no
// arguments and not as the default. A pure value (or a load from rom) of that block moves into every case under which
// it is used, when it is used nowhere else: each such case gets a copy at its top, and the uses under the case read the
// copy. Under a case of one key the switch's value becomes a constant there. Then a branch on `eq x, K` whose other way
// goes straight to a switch on x, through a block with nothing else in it, becomes that switch with K as one more case.
const copyOf = (b: HBuilder, v: HValue, map: Map<HValue, HValue>): HValue =>
  b.loc(whereOf(v))[v.kind](...v.args.map((a) => map.get(a) ?? a), { ...v.attrs });
function sinkCases(f: HFn) {
  const preds = new Map<HBlock, HBlock[]>(f.blocks.map((b) => [b, []])); // one entry per edge
  for (const b of f.blocks) for (const e of b.terminator!.edges) preds.get(e.block)?.push(b);
  const { idom } = tk.std.dominators(graphOf(f));
  for (const B of f.blocks) {
    const t = B.terminator!;
    if (t.kind !== 'switch' || t.attrs.cases.length < 2) continue;
    const es: Edge[] = t.edges;
    const caseEdges: [number, Edge][] = t.attrs.cases.map((k: number, i: number) => [k, es[i]]);
    const dflt = es[es.length - 1];
    const keys = new Map<HBlock, number[]>();
    for (const [k, e] of caseEdges) {
      if (!keys.has(e.block)) keys.set(e.block, []);
      keys.get(e.block)!.push(k);
    }
    const isCase = new Set(
      [...keys]
        .filter(
          ([l, ks]) =>
            l !== dflt.block &&
            l !== B &&
            preds.get(l)!.length === ks.length &&
            preds.get(l)!.every((p) => p === B) &&
            caseEdges.every(([, e]) => e.block !== l || !e.args.length),
        )
        .map(([l]) => l),
    );
    if (!isCase.size) continue;
    // the case a block lies under: the child of B on its dominator chain, if that child is a case
    const under = new Map<HBlock, HBlock | null>();
    const caseOf = (l: HBlock): HBlock | null => {
      if (under.has(l)) return under.get(l)!;
      const seen: HBlock[] = [];
      let x: HBlock | null | undefined = l;
      let c: HBlock | null = null;
      while (x != null && x !== B) {
        seen.push(x);
        const p = idom.get(x);
        if (p === B) {
          if (isCase.has(x)) c = x;
          break;
        }
        if (p === x) break;
        x = p;
      }
      for (const y of seen) under.set(y, c);
      return c;
    };
    // B's values from the last: one moves if each of its uses is under a case, or in a value that moves; it goes to
    // the cases its uses are under
    const moved = new Map<HValue, Set<HBlock>>(); // value -> Set of cases
    const vs = B.values().filter(isInst);
    for (let k = vs.length - 1; k >= 0; k--) {
      const v = vs[k];
      const pure = v.hasResult && (v.pure || (v.kind === 'load' && v.attrs.r === 'rom'));
      let to: Set<HBlock> | null = pure ? new Set() : null;
      for (const u of (to && v.uses) || []) {
        const cs = u.block === B ? (!u.op.terminator && moved.has(u) ? [...moved.get(u)!] : null) : [caseOf(u.block!)];
        if (!cs || cs.some((c) => !c)) {
          to = null;
          break;
        }
        for (const c of cs) to!.add(c!); // (to is set: the loop runs only then; every c is a case)
      }
      if (to && to.size) moved.set(v, to);
    }
    // in a case of one key, the switch's value is that key
    const x = t.own[0];
    const one = [...isCase].filter((c) => keys.get(c)!.length === 1);
    if (!moved.size && !one.length) continue;
    const order = [...moved.keys()].reverse();
    const rename = new Map<HBlock, Map<HValue, HValue>>(); // case -> Map(old value -> new)
    for (const c of isCase) {
      const map = new Map<HValue, HValue>();
      const b = f.builder(c.values().find((v) => v.kind !== 'arg'));
      let made = 0;
      if (keys.get(c)!.length === 1) {
        map.set(x, b.loc(null).const(keys.get(c)![0] >>> 0));
        made++;
      }
      for (const v of order) {
        if (!moved.get(v)!.has(c)) continue;
        map.set(v, copyOf(b, v, map));
        made++;
      }
      if (made) rename.set(c, map);
    }
    for (const b of f.blocks) {
      const c = b === B ? null : caseOf(b);
      const map = c && rename.get(c);
      if (!map) continue;
      for (const v of b.values())
        v.args.forEach((a, j) => {
          if (map.has(a)) v.setArg(j, map.get(a)!);
        });
    }
    if (moved.size) f.eraseAll(moved.keys());
  }
}
function mergeCompare(f: HFn) {
  for (;;) {
    const preds = new Map(f.blocks.map((b) => [b, 0])); // edges into each block
    for (const b of f.blocks) for (const e of b.terminator!.edges) preds.set(e.block, preds.get(e.block)! + 1);
    let changed = false;
    for (const P of f.blocks) {
      const t = P.terminator!;
      if (t.kind !== 'br') continue;
      const c = t.own[0];
      if (c.kind !== 'eq' && c.kind !== 'ne') continue;
      let [x, y] = c.args;
      if (y.kind !== 'const') [x, y] = [y, x];
      if (y.kind !== 'const') continue;
      const [hit, miss]: Edge[] = c.kind === 'eq' ? t.edges : [...t.edges].reverse();
      const E = miss.block;
      const st = E.terminator!;
      if (E === P || E.values().length !== 1 || miss.args.length || st.kind !== 'switch' || st.own[0] !== x || preds.get(E) !== 1) continue;
      const k = y.attrs.k >>> 0;
      const se: Edge[] = st.edges;
      const cases: [number, Edge][] = st.attrs.cases
        .map((q: number, i: number): [number, Edge] => [q, se[i]])
        .filter(([q]: [number, Edge]) => q >>> 0 !== k)
        .map(([q, e]: [number, Edge]) => [q, e.block.to(...e.args)]);
      cases.push([k, hit.block.to(...hit.args)]);
      const dflt = se[se.length - 1];
      t.erase();
      f.builder(P).loc(null).switch(x, cases, dflt.block.to(...dflt.args));
      E.remove();
      changed = true;
      break;
    }
    if (!changed) break;
  }
}

const cases = tk
  .pass('cases')
  .doc({ summary: "a switch block's work for its cases moves into them; a compare before a switch on the same value joins it" })
  .run((f: HFn) => {
    if (!f.blocks.some((b) => b.terminator!.kind === 'switch')) return;
    sinkCases(f);
    mergeCompare(f);
  });

// ------------------------------------------------------------------ devirt
// A call through an address loaded from a handler table that nothing writes becomes direct: at a constant element, a
// jump to a block that calls that element's function; at an index (base + index << 2), a switch on the index over one
// block per function, and a trap for the rest. Each such block calls its function and jumps to the block that holds
// what followed the call, whose parameter is the call's value. `n` counts across the module, as in the book: once one
// call is devirtualized, every later function has its unreachable blocks removed.
/** a call's target from a table: the table, the index (null: a constant element), the element of index 0 */
interface Target { g: BIR.Global; index: HValue | null; k: number }
function devirtModule(m: HModule) {
  const gl = globalMap(m);
  const written = new Set<string>();
  for (const f of m.fns)
    for (const v of f.values('store')) {
      const base = baseOf(v.args[0]);
      if (base) written.add(base.g);
      else if (v.attrs.r === 'table') for (const g of m.meta.globals) written.add(g.name);
    }
  let n = 0;
  const table = (d: HValue) => {
    const g = d.kind === 'gaddr' && gl.get(d.attrs.g);
    return g && g.refs && g.refs.length && !written.has(g.name) && !g.keep ? g : null;
  };
  // the table and the index a call's target comes from, or null
  const target = (ld: HValue): Target | null => {
    if (ld.kind !== 'load' || ld.attrs.w !== 32 || ld.attrs.r !== 'table') return null;
    const a = ld.args[0];
    const off = ld.attrs.off || 0;
    if (off % 4) return null;
    if (table(a)) return { g: table(a)!, index: null, k: off / 4 };
    if (a.kind !== 'add') return null;
    for (const [x, sh] of [a.args, [a.args[1], a.args[0]]]) {
      const g = table(x);
      const four = sh.kind === 'shl' && sh.args[1];
      if (g && four && four.kind === 'const' && four.attrs.k === 2) return { g, index: sh.args[0], k: off / 4 };
    }
    return null;
  };
  for (const f of m.fns) {
    for (let bi = 0; bi < f.blocks.length; bi++) {
      const b = f.blocks[bi];
      const call = b.values().find((v) => v.kind === 'calli' && target(v.args[0]));
      if (!call) continue;
      const t = target(call.args[0])!;
      const args = call.args.slice(1);
      const tag = `${b.name}.dv${n}`;
      const where = whereOf(call);
      const fns = new Map(t.g.refs!.map(([k, fn]) => [k - t.k, fn]));
      // the new blocks, after b: one per function, the trap, then the rest of b
      let prev = b;
      const place = (name: string) => (prev = f.addBlock(name, { after: prev }));
      const cases: [number, HBlock][] = [];
      const made = new Map<string, HBlock>();
      for (const [k, fn] of [...fns].sort((x, y) => x[0] - y[0])) {
        if (k < 0) continue;
        if (!made.has(fn)) made.set(fn, place(`${tag}.${fn}`));
        cases.push([k >>> 0, made.get(fn)!]);
      }
      const trap = place(`${tag}.none`);
      const post = place(`${tag}.after`);
      const r = call.hasResult ? f.builder(post).params(post, 1, { ids: [call.id] })[0] : null;
      const vs = b.values();
      for (const v of vs.slice(vs.indexOf(call) + 1)) v.moveTo(post);
      if (r) call.replaceUses(r);
      for (const [fn, c] of made) {
        const cb = f.builder(c).loc(where);
        const ci = cb.call(...args, r ? { f: fn } : { f: fn, void: true });
        cb.jump(post.to(...(r ? [ci] : [])));
      }
      f.builder(trap).loc(where).trap();
      call.erase();
      const bb = f.builder(b).loc(where);
      if (t.index === null) {
        const c = cases.find(([k]) => k === 0);
        bb.jump(c ? c[1].to() : trap.to());
      } else
        bb.switch(
          t.index,
          cases.map(([k, c]) => [k, c.to()]),
          trap.to(),
        );
      n++;
      bi--; // the rest of the block, now `post`, may hold another such call
    }
    if (n) removeUnreachable(f);
  }
}

const devirt = tk
  .pass('devirt')
  .doc({ summary: 'a call through a handler table nothing writes becomes a switch over direct calls' })
  .module(devirtModule);

// ------------------------------------------------------------------ inline
// A call is inlined if its callee is not marked noinline, does not call itself, and is small (at most `limit`
// instructions) or called from one place. Leaves go first: a callee is copied only once its own calls are settled.
// The copy's values are numbered as the book numbers them: a value of the callee takes the caller's next number when
// first met, block by block (its parameters, each instruction's operands then its result, the terminator's operands and
// edge arguments). The numbers are reserved first, and the values made with them, in an order where operands exist.
let inlineN = 0; // the book's counter of inlined calls: process-wide, never reset, part of each copy's block names
// NOTE (GBRV-013, found by the types): this read `b.values('call')`, but a block's values() takes no kind (a function's
// does): it returns every value of the block. So callsIn lists the `f` attribute of every value: each call's callee,
// each faddr's function too (a taken address counts as a call site, and as a call for the recursion test), and
// undefined for every other value. The book's callsIn lists the calls only. Kept as it is: the golden tables were made
// with it, and the machine code may not change in this port. See diary Step 5.
const callsIn = (f: HFn): (string | undefined)[] => f.blocks.flatMap((b) => b.values().map((v) => v.attrs.f));
const sizeOf = (f: HFn) => f.blocks.reduce((a, b) => a + b.values().filter(isInst).length + 1, 0);
function inlineAt(f: HFn, b: HBlock, call: HValue, g: HFn) {
  const tag = `${g.name}.${inlineN++}`;
  const postName = `${b.name}.r${inlineN}`;
  const map = new Map<HValue, HValue>(g.params.map((p, i) => [p, call.args[i]])); // a value of g -> its value in f
  const num = new Map<HValue, number>();
  const v = (x: HValue) => {
    if (!map.has(x) && !num.has(x)) num.set(x, f.nextId++);
  };
  for (const gb of g.blocks)
    for (const x of gb.values()) {
      if (x.kind === 'arg') v(x);
      else if (x.op.terminator) termUses(x).forEach(v);
      else {
        x.args.forEach(v);
        if (x.hasResult) v(x);
      }
    }
  let prev = b;
  const copy = new Map(g.blocks.map((gb) => [gb, (prev = f.addBlock(`${tag}.${gb.name}`, { after: prev }))]));
  const post = f.addBlock(postName, { after: prev });
  for (const gb of g.blocks) {
    const ps = gb.params;
    f.builder(copy.get(gb))
      .params(copy.get(gb), ps.length, { ids: ps.map((p) => num.get(p)) })
      .forEach((p: HValue, j: number) => map.set(ps[j], p));
  }
  // the instructions, block by block, in an order where each operand already exists
  const pending = new Set(g.blocks);
  while (pending.size) {
    let progress = false;
    for (const gb of pending) {
      const xs = gb.values().filter(isInst);
      if (!xs.every((x, j) => x.args.every((a) => map.has(a) || xs.slice(0, j).includes(a)))) continue;
      const cb = f.builder(copy.get(gb));
      for (const x of xs) {
        cb.loc(whereOf(x));
        if (x.hasResult) cb.id(num.get(x)!);
        map.set(x, cb[x.kind](...x.args.map((a) => map.get(a)), { ...x.attrs }));
      }
      pending.delete(gb);
      progress = true;
    }
    if (!progress) throw new Error(`inline: ${g.name} into ${f.name}: blocks use values nothing defines`);
  }
  const edge = (e: Edge) => copy.get(e.block)!.to(...e.args.map((a) => map.get(a)!));
  for (const gb of g.blocks) {
    const t = gb.terminator!;
    const cb = f.builder(copy.get(gb)).loc(whereOf(t));
    const own = t.own.map((a: HValue) => map.get(a));
    const es: Edge[] = t.edges;
    if (t.kind === 'jump') cb.jump(edge(es[0]));
    else if (t.kind === 'br') cb.br(own[0], edge(es[0]), edge(es[1]), t.attrs.hint ? t.attrs.hint : undefined);
    else if (t.kind === 'switch')
      cb.switch(
        own[0],
        t.attrs.cases.map((k: number, i: number) => [k, edge(es[i])]),
        edge(es[es.length - 1]),
      );
    else if (t.kind === 'ret') cb.jump(post.to(...own));
    else cb.trap();
  }
  // the rest of b goes to post, whose parameter is the call's value
  const r = call.hasResult ? f.builder(post).params(post, 1, { ids: [call.id] })[0] : null;
  const vs = b.values();
  for (const x of vs.slice(vs.indexOf(call) + 1)) x.moveTo(post);
  if (r) call.replaceUses(r);
  call.erase();
  f.builder(b).loc(null).jump(copy.get(g.blocks[0])!.to());
}
function inlineModule(m: HModule, { limit = 80 } = {}) {
  let fn = new Map(m.fns.map((f) => [f.name, f]));
  const sites = new Map<string | undefined, number>();
  for (const f of m.fns) for (const c of callsIn(f)) sites.set(c, (sites.get(c) || 0) + 1);
  const ok = (c: string | undefined) => {
    const g = fn.get(c as string); // (undefined: no function)
    return (
      g &&
      !g.meta.noinline &&
      !g.meta.host &&
      !callsIn(g).includes(c) &&
      (sizeOf(g) <= limit || sites.get(c) === 1) &&
      !g.meta.locals.length
    );
  };
  for (let round = 0; round < 8; round++) {
    // the callees with no inlinable call left in them
    const ready = new Set(m.fns.filter((g) => ok(g.name) && !callsIn(g).some((c) => ok(c) && c !== g.name)).map((g) => g.name));
    let n = 0;
    for (const f of m.fns)
      for (let k = 0; k < f.blocks.length; k++) {
        const b = f.blocks[k];
        const call = b.values().find((x) => x.kind === 'call' && ready.has(x.attrs.f) && x.attrs.f !== f.name);
        if (!call) continue;
        inlineAt(f, b, call, fn.get(call.attrs.f)!);
        n++;
        k--; // the rest of the block is a new block after the copied body: look at this index again
      }
    if (!n) break;
    unusedModule(m);
    fn = new Map(m.fns.map((f) => [f.name, f]));
  }
}

const inline = tk
  .pass('inline')
  .doc({ summary: 'small or single-site callees are copied into their callers, leaves first' })
  .module((m: HModule) => inlineModule(m));

const PORTED = { dce, gvn, fold, cfg, ssa, promote, licm, dse, splitbr, cases, devirt, inline };

// the O2 pass list (the book's lib/hir/passes.js O2), by name of PORTED
const O2 = [
  'ssa', 'devirt', 'inline', 'fold', 'gvn', 'dce', 'cfg',
  'promote', 'ssa', 'fold', 'gvn', 'dce', 'cfg',
  'fold', 'gvn', 'dce', 'cfg',
  'cases', 'fold', 'gvn', 'dce', 'cfg',
  'dse', 'splitbr', 'licm', 'gvn', 'dce',
];

export { O2, PORTED, edgesInto, removable, graphOf, substitute, baseOf, takenOf, modref, bounds, returnBounds, removeUnreachable };
