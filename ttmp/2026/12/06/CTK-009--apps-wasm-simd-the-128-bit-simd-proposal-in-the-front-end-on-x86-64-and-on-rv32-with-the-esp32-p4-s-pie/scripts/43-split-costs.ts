// 43-split-costs.ts — CTK-009 S4: what S3's split costs per SIMD instruction on RV32, statically: the instructions of
// each function of the SIMD test harness's module (apps/wasm/test/simd-harness.ts: one function per instruction, lane
// index, shift count or memarg offset), compiled by compileRv32Image as the benchmarks are, without the final `ret`.
// v128 arguments arrive in a0-a7 (four words each) and a v128 result leaves in a0-a3, so moves that only reshuffle
// registers for the ABI count too (an extract_lane is one `mv` here, nothing inside a function).
//
//   node --conditions=ctk-source 43-split-costs.ts [--only REGEX] [--list]
import type { Inst } from '@go-go-golems/rv32';
import { fns, MODULE } from '../../../../../../apps/wasm/test/simd-harness.ts';
import { compileRv32Image } from '../../../../../../apps/wasm/src/backend/rv32/compile.ts';

const argv = process.argv.slice(2);
const only = argv.includes('--only') ? new RegExp(argv[argv.indexOf('--only') + 1]!) : null;
const list = argv.includes('--list');
const out = compileRv32Image(MODULE);
for (let j = 0; j < fns.length; j++) {
  const f = fns[j]!;
  if (only && !only.test(f.export)) continue;
  const code = out.funcs[j]!.code.filter((l): l is Inst => 'op' in l);
  const last = code[code.length - 1];
  const body = last && (last.op === 'ret' || (last.op === 'jalr' && last.rd === 0 && last.rs1 === 1)) ? code.slice(0, -1) : code;
  const ops = new Map<string, number>();
  for (const i of body) ops.set(i.op, (ops.get(i.op) ?? 0) + 1);
  console.log(`${f.export.padEnd(34)} ${String(body.length).padStart(4)}  ${[...ops].map(([k, v]) => (v > 1 ? `${k}x${v}` : k)).join(' ')}`);
  if (list) for (const i of body) console.log(`      ${JSON.stringify(i)}`);
}
