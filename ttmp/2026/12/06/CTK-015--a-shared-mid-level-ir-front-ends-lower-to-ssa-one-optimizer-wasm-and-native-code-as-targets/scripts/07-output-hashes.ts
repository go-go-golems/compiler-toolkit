// 07-output-hashes.ts — a diagnostic for phase 1 (not a gate: the gates are correct output): what each backend makes
// of a set of modules, as one sha256 per module and target, so two trees can be compared (`diff` of the outputs).
//
//   node --conditions=ctk-source 07-output-hashes.ts TREE MODULE.wasm…
//
// TREE is a checkout of the repository (apps/wasm/src/... is loaded from there, so a tree from before packages/mid
// works too). Targets: the IR after translation (printed), x86-64 and AArch64 assembler text (plain and --checked),
// and the RV32 image's bytes. A module a target refuses prints its error's first line instead of a hash. The modules
// are only parsed and compiled, never run.

import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { basename, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const [tree, ...files] = process.argv.slice(2);
if (!tree || !files.length) {
  process.stderr.write('usage: 07-output-hashes.ts TREE MODULE.wasm…\n');
  process.exit(2);
}
const load = (p: string) => import(pathToFileURL(resolve(tree, p)).href);
const { compileWasm } = await load('apps/wasm/src/backend/compile.ts');
const { compileRv32Image } = await load('apps/wasm/src/backend/rv32/compile.ts');
const { compile } = await load('apps/wasm/src/runtime.ts');

const sha = (x: string | Uint8Array) => createHash('sha256').update(x).digest('hex').slice(0, 16);
const attempt = (f: () => string | Uint8Array): string => {
  try {
    return sha(f());
  } catch (e) {
    return `error: ${String((e as Error).message).split('\n')[0]}`;
  }
};

for (const file of files) {
  const bytes = new Uint8Array(readFileSync(file));
  const name = basename(file);
  const out: Record<string, string> = {
    ir: attempt(() => String(compile(bytes).ir)),
    x64: attempt(() => compileWasm(bytes).asm),
    'x64-checked': attempt(() => compileWasm(bytes, { checked: true }).asm),
    a64: attempt(() => compileWasm(bytes, { target: 'a64' }).asm),
    'a64-checked': attempt(() => compileWasm(bytes, { target: 'a64', checked: true }).asm),
    rv32: attempt(() => compileRv32Image(bytes).image),
  };
  for (const [k, v] of Object.entries(out)) console.log(`${name} ${k} ${v}`);
}
