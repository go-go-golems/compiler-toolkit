// 04-v128-consts-in-loops.ts — CTK-013: every v128.const defined inside a loop of a module (clang's -msimd128 output),
// with its loop's size and whether the constant is used outside the loop: what x64/hoist.ts would move.
//   node --conditions=ctk-source ttmp/.../scripts/04-v128-consts-in-loops.ts FILE.wasm …
import { readFileSync } from 'node:fs';
import { tk } from '@go-go-golems/compiler-toolkit';
import { compile } from '../../../../../../apps/wasm/src/runtime.ts';
for (const file of process.argv.slice(2)) {
  const c = compile(new Uint8Array(readFileSync(file)));
  for (const fn of c.ir.fns as any[]) {
    const loops = tk.std.loops(fn);
    for (const v of fn.values() as any[]) {
      if (v.kind !== 'v128.const') continue;
      const L = loops.of(v.block);
      if (!L) continue;
      const n = L.values().length;
      const vx = L.values().filter((x: any) => x.type === 'v128' || x.type === 'f64' || x.type === 'f32').length;
      const outside = v.uses.some((u: any) => !L.contains(u));
      console.log(file.split('/').pop(), fn.name, v.ref, 'loop', L.header.name, 'blocks', L.body.length, 'values', n, 'xmm values', vx, 'used outside', outside, 'preheader', !!L.preheader);
    }
  }
}
