// tier.ts — compiled code for a running program: the module's integer functions, lowered to mid, emitted as one
// WebAssembly module and instantiated in this process, as a table from function id to a callable. A HostRuntime with
// the table in `compiled` calls compiled code first and falls back to the IR when it traps (runtime.ts).
//
// WebAssembly is the engine here because every node has one: the same mid compiles to native code through
// ctk-backend, but that needs a C compiler and a separate process (native.ts) until the backends can put machine code
// into this process's memory, which is step 11.

import type { ModuleOf } from '@go-go-golems/compiler-toolkit';
import { optimizeMid } from '@go-go-golems/ctk-mid';
import { emitModule, encode } from '@go-go-golems/ctk-backend/wasm';
import type { IgnIR } from './ir.ts';
import { lowerIntegers } from './lower.ts';

interface Wasm {
  Module: new (bytes: Uint8Array) => object;
  Instance: new (module: object) => { exports: Record<string, (...args: number[]) => number> };
}

/** Compile the integer functions of a module; `optimize` runs mid's optimizer first (default on). */
export function compileIntegers(module: ModuleOf<IgnIR>, opts: { optimize?: boolean } = {}): Map<string, (...args: number[]) => number> {
  const low = lowerIntegers(module);
  if (!low.names.length) return new Map();
  if (opts.optimize !== false) optimizeMid(low.ir);
  const W = (globalThis as unknown as { WebAssembly: Wasm }).WebAssembly;
  const exports = new W.Instance(new W.Module(encode(emitModule(low.shell, low.ir).module))).exports;
  return new Map(low.names.map(n => [n, exports[n]]));
}
