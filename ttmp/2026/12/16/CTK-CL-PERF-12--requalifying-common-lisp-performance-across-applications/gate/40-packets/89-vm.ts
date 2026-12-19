import type { GateConfig } from '@go-go-golems/ctk-gate';
import { ALL, at, NATIVE_TOOLS } from '#gate/lib.ts';
import pinned, { data, scripts as system } from '../../../../15/CTK-CL-017--common-lisp-system-loading-and-platform-integration/gate/61-pinned.ts';
import { workspaces, sourceInputs } from '../../../../15/CTK-CL-018--common-lisp-release-qualification/gate/81-install.ts';

const service = 'ttmp/2026/12/16/CTK-CL-PERF-07--performance-retrospective-and-release-qualification/scripts/';
const events = 'ttmp/2026/12/16/CTK-CL-PERF-01--common-lisp-performance-measurement-and-workload-attribution/scripts/';
const census = 'ttmp/2026/12/16/CTK-CL-PERF-08--attributing-the-common-lisp-performance-gap-with-sbcl/scripts/';
const scripts = 'ttmp/2026/12/16/CTK-CL-PERF-12--requalifying-common-lisp-performance-across-applications/scripts/';

export default (g: GateConfig) => study(g,false);

export function study(g: GateConfig, snapshot: boolean) {
  if (!g.fetch.get(data)) pinned(g);
  const source = '{thirdParty}/' + data, driver = scripts+(snapshot ? '40-snapshot.py' : '40-drive.py');
  const inputs = {
    paths: [...sourceInputs, scripts+'40-drive.py', ...(snapshot ? [driver] : []), scripts+'40-probe.mjs', service+'22-revisions.py', service+'50-drive.py',
      service+'50-ctk.mjs', service+'52-time.sh', census+'01-*', events+'03-*', system+'01-systems.json',
      'apps/common-lisp/examples/event-report/*', 'tools/uu/timed.sh', 'tools/uu/calib.c'],
    tools: NATIVE_TOOLS, npm: true,
  };
  const name = snapshot ? 'cl/vm-packet-boundary' : 'cl/vm-packets';
  const what = snapshot ? 'Observe packet access order in staged VM and native service calls' :
    'Check staged argument packet policies, reentry, heap roots and full event-service replies';
  g.suite({
    name, what, cwd: '.', report: 'exit',
    argv: ['bash','-ec','TK_CHECKS=1 "$@"','ctk','python3','-B',driver,source,'check'],
    arch: ['x64','arm64'], jobs: 1, minutes: 4, timeout: 20, tiers: ALL, workspaces, fetch: [data], inputs,
    expect: {ok: at(1)},
  });
  for (const event of ['test','checkpoint'] as const)
    g.join(event, {suites:[name],when:'reached',strength:'required',why:what});
  g.timing.replace('bench/timed', t => ({
    ...t, arch:['x64'], list:undefined, build:undefined, workspaces, inputs,
    // Same four-rotation, sixteen-worker schedule as PERF-08.
    minutes:17, needs:['timing','data:'+data],
    argv:['bash',service+'52-time.sh','{label}','{commit}',source,driver],
    results:{dir:'ctk-uu/results',files:['{label}.jsonl','{label}.state.txt'],to:scripts.slice(0,-8)+'sources'},
  }));
}
