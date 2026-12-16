import type { GateConfig } from '@go-go-golems/ctk-gate';
import { ALL, at, NODE, NATIVE_TOOLS } from '#gate/lib.ts';
import inventory from '../../../13/CTK-COVERAGE-001--measure-language-coverage-against-pinned-upstream-suites/gate/74-inventory.ts';

export const ticket = 'ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification';
export const scripts = ticket+'/scripts/';
export const data = 'ctk-ansi-registry';
export const workspaces = ['apps/common-lisp','packages/run','packages/toolkit','packages/mid','packages/backend'];
export default (g:GateConfig)=>{
  if (!g.fetch.get(data)) inventory(g);
  const name='cl/registry-boot',what='Load the original regression library and all chapter loaders in a private filesystem';
  g.suite({
    name,what,cwd:'.',report:'exit',argv:[...NODE,scripts+'01-boot.mjs','{thirdParty}'],
    fetch:[data],arch:['x64'],jobs:1,minutes:2,timeout:30,workspaces,
    inputs:{paths:[scripts+'01-*'],tools:NATIVE_TOOLS,npm:true},
    expect:{ok:at(1)},tiers:ALL,
  });
  g.join('test',{suites:[name],when:'reached',strength:'required',why:what});
  const classes = 'cl/qualification-classes';
  const tests = ['object-types','classes','generics','gray'].map(x=>'test/'+x+'.test.ts');
  const run = [...NODE,'--test',...tests].join(' ');
  g.suite({
    name:classes,what:'Check the metaclass and call protocols in both modes',
    cwd:'apps/common-lisp',report:'node-test',argv:['bash','-ec',run+'\nTK_CHECKS=1 '+run],
    arch:['x64','arm64'],jobs:1,minutes:1,timeout:20,workspaces,
    inputs:{tools:NATIVE_TOOLS,npm:true},expect:{'checks-off':at(51),'checks-on':at(51)},tiers:ALL,
  });
  g.join('test',{suites:[classes],when:'reached',strength:'required',why:'Verify dispatch and instance layout independently'});
};
