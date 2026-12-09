// ssa.ts — SSA construction for front ends, with Braun et al., "Simple and Efficient Construction of SSA Form" (CC
// 2013), on blocks with parameters (tk.frag.edges). A front end numbers its variables (Wasm's locals, a language's
// scalars whose address is never taken) and gives their types; it writes and reads them per block, and gets SSA values
// and block parameters without building a phi itself. apps/wasm's translator (translate.ts) is the first user.
//
// Each block records the current value of each variable it writes; reading a variable in a block that did not write it
// asks its predecessors. A block whose predecessors are not all known yet (a loop header before its back edges, a join
// before its last branch) is not sealed: a read there makes an incomplete parameter, completed when the block is
// sealed. A parameter whose arguments are all the same value (or itself) is trivial and is removed, and the parameters
// that used it are looked at again. With block parameters in the place of phis, a parameter's operands are the
// arguments at its index on every incoming edge, so adding an operand appends an argument to each edge (`setEdge`)
// and removing a parameter removes its argument from each edge. A variable read before any write is zero (Wasm's locals
// start at zero), made in the entry block when first read.
//
// A pass that copies or reroutes blocks of a finished function uses it as an SSA updater (LLVM's SSAUpdater):
// `SsaBuilder.updater(fn)` starts with every block sealed and every incoming edge known; the pass writes each
// definition of a value as a variable (`addVar`, `writeVar`) and reads the variable where the value was used.
//
// The front end's part of the contract:
//   - it builds with the toolkit builder `b`, starting in the function's entry block (which is sealed: it has no
//     predecessors), and makes every other block with `newBlock`, or makes it itself and hands it over with `adopt`
//     before any edge to it is built (rtq's labels, ign's blocks: a block with parameters or a name of its own);
//   - after each terminator that has edges (`jump`, `br`, `switch`), it calls `edgesOut()`, so the builder knows each
//     block's incoming edges;
//   - it calls `seal(block)` once every predecessor of the block is known;
//   - a value it holds across a read may name a parameter removed since as trivial: `resolve(v)` gives what replaced
//     it.

import type { AnyBuilder, AnyValue, Block as TkBlock, Fn } from '@go-go-golems/compiler-toolkit';
import { typedParams } from './ir.ts';
import type { MidType } from './ir.ts';
import { V128_ZERO } from './simd.ts';

type Value = AnyValue;
type Block = TkBlock<any>;
/** an incoming edge of a block: edge k of terminator t */
interface InEdge {
  t: Value;
  k: number;
}

export class SsaBuilder {
  declare b: AnyBuilder;
  /** the type of each variable, by its number (read when a variable first needs a parameter or a zero) */
  declare types: readonly MidType[];
  declare entry: Block;
  declare defs: Map<Block, Map<number, Value>>;
  declare sealed: Set<Block>;
  declare incomplete: Map<Block, Map<number, Value>>;
  declare incompleteSet: Set<Value>;
  declare incoming: Map<Block, InEdge[]>;
  /** the parameters made for variables: their variable */
  declare varParams: Map<Value, number>;
  /** a removed parameter: what replaced it (values the front end holds may still name it) */
  declare fwd: Map<Value, Value>;
  /** the zero each variable starts with, made in the entry block when first read */
  declare zero: Map<number, Value>;
  declare nblocks: number;

  /** Start in the current block of `b`, the function's entry. */
  constructor(b: AnyBuilder, types: readonly MidType[]) {
    this.b = b;
    this.types = [...types];
    this.entry = b.current;
    this.defs = new Map();
    this.sealed = new Set([this.entry]);
    this.incomplete = new Map();
    this.incompleteSet = new Set();
    this.incoming = new Map([[this.entry, []]]);
    this.varParams = new Map();
    this.fwd = new Map();
    this.zero = new Map();
    this.nblocks = 0;
  }

  /**
   * An SSA updater over a function whose blocks and edges are made: every block sealed, its incoming edges known.
   * Its variables are added with addVar.
   */
  static updater(fn: Fn<any>): SsaBuilder {
    const s = new SsaBuilder(fn.builder(fn.entry) as unknown as AnyBuilder, []);
    for (const blk of fn.blocks) {
      s.incoming.set(blk, []);
      s.sealed.add(blk);
    }
    for (const blk of fn.blocks) {
      const t = blk.terminator as Value | null;
      if (t?.targets) t.edges.forEach((e: { block: Block }, k: number) => s.incoming.get(e.block)!.push({ t, k }));
    }
    return s;
  }
  /** a new variable of type t: its number */
  addVar(t: MidType): number {
    (this.types as MidType[]).push(t);
    return this.types.length - 1;
  }

  /** what a value stands for now: itself, or what replaced it if it was a parameter removed as trivial */
  resolve(v: Value): Value {
    let r = v;
    while (this.fwd.has(r)) r = this.fwd.get(r)!;
    return r;
  }

  // ---------------------------------------------------------------- blocks and edges
  /** a new block, named `name` and a number, with parameters of these types */
  newBlock(name: string, params: readonly MidType[] = []): Block {
    const blk = this.b.block(`${name}${++this.nblocks}`) as Block;
    this.adopt(blk);
    if (params.length) typedParams(this.b, blk, params);
    return blk;
  }
  /** a block the front end made itself: its incoming edges are recorded from now on, as for one from newBlock */
  adopt(blk: Block): void {
    this.incoming.set(blk, []);
  }
  /** record the edges of the terminator that ends the current block */
  edgesOut(): void {
    const t = this.b.current.terminator as Value;
    t.edges.forEach((e: { block: Block }, k: number) => this.incoming.get(e.block)!.push({ t, k }));
  }

  // ---------------------------------------------------------------- variables
  /** variable x is v at the end of blk, so far */
  writeVar(x: number, blk: Block, v: Value): void {
    let m = this.defs.get(blk);
    if (!m) this.defs.set(blk, (m = new Map()));
    m.set(x, v);
  }
  /** the value of variable x in blk, at the point of the last write so far */
  readVar(x: number, blk: Block): Value {
    const v = this.defs.get(blk)?.get(x);
    if (v) return this.resolve(v);
    // resolved: removing a trivial parameter can remove the value it was replaced with too, further up the recursion
    return this.resolve(this.readVarRec(x, blk));
  }
  readVarRec(x: number, blk: Block): Value {
    let v: Value;
    if (!this.sealed.has(blk)) {
      v = this.newVarParam(blk, x);
      let m = this.incomplete.get(blk);
      if (!m) this.incomplete.set(blk, (m = new Map()));
      m.set(x, v);
      this.incompleteSet.add(v);
    } else if (blk === this.entry) {
      v = this.zeroOf(x);
    } else {
      const preds = new Set(this.incoming.get(blk)!.map(e => e.t.block as Block));
      if (preds.size === 1) v = this.readVar(x, [...preds][0]);
      else {
        v = this.newVarParam(blk, x);
        this.writeVar(x, blk, v);
        v = this.addOperands(x, v);
      }
    }
    this.writeVar(x, blk, v);
    return v;
  }
  newVarParam(blk: Block, x: number): Value {
    const [p] = typedParams(this.b, blk, [this.types[x]]);
    this.varParams.set(p, x);
    return p;
  }
  /** the initial value of a variable: zero, made in the entry block when first read */
  zeroOf(x: number): Value {
    const t = this.types[x];
    let z = this.zero.get(x);
    if (z) return z;
    const b = this.b;
    const here = b.current as Block;
    const term = this.entry.terminator;
    if (term) b.before(term);
    else b.at(this.entry);
    z = constOf(b, t);
    b.at(here);
    this.zero.set(x, z);
    return z;
  }
  addOperands(x: number, p: Value): Value {
    const blk = p.block as Block;
    // while its operands are added one edge at a time, p is not looked at as a user of a removed parameter
    this.incompleteSet.add(p);
    for (const e of this.incoming.get(blk)!) {
      const v = this.readVar(x, e.t.block as Block);
      const edge = e.t.edges[e.k];
      e.t.setEdge(e.k, blk.to(...edge.args, v));
    }
    this.incompleteSet.delete(p);
    return this.tryRemoveTrivial(p);
  }
  tryRemoveTrivial(p: Value): Value {
    const blk = p.block as Block;
    const j = blk.params.indexOf(p);
    const edges = this.incoming.get(blk)!;
    let same: Value | null = null;
    for (const e of edges) {
      const op = e.t.edges[e.k].args[j];
      if (op === same || op === p) continue;
      if (same !== null) return p; // two different operands: not trivial
      same = op;
    }
    if (same === null) same = this.zeroOf(this.varParams.get(p)!); // no operands: the block is unreachable
    // the parameters this one is an operand of, to look at again once it is gone
    const users: Value[] = [];
    for (const u of p.uses)
      if (u.op.terminator)
        u.edges.forEach((e: { block: Block; args: Value[] }) =>
          e.args.forEach((a, i) => {
            const q = e.block.params[i];
            if (a === p && q !== p && this.varParams.has(q) && !this.incompleteSet.has(q)) users.push(q);
          }),
        );
    for (const e of edges) {
      const args = e.t.edges[e.k].args.slice();
      args.splice(j, 1);
      e.t.setEdge(e.k, blk.to(...args));
    }
    p.replaceUses(same);
    p.erase();
    this.varParams.delete(p);
    this.fwd.set(p, same!);
    for (const q of users) if (!q.erased) this.tryRemoveTrivial(q);
    return same!;
  }
  /** every predecessor of blk is known now: complete the parameters made while it was not */
  seal(blk: Block): void {
    const m = this.incomplete.get(blk);
    if (m)
      for (const [x, p] of m) this.addOperands(x, p);
    this.incomplete.delete(blk);
    this.sealed.add(blk);
  }
}

/** a zero of a type, as a constant (a null reference for reference types, the null pointer for ptr) */
export function constOf(b: AnyBuilder, t: MidType): Value {
  switch (t) {
    case 'i32':
      return b['i32.const'](0);
    case 'i64':
      return b['i64.const'](0n);
    case 'f32':
      return b['f32.const'](0);
    case 'f64':
      return b['f64.const'](0n);
    case 'v128':
      return b['v128.const'](V128_ZERO);
    case 'funcref':
    case 'externref':
    case 'exnref':
      return b['ref.null'](t);
    case 'ptr':
      return b['ptr.fromint'](b['i32.const'](0));
  }
  throw new Error(`no zero of type ${t}`);
}
