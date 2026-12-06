// 25-ctk-c-rv32-listing.ts — the RV32 code that apps/wasm's backend makes of a ctk-c module: a freestanding C file
// compiled by ctk-c (with opt.ts's PassOptions set to PASSES_JSON, as 24-ctk-c-pass-listing.ts), then by
// compileRv32Image with its default options (every optimization on, as C3's images), disassembled by packages/rv32.
// DEST is a scratch copy made by 23-ctk-c-scratch-c3.sh (which holds packages/rv32).
//
//   node --conditions=ctk-source --stack-size=4000 25-ctk-c-rv32-listing.ts DEST PASSES_JSON /abs/f.c
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const [dest, passesJson, file] = process.argv.slice(2);
if (!dest || !passesJson || !file) {
  console.error('usage: 25-ctk-c-rv32-listing.ts DEST PASSES_JSON FILE.c');
  process.exit(2);
}
const at = (p: string) => pathToFileURL(join(dest, p)).href;
const { compileProgram } = await import(at('apps/c/src/index.ts'));
const { fileResolver } = await import(at('apps/c/src/resolve.ts'));
const { decodeSource } = await import(at('apps/c/src/pp.ts'));
const { compileRv32Image } = await import(at('apps/wasm/src/index-rv32.ts'));
const { disasm } = await import(at('packages/rv32/src/index.ts'));
const r = compileProgram([{ path: file, text: decodeSource(readFileSync(resolve(file))) }], {
  resolve: fileResolver([], { hosted: false }),
  defines: {},
  libc: null,
  passes: JSON.parse(passesJson),
});
const out = compileRv32Image(r.bytes);
const code: Uint8Array = out.assembled.bytes;
console.log(`;; ${code.length} bytes of RV32 code`);
const names = [...out.assembled.symbols].sort((a, b) => a[1] - b[1]);
console.log(`;; symbols: ${names.map(([n, a]) => `${n}@${a - out.assembled.base}`).join(" ")}`);
for (const l of disasm(code, 0)) console.log(l);
