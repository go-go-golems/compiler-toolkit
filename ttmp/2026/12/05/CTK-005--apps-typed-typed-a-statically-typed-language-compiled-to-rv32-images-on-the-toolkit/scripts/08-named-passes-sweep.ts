// 08-named-passes-sweep.ts — every corpus project but Candela through each named pass alone on r0 (diary log/03):
// whether the pass changed the project, the tree invariants, the optimized program against r0 (evaluator, 40 cases
// per function) and the image against the evaluator. Prints one line per (project, pass) that changed or failed, then
// totals; exits 1 on any failure.
//
//   cd apps/typed && node --conditions=ctk-source ../../ttmp/2026/12/05/CTK-005--*/scripts/08-named-passes-sweep.ts \
//     [--passes sccp,pe] [--only id,id]
//
// A pass given as `a:b:c` runs those passes in turn (e.g. `pe:promote:webs`); `changed` is then the last one's.

import { readdirSync } from 'node:fs';
import { resolve } from 'node:path';
const app = resolve(process.cwd());
const { compile, readProject } = await import(app + '/src/project.ts');
const { optimize } = await import(app + '/src/passes/pipelines.ts');
const { checkTrees } = await import(app + '/src/passes/pass.ts');
const { lower } = await import(app + '/src/backend/index.ts');
const { imageAgrees, programAgrees } = await import(app + '/src/check.ts');
const { peLog } = await import(app + '/src/passes/named.ts');

const arg = (n: string) => {
  const i = process.argv.indexOf(n);
  return i < 0 ? undefined : process.argv[i + 1];
};
const passes = (arg('--passes') ?? 'sccp,pe,specialize,promote,webs,bcm,dfe').split(',');
const only = arg('--only')?.split(',');
const corpus = app + '/corpus/';
let failed = 0;
const changed: Record<string, string[]> = Object.fromEntries(passes.map(p => [p, []]));
for (const id of readdirSync(corpus).sort()) {
  if (id === 'candela' || (only && !only.includes(id))) continue;
  const r0 = compile(readProject(corpus + id));
  for (const pass of passes) {
    const t0 = performance.now();
    let line = '';
    try {
      const { module: after, steps: all } = optimize(r0, pass.split(':'));
      const steps = all.slice(-1);
      const arrays = after.fns.filter((f: any) => f.meta.sig.arrayBytes).length;
      const trees = checkTrees(after);
      const prog = programAgrees(r0, after);
      const img = imageAgrees(after, lower(after).image);
      const bad = trees.length + prog.failures.length + img.failures.length;
      if (steps[0].changed) changed[pass].push(id);
      if (bad) failed++;
      if (steps[0].changed || bad)
        line = `${id.padEnd(16)} ${pass.padEnd(10)} ${steps[0].changed ? 'changed' : 'same   '} trees ${trees.length} program ${prog.agree}/${prog.cases} (${prog.inconclusive} inc) image ${img.agree}/${img.cases} (${img.inconclusive} inc) frame-array fns ${arrays} fns ${after.fns.length} ${(performance.now() - t0).toFixed(0)} ms` +
          [...trees.slice(0, 3), ...prog.failures.slice(0, 3), ...img.failures.slice(0, 3)].map(x => '\n    ' + x).join('') +
          (pass === 'pe' ? peLog.map((r: any) => '\n    pe: ' + (typeof r === 'string' ? r : `${r.fn} ${r.variants} variants, ${r.statements}/${r.budget} statements`)).join('') : '');
    } catch (e) {
      failed++;
      line = `${id.padEnd(16)} ${pass.padEnd(10)} THREW ${(e as Error).stack?.split('\n').slice(0, 4).join('\n    ')}`;
    }
    if (line) console.log(line);
  }
}
for (const p of passes) console.log(`${p}: changed ${changed[p].length} projects: ${changed[p].join(' ')}`);
console.log(failed ? `${failed} failures` : 'no failures');
process.exitCode = failed ? 1 : 0;
