// Read only the relevant historical demand lines via the same client as gate wait.
import {findRoot,loadConfig} from '../../../../../../tools/gate/load.ts';
import {connect} from '../../../../../../tools/gate/src/client.ts';
import {toolIn} from '../../../../../../tools/gate/src/catalogue.ts';
import {deployment,forward} from '../../../../../../tools/gate/src/deploy.ts';
const root = findRoot();
const f = await forward(deployment(await loadConfig(root),toolIn(root)));
try {
 const c = await connect(f.path);
 try {
  const ids = process.argv.slice(2);
  for(const id of ids.length ? ids : ['r6620','r6700','r6702']) {
    const records = await c.records(id);
    if (!records) throw Error('No records '+id);
    for(const r of records.filter(r=>r.suite==='test/apps/js'||r.suite==='stress/js-gc')) {
      console.log(JSON.stringify({id,suite:r.suite,arch:r.arch,items:r.items,jobs:r.jobs.map(j=>j.id),
        lines:r.lines.map(({item,key,outcome,passed,failed,skipped,ms})=>({item,key,outcome,passed,failed,skipped,ms}))}));
    }
  }
 } finally {c.close()}
} finally {f.close()}
