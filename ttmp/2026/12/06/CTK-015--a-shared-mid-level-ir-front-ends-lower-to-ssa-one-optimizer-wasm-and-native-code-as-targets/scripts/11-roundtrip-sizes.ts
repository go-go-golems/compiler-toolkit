// 11-roundtrip-sizes.ts — what the round trip (Wasm → mid → Wasm, apps/wasm/src/backend/wasm) does to a module's size:
// code bytes (the code section's entries: locals and bodies), declared locals, instructions, `loop`s, and the time
// the round trip takes, per module, with totals.
//
//   node --conditions=ctk-source --stack-size=8000 11-roundtrip-sizes.ts MODULE.wasm…
//
// Read-only. Module files are data.

import { readFileSync } from 'node:fs';
import { basename, dirname } from 'node:path';
import { codeSize, decode, roundTrip, validate } from '@go-go-golems/ctk-wasm';
import { WASM2 } from '@go-go-golems/ctk-mid';
import type { WasmModule } from '@go-go-golems/ctk-mid';

const files = process.argv.slice(2);
const stats = (m: WasmModule) => ({
  code: m.codes.reduce((n, c) => n + codeSize(c), 0),
  locals: m.codes.reduce((n, c) => n + c.locals.length, 0),
  instrs: m.codes.reduce((n, c) => n + c.body.length, 0),
  loops: m.codes.reduce((n, c) => n + c.body.filter(i => i.op === 'loop').length, 0),
});
const total = { a: 0, b: 0 };
console.log('| module | code bytes | after | ratio | locals | after | instructions | after | loops | after | ms |');
console.log('|---|--:|--:|--:|--:|--:|--:|--:|--:|--:|--:|');
for (const f of files) {
  const bytes = new Uint8Array(readFileSync(f));
  const m = decode(bytes, { features: WASM2 });
  validate(m, WASM2);
  const t0 = performance.now();
  const rt = roundTrip(bytes, WASM2).bytes;
  const ms = performance.now() - t0;
  const m2 = decode(rt, { features: WASM2 });
  validate(m2, WASM2);
  const a = stats(m),
    b = stats(m2);
  total.a += a.code;
  total.b += b.code;
  console.log(`| ${basename(dirname(f))}/${basename(f)} | ${a.code} | ${b.code} | ${(b.code / a.code).toFixed(3)} | ${a.locals} | ${b.locals} | ${a.instrs} | ${b.instrs} | ${a.loops} | ${b.loops} | ${Math.round(ms)} |`);
}
console.log(`| all | ${total.a} | ${total.b} | ${(total.b / total.a).toFixed(3)} | | | | | | | |`);
