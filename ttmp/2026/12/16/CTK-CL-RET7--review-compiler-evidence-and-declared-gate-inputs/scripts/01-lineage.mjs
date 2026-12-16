// Replay an offline projection of five actual requests using their own suite selectors.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {Builder} from '../../../../../../tools/gate/config.ts';
import {reads,resolve} from '../../../../../../tools/gate/inputs.ts';
import campaigns from '../../../../../../.gate.d/50-campaigns.ts';
import historical from '../../../15/CTK-CL-RET5--review-native-runtime-and-compiler-toolkit-reuse/gate/87-review.ts';
import diagnostics from '../sources/01-diagnostics.ts';
const builder = new Builder('.');
const g = builder.api();
builder.file = '50-campaigns.ts';
campaigns(g);
builder.file = '87-review.local.ts';
historical(g);
builder.file = '62-diagnostics.local.ts';
diagnostics(g);
const {requests,changes} = JSON.parse(readFileSync(new URL('../sources/01-jobs.json',import.meta.url),'utf8'));
for (const [id,{items}] of Object.entries(requests)) {
  const reused = items.filter(x=>x.via!=='run');
  let mismatch=0;
  for (const r of reused) {
    const run = Object.entries(requests).find(([,s])=>s.items.some(p=>
      p.family===r.family && p.arch===r.arch && p.job===r.job && p.via==='run'));
    assert(run,r.job);
    const source = run[0];
    const {files} = changes.find(c=>c.before===source && c.after===id);
    const definition = g.suite.get(r.family);
    assert(definition,r.family);
    // Only ticket-path edits are in the projection. No workspace lies
    // inside a ticket. Use the suite's real ordered input patterns.
    const inputs = resolve(definition,[],{inert:['ttmp/']});
    const delta = files.filter(p=>reads(inputs,p));
    if (delta.length) {
      console.log('STALE',id,r.job,r.family,r.arch,source,delta.join(' '));
      mismatch++;
    }
  }
  console.log('TOTAL',id,items.length,'reused',reused.length,'mismatched',mismatch);
}
