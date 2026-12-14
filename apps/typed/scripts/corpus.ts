// corpus.ts — the long check (`npm run test:corpus`): every project of the corpus, Candela included, under each
// pipeline given (default: r0, O2, speed): the pipeline keeps the meaning (the optimized program against r0 on 40
// cases per function, by the evaluator), and the image agrees with the evaluator. Also r0 against the workbench's
// evaluator (test/fixtures/reference-r0.json). Exits 1 on any failure.
//
//   node --conditions=ctk-source scripts/corpus.ts [--pipelines r0,O2,speed] [--only id,id] [--skip id,id]
//
// A pipeline that is not a name of PIPELINES is a list of passes joined by ':' (`--pipelines licm,cfg:lvn`). The tree
// invariants (checkTrees) are checked after each pipeline.

import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { compile } from '../src/project.ts';
import { readProject } from '../src/read-project.ts';
import { optimize, PIPELINES, sequence } from '../src/passes/pipelines.ts';
import { checkTrees } from '../src/passes/pass.ts';
import { lower } from '../src/backend/index.ts';
import { imageAgrees, programAgrees } from '../src/check.ts';
import { fnDigest } from '../src/reference.ts';

const arg = (name: string) => {
  const i = process.argv.indexOf(name);
  return i < 0 ? undefined : process.argv[i + 1];
};
const pipelines = (arg('--pipelines') ?? 'r0,O2,speed').split(',');
const only = arg('--only')?.split(',');
const skip = arg('--skip')?.split(',') ?? [];
const corpus = fileURLToPath(new URL('../corpus/', import.meta.url));
const reference = JSON.parse(readFileSync(new URL('../test/fixtures/reference-r0.json', import.meta.url), 'utf8'));
let failed = 0;
const totals: Record<string, { projects: number; cases: number; agree: number; inconclusive: number; instructions: number; bytes: number }> = {};
for (const id of readdirSync(corpus).sort()) {
  if ((only && !only.includes(id)) || skip.includes(id)) continue;
  const t0 = performance.now();
  const r0 = compile(readProject(corpus + id));
  const notes: string[] = [];
  let bad = 0;
  for (const f of r0.fns) {
    const d = fnDigest(r0, f.name);
    if (JSON.stringify(d) !== JSON.stringify(reference[id]?.[f.name])) {
      bad++;
      if (bad < 3) notes.push(`r0 ${f.name} differs from the workbench's evaluator`);
    }
  }
  for (const p of pipelines) {
    const t = (totals[p] ??= { projects: 0, cases: 0, agree: 0, inconclusive: 0, instructions: 0, bytes: 0 });
    try {
      const { module } = optimize(r0, PIPELINES.get(p) ?? sequence(...p.split(':')));
      for (const x of checkTrees(module).slice(0, 3)) {
        bad++;
        notes.push(`${p} trees: ${x}`);
      }
      const kept = p === 'r0' ? null : programAgrees(r0, module);
      const { image } = lower(module);
      const img = imageAgrees(module, image);
      t.instructions += img.instructions ?? 0;
      t.bytes += image.code.length;
      t.projects++;
      t.cases += img.cases;
      t.agree += img.agree;
      t.inconclusive += img.inconclusive;
      for (const x of [...(kept?.failures ?? []).map(s => `${p} meaning: ${s}`), ...img.failures.map(s => `${p} image: ${s}`)]) {
        bad++;
        notes.push(x);
      }
    } catch (e) {
      bad++;
      notes.push(`${p}: ${(e as Error).message}`);
    }
  }
  if (bad) failed++;
  console.log(`${bad ? 'FAIL' : 'ok  '} ${id.padEnd(16)} ${r0.fns.length} fns  ${((performance.now() - t0) / 1000).toFixed(1)} s`);
  for (const n of notes.slice(0, 6)) console.log('     ' + n);
}
for (const [p, t] of Object.entries(totals))
  console.log(
    `${p}: ${t.projects} projects, ${t.agree} cases agree, ${t.inconclusive} inconclusive, of ${t.cases}; ` +
      `${t.bytes} image bytes, ${t.instructions} instructions run`,
  );
process.exitCode = failed ? 1 : 0;
