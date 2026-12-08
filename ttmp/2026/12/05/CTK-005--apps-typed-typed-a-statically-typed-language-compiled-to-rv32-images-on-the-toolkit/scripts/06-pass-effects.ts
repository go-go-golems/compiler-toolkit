// 06-pass-effects.ts — what each pass and pipeline does to the corpus: for each pass alone (on r0) the projects it
// changes, and for each pipeline the total IR size and image bytes against r0.
//   node --conditions=ctk-source <this> [--passes a,b] [--pipelines O1,O2] [--skip id,id]
import { readdirSync } from 'node:fs';
import { compile, readProject } from '../../../../../../apps/typed/src/project.ts';
import { optimize, PASSES } from '../../../../../../apps/typed/src/passes/pipelines.ts';
import { lower } from '../../../../../../apps/typed/src/backend/index.ts';

const arg = (n: string) => (process.argv.includes(n) ? process.argv[process.argv.indexOf(n) + 1] : undefined);
const passes = arg('--passes')?.split(',') ?? Object.keys(PASSES);
const pipelines = arg('--pipelines')?.split(',') ?? ['O1', 'O2'];
const skip = (arg('--skip') ?? 'candela,chess-search').split(',');
const dir = new URL('../../../../../../apps/typed/corpus/', import.meta.url).pathname;
const changes: Record<string, string[]> = {};
const sizes: Record<string, { values: number; bytes: number }> = { r0: { values: 0, bytes: 0 } };
for (const id of readdirSync(dir).sort()) {
  if (skip.includes(id)) continue;
  const r0 = compile(readProject(dir + id));
  sizes.r0.values += r0.fns.reduce((n, f) => n + f.size, 0);
  sizes.r0.bytes += lower(r0).image.code.length;
  for (const p of passes) {
    const { steps } = optimize(r0, [p]);
    if (steps[0].changed) (changes[p] ??= []).push(id);
  }
  for (const p of pipelines) {
    const { module } = optimize(r0, p);
    const s = (sizes[p] ??= { values: 0, bytes: 0 });
    s.values += module.fns.reduce((n, f) => n + f.size, 0);
    s.bytes += lower(module).image.code.length;
  }
}
for (const p of passes) console.log(`${p.padEnd(12)} changes ${(changes[p] ?? []).length} projects: ${(changes[p] ?? []).slice(0, 8).join(' ')}`);
for (const [p, s] of Object.entries(sizes)) console.log(`${p.padEnd(6)} ${s.values} IR values, ${s.bytes} image bytes`);
