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
import { VariableSsa } from './variable-ssa.ts';

type Value = AnyValue;
type Block = TkBlock<any>;

export class SsaBuilder extends VariableSsa {
  /** the type of each variable, by its number (read when a variable first needs a parameter or a zero) */
  declare types: readonly MidType[];
  declare nblocks: number;

  /** Start in the current block of `b`, the function's entry. */
  constructor(b: AnyBuilder, types: readonly MidType[]) {
    super(b);
    this.types = [...types];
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
  /** a new block, named `name` and a number, with parameters of these types */
  newBlock(name: string, params: readonly MidType[] = []): Block {
    const blk = this.b.block(`${name}${++this.nblocks}`) as Block;
    this.adopt(blk);
    if (params.length) typedParams(this.b, blk, params);
    return blk;
  }
  newVarParam(blk: Block, x: number): Value {
    const [p] = typedParams(this.b, blk, [this.types[x]]);
    this.varParams.set(p, x);
    return p;
  }
  initialValue(x: number): Value {
    return constOf(this.b, this.types[x]);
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
