// 23-alloc-fingerprint.ts — per-function register allocation statistics and a hash of the generated assembler for
// the benchmark modules (apps/wasm/bench/out/*.wasm, from bench/build.ts) and any other .wasm given, with the
// x86-64 backend, default and checked builds. For checking that an allocator change leaves the code it produced
// before unchanged: run before and after, then diff the two outputs. Run from a compiler-toolkit worktree's root:
//   node --conditions=ctk-source --stack-size=4000 <this file> [FILE.wasm …] > out.txt
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const root = process.cwd();
const { compileWasm } = await import(pathToFileURL(resolve(root, 'apps/wasm/src/backend/compile.ts')).href);
const dir = resolve(root, 'apps/wasm/bench/out');
const files = [
  ...readdirSync(dir).filter(f => f.endsWith('.wasm')).sort().map(f => join(dir, f)),
  ...process.argv.slice(2),
];
for (const f of files) {
  const bytes = new Uint8Array(readFileSync(f));
  for (const checked of [false, true]) {
    const tag = `${f.split('/').pop()} ${checked ? 'checked' : 'default'}`;
    try {
      const c = compileWasm(bytes, { name: 'm', checked, cExports: true, initSymbol: 'bench_init' });
      const h = createHash('sha256').update(c.asm).digest('hex').slice(0, 16);
      console.log(`${tag}: asm ${h}`);
      for (const s of c.stats)
        console.log(`  ${s.name}: ${s.values} values, ${s.alloc.rounds} rounds, ${s.alloc.spilled} spilled, ${s.slots} slots, ${s.alloc.coalesced}/${s.alloc.moves} moves`);
    } catch (e) {
      console.log(`${tag}: THROWS ${(e as Error).message.split('\n')[0]}`);
    }
  }
}
