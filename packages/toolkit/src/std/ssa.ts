// Sealed-block construction and repair for block-argument SSA (Braun et al.).
import type { AnyBuilder, AnyValue } from '../types.ts';
import type { ValueOfBuilder } from '../frag.ts';
import type { Block as TkBlock } from '../function.ts';

type Value = AnyValue;
type Block = TkBlock<any>;
/** an incoming edge of a block: edge k of terminator t */
interface InEdge {
  t: Value;
  k: number;
}

export interface VariablePolicy<B extends AnyBuilder = AnyBuilder> {
  parameter: (b: B, block: Block, variable: number) => ValueOfBuilder<B>;
  initial: (b: B, variable: number) => ValueOfBuilder<B>;
}

export function ssaBuilder<B extends AnyBuilder>(b: B, policy: VariablePolicy<B>): VariableSsa<B> {
  return new VariableSsa(b, policy);
}

export class VariableSsa<B extends AnyBuilder = AnyBuilder> {
  declare policy: VariablePolicy<B>;

  declare b: B;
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
  /** the value each variable starts with, made in the entry block when first read */
  declare zero: Map<number, Value>;

  /** Start in the current block of `b`, the function's entry. */
  constructor(b: B, policy: VariablePolicy<B>) {
    this.policy = policy;
    this.b = b;
    this.entry = b.current;
    this.defs = new Map();
    this.sealed = new Set([this.entry]);
    this.incomplete = new Map();
    this.incompleteSet = new Set();
    this.incoming = new Map([[this.entry, []]]);
    this.varParams = new Map();
    this.fwd = new Map();
    this.zero = new Map();
  }

  /** what a value stands for now: itself, or what replaced it if it was a parameter removed as trivial */
  resolve(v: Value): ValueOfBuilder<B> {
    let r = v;
    while (this.fwd.has(r)) r = this.fwd.get(r)!;
    return r as ValueOfBuilder<B>;
  }

  // ---------------------------------------------------------------- blocks and edges
  /** a block the front end made itself: its incoming edges are recorded from now on, as for one from newBlock */
  adopt(blk: Block): Block {
    this.incoming.set(blk, []);
    return blk;
  }
  /** Start repair with the complete predecessors of an already built function. */
  adoptExisting(): this {
    for (const block of this.b.fn.blocks) this.sealed.add(this.adopt(block));
    for (const block of this.b.fn.blocks) {
      const t = block.terminator;
      if (t?.targets) this.recordEdges(t);
    }
    return this;
  }
  private newVarParam(blk: Block, x: number): Value {
    const p = this.policy.parameter(this.b, blk, x);
    this.varParams.set(p, x);
    return p;
  }
  /** record the edges of the terminator that ends the current block */
  edgesOut(): void {
    this.recordEdges(this.b.current.terminator as Value);
  }
  private recordEdges(t: Value): void {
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
  readVar(x: number, blk: Block): ValueOfBuilder<B> {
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
      v = this.readIncoming(x, blk, p => this.writeVar(x, blk, p));
    }
    this.writeVar(x, blk, v);
    return v;
  }
  /** The common source of all incoming edges, including a repeated edge. */
  private singlePredecessor(blk: Block): Block | undefined {
    const edges = this.incoming.get(blk)!;
    const first = edges[0]?.t.block ?? undefined;
    return edges.every(e => e.t.block === first) ? first : undefined;
  }
  /** Value before this block's writes. Save the provisional parameter before
   * following a back edge. Repair callers keep it separate from the final write. */
  readIncoming(x: number, blk: Block, remember: (v: Value) => void): Value {
    let pred = this.singlePredecessor(blk);
    if (pred) {
      // Only a cycle made entirely of single-predecessor blocks lacks an
      // entry. Stop this walk at a join. Its provisional parameter is already
      // a definition when addOperands follows a back edge along this path.
      const path = new Set<Block>();
      while (pred !== this.entry && this.sealed.has(pred) && !this.defs.get(pred)?.has(x)) {
        const next = this.singlePredecessor(pred);
        if (!next) break;
        if (path.has(pred)) return this.zeroOf(x);
        path.add(pred);
        pred = next;
      }
      const value = this.readVar(x, pred);
      for (const block of path) this.writeVar(x, block, value);
      return value;
    }
    const p = this.newVarParam(blk, x);
    remember(p);
    return this.addOperands(x, p);
  }
  /** the initial value of a variable, made in the entry block when first read */
  zeroOf(x: number): Value {
    let z = this.zero.get(x);
    if (z) return z;
    const b = this.b;
    const here = b.current as Block;
    const before = b._before;
    const term = this.entry.terminator;
    if (term) b.before(term);
    else b.at(this.entry);
    try {
      z = this.policy.initial(b, x);
    } finally {
      if (before) b.before(before);
      else b.at(here);
    }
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
