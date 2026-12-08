// CTK-004 script 01: reference outputs from the compiler-workbench's built Tix compiler (dist/), for the port to
// match. Usage: node 01-workbench-reference.mjs <workbench checkout> <output dir>
// For each corpus program and each function of the schedule-features fixture, and each configuration below, it
// writes <out>/<program>/<config>.cu (the CUDA translation unit), and one <out>/<program>/reference.json with the
// manifests and the Tix module after the passes of each configuration.
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const [wb, out] = process.argv.slice(2);
if (!wb || !out) throw Error('usage: node 01-workbench-reference.mjs <workbench> <out>');
const imp = p => import(pathToFileURL(join(wb, 'dist', p)).href);
const { compileTix, optimizeTix, lowerTixCuda } = await imp('tensor/index.js');
const { splitKPass, splitMaxPass } = await imp('tensor/split-k.js');
const { contractPass } = await imp('tensor/passes.js');
const { applyTransformationSync } = await imp('framework/index.js');

const programs = [];
for (const name of readdirSync(join(wb, 'corpus/tensor')).sort())
  programs.push({ name, source: readFileSync(join(wb, 'corpus/tensor', name, 'main.tix'), 'utf8'), fns: [name] });
const features = readFileSync(join(wb, 'tests/tensor/fixtures/schedule-features.tix'), 'utf8');
programs.push({ name: 'schedule-features', source: features, fns: compileTix(features).current.value.functions.map(f => f.name) });

const gate = p => ({ origin: p.origin, toleranceRule: 'running' });
const apply = (p, pass, current, params) =>
  applyTransformationSync(pass, current, { ...(params && { params }), inputs: gate(p) }).artifact;
const configs = {
  stage2: { passes: [], options: { fuse: false } },
  fused: { passes: [], options: {} },
  'unfused-tiled': { passes: [], options: { schedule: { fusion: 'unfused' } } },
  'fused-untiled': { passes: [], options: { schedule: { loops: 'none' } } },
  'inline-split-sum': { passes: ['inline', 'split-sum'], options: {} },
  'inline-split-sum-stage2': { passes: ['inline', 'split-sum'], options: { fuse: false } },
  contract: { passes: ['contract'], options: {} },
  'split-k4': { passes: ['split-k:4', 'split-max:4'], options: { split: true } },
  'split-k4-unsplit-schedule': { passes: ['split-k:4', 'split-max:4'], options: {} },
  'contract-split-k4': { passes: ['contract', 'split-k:4'], options: { split: true } },
};
function run(p, passes) {
  let current = p.current;
  const named = passes.filter(x => x === 'inline' || x === 'split-sum');
  if (named.length) current = optimizeTix(p, named).program.current;
  for (const x of passes) {
    if (x === 'contract') current = apply(p, contractPass, current);
    else if (x.startsWith('split-k:')) current = apply(p, splitKPass, current, { width: Number(x.slice(8)) });
    else if (x.startsWith('split-max:')) current = apply(p, splitMaxPass, current, { width: Number(x.slice(10)) });
  }
  return { origin: p.origin, current };
}
for (const prog of programs) {
  const dir = join(out, prog.name);
  mkdirSync(dir, { recursive: true });
  const reference = {};
  const p = compileTix(prog.source);
  for (const [config, { passes, options }] of Object.entries(configs)) {
    const q = run(p, passes);
    reference[config] = { passes, options, module: q.current.value, fns: {} };
    for (const fn of prog.fns) {
      const unit = lowerTixCuda(q, fn, options).artifact.value;
      writeFileSync(join(dir, `${fn}.${config}.cu`), unit.source);
      reference[config].fns[fn] = { kernels: unit.kernels };
    }
  }
  writeFileSync(join(dir, 'reference.json'), JSON.stringify(reference, null, 1) + '\n');
}
console.log('wrote', programs.map(p => p.name).join(', '));
