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
import { VariableSsa } from '@go-go-golems/compiler-toolkit';

type Value = AnyValue;
type Block = TkBlock<any>;

export class SsaBuilder extends VariableSsa {
  /** the type of each variable, by its number (read when a variable first needs a parameter or a zero) */
  declare types: readonly MidType[];
  declare nblocks: number;

  /** Start in the current block of `b`, the function's entry. */
  constructor(b: AnyBuilder, types: readonly MidType[]) {
    const locals = [...types];
    super(b, {
      parameter: (builder, block, x) => typedParams(builder, block, [locals[x]])[0],
      initial: (builder, x) => constOf(builder, locals[x]),
    });
    this.types = locals;
    this.nblocks = 0;
  }

  /**
   * An SSA updater over a function whose blocks and edges are made: every block sealed, its incoming edges known.
   * Its variables are added with addVar.
   */
  static updater(fn: Fn<any>): SsaBuilder {
    return new SsaBuilder(fn.builder(fn.entry) as unknown as AnyBuilder, []).adoptExisting();
  }
  /** a new variable of type t: its number */
  addVar(t: MidType): number {
    (this.types as MidType[]).push(t);
    return this.types.length - 1;
  }
  /** a new block, named `name` and a number, with parameters of these types */
  newBlock(name: string, params: readonly MidType[] = []): Block {
    const blk = this.b.block(`${name}${++this.nblocks}`) as Block;
    this.adopt(blk);
    if (params.length) typedParams(this.b, blk, params);
    return blk;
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

/**
 * Give values further definitions. `others` lists, for a value x, the values that also stand for it: a reload after a
 * call that moved its object (opt/gcroots.ts), the parameter that carries it into a function entered in the middle
 * (opt/continue.ts). Every use of x then reads the definition that reaches it, with block parameters where paths with
 * different definitions meet. A function's parameter counts as defined where its entry begins.
 */
export function repairUses(fn: Fn<any>, others: ReadonlyMap<Value, readonly Value[]>): void {
  const s = SsaBuilder.updater(fn);
  // a value's place in its block, from a map made once per block (M4: not an indexOf per query). The repair adds only
  // block parameters, which come first: the order of the other values does not change.
  const at = new Map<Value, number>();
  const indexed = new Set<Block>();
  const pos = (v: Value): number => {
    if (v.kind === 'arg' || !v.block) return -1;
    const b = v.block as Block;
    if (!indexed.has(b)) {
      indexed.add(b);
      (b.values() as Value[]).forEach((x, i) => at.set(x, i));
    }
    return at.get(v)!;
  };
  for (const [x, rs] of others) {
    const ty = (x.type === 'ptr' ? 'ptr' : x.type) as 'i32' | 'i64' | 'ptr';
    const k = s.addVar(ty as never);
    // the definitions of each block, in order
    const defs = new Map<Block, Value[]>();
    for (const d of [x, ...rs]) {
      // a function's parameter is defined where its entry begins
      const blk = (d.block ?? fn.entry) as Block;
      const list = defs.get(blk) ?? [];
      list.push(d);
      defs.set(blk, list);
    }
    for (const [blk, list] of defs) {
      list.sort((a, b) => pos(a) - pos(b));
      s.writeVar(k, blk, list[list.length - 1]);
    }
    /** the variable's value where a block begins: memoized for a block that defines it (others the builder memoizes) */
    const entryValues = new Map<Block, Value>();
    const atEntry = (blk: Block): Value => {
      if (!defs.has(blk)) return s.readVar(k, blk);
      let v = entryValues.get(blk);
      if (v) return s.resolve(v);
      v = s.readIncoming(k, blk, p => entryValues.set(blk, p));
      entryValues.set(blk, v);
      return v;
    };
    /** the definition that reaches value u (a use in its block) */
    const reaching = (u: Value): Value => {
      const blk = u.block as Block;
      if (u.spec.terminator) return s.readVar(k, blk);
      const list = defs.get(blk);
      if (list) {
        const at = pos(u);
        let best: Value | null = null;
        for (const d of list) if (pos(d) < at) best = d;
        if (best) return best;
      }
      return atEntry(blk);
    };
    for (const u of [...(x.uses as Value[])]) {
      if (u.erased || rs.includes(u)) continue;
      const r = s.resolve(reaching(u));
      if (r === x) continue;
      (u.args as Value[]).forEach((a, i) => {
        if (a === x) u.setArg(i, r);
      });
    }
  }
}
