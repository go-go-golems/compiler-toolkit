import type { GateConfig } from '@go-go-golems/ctk-gate';
import { ALL, at, NODE } from '#gate/lib.ts';

export default (g: GateConfig) => {
  const name = 'cl/proof-edit', what = 'Read the ticket driver that belongs to this snapshot';
  const path = 'ttmp/2026/12/16/CTK-CL-RET7--review-compiler-evidence-and-declared-gate-inputs/scripts/02-driver.mjs';
  g.suite({
    name,what,cwd:'.',report:'exit',argv:[...NODE,path],arch:['x64','arm64'],jobs:1,minutes:1,timeout:5,
    workspaces:[],inputs:{paths:[path],tools:['node']},expect:{ok:at(1)},tiers:ALL,
  });
  g.join('test',{suites:[name],when:'reached',strength:'required',why:what});
};
