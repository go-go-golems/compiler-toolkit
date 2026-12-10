// 08-bench-native-optimizer.ts — CTK-JS-016: does tools/bench-js's native build run mid's optimizer? It compiles a
// kernel as bench-js's buildJs does for `ours` (compileNative on compileWhole's mid, tools/bench-js/js.ts:201) and as
// runWhole does for its native engine (optimizeMid first, apps/js/src/engines.ts:37-46), and prints for each the mid
// values the backend received and the call instructions in the assembler text.
//
//   node --conditions=ctk-source 08-bench-native-optimizer.ts KERNEL N
import { readFileSync, writeFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { compileMid } from '@go-go-golems/ctk-backend';
import { WASM3, optimizeMid } from '@go-go-golems/ctk-mid';
import { hostTarget } from '@go-go-golems/ctk-wasm/native';
import { capture, compileWhole, importProgram, translate } from '@go-go-golems/ctk-js';

const [kernel, n] = process.argv.slice(2);
const dir = mkdtempSync(join(tmpdir(), 'ctk-js-016-opt-'));
const file = join(dir, `${kernel}-${n}.js`);
writeFileSync(file, `const N = ${n};\n${readFileSync(new URL(`../../../../../../apps/js/bench/${kernel}.js`, import.meta.url), 'utf8')}`);
const cap = capture(file);
const p = compileWhole(translate(importProgram(cap.listing, readFileSync(file, 'utf8'))).module);
for (const [label, optimize] of [['bench-js ours (no optimizeMid)', false], ['runWhole native (optimizeMid)', true]] as const) {
  const ir = p.ir.clone();
  if (optimize) optimizeMid(ir);
  const values = ir.fns.reduce((k, f) => k + f.size, 0);
  const asm = compileMid(p.shell, ir, { target: hostTarget(), features: WASM3 }).asm;
  const calls = asm.split('\n').filter(l => /^\s+call\s/.test(l)).length;
  console.log(`${label}: ${values} mid values, ${asm.split('\n').length} lines of assembler, ${calls} call instructions`);
  // the kernel's own functions (#direct versions): their values and the calls left in them
  for (const f of ir.fns.filter(f => f.name.endsWith('#direct')))
    console.log(`  ${f.name}: ${f.size} values, ${f.values().filter(v => v.kind === 'call' || v.kind === 'call_indirect').length} calls`);
}
