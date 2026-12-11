// 07-and-asm.ts (Track B) — f(a, b) = (a < 5 && b > 7) ? 1 : 2 as Wasm, compiled for x86-64 and AArch64 with the split off and on;
// prints each function's assembler (output: sources/07-and-asm.txt). Run from apps/wasm: node --conditions=ctk-source $T/scripts/07-and-asm.ts
import { compileWasm } from '../../../../../../apps/wasm/src/compile.ts';
import { I, wasm } from '../../../../../../apps/wasm/test/asm.ts';
// f(a, b) = (a < 5 && b > 7) ? 1 : 2
const body = [...I.get(0), ...I.i32(5), ...I['i32.lt_s'], ...I.get(1), ...I.i32(7), 0x4a, ...I['i32.and'], ...I.if('i32'), ...I.i32(1), ...I.else, ...I.i32(2), ...I.end];
const bytes = wasm({ types: [[['i32', 'i32'], ['i32']]], funcs: [{ type: 0, export: 'f', body: [body] }] });
for (const target of ['x64', 'a64'] as const) for (const s of [false, true]) {
  const asm = compileWasm(bytes, { target, splitBranches: s }).asm.split('\n');
  const i = asm.findIndex(l => l.startsWith('__ctkw_f0:'));
  console.log(`--- ${target} split=${s}`); console.log(asm.slice(i, asm.findIndex((l, k) => k > i && /^__ctkw_a0:/.test(l))).join('\n'));
}
