import type { GateConfig } from '@go-go-golems/ctk-gate';
import { ALL, at, NODE, NATIVE_TOOLS } from '#gate/lib.ts';
import inventory from '../../../13/CTK-COVERAGE-001--measure-language-coverage-against-pinned-upstream-suites/gate/74-inventory.ts';

export const ticket = 'ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification';
export const scripts = ticket+'/scripts/';
export const data = 'ctk-ansi-registry';
export const workspaces = ['apps/common-lisp','packages/run','packages/toolkit','packages/mid','packages/backend'];
const coverage = 'ttmp/2026/12/13/CTK-COVERAGE-001--measure-language-coverage-against-pinned-upstream-suites';
export const history = 'ttmp/2026/12/13/CTK-CL-006--compile-common-lisp-strings-and-characters/sources/inventory.tsv';
const register='ttmp/2026/12/13/CTK-CL-004--inventory-the-complete-common-lisp-ansi-registry/scripts/02-register.lisp';
export const registryArgs = ['{thirdParty}',coverage,register,history];
export const registryInputs = [scripts+'01-*',scripts+'02-*',ticket+'/sources/02-char-names.tsv',register,history,coverage+'/sources/ansi-registry.json',
  'ttmp/2026/12/14/CTK-CL-011--common-lisp-execution-and-interactive-evaluation/scripts/04-differential.mjs'];
export default (g:GateConfig)=>{
  if (!g.fetch.get(data)) inventory(g);
  const name='cl/registry-boot',what='Load the original regression library and all chapter loaders in a private filesystem';
  g.suite({
    name,what,cwd:'.',report:'exit',argv:[...NODE,scripts+'01-boot.mjs',...registryArgs],
    fetch:[data],arch:['x64'],jobs:1,minutes:2,timeout:30,workspaces,
    inputs:{paths:registryInputs,tools:NATIVE_TOOLS,npm:true},
    expect:{ok:at(1)},tiers:ALL,
  });
  g.join('test',{suites:[name],when:'reached',strength:'required',why:what});
  const compiler = 'cl/qualification-declarations';
  const check = [...NODE,'--test','test/compiler-interface.test.ts','test/library.test.ts','test/phases.test.ts'].join(' ');
  g.suite({
    name:compiler,what:'Declaration diagnostics, file phases and embedded library',
    cwd:'apps/common-lisp',report:'node-test',argv:['bash','-ec',check+'\nTK_CHECKS=1 '+check],
    arch:['x64','arm64'],jobs:1,minutes:1,timeout:20,workspaces,
    inputs:{tools:NATIVE_TOOLS,npm:true},expect:{'checks-off':at(18),'checks-on':at(18)},tiers:ALL,
  });
  g.join('test',{suites:[compiler],when:'reached',strength:'required',why:'Check live declaration context'});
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
