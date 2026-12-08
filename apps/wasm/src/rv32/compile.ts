// rv32/compile.ts — a Wasm binary through the front end (decode, validate, translate to mid) into the RV32 backend
// (`compileRv32Mid` of @go-go-golems/ctk-backend/rv32): an RV32 code image. Loading and running it is a runtime's job
// (the backend's emulator runtime, or the P4 firmware). No node APIs.

import { decode } from '../binary.ts';
import { validate } from '../validate.ts';
import { translate } from '../translate.ts';
import { UnsupportedError, WASM2, usesEh } from '@go-go-golems/ctk-mid';
import { compileRv32Mid, stopwatch } from '@go-go-golems/ctk-backend/rv32';
import type { CompileRv32Options, CompiledRv32 } from '@go-go-golems/ctk-backend/rv32';

export function compileRv32Image(bytes: Uint8Array, opts: CompileRv32Options = {}): CompiledRv32 {
  const features = opts.features ?? WASM2;
  const times: Record<string, number> = {};
  const lap = stopwatch(times);
  const m = decode(bytes, { features });
  validate(m, features);
  lap('decode');
  // exception handling is out of the RV32 backend's scope (CTK-032's brief): a module that uses it is unsupported,
  // not a module whose eh ops the RV32 pipeline would trip over
  if (usesEh(m)) throw new UnsupportedError('WebAssembly exception handling on the RV32 backend');
  const ir = translate(m, features);
  lap('translate');
  return compileRv32Mid(m, ir, opts, times);
}
