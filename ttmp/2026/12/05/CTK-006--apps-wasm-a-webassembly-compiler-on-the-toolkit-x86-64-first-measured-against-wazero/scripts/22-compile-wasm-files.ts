// 22-compile-wasm-files.ts — compile .wasm files with apps/wasm's x86-64 backend (default and checked builds) and,
// when the tree has it, the RV32 backend (compileRv32Image), and print whether each compile succeeds. For reproducing
// backend crashes on modules from other producers (ctk-c). Run from a compiler-toolkit worktree's root:
//   node --conditions=ctk-source --stack-size=4000 <this file> FILE.wasm …
import { readFileSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const root = process.cwd();
const { compileWasm } = await import(pathToFileURL(resolve(root, 'apps/wasm/src/backend/compile.ts')).href);
const rv32Path = resolve(root, 'apps/wasm/src/backend/rv32/compile.ts');
const rv32 = existsSync(rv32Path) ? await import(pathToFileURL(rv32Path).href) : null;
for (const f of process.argv.slice(2)) {
  const bytes = new Uint8Array(readFileSync(f));
  const tries: [string, () => unknown][] = [
    ['x64', () => compileWasm(bytes, { name: f })],
    ['x64 checked', () => compileWasm(bytes, { name: f, checked: true })],
  ];
  if (rv32?.compileRv32Image) tries.push(['rv32', () => rv32.compileRv32Image(bytes)]);
  for (const [what, run] of tries) {
    try { run(); console.log(`${f.split('/').pop()}  ${what}: ok`); }
    catch (e) { console.log(`${f.split('/').pop()}  ${what}: THROWS ${(e as Error).message.split('\n')[0]}`); }
  }
}
