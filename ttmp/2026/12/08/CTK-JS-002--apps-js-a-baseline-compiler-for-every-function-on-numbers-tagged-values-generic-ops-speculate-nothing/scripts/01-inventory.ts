// 01-inventory.ts — the ign ops of every corpus function, and which are int32 functions (CTK-JS-002 design-doc/02 §2).
// Run from apps/js: node --conditions=ctk-source ../../ttmp/2026/12/08/CTK-JS-002--*/scripts/01-inventory.ts
import { readdirSync, readFileSync } from 'node:fs';
import { importProgram, translate, integerFunctions } from '../../../../../../apps/js/src/index.ts';
const dir = new URL("../../../../../../apps/js/corpus/", import.meta.url).pathname;
for (const f of readdirSync(dir).filter(f => f.endsWith('.listing')).sort()) {
  const { module, skipped } = translate(importProgram(readFileSync(dir + f, 'utf8')));
  const ints = integerFunctions(module);
  console.log(`== ${f} skipped=${skipped.length}`);
  for (const fn of module.fns) {
    const kinds = new Set(fn.values().map((v: any) => v.kind === 'oddball' ? `oddball:${v.attrs.which}` : v.kind === 'num' ? `num:${v.attrs.value}` : v.kind));
    console.log(`  ${fn.name}${ints.typed.has(fn.name) ? ' [int32]' : ''}: ${[...kinds].filter(k => !['arg','jump','br','ret'].includes(k)).join(' ')}`);
  }
}
