// build.js — the frontend builds straight into a toolkit module.
// From: lab hir/tk/build.js (GBRV-011).
//
// module.js's regionFunction (and sem.js under it) are written against the book's builder (the book's lib/hir/ir.js
// FuncBuilder, ../hir/ir.js here: mb.func, fb.block / at / cur, one method per op, the terminators). FuncBuilder here
// has the same interface and builds into ../hir/hir.js's HIR instead, numbering as the book's does: the function's
// parameters 0..n-1, a block's parameters when the block is made, a value when it is emitted. Blocks are the toolkit's
// own (block.params are its parameters); values are the toolkit's values. The first block made is the entry, as in
// the book.
//
//   createModule(tm)                    the book's createModule over a toolkit module:
//                                       { m, func(name, nparams, { ret }) }
//   regionsModuleTk(rom, groups, firstIndex, byKey, L, name)
//                                       the module of a list of regions: the host functions (module.js HOST), then one
//                                       function gbrv_<name>_r<i> per group, i = firstIndex..
import * as TX from '../hir/text.ts';
import * as BIR from '../hir/ir.ts';
import { fromBook } from '../hir/hir.ts';
import type { HBlock, HBuilder, HFn, HModule, HValue } from '../hir/hir.ts';
import { regionFunction, HOST } from './module.ts';
import type { Layout } from './module.ts';
import type { Block, Key } from './discover.ts';

const PENDING = '\u0000entry'; // the entry's name until the first block is made

// The methods emit returns a value from return undefined for an op that defines none (a void call); the types say
// HValue, and the callers of such ops do not use the result, as with the book's builder.
interface FuncBuilder extends BIR.PureMethods<HValue> {}
class FuncBuilder {
  declare f: HFn;
  declare cur: HBlock | null;
  /** a builder at the end of cur */
  declare b: HBuilder | null;
  /** the origin of the values emitted next */
  declare o: string | undefined;
  declare n: number;
  constructor(tm: HModule, name: string, nparams: number, ret: boolean) {
    this.f = tm.fn(
      name,
      Array.from({ length: nparams }, () => null),
      undefined,
      { entry: PENDING, ids: Array.from({ length: nparams }, (_, i) => i) },
    );
    this.f.nextId = nparams;
    this.f.meta.ret = ret ? 1 : 0;
    this.f.meta.locals = [];
    this.cur = null;
    this.b = null; // a builder at the end of cur
    this.o = undefined;
    this.n = 0;
  }
  param(i: number) {
    return this.f.params[i];
  }
  local(name: string) {
    if (!this.f.meta.locals.includes(name)) this.f.meta.locals.push(name);
    return name;
  }
  block(nparams = 0, hint = 'b') {
    const label = `${hint}${this.n++}`;
    let blk: HBlock;
    if (this.f.entry.name === PENDING) {
      blk = this.f.entry;
      blk.name = label;
    } else blk = this.f.addBlock(label);
    if (nparams) this.f.builder(blk).params(blk, nparams);
    return blk;
  }
  at(b: HBlock) {
    this.cur = b;
    this.b = this.f.builder(b);
    return b;
  }
  get open() {
    return !!this.cur && !this.cur.terminator;
  }
  _b(what: string): HBuilder {
    if (!this.open) throw new Error(`${this.f.name}: no open block for ${what}`);
    return this.b!.loc(this.o === undefined ? null : this.o); // (open: at() has made b)
  }
  emit(op: BIR.Op, a: HValue[], attrs: Record<string, unknown> = {}): HValue {
    // the op by name: the builder's methods differ in their parameters, so the call is untyped
    const v = (this._b(op) as unknown as Record<string, (...x: unknown[]) => HValue>)[op](...a, attrs);
    return (v.hasResult ? v : undefined) as HValue; // (see above)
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
  op(op: BIR.Op, ...a: HValue[]) {
    return this.emit(op, a);
  }
  load(w: BIR.Width, r: BIR.Region, addr: HValue, { s = false, off = 0 } = {}) {
    return this.emit('load', [addr], { w, r, ...(s && w < 32 ? { s: true } : {}), off });
  }
  store(w: BIR.Width, r: BIR.Region, addr: HValue, v: HValue, { off = 0 } = {}) {
    this.emit('store', [addr, v], { w, r, off });
  }
  call(fn: string, args: HValue[], { void: isVoid = false } = {}) {
    return this.emit('call', args, { f: fn, ...(isVoid ? { void: true } : {}) });
  }
  calli(ptr: HValue, args: HValue[], { void: isVoid = false } = {}) {
    return this.emit('calli', [ptr, ...args], isVoid ? { void: true } : {});
  }
  lget(l: string) {
    this.local(l);
    return this.emit('lget', [], { l });
  }
  lset(l: string, v: HValue) {
    this.local(l);
    this.emit('lset', [v], { l });
  }
  jump(b: HBlock, args: HValue[] = []) {
    this._b('jump').jump(b.to(...args));
  }
  // hint: 'likely' or 'unlikely', said of the then edge
  br(c: HValue, t: HBlock, e: HBlock, targs: HValue[] = [], eargs: HValue[] = [], hint?: BIR.Hint) {
    this._b('br').br(c, t.to(...targs), e.to(...eargs), hint ? hint : undefined);
  }
  switch(x: HValue, cases: [number, HBlock, HValue[]?][], dflt: HBlock) {
    this._b('switch').switch(
      x,
      cases.map(([k, b, args = []]): [number, ReturnType<HBlock['to']>] => [k >>> 0, b.to(...args)]),
      dflt.to(),
    );
  }
  ret(x?: HValue) {
    if (x === undefined) this._b('ret').ret();
    else this._b('ret').ret(x);
  }
  trap() {
    this._b('trap').trap();
  }
}
for (const op of BIR.BINARY)
  FuncBuilder.prototype[op] = function (this: FuncBuilder, a: HValue, b: HValue) {
    return this.emit(op, [a, b]);
  };
FuncBuilder.prototype.sext8 = function (this: FuncBuilder, a: HValue) {
  return this.emit('sext8', [a]);
};
FuncBuilder.prototype.sext16 = function (this: FuncBuilder, a: HValue) {
  return this.emit('sext16', [a]);
};
FuncBuilder.prototype.select = function (this: FuncBuilder, c: HValue, a: HValue, b: HValue) {
  return this.emit('select', [c, a, b]);
};

/** the book's module builder over a toolkit module */
export interface ModuleBuilder { m: HModule; func(name: string, nparams: number, opts?: { ret?: boolean }): FuncBuilder }
function createModule(tm: HModule): ModuleBuilder {
  return {
    m: tm,
    func(name, nparams, { ret = true } = {}) {
      return new FuncBuilder(tm, name, nparams, ret);
    },
  };
}

function regionsModuleTk(rom: Uint8Array, groups: Block[][], firstIndex: number, byKey: Map<Key, Block>, L: Layout, name: string): HModule {
  const tm = fromBook(TX.parse(HOST));
  const mb = createModule(tm);
  groups.forEach((group, k) => regionFunction(mb, `gbrv_${name}_r${firstIndex + k}`, group, byKey, L, rom));
  return tm;
}

export { FuncBuilder, createModule, regionsModuleTk };
