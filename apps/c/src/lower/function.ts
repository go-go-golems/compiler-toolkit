// function.ts — FuncLower, the lowering of one C function to one mid function. This file holds the class itself: its
// state (the builder, mid's SsaBuilder, the frame, the targets of break, continue and goto, the setjmp state), the
// helpers every part of the lowering uses (ops at a source position, ptr and integer conversions, constants,
// globals), variables (SSA values, through the SsaBuilder) and the frame (stack slots, made in the entry block), blocks
// and edges, and the function itself (`run`, `body`) with its last steps: straight-line blocks merged (`straighten`)
// and the blocks put in reverse postorder (`orderBlocks`).
//
// Its other methods are in the modules beside it, each an object of methods attached to the class at the end of this
// file (they import the class only as a type: there is no import cycle at run time):
//
//   memory.ts    lvalues, loads and stores, bit-fields, copies
//   expr.ts      conversions and expressions
//   builtins.ts  the builtins sema leaves to the lowering
//   stmt.ts      statements and local initializers
//   sjlj.ts      setjmp and longjmp

import type { AnyBuilder, AnyValue, Block as TkBlock } from '@go-go-golems/compiler-toolkit';
import { SsaBuilder } from '@go-go-golems/ctk-mid';
import type { MidType, ParamFacts } from '@go-go-golems/ctk-mid';
import { fail } from '../diag.ts';
import type { Pos } from '../diag.ts';
import { alignOf, intOf, isInteger, isVolatile, runtimeSized, sizeOf } from '../sema/types.ts';
import type { CType } from '../sema/types.ts';
import type { StrLit, Sym, TExpr, TFunc, TStmt } from '../sema/tast.ts';
import type { ProgramLower } from './program.ts';
import { vlaScopes, stmtMethods } from './stmt.ts';
import { f32Bits, f64Bits, G_SP, wt, G_JCTR } from './layout.ts';
import { memoryMethods } from './memory.ts';
import { exprMethods } from './expr.ts';
import { builtinMethods } from './builtins.ts';
import { sjljMethods } from './sjlj.ts';

/** the methods of an object of methods, as the class has them */
type Methods<T> = { [K in keyof T]: OmitThisParameter<T[K]> };

export type Value = AnyValue;
export type Block = TkBlock<any>;

/** whether a local or parameter lives in the frame: its address is taken, or it is volatile (each access is one) */
const inFrame = (s: Sym): boolean => s.addrTaken || isVolatile(s.type);

/** where a local lives: an SSA variable, or memory at a base value (the frame, a struct parameter's pointer) + offset */
export type Storage = { k: 'var'; x: number } | { k: 'mem'; base: Value; offset: number };

export class FuncLower {
  declare m: ProgramLower;
  declare f: TFunc;
  declare b: AnyBuilder;
  declare ssa: SsaBuilder;
  /** the type of each SSA variable (the builder reads it when a variable first needs a parameter or a zero) */
  declare vars: MidType[];
  declare storage: Map<Sym, Storage>;
  declare params: Value[];
  declare results: MidType[];
  declare sretPtr: Value | null;
  declare vaPtr: Value | null;
  declare locStack: Pos[];
  // the frame
  /** a slot was made */
  declare frameUsed: boolean;
  /** alloca moved the stack pointer: each return restores it (entrySp) */
  declare frameForced: boolean;
  /** the stack pointer on entry (global.get, before frame.enter), for alloca */
  declare entrySp: Value | null;
  /** the frame (frame.enter); its slots are made in the entry block, before `slotAnchor` */
  declare fp: Value | null;
  declare slotAnchor: Value | null;
  declare frameLeaves: Value[];
  // control flow
  declare jumps: { brk: Block; cont: Block | null; vla: number }[];
  /**
   * the variable length arrays in scope, outermost first: each declaration and the stack pointer before it. A block or
   * statement expression gives the stack back to that value where it ends, and so does break, continue or goto when it
   * leaves the declaration's scope (vlaScopes)
   */
  declare vla: { decl: TStmt; sp: Value }[];
  /** per label, the declarations of variable length arrays in scope there (vlaScopes) */
  declare labelVla: Map<string, TStmt[]>;
  declare labels: Map<string, Block>;
  declare caseBlocks: Map<number, Block>;
  /** blocks whose predecessors are known only at the end of the function: labels, setjmp sites */
  declare lateSeal: Block[];
  // setjmp and longjmp
  /** the unwinding pad, where calls that may unwind branch to when they return unwinding; made when first needed */
  declare pad: Block | null;
  /** the function has a setjmp: its pad lands at the setjmp sites */
  declare sj: boolean;
  /** the activation's token (setjmp) */
  declare tok: Value | null;
  /** the setjmp of the statement being lowered, and its value (its site block's parameter) */
  declare sjSite: TExpr | null;
  declare sjValue: Value | null;
  /** each setjmp site: the block where its statement continues (its index is the site number in the jmp_buf) */
  declare sjSites: Block[];
  /** commas whose left operand was lowered before their statement's setjmp (sjSplit): lowering them gives the right */
  declare sjCommas: Set<TExpr>;

  constructor(m: ProgramLower, f: TFunc) {
    this.m = m;
    this.f = f;
    this.vars = [];
    this.storage = new Map();
    this.params = [];
    this.results = [];
    this.sretPtr = null;
    this.vaPtr = null;
    this.locStack = [];
    this.frameUsed = false;
    this.frameForced = false;
    this.entrySp = null;
    this.fp = null;
    this.slotAnchor = null;
    this.frameLeaves = [];
    this.jumps = [];
    this.vla = [];
    // only a function with a variable length array has scopes to check
    this.labelVla = f.locals.some(s => runtimeSized(s.type)) ? vlaScopes(f.body) : new Map();
    this.labels = new Map();
    this.caseBlocks = new Map();
    this.lateSeal = [];
    this.pad = null;
    this.sj = m.sjFuncs.has(f.sym);
    this.tok = null;
    this.sjSite = null;
    this.sjValue = null;
    this.sjSites = [];
    this.sjCommas = new Set();
  }

  // ------------------------------------------------------------------ helpers
  loc(p: Pos): void {
    const lines = this.m.opts.sources?.get(p.file);
    this.b.loc(`${p.file}:${p.line}:${p.col}`, lines ? (lines[p.line - 1] ?? '').trim() : '');
  }
  /** run `g` with the position `p` current; the position of the enclosing node is current again afterwards */
  at<R>(p: Pos, g: () => R): R {
    this.locStack.push(p);
    this.loc(p);
    try {
      return g();
    } finally {
      this.locStack.pop();
      const q = this.locStack[this.locStack.length - 1];
      if (q) this.loc(q);
    }
  }
  op(name: string, ...args: Value[]): Value {
    // mid's i32 ops take no ptr: a pointer used as a number (compared, masked, subtracted) is converted first
    if (name.startsWith('i32.')) args = args.map(a => this.toInt(a));
    return this.b[name](...args);
  }
  /** an integer op with facts (nsw, exact) */
  opf(name: string, facts: Record<string, boolean>, ...args: Value[]): Value {
    if (name.startsWith('i32.')) args = args.map(a => this.toInt(a));
    const f = Object.fromEntries(Object.entries(facts).filter(([, v]) => v));
    return Object.keys(f).length ? this.b[name](...args, f) : this.b[name](...args);
  }
  /** whether arithmetic in type t gets `nsw`: signed integer arithmetic, unless -fwrapv */
  nsw(t: CType): boolean {
    return !this.m.opts.wrapv && isInteger(t) && intOf(t).signed && !(t.k === 'int' && t.kind === 'bool');
  }
  /** a pointer as a number */
  toInt(v: Value): Value {
    return v.type === 'ptr' ? this.b['ptr.toint'](v) : v;
  }
  /** a number as a pointer */
  toPtr(v: Value): Value {
    return v.type === 'ptr' ? v : this.b['ptr.fromint'](v);
  }
  /** v as a value of mid type t, where the two differ only as ptr and i32 */
  coerce(v: Value, t: MidType): Value {
    if (t === 'ptr') return this.toPtr(v);
    return t === 'i32' ? this.toInt(v) : v;
  }
  /** pointer arithmetic: p + off (an i32), in the object p points into unless `free` (or -fwrapv-pointer) */
  ptrAdd(p: Value, off: Value, free = false): Value {
    return free || this.m.opts.wrapvPointer ? this.b['ptr.add'](this.toPtr(p), off) : this.b['ptr.add'](this.toPtr(p), off, { inbounds: true });
  }
  /** the address of a static object (or a symbol the linker defines, which is no object) */
  staticAddr(s: Sym): Value {
    const a = this.m.addr.get(s);
    if (a === undefined) return fail(s.pos, `internal: no address for '${s.name}'`);
    const size = this.m.size.get(s);
    if (size === undefined) return this.toPtr(this.i32(a));
    const c = this.m.canon(s);
    return this.b['global.addr']({ sym: `${c.name}.${c.id}`, addr: a, size });
  }
  /** the address of a string literal */
  strAddr(lit: StrLit): Value {
    return this.b['global.addr']({ sym: this.m.strName.get(lit)!, addr: this.m.strAddr.get(lit)!, size: lit.units.length * lit.size });
  }
  i32(v: number): Value {
    return this.b['i32.const'](v | 0);
  }
  i64(v: bigint): Value {
    return this.b['i64.const'](BigInt.asIntN(64, v));
  }
  floatConst(v: number, w: string): Value {
    return w === 'f32' ? this.b['f32.const'](f32Bits(v)) : this.b['f64.const'](f64Bits(v));
  }
  /** the zero of a mid type */
  zero(t: MidType): Value {
    if (t === 'ptr') return this.toPtr(this.i32(0));
    return t === 'i32' ? this.i32(0) : t === 'i64' ? this.i64(0n) : this.floatConst(0, t);
  }
  globalGet(g: number): Value {
    return this.b['global.get']({ global: g, ty: 'i32' });
  }
  globalSet(g: number, v: Value): void {
    this.b['global.set'](v, { global: g });
  }
  /** a value held across lowering that may have sealed blocks: what it stands for now (SsaBuilder.resolve) */
  r(v: Value): Value {
    return this.ssa.resolve(v);
  }

  // ------------------------------------------------------------------ variables and the frame
  newVar(t: MidType): number {
    const x = this.ssa.addVar(t);
    this.vars[x] = t;
    return x;
  }
  readVar(x: number): Value {
    return this.ssa.readVar(x, this.b.current);
  }
  writeVar(x: number, v: Value): void {
    this.ssa.writeVar(x, this.b.current, this.coerce(v, this.vars[x]));
  }
  /** emit into the entry block (before its terminator, if it has one), then go back to the current block */
  inEntry<R>(g: () => R): R {
    const b = this.b;
    const here = b.current as Block;
    const entry = this.ssa.entry;
    if (here === entry) return g();
    const term = entry.terminator;
    if (term) b.before(term);
    else b.at(entry);
    try {
      return g();
    } finally {
      b.at(here);
    }
  }
  /** a slot of the frame (a stack.slot, made in the entry block: once per call): its base value and offset */
  slot(size: number, align: number): { base: Value; offset: number } {
    this.frameUsed = true;
    const b = this.b;
    const here = b.current as Block;
    b.before(this.slotAnchor!);
    try {
      return { base: b['stack.slot'](this.fp!, { size, align: Math.max(align, 1) }), offset: 0 };
    } finally {
      b.at(here);
    }
  }
  /** give the frame back (before a return) */
  leaveFrame(): void {
    this.frameLeaves.push(this.b['frame.leave'](this.fp!));
  }
  /**
   * the frame, now that every slot is known: a function without slots loses it; one with alloca restores the stack
   * pointer before each return (legalizeMid restores it only for a frame with slots)
   */
  finishFrame(): void {
    this.slotAnchor!.erase();
    if (this.frameForced)
      for (const l of this.frameLeaves) {
        if (l.erased) continue;
        this.b.before(l);
        this.globalSet(G_SP, this.entrySp!);
      }
    else this.entrySp!.erase();
    if (!this.frameUsed) {
      for (const v of this.frameLeaves) if (!v.erased) v.erase();
      this.fp!.erase();
    }
  }

  // ------------------------------------------------------------------ blocks and edges
  /** the current block can take more code: it has no terminator, and something may reach it */
  get open(): boolean {
    const cur = this.b.current as Block;
    if (cur.terminator) return false;
    return cur === this.ssa.entry || !this.ssa.sealed.has(cur) || this.ssa.incoming.get(cur)!.length > 0;
  }
  /** a block to emit into: the current one, or after a jump (or code nothing reaches) a new one nothing reaches */
  ensureOpen(): void {
    if (!(this.b.current as Block).terminator) return;
    const d = this.ssa.newBlock('dead');
    this.ssa.seal(d);
    this.b.at(d);
  }
  block(name: string, params: MidType[] = []): Block {
    return this.ssa.newBlock(name, params);
  }
  jump(to: Block, ...args: Value[]): void {
    this.b.jump(to.to(...args));
    this.ssa.edgesOut();
  }
  br(c: Value, t: Block, f: Block): void {
    this.b.br(c, t.to(), f.to());
    this.ssa.edgesOut();
  }
  /** continue in `blk`: the current block, if it is open, falls through to it */
  enter(blk: Block): void {
    if (this.open) this.jump(blk);
    this.b.at(blk);
  }
  /** continue in a block whose predecessors are all known */
  enterSealed(blk: Block): void {
    this.enter(blk);
    this.ssa.seal(blk);
  }
  ret(v: Value | null): void {
    this.leaveFrame();
    if (v) this.b.ret(v);
    else this.b.ret();
  }
  /** the end of a block or statement expression: the variable length arrays declared in it give their stack back */
  endVlaScope(mark: number): void {
    if (this.vla.length === mark) return;
    if (this.open) this.globalSet(G_SP, this.vla[mark].sp);
    this.vla.length = mark;
  }
  labelBlock(name: string): Block {
    let blk = this.labels.get(name);
    if (!blk) {
      this.labels.set(name, (blk = this.block(`L_${name.replace(/[^A-Za-z0-9_]/g, '_')}`)));
      this.lateSeal.push(blk);
    }
    return blk;
  }

  // ------------------------------------------------------------------ the function
  run(): void {
    const f = this.f;
    const m = this.m;
    const index = m.funcIndex.get(f.sym)!;
    const ft = f.sym.type as CType & { k: 'func' };
    const sig = m.msig(ft);
    this.results = sig.results;
    const name = m.fnNames[index];
    const fn = m.ir.fn(name, sig.params.map(() => null), (b: AnyBuilder, ...ps: Value[]) => {
      const fnv = (b.current as Block).fn;
      fnv.meta.index = index;
      fnv.meta.params = sig.params;
      fnv.meta.results = sig.results;
      fnv.meta.locals = [];
      if (f.sym.attrs.noinline) fnv.meta.noinline = true;
      if (f.sym.attrs.alwaysInline) fnv.meta.alwaysInline = true;
      // a restrict pointer parameter: noalias
      const first = ft.ret.k === 'struct' ? 1 : 0;
      const facts: (ParamFacts | undefined)[] = sig.params.map(() => undefined);
      f.params.forEach((p, i) => {
        if (p.type.k === 'ptr' && p.type.restrict) facts[first + i] = { noalias: true };
      });
      if (facts.some(x => x)) fnv.meta.paramFacts = facts;
      this.b = b;
      this.params = ps;
      this.ssa = new SsaBuilder(b, []);
      this.body();
    });
    void fn;
  }

  body(): void {
    const f = this.f;
    const b = this.b;
    const ft = f.sym.type as CType & { k: 'func' };
    this.loc(f.sym.pos);
    // the frame, whose slots are made in the entry block before slotAnchor as they are needed (finishFrame)
    this.entrySp = this.globalGet(G_SP);
    this.fp = b['frame.enter']();
    this.slotAnchor = this.i32(0);
    // parameters: SSA variables, or copied into the frame when their address is taken; struct parameters are pointers
    let pi = 0;
    if (ft.ret.k === 'struct') this.sretPtr = this.params[pi++];
    if (ft.variadic) this.vaPtr = this.params[this.params.length - 1];
    for (const p of f.params) {
      const v = this.params[pi++];
      if (p.type.k === 'struct') this.storage.set(p, { k: 'mem', base: v, offset: 0 });
      else if (inFrame(p)) {
        const s = this.slot(sizeOf(p.type), alignOf(p.type));
        this.storage.set(p, { k: 'mem', ...s });
        this.storeNode(p.type, s.base, s.offset, v);
      } else {
        const x = this.newVar(wt(p.type));
        this.writeVar(x, v);
        this.storage.set(p, { k: 'var', x });
      }
    }
    for (const s of f.locals) {
      // a variable length array: a variable holds its address, set where its declaration allocates it (decl)
      if (runtimeSized(s.type)) {
        this.storage.set(s, { k: 'var', x: this.newVar('ptr') });
        this.frameForced = true;
      } else if (inFrame(s)) this.storage.set(s, { k: 'mem', ...this.slot(sizeOf(s.type, s.pos), Math.max(alignOf(s.type), s.align, 1)) });
      else this.storage.set(s, { k: 'var', x: this.newVar(wt(s.type)) });
    }
    if (this.sj) {
      // the activation's token, a number no other activation has had (so a jmp_buf of a returned activation never
      // matches a live one): ++$jctr
      this.tok = this.op('i32.add', this.globalGet(G_JCTR), this.i32(1));
      this.globalSet(G_JCTR, this.tok);
    }
    this.stmt(f.body);
    this.loc(f.body.pos);
    // falling off the end returns (with 0 when the function owes a value: C11 6.9.1p12 makes that undefined only when
    // the caller uses the value)
    if (this.open) this.ret(this.results.length ? this.zero(this.results[0]) : null);
    if (this.pad) this.lowerPad();
    for (const blk of this.lateSeal) this.ssa.seal(blk);
    this.orderBlocks();
    this.finishFrame();
    this.straighten();
  }

  /**
   * A block that jumps to a block it alone reaches becomes one block with it: a loop's body and its `cont` block (the
   * step and the test), an inner loop's exit and the outer loop's `cont`, a call's unwind test and what follows. A loop
   * without `continue` is then one block, as Wasm's translation makes it, which mid's loop passes take (unroll.ts and
   * vectorize.ts: counted loops of one block). The jump's values replace the second block's parameters. Reverse
   * postorder stays: the merged block takes the place of the first.
   */
  straighten(): void {
    const fn = this.ssa.entry.fn;
    const incoming = new Map<Block, number>();
    for (const blk of fn.blocks as Block[])
      for (const e of (blk.terminator?.edges ?? []) as { block: Block }[]) incoming.set(e.block, (incoming.get(e.block) ?? 0) + 1);
    const gone: Block[] = [];
    for (const blk of fn.blocks as Block[]) {
      if (gone.includes(blk)) continue;
      for (;;) {
        const t = blk.terminator as Value | null;
        if (!t || t.kind !== 'jump') break;
        const { block: next, args } = (t.edges as { block: Block; args: Value[] }[])[0];
        if (next === blk || next === fn.entry || incoming.get(next) !== 1) break;
        const passed = [...args];
        t.erase();
        (next.params as Value[]).forEach((p, i) => p.replaceWith(passed[i]));
        for (const v of next.values() as Value[]) v.moveTo(blk);
        gone.push(next);
      }
    }
    if (gone.length) fn.removeBlocks(gone);
  }

  /**
   * the blocks nothing reaches (code after a jump, an arm a constant condition never takes) go, and the others are put
   * in reverse postorder: every block after its dominators, as passes that copy a function block by block (the
   * inliner) and the backends' layout expect; blocks are made in the order the lowering needs them, not in that one
   */
  orderBlocks(): void {
    const fn = this.ssa.entry.fn;
    const seen = new Set<Block>([this.ssa.entry]);
    const post: Block[] = [];
    const stack: [Block, Block[], number][] = [[this.ssa.entry, this.ssa.entry.succs as Block[], 0]];
    while (stack.length) {
      const top = stack[stack.length - 1];
      if (top[2] < top[1].length) {
        const s = top[1][top[2]++];
        if (!seen.has(s)) {
          seen.add(s);
          stack.push([s, s.succs as Block[], 0]);
        }
      } else {
        post.push(top[0]);
        stack.pop();
      }
    }
    const dead = (fn.blocks as Block[]).filter(blk => !seen.has(blk));
    if (dead.length) fn.removeBlocks(dead);
    fn.orderBlocks(post.reverse());
  }
}

// the methods in this directory's other modules (each object's methods are FuncLower's, `this` typed)
export interface FuncLower extends
  Methods<typeof memoryMethods>, Methods<typeof exprMethods>, Methods<typeof builtinMethods>,
  Methods<typeof stmtMethods>, Methods<typeof sjljMethods>
{}
Object.assign(FuncLower.prototype, memoryMethods, exprMethods, builtinMethods, stmtMethods, sjljMethods);
