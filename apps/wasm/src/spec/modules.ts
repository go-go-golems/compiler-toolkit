// spec/modules.ts — a script's module as an engine reads it: its bytes, or with --roundtrip (`roundtrip: true`) the
// bytes of the same module after Wasm → mid → Wasm (backend/wasm/pipeline.ts roundTrip), the structurizer's gate.
// Only a module the decoder and the validator accept goes round; a malformed or invalid one is read as it is, so the
// assertions about refusing it still test the decoder and the validator.

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { CompileError } from '@go-go-golems/ctk-mid';
import type { Features } from '@go-go-golems/ctk-mid';
import { roundTrip } from '../backend/wasm/pipeline.ts';

const cache = new Map<string, Uint8Array>();

/** the bytes of a script's module file, round-tripped if asked */
export function readModule(dir: string, file: string, features: Features, roundtrip = false): Uint8Array {
  const bytes = new Uint8Array(readFileSync(join(dir, file)));
  if (!roundtrip) return bytes;
  const key = `${join(dir, file)}|${features === undefined ? '' : JSON.stringify(features)}`;
  let out = cache.get(key);
  if (!out) {
    try {
      out = roundTrip(bytes, features).bytes;
    } catch (e) {
      if (!(e instanceof CompileError)) throw e;
      out = bytes; // malformed or invalid: as it is
    }
    cache.set(key, out);
  }
  return out;
}
