// tier.ts — compiled code for a running program (CTK-JS-002 design-doc/02 §4.7): the program lowered to one mid module
// (lower.ts, lowerProgram), run by an engine, as a table from function to `CompiledCode` that a HostRuntime calls first
// (runtime.ts).
//
//   engines   'wasm': WebAssembly on node's engine, in this process; 'native': x86-64 or AArch64 code run by apps/wasm's
//             host in a process of its own (native.ts); 'mid': mid's interpreter (slow; for tests)
//   a call    the int32 version first, when the function has one, every argument is an int32 and the version has not
//             bailed out maxInt32Bailouts times; a bailout goes on to the generic version. The generic version through
//             its boundary entry (boundary.ts), when every argument is of the number world (else DECLINE: the
//             interpreter runs the call). A trap of the generic version is an abort: its reason is read, counted, and
//             the trap goes to the runtime, which runs the call on the interpreter.

import type { ModuleOf } from '@go-go-golems/compiler-toolkit';
import { mid } from '@go-go-golems/ctk-mid';
import type { MidPlan, MidType } from '@go-go-golems/ctk-mid';
import { emitModule, encode } from '@go-go-golems/ctk-backend/wasm';
import { RESET_ROOTS, fromBoundary, toBoundary } from './boundary.ts';
import type { IgnIR } from './ir.ts';
import { lowerProgram } from './lower.ts';
import type { CompiledProgram } from './lower.ts';
import { nativeInstance } from '@go-go-golems/ctk-run/instance';
import { DECLINE } from './runtime.ts';
import type { CompiledCode } from './runtime.ts';
import { ABORT_REASONS, GLOBAL } from './rtq/globals.ts';
import { interpreterContext } from './rtq/module.ts';
import type { GcOptions } from './rtq/gc.ts';

export type EngineName = 'wasm' | 'native' | 'mid';

/** a trap of compiled code, with the reason it recorded (0 for a bailout of an int32 version, which records none) */
export class CompiledTrap extends Error {
  declare abort: number;
  constructor(message: string, abort: number) {
    super(abort ? `compiled code aborted: ${ABORT_REASONS[abort] ?? `reason ${abort}`}` : message);
    this.name = 'Trap';
    this.abort = abort;
  }
}

/** an engine running a program's module: calls of its exported functions with machine values (i32s as numbers, f64s
 * as doubles); a trap is a CompiledTrap */
export interface Engine {
  readonly name: EngineName;
  invoke(fn: string, args: number[]): number[];
  close(): void;
}

const bitsOf = (x: number): bigint => {
  const dv = new DataView(new ArrayBuffer(8));
  dv.setFloat64(0, x, true);
  return dv.getBigUint64(0, true);
};
const doubleOf = (bits: bigint): number => {
  const dv = new DataView(new ArrayBuffer(8));
  dv.setBigUint64(0, BigInt.asUintN(64, bits), true);
  return dv.getFloat64(0, true);
};

interface Wasm {
  Module: new (bytes: Uint8Array) => object;
  Instance: new (module: object) => { exports: Record<string, unknown> };
}

/** an engine for a lowered program */
export function engineFor(program: Pick<CompiledProgram, 'ir' | 'module' | 'names' | 'runtime'>, name: EngineName): Engine {
  const boundaryType = (t: MidType) => t === 'i32' || t === 'f64';
  const sig = (fn: string) => {
    const { params, results } = program.runtime.sig(fn);
    if (!params.every(boundaryType) || !results.every(boundaryType)) throw Error('invalid number boundary for ' + fn);
    return { params, results };
  };
  if (name === 'wasm') {
    const W = (globalThis as unknown as { WebAssembly: Wasm }).WebAssembly;
    const exports = new W.Instance(new W.Module(encode(emitModule(program.module, program.ir.clone()).module))).exports;
    const abort = exports.abort as { value: number };
    return {
      name,
      invoke(fn, args) {
        try {
          const r = (exports[fn] as (...a: number[]) => number | number[])(...args);
          return Array.isArray(r) ? r : [r];
        } catch (e) {
          if (e instanceof Error && e.name === 'RuntimeError') throw new CompiledTrap(e.message, abort.value);
          throw e;
        }
      },
      close() {},
    };
  }
  if (name === 'native') {
    const native = nativeInstance(program);
    return {
      name,
      invoke(fn, args) {
        try {
          return native.invoke(fn, args, sig(fn));
        } catch (e) {
          if (e instanceof Error && e.name === 'Trap') throw new CompiledTrap(e.message, (e as unknown as { abort: number }).abort);
          throw e;
        }
      },
      close: () => native.close(),
    };
  }
  const ctx = interpreterContext(program.ir, program.names, program.runtime);
  return {
    name,
    invoke(fn, args) {
      const { params, results } = sig(fn);
      try {
        const r = program.ir.run(
          fn,
          args.map((a, k) => (params[k] === 'f64' ? bitsOf(a) : a)),
          ctx,
        ) as unknown[];
        return r.map((x, k) => (results[k] === 'f64' ? doubleOf(x as bigint) : (x as number)));
      } catch (e) {
        if (e instanceof Error && e.name === 'Trap') throw new CompiledTrap(e.message, ctx.globals[GLOBAL.abort].value as number);
        throw e;
      }
    },
    close() {},
  };
}

/** how the calls into compiled code went */
export interface TierStats {
  /** calls the int32 version finished */
  int32Calls: number;
  /** calls the int32 version bailed out of (the generic version took them on), by function */
  int32Bailouts: Map<string, number>;
  /** calls the generic version finished */
  genericCalls: number;
  /** calls the generic version did not take (an argument outside the number world) */
  declined: number;
  /** aborts of the generic version, by reason */
  aborts: Map<string, number>;
}

export interface Tier {
  program: CompiledProgram;
  engine: Engine;
  /** compiled code by function, for HostRuntime.compiled */
  compiled: Map<string, CompiledCode>;
  stats: TierStats;
  /** an int32 version is tried until it has bailed out this many times; then the generic version is called directly */
  maxInt32Bailouts: number;
  close(): void;
}

const isInt32 = (a: unknown): a is number => typeof a === 'number' && (a | 0) === a && !Object.is(a, -0);

/** Compile a program for an engine (by default WebAssembly in this process); `midPlan` defaults to standard.
 * `int32: false` compiles the generic versions only (lowerProgram's option). */
export function compileProgram(module: ModuleOf<IgnIR>, opts: { engine?: EngineName; midPlan?: MidPlan; int32?: boolean; gc?: GcOptions } = {}): Tier {
  const program = lowerProgram(module, { int32: opts.int32, gc: opts.gc });
  (opts.midPlan ?? mid.standard).run(program.ir);
  const engine = engineFor(program, opts.engine ?? 'wasm');
  const stats: TierStats = { int32Calls: 0, int32Bailouts: new Map(), genericCalls: 0, declined: 0, aborts: new Map() };
  const tier: Tier = { program, engine, compiled: new Map(), stats, maxInt32Bailouts: 3, close: () => engine.close() };
  for (const f of program.functions.values()) {
    const code: CompiledCode = args => {
      if (f.int32 && args.every(isInt32) && (stats.int32Bailouts.get(f.name) ?? 0) < tier.maxInt32Bailouts) {
        try {
          const [r] = engine.invoke(f.int32, args as number[]);
          stats.int32Calls++;
          return r;
        } catch (e) {
          if (!(e instanceof CompiledTrap)) throw e;
          stats.int32Bailouts.set(f.name, (stats.int32Bailouts.get(f.name) ?? 0) + 1);
        }
      }
      const pairs = args.map(toBoundary);
      if (pairs.some(p => p === null)) {
        stats.declined++;
        return DECLINE;
      }
      try {
        const [kind, x] = engine.invoke(f.entry, (pairs as [number, number][]).flat());
        stats.genericCalls++;
        return fromBoundary(kind, x);
      } catch (e) {
        if (e instanceof CompiledTrap) {
          // the root-stack words the trapped call reserved (CTK-JS-005)
          engine.invoke(RESET_ROOTS, []);
          const why = ABORT_REASONS[e.abort] ?? e.message;
          stats.aborts.set(why, (stats.aborts.get(why) ?? 0) + 1);
        }
        throw e;
      }
    };
    tier.compiled.set(f.name, code);
  }
  return tier;
}
