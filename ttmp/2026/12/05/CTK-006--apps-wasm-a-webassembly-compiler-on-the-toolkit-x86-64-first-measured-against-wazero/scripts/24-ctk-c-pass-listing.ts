// 24-ctk-c-pass-listing.ts — a ctk-c listing with chosen C3 passes off, for before/after comparisons of one pass.
// ctk-c's CLI has no flag for opt.ts's PassOptions (each pass is on at -O1); this calls compileProgram directly with
// `passes` set, on a freestanding file (as -nostdlib), and prints the module as text (wat) or the trees after the passes
// (wir), as the CLI's --wat and --wir do. DEST is a scratch copy made by 23-ctk-c-scratch-c3.sh.
//
//   node --conditions=ctk-source --stack-size=4000 24-ctk-c-pass-listing.ts DEST '{"cse":false}' /abs/f.c wat|wir
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const [dest, passesJson, file, mode = 'wat'] = process.argv.slice(2);
if (!dest || !passesJson || !file) {
  console.error('usage: 24-ctk-c-pass-listing.ts DEST PASSES_JSON FILE.c [wat|wir]');
  process.exit(2);
}
const src = (p: string) => pathToFileURL(join(dest, 'apps/c/src', p)).href;
const { compileProgram, printTree } = await import(src('index.ts'));
const { fileResolver } = await import(src('resolve.ts'));
const { decodeSource } = await import(src('pp.ts'));
const { moduleText } = await import(src('wat.ts'));
const path = resolve(file);
const r = compileProgram([{ path: file, text: decodeSource(readFileSync(path)) }], {
  resolve: fileResolver([], { hosted: false }),
  defines: {},
  libc: null,
  passes: JSON.parse(passesJson),
});
for (const w of r.warnings) console.error(w);
if (mode === 'wir') for (const f of r.out.funcs) console.log(`;; ${f.name}\n${printTree(f.root)}\n`);
else console.log(moduleText(r.module, r.funcs, false));
