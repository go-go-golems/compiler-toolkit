import type { GateConfig } from '@go-go-golems/ctk-gate';
import { ALL, at, NATIVE_TOOLS } from '#gate/lib.ts';
import pinned, { data, scripts as system } from '../../../15/CTK-CL-017--common-lisp-system-loading-and-platform-integration/gate/61-pinned.ts';

const scripts = 'ttmp/2026/12/16/CTK-CL-GC-01--composable-garbage-collection-for-common-lisp-and-the-compiler-toolkit/scripts/';
const events = 'ttmp/2026/12/16/CTK-CL-PERF-01--common-lisp-performance-measurement-and-workload-attribution/scripts/';
export default (g: GateConfig) => {
  const workspaces = ['apps/common-lisp', 'packages/run', 'packages/toolkit', 'packages/mid', 'packages/backend'];
  const probe = 'cl/gc-probe';
  g.suite({
    name:probe, what:'Probe the observation seam on one full collection', cwd: '.', report: 'exit',
    argv:['node','--conditions=ctk-source',scripts+'00-probe.mjs'],
    arch: ['x64','arm64'], jobs:1, minutes:1, timeout:2, workspaces,
    inputs: {paths:[scripts+'00-probe.mjs',scripts+'01-study.mjs',scripts+'02-*.mjs',scripts+'07-index.mjs'], tools:NATIVE_TOOLS, npm:true},
    expect:{ok:at(1)}, tiers:ALL,
  });
  g.join('test', { suites:[probe], when:'reached', strength:'required', why:'Check hook visibility and passive help' });
  if (!g.fetch.get(data)) pinned(g);
  const name = 'cl/gc-age';
  const what = 'Check young reachability against completed full traces from a restored service';
  g.suite({
    name, what, cwd: '.', report: 'exit',
    argv:['bash','-ec','export TK_CHECKS=1\nnode --conditions=ctk-source "$1"\npython3 -B "$2" "$3"',
      'gc',scripts+'00-probe.mjs',scripts+'03-study.py','{thirdParty}/'+data],
    // PERF-07 ran the same producer and 1,000 calls in the 4 min service slot.
    arch:['x64','arm64'], jobs:1, minutes:4, timeout:20, workspaces, fetch:[data],
    inputs:{paths:[scripts+'*.mjs',scripts+'03-study.py',events+'03-*',system+'01-systems.json',
      'apps/common-lisp/examples/event-report/*'], tools:NATIVE_TOOLS, npm:true},
    expect:{ok:at(1)}, tiers:ALL,
  });
  for (const event of ['test','checkpoint'] as const)
    g.join(event, { suites:[name], when:'reached', strength:'required', why:what });
};
