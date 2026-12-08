// 20-count-legalized-values.ts — legalize every spec module that compiles (v1 and v2 without SIMD) up to a stage and
// count what is left: values before and after, value types, any i64./f64. op, and the target ops.
//   node --conditions=ctk-source ttmp/2026/12/05/CTK-007--…/scripts/20-count-legalized-values.ts [copy|i64|f64|f32|div|bits]
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { specDir } from '../../../../../../apps/wasm/src/spec/runner.ts';
import { compile } from '../../../../../../apps/wasm/src/runtime.ts';
import { WASM1, WASM2 } from '../../../../../../apps/wasm/src/module.ts';
import { legalize } from '../../../../../../apps/wasm/src/rv32/legalize.ts';
import type { Stage } from '../../../../../../apps/wasm/src/rv32/legalize.ts';

const stage = process.argv[2] as Stage | undefined; // default: every stage
const kinds = new Map<string, number>(),
  types = new Map<string, number>();
let before = 0,
  after = 0,
  mods = 0;
for (const suite of ['v1', 'v2'] as const) {
  const dir = specDir(suite);
  for (const f of readdirSync(dir).filter(f => f.endsWith('.wasm') && !f.startsWith('simd'))) {
    let c;
    try {
      c = compile(new Uint8Array(readFileSync(join(dir, f))), suite === 'v1' ? WASM1 : WASM2);
    } catch {
      continue; // the modules the scripts expect to be refused
    }
    mods++;
    before += c.ir.size;
    const m = legalize(c.ir, { upTo: stage });
    after += m.size;
    for (const fn of m.fns)
      for (const v of fn.values()) {
        kinds.set(v.kind, (kinds.get(v.kind) ?? 0) + 1);
        const t = String((v as any).type);
        types.set(t, (types.get(t) ?? 0) + 1);
      }
  }
}
console.log(`${mods} modules, ${before} values before, ${after} after`);
console.log('types:', [...types].sort().map(([k, n]) => `${k} ${n}`).join(', '));
console.log('i64/f64 kinds:', [...kinds].filter(([k]) => /^(i64|f64)\./.test(k)).map(([k, n]) => `${k} ${n}`).join(', '));
const target = /^(rv\.|trap_if|helper|pair|global\..*_pair|f64\.(split|join))/;
console.log('target kinds:', [...kinds].filter(([k]) => target.test(k)).map(([k, n]) => `${k} ${n}`).join(', '));
