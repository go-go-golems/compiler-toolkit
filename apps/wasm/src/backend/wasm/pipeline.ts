// pipeline.ts — mid to Wasm (design §5.1), the Wasm emitter of mid: a target beside x64, a64 and rv32.
//
//   mid ──legalizeMid──► the Wasm subset ──prepare──► one entry, no unreachable blocks, results beside their call
//       ──makeReducible (reducible.ts)──► splitCriticalEdges ──stackify (stackify.ts)──► the stack and tee values
//       ──assignLocals (locals.ts)──► locals, coalesced ──structure (structure.ts)──► wtree
//       ──emitTree (emit.ts)──► instructions ──encode.ts──► the binary
//
// `emitFunction` turns one function of a mid module into a Wasm function body; `emitModule` replaces the code of a
// module (the WasmModule the mid module came from, or one a front end assembles) with its functions'; `roundTrip`
// does Wasm → mid → Wasm on a binary (the structurizer's gate: the spec runner's --roundtrip, the tests). Every step
// changes the mid function it is given: clone the module first to keep it.

import { tk } from '@go-go-golems/compiler-toolkit';
import type { AnyBuilder, AnyValue, Block, Fn, ModuleOf } from '@go-go-golems/compiler-toolkit';
import { WASM2, legalizeMid } from '@go-go-golems/ctk-mid';
import type { Features, Func, Instr, MidIR, ValType, WasmModule } from '@go-go-golems/ctk-mid';
import { decode } from '../../binary.ts';
import { validate } from '../../validate.ts';
import { translate } from '../../translate.ts';
import { encode } from '../../encode.ts';
import { splitCriticalEdges } from '../common/edges.ts';
import { makeReducible } from './reducible.ts';
import type { ReducibleOptions, ReducibleStats } from './reducible.ts';
import { stackify } from './stackify.ts';
import { assignLocals } from './locals.ts';
import { structure } from './structure.ts';
import { emitTree } from './emit.ts';
import type { Node } from './wtree.ts';

type AnyFn = Fn<any>;

export interface EmitOptions {
  /** how irreducible regions are made reducible (reducible.ts) */
  reducible?: ReducibleOptions;
  /** keep each function's wtree (for printing) */
  keepTree?: boolean;
}

export interface EmittedWasm {
  name: string;
  /** the locals after the parameters */
  locals: ValType[];
  /** the body, without its final `end` (as the decoder gives it) */
  body: Instr[];
  tree?: Node;
  stats: WasmFuncStats;
}

export interface WasmFuncStats {
  blocks: number;
  reducible: ReducibleStats;
  /** values written as stack operands, those also set to their local where first read (tees), values given a local */
  stackValues: number;
  teeValues: number;
  localValues: number;
  locals: number;
  /** edge copies coalesced away by the allocator, and those left */
  coalesced: number;
  moves: number;
}

/**
 * Before structuring: a branch or switch on a constant is a jump to its target, and blocks no path reaches are removed
 * (so dead arms are not written: ctk-c's functions start their dispatch on a known state, a br_table on a constant whose
 * other arms are only reached from later states); the entry gets no predecessors (a new entry jumps to it), so the
 * function's parameters are read once, where their locals hold them; each call's results (`proj`) follow the call.
 */
export function prepare(fn: AnyFn): void {
  for (const b of fn.blocks) {
    const t = b.terminator as AnyValue | null;
    if (!t || (t.kind !== 'br' && t.kind !== 'switch') || (t.own as AnyValue[])[0]?.kind !== 'i32.const') continue;
    const k = (t.own as AnyValue[])[0].attrs.value as number;
    const edges = t.edges as { block: Block<any>; args: AnyValue[] }[];
    const i = t.kind === 'br' ? (k !== 0 ? 0 : 1) : (t.attrs.cases as unknown[]).indexOf(k);
    const e = edges[i < 0 ? edges.length - 1 : i];
    (fn.builder(t) as unknown as AnyBuilder).jump(e.block.to(...e.args));
    t.erase();
  }
  const { rpo } = tk.std.depthFirst(fn);
  if (rpo.length !== fn.blocks.length) {
    const live = new Set(rpo);
    fn.removeBlocks(fn.blocks.filter(b => !live.has(b)));
  }
  if (fn.entry.preds.length) {
    const old = fn.entry;
    const e = fn.addBlock('entry', { before: old });
    (fn.builder(e) as unknown as AnyBuilder).jump(old.to());
  }
  for (const b of fn.blocks)
    for (const v of b.values() as AnyValue[]) {
      if (v.type !== 'tuple') continue;
      let at = v;
      const projs = (v.uses as AnyValue[]).filter(u => u.kind === 'proj').sort((p, q) => p.attrs.index - q.attrs.index);
      for (const p of projs) {
        const vals = b.values() as AnyValue[];
        const next = vals[vals.indexOf(at) + 1];
        if (next !== p) p.moveTo(b, { before: next });
        at = p;
      }
    }
}

/** One function of a mid module (legalized to the Wasm subset) as a Wasm function. */
export function emitFunction(fn: AnyFn, opts: EmitOptions = {}): EmittedWasm {
  const params = (fn.meta.params ?? []) as ValType[];
  const results = (fn.meta.results ?? []) as ValType[];
  prepare(fn);
  const reducible = makeReducible(fn, opts.reducible);
  splitCriticalEdges(fn);
  const { stack, tee } = stackify(fn);
  const locals = assignLocals(fn, stack, params);
  const tree = structure({ fn, stack, tee, local: locals.of, results: results.length });
  const { body } = emitTree(fn.name, tree);
  return {
    name: fn.name,
    locals: locals.decls,
    body,
    ...(opts.keepTree ? { tree } : {}),
    stats: {
      blocks: fn.blocks.length,
      reducible,
      stackValues: stack.size,
      teeValues: tee.size,
      localValues: locals.of.size,
      locals: params.length + locals.decls.length,
      coalesced: locals.coalesced,
      moves: locals.moves,
    },
  };
}

/**
 * The module with its code replaced by the mid module's functions (the function with meta.index i is the i-th
 * function of the index space). The mid module is legalized to the Wasm subset first. The shell may have no code
 * section (a front end's description: ctk-c's); each function's type is its entry in the function section.
 */
export function emitModule(shell: WasmModule, ir: ModuleOf<MidIR>, opts: EmitOptions = {}): { module: WasmModule; funcs: EmittedWasm[] } {
  ir.apply(legalizeMid);
  const imports = shell.imports.filter(i => i.desc.kind === 'func').length;
  const codes: Func[] = shell.codes.map(c => ({ ...c }));
  const funcs: EmittedWasm[] = [];
  for (const fn of ir.fns) {
    const out = emitFunction(fn, opts);
    const i = (fn.meta.index as number) - imports;
    codes[i] = { type: shell.funcs[i], locals: out.locals, body: out.body };
    funcs.push(out);
  }
  if (codes.length !== shell.funcs.length || codes.some(c => !c)) throw new Error('emitModule: the mid module does not define every function of the module');
  return { module: { ...shell, codes }, funcs };
}

/** Wasm → mid → Wasm: a binary through translation and the structurizer, as a binary again */
export function roundTrip(bytes: Uint8Array, features: Features = WASM2, opts: EmitOptions = {}): { bytes: Uint8Array; funcs: EmittedWasm[] } {
  const m = decode(bytes, { features });
  validate(m, features);
  const ir = translate(m, features);
  const { module, funcs } = emitModule(m, ir, opts);
  return { bytes: encode(module), funcs };
}
