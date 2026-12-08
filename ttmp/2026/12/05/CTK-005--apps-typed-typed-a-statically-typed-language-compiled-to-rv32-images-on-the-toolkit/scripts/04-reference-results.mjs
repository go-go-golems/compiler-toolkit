#!/usr/bin/env node
// 04-reference-results.mjs — the workbench's evaluator results at r0 for every function of every project of
// apps/typed/corpus, as a fixture the app's tests compare its own evaluator with. For each function: 40 cases (seed 7,
// the project's input specs; Candela's derived from the program), each run by the workbench's `evaluate` (step limit
// 2e5); recorded per function: the number of cases, of traps, of step-limit traps, and an FNV-1a digest over every
// case's outcome (its result, or `trap`, then the guest memory after the call), as apps/typed/src/eval.ts `digest`.
//
// usage: node 04-reference-results.mjs <workbench checkout (built: dist/)> <apps/typed/corpus> <out.json>
// It only reads the workbench: it imports its dist/ and its tools/node-vendor.mjs (which loads the vendored front end).
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const [wb, corpus, out] = process.argv.slice(2);
if (!wb || !corpus || !out) throw new Error('usage: 04-reference-results.mjs <workbench> <corpus> <out.json>');
const imp = p => import(pathToFileURL(join(wb, p)).href);
const { installVendor } = await imp('tools/node-vendor.mjs');
await installVendor();
const { projectSource } = await imp('dist/typed/project.js');
const { ingest } = await imp('dist/typed/lift.js');
const { casesFrom, evaluate } = await imp('dist/typed/evaluate.js');
const { candelaInputs } = await imp('dist/workbench/candela-inputs.js');

const fnv = (h, text) => {
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i) & 255;
    h = Math.imul(h, 16777619);
  }
  return h;
};
function digest(r) {
  let h = fnv(2166136261, r.trap ? 'trap' : JSON.stringify(r.result));
  if (!r.trap)
    for (const b of r.bytes) {
      h ^= b;
      h = Math.imul(h, 16777619);
    }
  return (h >>> 0).toString(16).padStart(8, '0');
}

const result = {};
for (const id of readdirSync(corpus).sort()) {
  const dir = join(corpus, id);
  const files = {};
  for (const f of readdirSync(dir)) if (f.endsWith('.typed') || f === 'project.json') files[f] = readFileSync(join(dir, f), 'utf8');
  const p = projectSource(id, files);
  const t0 = performance.now();
  const options = id === 'candela' ? { tape: true, maxSourceLength: 1 << 22 } : (p.meta.ingest ?? {});
  const st = ingest(p.name, p.source, options);
  const inputs = id === 'candela' ? candelaInputs(st) : (p.meta.inputs ?? {});
  const fns = {};
  for (const f of st.fns.values()) {
    const cases = casesFrom(st, f.name, { count: 40, seed: 7, inputs: inputs[f.name] ?? {} });
    let h = 2166136261,
      traps = 0,
      limits = 0;
    for (const c of cases) {
      const r = evaluate(st, f.name, c.args, c.memory);
      if (r.trap) traps++;
      if (r.limit) limits++;
      h = fnv(h, digest(r));
    }
    fns[f.name] = { cases: cases.length, traps, limits, digest: (h >>> 0).toString(16).padStart(8, '0') };
  }
  result[id] = fns;
  console.log(`${id}: ${Object.keys(fns).length} functions, ${(performance.now() - t0).toFixed(0)} ms`);
}
writeFileSync(out, JSON.stringify(result, null, 1) + '\n');
