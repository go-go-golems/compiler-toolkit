// 07-workbench-pass-effects.mjs — the workbench's side of 06: for each pass alone on r0, the projects it changes
// (Program.pipeline([pass]) on a fresh program). Reads the workbench only (its dist/ and tools/node-vendor.mjs).
//   node 07-workbench-pass-effects.mjs <workbench> <corpus> pass,pass,… [skip,skip]
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const [wb, corpus, passList, skipList = 'candela,chess-search'] = process.argv.slice(2);
const imp = p => import(pathToFileURL(join(wb, p)).href);
const { installVendor } = await imp('tools/node-vendor.mjs');
await installVendor();
const { createWorkbench } = await imp('dist/typed/program.js');
const skip = skipList.split(',');
const changes = {};
for (const id of readdirSync(corpus).sort()) {
  if (skip.includes(id)) continue;
  const files = {};
  for (const f of readdirSync(join(corpus, id))) if (f.endsWith('.typed') || f === 'project.json') files[f] = readFileSync(join(corpus, id, f), 'utf8');
  for (const pass of passList.split(',')) {
    const p = createWorkbench().open(id, files);
    try {
      const r = await p.pipeline([pass], { count: 4 });
      if (r.steps[0].changed) (changes[pass] ??= []).push(id);
      if (r.steps[0].rejected) (changes[pass + ' REJECTED'] ??= []).push(id);
    } catch (e) {
      (changes[pass + ' ERROR'] ??= []).push(`${id}: ${e.message.split('\n')[0]}`);
    }
  }
}
for (const [p, ids] of Object.entries(changes)) console.log(`${p.padEnd(12)} changes ${ids.length} projects: ${ids.slice(0, 8).join(' ')}`);
