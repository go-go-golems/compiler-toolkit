// compile.ts — a Wasm binary through the front end (decode, validate, translate to mid) into a backend of mid
// (@go-go-golems/ctk-backend): `compileWasm` to x86-64 or AArch64 assembler text (`compileMid`), `roundTrip` back to
// Wasm through the structurizer (Wasm → mid → Wasm: the structurizer's gate, the spec runner's --roundtrip). The RV32
// image is rv32/compile.ts's `compileRv32Image`, apart so that the interpreter's users do not load the RV32 backend. No
// node APIs.

import { decode } from './binary.ts';
import { validate } from './validate.ts';
import { translate } from './translate.ts';
import { optimizeMid, WASM3 } from '@go-go-golems/ctk-mid';
import type { TranslateOptions } from './translate.ts';
import type { Features, MidProgram, MidStrategy } from '@go-go-golems/ctk-mid';
import { compileMid, stopwatch } from '@go-go-golems/ctk-backend';
import type { CompileOptions, Compiled } from '@go-go-golems/ctk-backend';
import { emitModule, encode } from '@go-go-golems/ctk-backend/wasm';
import type { EmitOptions, EmittedWasm } from '@go-go-golems/ctk-backend/wasm';

export function compile(bytes: Uint8Array, features: Features = WASM3, opts: TranslateOptions = {}): MidProgram {
  return lower(bytes, features, opts);
}

function lower(bytes: Uint8Array, features: Features, opts: TranslateOptions, lap?: (stage: string) => void): MidProgram {
  const module = decode(bytes, { features });
  validate(module, features);
  lap?.('decode');
  const ir = translate(module, features, opts);
  lap?.('translate');
  return { module, ir, features };
}

/** the backend's options, and what the translation may assume about the module's imports (TranslateOptions) */
export interface WasmCompileOptions extends CompileOptions {
  /** false: no import can throw, and the runtime links only host functions to the module (TranslateOptions) */
  importsThrow?: boolean;
  /** Opt in after validation and translation. Baseline goes directly to native target preparation. */
  midStrategy?: MidStrategy;
}

/** a Wasm binary to assembler text (`opts.target`: x64, the default, or a64) */
export function compileWasm(bytes: Uint8Array, opts: WasmCompileOptions = {}): Compiled {
  const features = opts.features ?? WASM3;
  const times: Record<string, number> = {};
  const lap = stopwatch(times);
  const { module, ir } = lower(bytes, features, { importsThrow: opts.importsThrow }, lap);
  if (opts.midStrategy && opts.midStrategy !== 'baseline') {
    optimizeMid(ir, {}, opts.midStrategy);
    lap('mid');
  }
  return compileMid(module, ir, opts, times);
}

/** Wasm → mid → Wasm: a binary through translation and the structurizer, as a binary again */
export function roundTrip(bytes: Uint8Array, features: Features = WASM3, opts: EmitOptions = {}): { bytes: Uint8Array; funcs: EmittedWasm[] } {
  const { module: m, ir } = compile(bytes, features, { unwind: false });
  const { module, funcs } = emitModule(m, ir, opts);
  return { bytes: encode(module), funcs };
}
