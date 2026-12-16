import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import type { GateConfig } from '@go-go-golems/ctk-gate';
import { ALL, at, NODE } from '#gate/lib.ts';

export const scripts = 'ttmp/2026/12/15/CTK-CL-017--common-lisp-system-loading-and-platform-integration/scripts/';
const file = scripts+'01-systems.json';
const pin = (path: string) => createHash('sha256').update(readFileSync(path)).digest('hex');
export const data = 'ctk-lisp-systems-'+pin(file);
export default (g: GateConfig) => {
  g.fetch({name:data, what:'Upstream Lisp system sources from pinned release archives', argv:['node',scripts+'01-fetch.mjs']});
  g.dataPins(root => existsSync(root+'/'+file) ? { [data]: pin(root+'/'+file) } : {});
  for (const probe of ['01-probe','02-boot']) {
  const name = probe === '01-probe' ? 'cl/system-pins' : 'cl/asdf-before';
  const what = 'Probe pinned ASDF, UIOP, Alexandria, CL-PPCRE and dependencies';
  g.suite({
    name, what, cwd:'.', argv:[...NODE,scripts+probe+'.mjs','{thirdParty}/'+data], report:'exit',
    arch:['x64'], jobs:1, minutes:1, timeout:20, fetch:[data],
    workspaces:['apps/common-lisp','packages/toolkit','packages/mid'],
    inputs:{paths:[scripts+'01-*',scripts+'02-*'], tools:['node'],npm:true},
    expect:{ok:at(1)},tiers:ALL,
  });
  g.join('test',{suites:[name],when:'reached',strength:'required',why:what});
  }
};
