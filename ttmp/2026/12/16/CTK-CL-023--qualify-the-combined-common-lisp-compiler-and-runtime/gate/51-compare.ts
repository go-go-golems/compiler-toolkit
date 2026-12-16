import type { GateConfig } from '@go-go-golems/ctk-gate';
import { ALL, at } from '#gate/lib.ts';
import { history, scripts, ticket } from '../../../15/CTK-CL-018--common-lisp-release-qualification/gate/50-bootstrap.ts';

const study = 'ttmp/2026/12/16/CTK-CL-023--qualify-the-combined-common-lisp-compiler-and-runtime';
export default (g: GateConfig) => {
  const name = 'cl/join-control', what = 'Verify the frozen profile join and detection of reordered or changed records';
  g.suite({
    name, what, cwd:'.', report:'exit', argv:['python3','-B',study+'/scripts/02-negative.py'],
    workspaces:[], arch:['x64'], jobs:1, minutes:1, timeout:10, tiers:ALL,
    inputs:{paths:[study+'/scripts/02-*',scripts+'03-ledger.py',scripts+'15-matrix.py',history,
      ticket+'/sources/71-reference.tsv',ticket+'/sources/71-failures.json.gz',
      ticket+'/sources/15-*.gate.txt'],tools:['python3']}, expect:{ok:at(1)},
  });
  g.join('test',{suites:[name],when:'reached',strength:'required',why:what});
};
