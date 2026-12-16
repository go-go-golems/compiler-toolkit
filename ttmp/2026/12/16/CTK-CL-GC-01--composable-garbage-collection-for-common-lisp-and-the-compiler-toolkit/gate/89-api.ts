import type { GateConfig } from '@go-go-golems/ctk-gate';
import { ALL, at } from '#gate/lib.ts';

const src = 'ttmp/2026/12/16/CTK-CL-GC-01--composable-garbage-collection-for-common-lisp-and-the-compiler-toolkit/scripts/';
export default (g: GateConfig) => {
  const name = 'cl/gc-contract', what = 'Check the collector design examples and unsupported compositions';
  g.suite({
    name, what, cwd:'.', report:'exit', arch:['x64'], jobs:1, tiers:ALL,
    argv:['node','node_modules/typescript/bin/tsc','-p',src+'11-tsconfig.json'],
    // As for typecheck/apps/common-lisp.
    minutes:0.2, timeout:10, workspaces:['apps/common-lisp'],
    inputs:{paths:[src+'11-api.ts',src+'11-tsconfig.json','apps/common-lisp/tsconfig.json'],npm:true},
    expect:{ok:at(1)},
  });
  for (const event of ['test','checkpoint'] as const)
    g.join(event,{suites:[name],when:'reached',strength:'required',why:what});
};
