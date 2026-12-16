import type { GateConfig } from '@go-go-golems/ctk-gate';
import { ALL, at, NODE, NATIVE_TOOLS } from '#gate/lib.ts';
import inventory from '../../../13/CTK-COVERAGE-001--measure-language-coverage-against-pinned-upstream-suites/gate/74-inventory.ts';
import { scripts } from './61-pinned.ts';

const coverage = 'ttmp/2026/12/13/CTK-COVERAGE-001--measure-language-coverage-against-pinned-upstream-suites';
const register = 'ttmp/2026/12/13/CTK-CL-004--inventory-the-complete-common-lisp-ansi-registry/scripts/02-register.lisp';
const history = 'ttmp/2026/12/13/CTK-CL-006--compile-common-lisp-strings-and-characters/sources/inventory.tsv';
const shared = 'ttmp/2026/12/14/CTK-CL-011--common-lisp-execution-and-interactive-evaluation/scripts/04-differential.mjs';
const harness = 'ttmp/2026/12/15/CTK-CL-015--common-lisp-object-system-and-generic-dispatch/scripts/32-vm.mjs';
const reference = 'ttmp/2026/12/15/CTK-CL-014C--common-lisp-streams-pathnames-and-formatted-output/scripts/40-reference.lisp';

export default (g: GateConfig) => {
  const data = 'ctk-ansi-registry';
  if (!g.fetch.get(data)) inventory(g);
  const name = 'cl/ansi-construction', what = 'Compare 77 original system construction programs and 10 file date programs with RT and SBCL';
  const entry = scripts+'50-construction.mjs';
  const argv = [...NODE,entry,'{thirdParty}',coverage,register,history,reference];
  g.suite({
    name, what, cwd:'.', report:'exit',
    argv:['bash','-ec','"$@" && TK_CHECKS=1 "$@"','construction',...argv],
    arch:['x64'], jobs:1, minutes:2, timeout:30, fetch:[data],
    workspaces:['apps/common-lisp','packages/run','packages/toolkit','packages/mid','packages/backend'],
    inputs:{paths:[entry,shared,harness,reference,register,history,coverage+'/scripts/registry.lisp',
      coverage+'/sources/ansi-registry.json'],tools:NATIVE_TOOLS,npm:true},
    expect:{ok:at(1)},tiers:ALL,
  });
  g.join('test',{suites:[name],when:'reached',strength:'required',why:what});
};
