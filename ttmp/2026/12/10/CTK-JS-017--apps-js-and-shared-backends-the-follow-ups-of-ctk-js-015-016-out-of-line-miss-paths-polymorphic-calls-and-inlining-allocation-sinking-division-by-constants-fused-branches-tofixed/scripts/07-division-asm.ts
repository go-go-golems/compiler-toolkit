// 07-division-asm.ts — CTK-JS-017 Track A: the machine code of a division by a constant after mid's rule (A4), on
// x86-64 and AArch64, for a few Wasm functions `x op d`. Run from apps/wasm (its node_modules resolve the packages):
//   cd apps/wasm && node --conditions=ctk-source ../../$T/scripts/07-division-asm.ts
import { simplifyFunction, WASM2 } from '@go-go-golems/ctk-mid';
import { compileMid } from '@go-go-golems/ctk-backend';
import { decode } from '../../../../../../apps/wasm/src/binary.ts';
import { validate } from '../../../../../../apps/wasm/src/validate.ts';
import { translate } from '../../../../../../apps/wasm/src/translate.ts';
import { I, wasm } from '../../../../../../apps/wasm/test/asm.ts';

const F = [
  { name: 'u32_div_10', w: 'i32', op: 0x6e, d: 10n },
  { name: 's32_div_7', w: 'i32', op: 0x6d, d: 7n },
  { name: 'u64_div_7', w: 'i64', op: 0x80, d: 7n },
  { name: 's64_rem_10', w: 'i64', op: 0x81, d: 10n },
];
const bytes = wasm({
  types: [[['i32'], ['i32']], [['i64'], ['i64']]],
  funcs: F.map(f => ({ type: f.w === 'i32' ? 0 : 1, export: f.name, body: [[...I.get(0), ...(f.w === 'i32' ? I.i32(Number(f.d)) : I.i64(f.d)), f.op]] })),
  memory: 1,
});
for (const target of ['x64', 'a64'] as const) {
  const m = decode(bytes, { features: WASM2 });
  validate(m, WASM2);
  const ir = translate(m, WASM2, { unwind: false });
  for (const f of ir.fns as any[]) simplifyFunction(f);
  console.log(`==== ${target}`);
  console.log(compileMid(m, ir, { target, verify: true }).asm);
}
