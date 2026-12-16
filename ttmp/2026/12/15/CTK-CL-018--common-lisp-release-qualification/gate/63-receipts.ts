import type { GateConfig } from '@go-go-golems/ctk-gate';
import { ALL, at, NODE } from '#gate/lib.ts';
import { history, scripts, ticket } from './50-bootstrap.ts';
import pinned, { data, scripts as originals } from '../../CTK-CL-017--common-lisp-system-loading-and-platform-integration/gate/61-pinned.ts';

export default (g: GateConfig) => {
  const name = 'cl/ledger', what = 'Check full receipt validation against interrupted, duplicated and reordered observations';
  g.suite({
    name,what,cwd:'.',report:'exit',argv:['python3',scripts+'15-receipt.py'],
    arch:['x64'], jobs:1,minutes:1,timeout:10,workspaces:[],
    inputs:{paths:[scripts+'03-ledger.py',scripts+'15-receipt.py',history,ticket+'/sources/15-vm-arm64.gate.txt'],tools:['python3']},
    expect:{ok:at(1)},tiers:ALL,
  });
  g.join('test',{suites:[name],when:'reached',strength:'required',why:what});
  if (!g.fetch.get(data)) pinned(g);
  const audit='cl/qualification-flexi';
  g.suite({
    name:audit,what:'Verify disjoint Flexi inputs and output counts in release receipts',cwd:'.',report:'exit',
    argv:[...NODE,originals+'13-coverage.mjs','{thirdParty}/'+data,ticket+'/sources'],
    fetch:[data],arch:['x64'], jobs:1,minutes:1,timeout:10,workspaces:['apps/common-lisp'],
    inputs:{paths:[originals+'13-coverage.mjs',ticket+'/sources/13-files-*.txt'],tools:['node'],npm:true},
    expect:{ok:at(1)},tiers:ALL,
  });
  g.join('test',{suites:[audit],when:'reached',strength:'required',why:'Check the captured release test matrix'});
};
