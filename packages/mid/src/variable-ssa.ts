// Variable SSA for both Ign's untyped registers and Mid's typed locals. See ssa.ts for the construction
// algorithm and the contract on predecessors. Each IR supplies its own parameters and entry values.
import type { AnyBuilder, AnyValue, Block as TkBlock } from '@go-go-golems/compiler-toolkit';

type Value = AnyValue;
type Block = TkBlock<any>;
/** an incoming edge of a block: edge k of terminator t */
interface InEdge {
  t: Value;
  k: number;
}

export abstract class VariableSsa {
  abstract newVarParam(blk: Block, x: number): Value;
  abstract initialValue(x: number): Value;

  declare b: AnyBuilder;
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
  constructor(b: AnyBuilder) {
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
  resolve(v: Value): Value {
    let r = v;
    while (this.fwd.has(r)) r = this.fwd.get(r)!;
    return r;
  }

  // ---------------------------------------------------------------- blocks and edges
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
  /** the initial value of a variable, made in the entry block when first read */
  zeroOf(x: number): Value {
    let z = this.zero.get(x);
    if (z) return z;
    const b = this.b;
    const here = b.current as Block;
    const term = this.entry.terminator;
    if (term) b.before(term);
    else b.at(this.entry);
    z = this.initialValue(x);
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
