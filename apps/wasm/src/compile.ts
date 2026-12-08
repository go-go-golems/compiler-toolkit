// compile.ts — a Wasm binary through the front end (decode, validate, translate to mid) into a backend of mid
// (@go-go-golems/ctk-backend): `compileWasm` to x86-64 or AArch64 assembler text (`compileMid`), `roundTrip` back to
// Wasm through the structurizer (Wasm → mid → Wasm: the structurizer's gate, the spec runner's --roundtrip). The RV32
// image is rv32/compile.ts's `compileRv32Image`, apart so that the interpreter's users do not load the RV32 backend. No
// node APIs.

import { decode } from './binary.ts';
import { validate } from './validate.ts';
import { translate } from './translate.ts';
import { UnsupportedError, WASM3 } from '@go-go-golems/ctk-mid';
import type { Features } from '@go-go-golems/ctk-mid';
import { compileMid, stopwatch } from '@go-go-golems/ctk-backend';
import type { CompileOptions, Compiled } from '@go-go-golems/ctk-backend';
import { emitModule, encode } from '@go-go-golems/ctk-backend/wasm';
import type { EmitOptions, EmittedWasm } from '@go-go-golems/ctk-backend/wasm';

/** a Wasm binary to assembler text (`opts.target`: x64, the default, or a64) */
export function compileWasm(bytes: Uint8Array, opts: CompileOptions = {}): Compiled {
  const features = opts.features ?? WASM3;
  const times: Record<string, number> = {};
  const lap = stopwatch(times);
  const m = decode(bytes, { features });
  validate(m, features);
  lap('decode');
  const ir = translate(m, features);
  lap('translate');
  if (ir.meta.exceptionHandling) throw new UnsupportedError('x64/AArch64 exception instruction lowering is not implemented');
  return compileMid(m, ir, opts, times);
}

/** Wasm → mid → Wasm: a binary through translation and the structurizer, as a binary again */
export function roundTrip(bytes: Uint8Array, features: Features = WASM3, opts: EmitOptions = {}): { bytes: Uint8Array; funcs: EmittedWasm[] } {
  const m = decode(bytes, { features });
  validate(m, features);
  const ir = translate(m, features);
  if (ir.meta.exceptionHandling) throw new UnsupportedError('Wasm exception round-trip lowering is not implemented');
  const { module, funcs } = emitModule(m, ir, opts);
  return { bytes: encode(module), funcs };
}
