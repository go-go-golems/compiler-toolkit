// 01-output-hashes.ts — a diagnostic for CTK-021 (not a gate: the gates are correct output): what each backend makes
// of a set of modules, one sha256 per module and target, so the tree before the move (8bd378d) and after it can be
// compared with `diff`. CTK-015's scripts/07-output-hashes.ts, loading either layout.
//
//   node --conditions=ctk-source 01-output-hashes.ts TREE MODULE.wasm…   (run with TREE's node_modules reachable)
//
// TREE is a checkout: apps/wasm/src/backend/… before the move, apps/wasm/src/compile.ts and src/rv32/compile.ts after
// it. Targets: x86-64 and AArch64 assembler text (plain and --checked), the RV32 image's bytes, and the module after
// the structurizer's round trip. A module a target refuses prints its error's first line instead of a hash.

import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { basename, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const [tree, ...files] = process.argv.slice(2);
if (!tree || !files.length) {
  process.stderr.write('usage: 01-output-hashes.ts TREE MODULE.wasm…\n');
  process.exit(2);
}
const load = (p: string) => import(pathToFileURL(resolve(tree, p)).href);
const before = existsSync(resolve(tree, 'apps/wasm/src/backend/compile.ts'));
const { compileWasm } = await load(before ? 'apps/wasm/src/backend/compile.ts' : 'apps/wasm/src/compile.ts');
const { compileRv32Image } = await load(before ? 'apps/wasm/src/backend/rv32/compile.ts' : 'apps/wasm/src/rv32/compile.ts');
const { roundTrip } = await load(before ? 'apps/wasm/src/backend/wasm/pipeline.ts' : 'apps/wasm/src/compile.ts');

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
    x64: attempt(() => compileWasm(bytes).asm),
    'x64-checked': attempt(() => compileWasm(bytes, { checked: true }).asm),
    a64: attempt(() => compileWasm(bytes, { target: 'a64' }).asm),
    'a64-checked': attempt(() => compileWasm(bytes, { target: 'a64', checked: true }).asm),
    rv32: attempt(() => compileRv32Image(bytes).image),
    rt: attempt(() => roundTrip(bytes).bytes),
  };
  for (const [k, v] of Object.entries(out)) console.log(`${name} ${k} ${v}`);
}
