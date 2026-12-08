// Host IR, Chapter 9: the book's whole-program IR, below Chapter 4's block IR.
// From: the book's lib/hir/ir.js; see NOTICE.
// A module is a list of globals and a list of functions. A function is a graph
// of blocks in SSA form; a block takes parameters where SSA would put phi
// nodes, and its terminator passes them arguments. Every value is 32 bits,
// unsigned unless an operation says otherwise. Memory is bytes at 32-bit
// addresses; a load or store says its width and the region it touches.
//
//   module
//       { globals: [Global], funcs: [Func] }
//   Global
//       { name, region, type: 'u8' | 'u16' | 'u32', n, data?, refs? } data: the
//       initial elements (an array, or base64 for u8); refs: [[index, function
//       name]], elements that hold a function's address (a table of handlers)
//   Func
//       { name, params: [value], ret: 0 | 1, locals: [name],
//         blocks: [Block], next: value, noinline?, host? }
//       host: the host provides the function; its body is a stand-in that shows
//       the passes what it may read and write the first block is the entry;
//       `next` is the next unused value number
//   Block
//       { label, params: [value], insts: [Inst], term: Term }
//   Inst
//       { v?: value, op, a: [value], ...attributes, o?: origin }
//   Term
//       { op: 'jump', to: Edge } | { op: 'br', a: [c], then: Edge, else: Edge,
//       hint? } | { op: 'switch', a: [x], cases: [[k, Edge]], dflt: Edge } | {
//       op: 'ret', a: [] | [x] } | { op: 'trap' }
//   Edge
//       { label, args: [value] }
//
// Values are numbers, unique in their function. `locals` are variables a front
// end may assign more than once (`lget`, `lset`); the SSA pass (passes.js ssa)
// turns them into values and block parameters, as LLVM's mem2reg does for
// allocas. An instruction's origin `o` names what it was made from: a guest
// statement ('0150:body/2'), or a line of the runtime's text.
//
// The regions: rom (never written), ram (the guest's RAM), state (the guest's
// registers and the engine's variables), table (handler tables, read only), io
// (seen by something outside the program: never removed, never moved past
// another io access or a call). Two accesses to different regions never touch
// the same byte.

import { tk } from '@go-go-golems/compiler-toolkit';

// ------------------------------------------------------------------ the types of the shapes above
/** a value: its number, unique in its function */
export type ValueId = number;
export type Region = 'rom' | 'ram' | 'state' | 'table' | 'io';
export type ElemType = 'u8' | 'u16' | 'u32';
/** the width of a load or store, in bits */
export type Width = 8 | 16 | 32;
export type Hint = 'likely' | 'unlikely';
export type BinaryOp =
  | 'add' | 'sub' | 'mul' | 'divu' | 'remu' | 'and' | 'or' | 'xor' | 'shl' | 'shru' | 'shrs'
  | 'eq' | 'ne' | 'ltu' | 'lts' | 'leu' | 'les';
/** the pure operations: fold() computes them */
export type PureOp = BinaryOp | 'sext8' | 'sext16' | 'select';
export type Op = PureOp | 'const' | 'gaddr' | 'faddr' | 'load' | 'store' | 'call' | 'calli' | 'lget' | 'lset';

export interface Global {
  name: string;
  region: Region;
  type: ElemType;
  n: number;
  /** the initial elements: an array, or base64 for u8 */
  data?: number[] | string;
  /** [index, function name]: elements that hold a function's address */
  refs?: [number, string][];
  /** devirt leaves a table with keep alone; nothing in this compiler sets it (nor does the text form carry it) */
  keep?: boolean;
}
/** an instruction: its value (absent for one that defines none), its op, its operands, its op's attributes, its origin */
export type Inst = { v?: ValueId; a: ValueId[]; o?: string } & (
  | { op: 'const'; k: number }
  | { op: 'gaddr'; g: string }
  | { op: 'faddr'; f: string }
  | { op: 'load'; w: Width; r: Region; s?: boolean; off?: number }
  | { op: 'store'; w: Width; r: Region; off?: number }
  | { op: 'call'; f: string; void?: boolean }
  | { op: 'calli'; void?: boolean }
  | { op: 'lget' | 'lset'; l: string }
  | { op: PureOp }
);
export interface Edge { label: string; args: ValueId[] }
/** a terminator; `a` holds its own operands (none for jump and trap) */
export type Term = { o?: string } & (
  | { op: 'jump'; to: Edge; a?: undefined }
  | { op: 'br'; a: ValueId[]; then: Edge; else: Edge; hint?: Hint }
  | { op: 'switch'; a: ValueId[]; cases: [number, Edge][]; dflt: Edge }
  | { op: 'ret'; a: ValueId[] }
  | { op: 'trap'; a?: undefined }
);
export interface Block {
  label: string;
  params: ValueId[];
  insts: Inst[];
  /** null until the block is finished */
  term: Term | null;
}
export interface Func {
  name: string;
  params: ValueId[];
  /** how many values it returns */
  ret: 0 | 1;
  locals: string[];
  blocks: Block[];
  /** the next unused value number */
  next: number;
  noinline?: boolean;
  host?: boolean;
}
export interface Module { globals: Global[]; funcs: Func[] }

/** an operation: its operand count (-1: any), and whether it is pure, commutative, or defines no value */
export interface OpInfo { n: number; pure?: boolean; comm?: boolean; novalue?: boolean }

const REGIONS: readonly Region[] = ['rom', 'ram', 'state', 'table', 'io'];
/** element type -> bytes */
const TYPES: Readonly<Record<ElemType, number>> = { u8: 1, u16: 2, u32: 4 };

// ------------------------------------------------------------------ operations
// pure: a function of its operands, removable when unused. n: operand count
// (-1: any)
const OPS: Readonly<Record<Op, OpInfo>> = {
  const: { n: 0, pure: true },
  gaddr: { n: 0, pure: true },
  faddr: { n: 0, pure: true },
  add: { n: 2, pure: true, comm: true },
  sub: { n: 2, pure: true },
  mul: { n: 2, pure: true, comm: true },
  divu: { n: 2, pure: true },
  remu: { n: 2, pure: true },
  and: { n: 2, pure: true, comm: true },
  or: { n: 2, pure: true, comm: true },
  xor: { n: 2, pure: true, comm: true },
  shl: { n: 2, pure: true },
  shru: { n: 2, pure: true },
  shrs: { n: 2, pure: true },
  eq: { n: 2, pure: true, comm: true },
  ne: { n: 2, pure: true, comm: true },
  ltu: { n: 2, pure: true },
  lts: { n: 2, pure: true },
  leu: { n: 2, pure: true },
  les: { n: 2, pure: true },
  sext8: { n: 1, pure: true },
  sext16: { n: 1, pure: true },
  select: { n: 3, pure: true },
  load: { n: 1 },
  store: { n: 2, novalue: true },
  call: { n: -1 },
  calli: { n: -1 },
  lget: { n: 0 },
  lset: { n: 1, novalue: true },
};
const BINARY: readonly BinaryOp[] = [
  'add',
  'sub',
  'mul',
  'divu',
  'remu',
  'and',
  'or',
  'xor',
  'shl',
  'shru',
  'shrs',
  'eq',
  'ne',
  'ltu',
  'lts',
  'leu',
  'les',
];

// the value of a pure operation on 32-bit operands, as the evaluator, the
// folding pass and the checks compute it
const u = (x: number) => x >>> 0;
function fold(op: string, a: number, b: number, c?: number): number { // (c: select's third operand only)
  switch (op) {
    case 'add':
      return u(a + b);
    case 'sub':
      return u(a - b);
    case 'mul':
      return u(Math.imul(a, b));
    case 'divu':
      // RISC-V's results for a zero divisor
      return b === 0 ? 0xffffffff : u(Math.floor(a / b));
    case 'remu':
      return b === 0 ? a : u(a % b);
    case 'and':
      return u(a & b);
    case 'or':
      return u(a | b);
    case 'xor':
      return u(a ^ b);
    case 'shl':
      return u(a << (b & 31));
    case 'shru':
      return a >>> (b & 31);
    case 'shrs':
      return u((a | 0) >> (b & 31));
    case 'eq':
      return a === b ? 1 : 0;
    case 'ne':
      return a !== b ? 1 : 0;
    case 'ltu':
      return a < b ? 1 : 0;
    case 'lts':
      return (a | 0) < (b | 0) ? 1 : 0;
    case 'leu':
      return a <= b ? 1 : 0;
    case 'les':
      return (a | 0) <= (b | 0) ? 1 : 0;
    case 'sext8':
      return u((a << 24) >> 24);
    case 'sext16':
      return u((a << 16) >> 16);
    case 'select':
      return a ? b : c!;
  }
  throw new Error(`fold: ${op}`);
}

// ------------------------------------------------------------------ building A
// builder appends to the block it is at. Every operation returns its value; `o`
// is the origin given to the instructions that follow.

/** the builder methods of the pure operations, which FuncBuilder (here and in frontend/build.ts) adds to its prototype */
export type PureMethods<V> = { [K in BinaryOp]: (a: V, b: V) => V } & {
  sext8(a: V): V;
  sext16(a: V): V;
  select(c: V, a: V, b: V): V;
};
interface FuncBuilder extends PureMethods<ValueId> {}
class FuncBuilder {
  declare f: Func;
  declare cur: Block | null;
  declare o: string | undefined;
  declare n: number;
  constructor(mod: Module, name: string, nparams: number, ret: boolean) {
    this.f = {
      name,
      params: [],
      ret: ret ? 1 : 0,
      locals: [],
      blocks: [],
      next: 0,
    };
    for (let i = 0; i < nparams; i++) this.f.params.push(this.f.next++);
    this.cur = null;
    this.o = undefined;
    this.n = 0;
    mod.funcs.push(this.f);
  }
  param(i: number) {
    return this.f.params[i];
  }
  local(name: string) {
    if (!this.f.locals.includes(name)) this.f.locals.push(name);
    return name;
  }
  block(nparams = 0, hint = 'b') {
    const b: Block = {
      label: `${hint}${this.n++}`,
      params: [],
      insts: [],
      term: null,
    };
    for (let i = 0; i < nparams; i++) b.params.push(this.f.next++);
    this.f.blocks.push(b);
    return b;
  }
  at(b: Block) {
    this.cur = b;
    return b;
  }
  get open() {
    return this.cur && !this.cur.term;
  }
  // the value's number; for an op that defines none (store, lset, a void call) undefined, which callers do not use
  emit(op: Op, a: ValueId[], attrs: Record<string, unknown> = {}): ValueId {
    if (!this.open) throw new Error(`${this.f.name}: no open block for ${op}`);
    const i = { op, a, ...attrs } as Inst;
    if (
      !OPS[op].novalue &&
      !(op === 'call' && attrs.void) &&
      !(op === 'calli' && attrs.void)
    )
      i.v = this.f.next++;
    if (this.o !== undefined) i.o = this.o;
    this.cur!.insts.push(i); // open: cur is a block
    return i.v!;
  }
  const(k: number) {
    return this.emit('const', [], { k: k >>> 0 });
  }
  gaddr(g: string) {
    return this.emit('gaddr', [], { g });
  }
  faddr(fn: string) {
    return this.emit('faddr', [], { f: fn });
  }
  op(op: Op, ...a: ValueId[]) {
    return this.emit(op, a);
  }
  load(w: Width, r: Region, addr: ValueId, { s = false, off = 0 } = {}) {
    return this.emit('load', [addr], {
      w,
      r,
      ...(s && w < 32 ? { s: true } : {}),
      off,
    });
  }
  store(w: Width, r: Region, addr: ValueId, v: ValueId, { off = 0 } = {}) {
    this.emit('store', [addr, v], { w, r, off });
  }
  call(fn: string, args: ValueId[], { void: isVoid = false } = {}) {
    return this.emit('call', args, {
      f: fn,
      ...(isVoid ? { void: true } : {}),
    });
  }
  calli(ptr: ValueId, args: ValueId[], { void: isVoid = false } = {}) {
    return this.emit('calli', [ptr, ...args], isVoid ? { void: true } : {});
  }
  lget(l: string) {
    this.local(l);
    return this.emit('lget', [], { l });
  }
  lset(l: string, v: ValueId) {
    this.local(l);
    this.emit('lset', [v], { l });
  }
  term(t: Term) {
    if (!this.open)
      throw new Error(`${this.f.name}: no open block for ${t.op}`);
    if (this.o !== undefined) t.o = this.o;
    this.cur!.term = t;
  }
  jump(b: Block, args: ValueId[] = []) {
    this.term({ op: 'jump', to: { label: b.label, args } });
  }
  // hint: 'likely' or 'unlikely', said of the then edge: what the program's
  // author knows about how often it is taken
  br(c: ValueId, t: Block, e: Block, targs: ValueId[] = [], eargs: ValueId[] = [], hint?: Hint) {
    this.term({
      op: 'br',
      a: [c],
      then: { label: t.label, args: targs },
      else: { label: e.label, args: eargs },
      ...(hint ? { hint } : {}),
    });
  }
  switch(x: ValueId, cases: [number, Block, ValueId[]?][], dflt: Block) {
    this.term({
      op: 'switch',
      a: [x],
      cases: cases.map(([k, b, args = []]) => [
        k >>> 0,
        { label: b.label, args },
      ]),
      dflt: { label: dflt.label, args: [] },
    });
  }
  ret(x?: ValueId) {
    this.term({ op: 'ret', a: x === undefined ? [] : [x] });
  }
  trap() {
    this.term({ op: 'trap' });
  }
}
for (const op of BINARY)
  FuncBuilder.prototype[op] = function (this: FuncBuilder, a: ValueId, b: ValueId) {
    return this.emit(op, [a, b]);
  };
FuncBuilder.prototype.sext8 = function (this: FuncBuilder, a: ValueId) {
  return this.emit('sext8', [a]);
};
FuncBuilder.prototype.sext16 = function (this: FuncBuilder, a: ValueId) {
  return this.emit('sext16', [a]);
};
FuncBuilder.prototype.select = function (this: FuncBuilder, c: ValueId, a: ValueId, b: ValueId) {
  return this.emit('select', [c, a, b]);
};

// a builder over a module, new or (as parsed from text) existing
function createModule(m: Module = { globals: [], funcs: [] }) {
  return {
    m,
    global(name: string, region: Region, type: ElemType, n: number, init: Partial<Global> = {}) {
      if (!REGIONS.includes(region)) throw new Error(`region ${region}`);
      const g = { name, region, type, n, ...init };
      m.globals.push(g);
      return g;
    },
    func(name: string, nparams: number, { ret = true } = {}) {
      return new FuncBuilder(m, name, nparams, ret);
    },
  };
}

// ------------------------------------------------------------------ reading
const funcOf = (m: Module, name: string) => m.funcs.find((f) => f.name === name);
const blockMap = (f: Func) => new Map(f.blocks.map((b) => [b.label, b]));
// the edges a terminator leaves by, in order
function edges(t: Term): Edge[] {
  switch (t.op) {
    case 'jump':
      return [t.to];
    case 'br':
      return [t.then, t.else];
    case 'switch':
      return [...t.cases.map((c) => c[1]), t.dflt];
    default:
      return [];
  }
}
const succs = (b: Block) => [...new Set(edges(b.term!).map((e) => e.label))]; // a finished block's
// the operands a terminator reads, beside its edges' arguments
const termUses = (t: Term) => [...(t.a || []), ...edges(t).flatMap((e) => e.args)];
const isPure = (i: Inst) => OPS[i.op].pure === true;
const elementOf = (g: Global, i: number) =>
  g.data === undefined
    ? 0
    : typeof g.data === 'string'
      ? Buffer.from(g.data, 'base64')[i] || 0
      : g.data[i] || 0;
const sizeOf = (g: Global) => g.n * TYPES[g.type];

// the flow graph of a function, as r5's stdlib takes it: nodes, an entry,
// successors
const digraph = (f: Func) => {
  const bm = blockMap(f);
  return {
    nodes: f.blocks.map((b) => b.label),
    entry: f.blocks[0].label,
    succ: (l: string) => succs(bm.get(l)!),
  };
};

// ------------------------------------------------------------------ checking
// Every value is defined once, before its uses on every path (by dominance),
// and is used only in its function; every edge passes as many arguments as its
// target has parameters; every operation has its operand count.
function verify(m: Module, { ssa = false } = {}) {
  const errs: string[] = [],
    fnames = new Set(m.funcs.map((f) => f.name)),
    gnames = new Set(m.globals.map((g) => g.name));
  for (const g of m.globals) {
    if (!REGIONS.includes(g.region) || !TYPES[g.type] || !(g.n > 0))
      errs.push(`global ${g.name}: region, type or size`);
    for (const [, fn] of g.refs || [])
      if (!fnames.has(fn)) errs.push(`global ${g.name}: no function ${fn}`);
  }
  for (const f of m.funcs) {
    const where = (b: Block, msg: string) => errs.push(`${f.name}/${b.label}: ${msg}`);
    const bm = blockMap(f),
      def = new Map<ValueId, string | null>(); // value -> the label of its block (null: a function parameter)
    if (bm.size !== f.blocks.length)
      errs.push(`${f.name}: two blocks with one label`);
    f.params.forEach((v) => def.set(v, null));
    for (const b of f.blocks) {
      for (const v of b.params) {
        if (def.has(v)) where(b, `%${v} defined twice`);
        def.set(v, b.label);
      }
      for (const i of b.insts)
        if (i.v !== undefined) {
          if (def.has(i.v)) where(b, `%${i.v} defined twice`);
          def.set(i.v, b.label);
        }
    }
    const { dominates } = tk.std.dominators(digraph(f));
    for (const b of f.blocks) {
      if (!b.term) {
        where(b, 'no terminator');
        continue;
      }
      const seen = new Set([...f.params, ...b.params]);
      const use = (v: ValueId, what: string) => {
        if (!def.has(v)) return where(b, `${what} uses undefined %${v}`);
        const d = def.get(v)!;
        if (d === null || seen.has(v)) return;
        if (d === b.label || !dominates(d, b.label))
          where(b, `${what} uses %${v} before its definition`);
      };
      for (const i of b.insts) {
        const spec = OPS[i.op];
        if (!spec) {
          where(b, `unknown operation ${i.op}`);
          continue;
        }
        if (spec.n >= 0 && i.a.length !== spec.n)
          where(b, `${i.op} takes ${spec.n} operands`);
        if (
          (i.op === 'load' || i.op === 'store') &&
          (![8, 16, 32].includes(i.w) || !REGIONS.includes(i.r))
        )
          where(b, `${i.op}: width or region`);
        if (i.op === 'call' && !fnames.has(i.f))
          where(b, `call of unknown ${i.f}`);
        if (i.op === 'faddr' && !fnames.has(i.f))
          where(b, `faddr of unknown ${i.f}`);
        if (i.op === 'gaddr' && !gnames.has(i.g))
          where(b, `gaddr of unknown ${i.g}`);
        if (
          (i.op === 'lget' || i.op === 'lset') &&
          (ssa || !f.locals.includes(i.l))
        )
          where(b, `${i.op} of ${i.l}`);
        i.a.forEach((v) => use(v, i.op));
        if (i.v !== undefined) seen.add(i.v);
      }
      for (const v of termUses(b.term)) use(v, b.term.op);
      for (const e of edges(b.term)) {
        const t = bm.get(e.label);
        if (!t) where(b, `edge to unknown ${e.label}`);
        else if (t.params.length !== e.args.length)
          where(
            b,
            `edge to ${e.label} passes ${e.args.length} of ${t.params.length}`,
          );
      }
      if (b.term.op === 'ret' && b.term.a.length !== f.ret)
        where(
          b,
          `return of ${b.term.a.length} values from a function of ${f.ret}`,
        );
    }
    if (f.blocks.length && f.blocks[0].params.length)
      errs.push(`${f.name}: the entry block takes parameters`);
  }
  if (errs.length)
    throw new Error(
      `Host IR: ${errs.length} error(s)\n  ${errs.slice(0, 12).join('\n  ')}`,
    );
  return true;
}

// ------------------------------------------------------------------ layout
// Where the globals are: from DATA up, each aligned to its element size, in
// order. The evaluator and the RV32 backend use the same layout; the C printer
// leaves placement to the C compiler, so no program may depend on it but
// through gaddr.
const DATA = 0x100000;
function layout(m: Module, base = DATA): { at: Map<string, number>; end: number } {
  const at = new Map<string, number>();
  let p = base;
  for (const g of m.globals) {
    const al = Math.max(TYPES[g.type], 4);
    p = (p + al - 1) & ~(al - 1);
    at.set(g.name, p);
    p += sizeOf(g);
  }
  return { at, end: (p + 15) & ~15 };
}

export {
  REGIONS,
  TYPES,
  OPS,
  BINARY,
  fold,
  createModule,
  FuncBuilder,
  funcOf,
  blockMap,
  edges,
  succs,
  termUses,
  isPure,
  elementOf,
  sizeOf,
  digraph,
  verify,
  layout,
  DATA,
};
