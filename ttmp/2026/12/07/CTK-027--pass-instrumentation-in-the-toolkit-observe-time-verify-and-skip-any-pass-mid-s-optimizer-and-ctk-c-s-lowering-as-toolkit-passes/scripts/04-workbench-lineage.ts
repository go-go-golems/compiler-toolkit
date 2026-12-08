// 04-workbench-lineage.ts — what the workbench's Lineage view gets for the values of a function of an example project
// (the adapter's lineage(): v.history() and v.trace()), and the steps of its trace. Run from the repo root:
//   node --conditions=ctk-source --stack-size=4000 ttmp/2026/12/07/CTK-027--*/scripts/04-workbench-lineage.ts [example] [function]
import { buildLibcPack } from '../../../../../../apps/workbench/build/libc-pack.ts';
import { gatherExamples } from '../../../../../../apps/workbench/build/projects.ts';
import { ctkAdapter } from '../../../../../../apps/workbench/src/ctk.ts';

const [id = 'loops', fn = 'sum_squares'] = process.argv.slice(2);
const ex = gatherExamples().find(e => e.spec.id === id)!;
const a = ctkAdapter({ libc: buildLibcPack() });
const sum = await a.compile(ex.files, { ...ex.spec.compile, trace: [fn] }, () => {});
const steps = sum.trace.functions[fn];
console.log(`${fn}: ${steps.length} steps:`, steps.map(s => `${s.group}/${s.stage}${s.changed ? '*' : ''}`).join(' '));
const last = [...steps].reverse().find(s => s.ir)!.ir!;
for (const l of last.lines.filter(l => l.ref)) {
  const L = await a.lineage('mid', fn, l.ref!);
  console.log(`${l.text.trim().padEnd(44)} ${L.history.join('; ')}`);
}
