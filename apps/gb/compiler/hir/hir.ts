// hir.ts — the book's Host IR (ir.js) as an IR of the toolkit (@go-go-golems/compiler-toolkit), and the two
// conversions between them.
// From: lab hir/tk/hir.js (GBRV-011).
//
//   HIR                  the toolkit IR: the book's ops (OPS: operand counts, which define no value, which are pure),
//                        their attributes, block parameters and the book's terminators (tk.frag.edges); pure ops
//                        evaluate with the book's own fold()
//   fromBook(m) -> tm    a toolkit module holding exactly what m holds: value numbers, block labels and order,
//                        attributes, origins (o), function flags, `next`, globals. The frontend writes regions in the
//                        book's text form (text.js) and builds through this.
//   toBook(tm) -> m      the book's plain objects again, up to the order of object keys; with text.js print, the way
//                        to see a region's HIR at any point of the pipeline
//
// The import refuses what it does not know (an op, an attribute, a field), so nothing can be dropped silently.
import { tk } from '@go-go-golems/compiler-toolkit';
import type { ValueOf, ValueOfOp, FnOf, BlockOf, ModuleOf, BuilderOfIR, OpSpec } from '@go-go-golems/compiler-toolkit';
import * as BIR from './ir.ts';

// the attributes of the ops that have any (text.js prints exactly these)
const ATTRS: Readonly<Partial<Record<BIR.Op, Readonly<Record<string, 'int' | 'int?' | 'str' | 'bool?'>>>>> = {
  const: { k: 'int' },
  gaddr: { g: 'str' },
  faddr: { f: 'str' },
  load: { w: 'int', r: 'str', off: 'int?', s: 'bool?' },
  store: { w: 'int', r: 'str', off: 'int?' },
  call: { f: 'str', void: 'bool?' },
  calli: { void: 'bool?' },
  lget: { l: 'str' },
  lset: { l: 'str' },
};
const EFFECT: Readonly<Partial<Record<BIR.Op, string>>> = { load: 'read', store: 'write', call: 'call', calli: 'call', lget: 'read', lset: 'write' };
const INST_KEYS = new Set(['v', 'op', 'a', 'o']);

// the ops for the types (the loop below defines them from BIR.OPS and ATTRS, which these repeat)
type Ops<N extends string, C extends number | '*', A extends Record<string, string> = {}> = { [K in N]: { args: C; attrs: A } };
export type HirOps = Ops<BIR.BinaryOp, 2> &
  Ops<'sext8' | 'sext16', 1> &
  Ops<'select', 3> & {
    const: { args: 0; attrs: { k: 'int' } };
    gaddr: { args: 0; attrs: { g: 'str' } };
    faddr: { args: 0; attrs: { f: 'str' } };
    load: { args: 1; attrs: { w: 'int'; r: 'str'; off: 'int?'; s: 'bool?' } };
    store: { args: 2; attrs: { w: 'int'; r: 'str'; off: 'int?' } };
    call: { args: '*'; attrs: { f: 'str'; void: 'bool?' } };
    calli: { args: '*'; attrs: { void: 'bool?' } };
    lget: { args: 0; attrs: { l: 'str' } };
    lset: { args: 1; attrs: { l: 'str' } };
  };

const hirOps = tk.fragment('hir-ops').define<HirOps>((ir) => {
  for (const [name, d] of Object.entries(BIR.OPS) as [BIR.Op, BIR.OpInfo][]) {
    const spec: OpSpec = { args: d.n < 0 ? '*' : d.n, attrs: ATTRS[name] ?? {} };
    if (d.novalue) spec.result = false;
    else if (name === 'call' || name === 'calli') spec.result = (a) => !a.void;
    if (!d.pure) spec.effect = EFFECT[name] ?? 'other';
    if (name === 'const') spec.eval = (_, { k }) => (k as number) >>> 0;
    else if (d.pure && !ATTRS[name]) spec.eval = (a) => BIR.fold(name, a[0], a[1], a[2]);
    ir.op(name, spec as OpSpec<{}>);
  }
});
// the book's terminators and block parameters (tk.frag.edges), then the book's ops, in BIR.OPS order
const HIR = tk.ir('hir').use(tk.frag.edges, hirOps);

/** the HIR's types: a value, a value of one op, a function, a block, a module, a builder */
export type HValue = ValueOf<typeof HIR>;
export type HValueOf<K extends keyof HirOps | 'arg' | 'jump' | 'br' | 'switch' | 'ret' | 'trap'> = ValueOfOp<typeof HIR, K>;
export type HFn = FnOf<typeof HIR>;
export type HBlock = BlockOf<typeof HIR>;
export type HModule = ModuleOf<typeof HIR>;
export type HBuilder = BuilderOfIR<typeof HIR>;

const locOf = (o: string | undefined) => (o === undefined ? null : o);

/** a book module as a toolkit module (see the header) */
function fromBook(m: BIR.Module): HModule {
  const tm = HIR.module();
  tm.meta.globals = structuredClone(m.globals);
  for (const k of Object.keys(m)) if (k !== 'globals' && k !== 'funcs') throw new Error(`fromBook: module field '${k}'`);
  for (const f of m.funcs) importFunc(tm, f);
  return tm;
}

function importFunc(tm: HModule, f: BIR.Func): HFn {
  for (const k of Object.keys(f))
    if (!['name', 'params', 'ret', 'locals', 'blocks', 'next', 'noinline', 'host'].includes(k))
      throw new Error(`fromBook: ${f.name}: function field '${k}'`);
  const val = new Map<BIR.ValueId, HValue>(); // value number -> toolkit value
  const fn = tm.fn(
    f.name,
    f.params.map(() => null),
    (b, ...ps) => {
      ps.forEach((p, i) => val.set(f.params[i], p));
      const blocks = f.blocks.map((bb, i) => (i === 0 ? b.current : b.block(bb.label)));
      const byLabel = new Map(f.blocks.map((bb, i) => [bb.label, blocks[i]]));
      // block parameters first: they are the only values a block may use before (in list order) they are defined
      f.blocks.forEach((bb, i) => b.params(blocks[i], bb.params.length, { ids: bb.params }).forEach((p, j) => val.set(bb.params[j], p)));
      // instructions, block by block, in an order where each argument already exists (a block waits for its
      // arguments' blocks: dominance guarantees an order for reachable code)
      const pending = new Set(f.blocks.keys());
      while (pending.size) {
        let progress = false;
        for (const i of pending) {
          const bb = f.blocks[i];
          if (!bb.insts.every((x, j) => x.a.every((a) => val.has(a) || bb.insts.slice(0, j).some((y) => y.v === a)))) continue;
          b.at(blocks[i]);
          for (const x of bb.insts) val.set(x.v!, importInst(b, x, val, f.name)); // (a value without a number is set under undefined, never read)
          pending.delete(i);
          progress = true;
        }
        if (!progress) throw new Error(`fromBook: ${f.name}: blocks ${[...pending].map((i) => f.blocks[i].label)} use values nothing defines`);
      }
      f.blocks.forEach((bb, i) => importTerm(b.at(blocks[i]), bb.term!, val, byLabel, f.name));
    },
    { entry: f.blocks[0].label, ids: f.params },
  );
  fn.nextId = f.next;
  fn.meta.ret = f.ret;
  fn.meta.locals = [...f.locals];
  if ('noinline' in f) fn.meta.noinline = f.noinline;
  if ('host' in f) fn.meta.host = f.host;
  return fn;
}

function importInst(b: HBuilder, x: BIR.Inst, val: Map<BIR.ValueId, HValue>, fname: string): HValue {
  const attrs: Record<string, unknown> = {};
  for (const k of Object.keys(x)) {
    if (INST_KEYS.has(k)) continue;
    const decl = ATTRS[x.op];
    if (!(decl && k in decl)) throw new Error(`fromBook: ${fname}: ${x.op} has a field '${k}'`);
    attrs[k] = x[k as keyof BIR.Inst];
  }
  // x.v is undefined for an op that defines no value (the builder then gives it no id). The op by name: the builder's
  // methods differ in their parameters, so the call is untyped.
  const at = b.loc(locOf(x.o)).id(x.v as number) as unknown as Record<string, (...a: unknown[]) => HValue>;
  const v = at[x.op](...x.a.map((a) => val.get(a)), attrs);
  if (v.hasResult !== ('v' in x)) throw new Error(`fromBook: ${fname}: ${x.op} ${'v' in x ? 'has' : 'lacks'} a value number`);
  return v;
}

function importTerm(b: HBuilder, t: BIR.Term, val: Map<BIR.ValueId, HValue>, byLabel: Map<string, HBlock>, fname: string) {
  const edge = (e: BIR.Edge) => byLabel.get(e.label)!.to(...e.args.map((a) => val.get(a)!));
  const known: Record<string, string[] | undefined> = { jump: ['to'], br: ['a', 'then', 'else', 'hint'], switch: ['a', 'cases', 'dflt'], ret: ['a'], trap: [] };
  // known[t.op] is undefined for an unknown terminator; the original threw a TypeError there, as this does
  for (const k of Object.keys(t))
    if (k !== 'op' && k !== 'o' && !known[t.op]!.includes(k)) throw new Error(`fromBook: ${fname}: ${t.op} has a field '${k}'`);
  b.loc(locOf(t.o));
  if (t.op === 'jump') b.jump(edge(t.to));
  else if (t.op === 'br') b.br(val.get(t.a[0])!, edge(t.then), edge(t.else), t.hint);
  else if (t.op === 'switch') b.switch(val.get(t.a[0])!, t.cases.map(([k, e]) => [k, edge(e)]), edge(t.dflt));
  else if (t.op === 'ret') b.ret(...t.a.map((a) => val.get(a)!));
  else if (t.op === 'trap') b.trap();
  else throw new Error(`fromBook: ${fname}: terminator ${(t as { op: string }).op}`);
}

/** a toolkit module as the book's plain objects */
function toBook(tm: HModule): BIR.Module {
  return { globals: structuredClone(tm.meta.globals ?? []), funcs: tm.fns.map(exportFunc) };
}

function exportFunc(fn: HFn): BIR.Func {
  const f: BIR.Func = {
    name: fn.name,
    params: fn.params.map((p) => p.id!),
    ret: fn.meta.ret,
    locals: [...fn.meta.locals],
    blocks: fn.blocks.map(exportBlock),
    next: fn.nextId,
  };
  if ('noinline' in fn.meta) f.noinline = fn.meta.noinline;
  if ('host' in fn.meta) f.host = fn.meta.host;
  return f;
}

function exportBlock(blk: HBlock): BIR.Block {
  const insts: BIR.Inst[] = [];
  let term: BIR.Term | null = null;
  for (const v of blk.values()) {
    if (v.kind === 'arg') continue;
    if (v.op.terminator) term = exportTerm(v);
    else insts.push(exportInst(v));
  }
  return { label: blk.name, params: blk.params.map((p) => p.id!), insts, term };
}

function exportInst(v: HValue): BIR.Inst {
  const x: Record<string, unknown> = { op: v.kind, a: v.args.map((a) => a.id) };
  for (const k of v.op.attrNames) if (v.attrs[k] !== undefined) x[k] = v.attrs[k];
  if (v.hasResult) x.v = v.id;
  if (v.loc) x.o = v.loc.where;
  return x as BIR.Inst;
}

function exportTerm(v: HValue): BIR.Term {
  const e = v.edges.map(({ block, args }) => ({ label: block.name, args: args.map((a) => a.id!) }));
  const own = v.own.map((a) => a.id!);
  let t: BIR.Term;
  if (v.kind === 'jump') t = { op: 'jump', to: e[0] };
  else if (v.kind === 'br') {
    t = { op: 'br', a: own, then: e[0], else: e[1] };
    if (v.attrs.hint !== undefined) t.hint = v.attrs.hint;
  } else if (v.kind === 'switch') t = { op: 'switch', a: own, cases: (v.attrs.cases as number[]).map((k, i) => [k, e[i]]), dflt: e[e.length - 1] };
  else if (v.kind === 'ret') t = { op: 'ret', a: own };
  else t = { op: 'trap' };
  if (v.loc) t.o = v.loc.where;
  return t;
}

export { HIR, fromBook, toBook, importFunc };
