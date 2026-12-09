// 02-coverage.ts — CTK-JS-002's coverage report: for every corpus program, its functions, how many have an int32 version
// (the int32 policy, as before CTK-JS-002), how many have a generic version (the speculate-nothing policy), how many are
// refused, and the reasons, grouped by kind. Run from apps/js:
//   node --conditions=ctk-source ../../ttmp/2026/12/08/CTK-JS-002--*/scripts/02-coverage.ts
import { readdirSync, readFileSync } from 'node:fs';
import { importProgram, lowerProgram, translate } from '../../../../../../apps/js/src/index.ts';
const dir = new URL('../../../../../../apps/js/corpus/', import.meta.url).pathname;
const total = { functions: 0, int32: 0, generic: 0, refused: 0 };
const reasons = new Map<string, number>();
console.log('| program | functions | int32 | generic | refused |\n|---|---:|---:|---:|---:|');
for (const f of readdirSync(dir).filter(f => f.endsWith('.listing')).sort()) {
  const { module } = translate(importProgram(readFileSync(dir + f, 'utf8')));
  const p = lowerProgram(module);
  const row = { functions: module.fns.length, int32: 0, generic: p.functions.size, refused: 0 };
  for (const fn of module.fns) {
    if (p.functions.get(fn.name)?.int32) row.int32++;
    if (!p.functions.has(fn.name)) {
      row.refused++;
      const why = p.rejected.generic.get(fn.name)!.replace(/^\S+@\d+ [^:]*: /, '').replace(/calls \S+,/, 'calls a function');
      reasons.set(why, (reasons.get(why) ?? 0) + 1);
    }
  }
  for (const k of Object.keys(total) as (keyof typeof total)[]) total[k] += row[k];
  console.log(`| ${f.replace('.listing', '.js')} | ${row.functions} | ${row.int32} | ${row.generic} | ${row.refused} |`);
}
console.log(`| **all** | ${total.functions} | ${total.int32} | ${total.generic} | ${total.refused} |\n\n| refused because | functions |\n|---|---:|`);
for (const [why, n] of [...reasons].sort((a, b) => b[1] - a[1])) console.log(`| ${why} | ${n} |`);
