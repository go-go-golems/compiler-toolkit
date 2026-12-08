// CTK-004 script 02: compare the port's outputs with the workbench reference that script 01 wrote, and (with
// --fixture) write the compact fixture the app's tests read: per program, config and function, the sha256 and length
// of the CUDA unit, its manifest, and the sha256 of the optimized module's canonical JSON.
// Usage: node --conditions=ctk-source 02-compare-reference.ts <ref dir> [--fixture <out.json>] [--diff <prog/fn.config>]
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { compile } from '../../../../../../apps/tensor/src/index.ts';
import { moduleModel } from '../../../../../../apps/tensor/src/ir.ts';
import { CONFIGS, canonical } from '../../../../../../apps/tensor/test/reference.ts';

const args = process.argv.slice(2);
const ref = args[0];
const fixtureAt = args.includes('--fixture') ? args[args.indexOf('--fixture') + 1] : undefined;
const diffOf = args.includes('--diff') ? args[args.indexOf('--diff') + 1] : undefined;
const sha = (s: string) => createHash('sha256').update(s).digest('hex');
const fixture: Record<string, unknown> = {};
let same = 0,
  differ = 0;
for (const program of readdirSync(ref).sort()) {
  const reference = JSON.parse(readFileSync(join(ref, program, 'reference.json'), 'utf8'));
  const sourceFile = program === 'schedule-features' ? 'schedule-features.tix' : `${program}.tix`;
  const source = readFileSync(new URL(`../../../../../../apps/tensor/corpus/${sourceFile}`, import.meta.url), 'utf8');
  const entry: Record<string, unknown> = {};
  for (const [config, { passes, options }] of Object.entries(reference) as [string, any][]) {
    const fns: Record<string, unknown> = {};
    const mine = CONFIGS[config];
    if (JSON.stringify(mine.passes) !== JSON.stringify(passes)) throw Error(`${config}: the passes differ`);
    const theirsModule = canonical(reference[config].module);
    for (const fn of Object.keys(reference[config].fns)) {
      const theirs = readFileSync(join(ref, program, `${fn}.${config}.cu`), 'utf8');
      const g = compile(source, { passes: mine.passes, fn, plan: mine.plan });
      const cuda = g.get('cuda');
      const moduleSame = canonical(moduleModel(g.get('optimized'))) === theirsModule;
      const manifestSame = canonical(cuda.kernels) === canonical(reference[config].fns[fn].kernels);
      const ok = cuda.source === theirs && moduleSame && manifestSame;
      ok ? same++ : differ++;
      if (!ok) console.log(`${program}/${fn}.${config}: source ${cuda.source === theirs} module ${moduleSame} manifest ${manifestSame}`);
      if (diffOf === `${program}/${fn}.${config}`) {
        writeFileSync('/tmp/claude-1000/s/143966256292/scratchpad/mine.cu', cuda.source);
        writeFileSync('/tmp/claude-1000/s/143966256292/scratchpad/theirs.cu', theirs);
      }
      fns[fn] = { sha256: sha(theirs), bytes: theirs.length, kernels: reference[config].fns[fn].kernels };
    }
    entry[config] = { module: sha(theirsModule), fns };
    void options;
  }
  fixture[program] = entry;
}
console.log(`identical ${same}, different ${differ}`);
if (fixtureAt) writeFileSync(fixtureAt, JSON.stringify(fixture, null, 1) + '\n');
