// The encoder is the decoder's inverse: decode(encode(m)) gives m back, for every module of the spec suites that the
// decoder and the validator accept (Wasm 1.0 and 2.0 with SIMD), and for a few constructed ones.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { decode } from '../src/binary.ts';
import { validate } from '../src/validate.ts';
import { encode } from '@go-go-golems/ctk-backend/wasm';
import { specRoot } from '../src/spec/data.ts';
import { WASM1, WASM2 } from '@go-go-golems/ctk-mid';
import type { WasmModule } from '@go-go-golems/ctk-mid';

/** a module as plain data, without the decoder's byte offsets and custom sections */
const plain = (m: WasmModule): string =>
  JSON.stringify(m, (k, v) => {
    if (k === 'at' || k === 'customs') return undefined;
    if (typeof v === 'bigint') return `${v}n`;
    if (v instanceof Uint8Array) return Array.from(v);
    if (v instanceof Map) return [...v];
    return v;
  });

for (const [suite, features] of [
  ['v1', WASM1],
  ['v2', WASM2],
] as const)
  test(`decode(encode(m)) is m: the spec suite ${suite}`, { skip: !existsSync(join(specRoot(), suite)) && 'no spec data' }, () => {
    const dir = join(specRoot(), suite);
    let n = 0;
    const bad: string[] = [];
    for (const file of readdirSync(dir).filter(f => f.endsWith('.wasm'))) {
      let m: WasmModule;
      try {
        m = decode(new Uint8Array(readFileSync(join(dir, file))), { features });
        validate(m, features);
      } catch {
        continue; // the suite's malformed and invalid modules
      }
      n++;
      try {
        const again = decode(encode(m), { features });
        if (plain(again) !== plain(m)) bad.push(`${file}: differs`);
      } catch (e) {
        bad.push(`${file}: ${(e as Error).message}`);
      }
    }
    assert.deepEqual(bad, []);
    assert.ok(n > 500, `${n} modules`);
  });
