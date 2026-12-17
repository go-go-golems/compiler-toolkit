import type { GateConfig } from '@go-go-golems/ctk-gate';
import { ALL, at, NATIVE_TOOLS, NODE } from '#gate/lib.ts';
import pinned, { data, scripts as system } from '../../../15/CTK-CL-017--common-lisp-system-loading-and-platform-integration/gate/61-pinned.ts';

const scripts = 'ttmp/2026/12/16/CTK-CL-PERF-07--performance-retrospective-and-release-qualification/scripts/';
const events = 'ttmp/2026/12/16/CTK-CL-PERF-01--common-lisp-performance-measurement-and-workload-attribution/scripts/';
export default (g: GateConfig) => {
  if (!g.fetch.get(data)) pinned(g);
  const workspaces = ['apps/common-lisp', 'packages/run', 'packages/toolkit', 'packages/mid', 'packages/backend'];
  const probe = 'cl/service-scan-probe';
  g.suite({
    name:probe, what:'Check that heap instrumentation observes the selected scanner', cwd: '.', report:'exit',
    arch:['x64','arm64'], jobs:1, minutes:1, timeout:1, argv:[...NODE,scripts+'52-probe.mjs'],
    workspaces, inputs:{ paths:[scripts+'52-probe.mjs'], tools:NATIVE_TOOLS, npm:true },
    expect:{ ok:at(1) }, tiers:ALL,
  });
  g.join('test', { suites:[probe], when:'reached', strength:'required', why:'Check scanner and compaction access' });
  study(g, '52');
};

export function study(g: GateConfig, id: '52' | '53') {
  const workspaces = ['apps/common-lisp', 'packages/run', 'packages/toolkit', 'packages/mid', 'packages/backend'];
  const source = '{thirdParty}/' + data;
  const driver = scripts+id+'-drive.py';
  const inputs = {
    paths: [scripts+'50-drive.py', scripts+'52-ctk.mjs', scripts+'52-worker.mjs', scripts+'52-drive.py', scripts+'52-time.sh',
      ...(id === '53' ? [driver] : []), events+'03-*', system+'01-systems.json',
      'apps/common-lisp/examples/event-report/*', 'tools/uu/timed.sh', 'tools/uu/calib.c'],
    tools:NATIVE_TOOLS, npm:true,
  };
  const [name, what] = id === '52'
    ? ['cl/service-heap', 'Verify event reports, scanner calls and common live state at both capacities']
    : ['cl/service-prime', 'Verify one explicit collection after the checked primer at both capacities'];
  g.suite({
    name, what, cwd:'.', report:'exit',
    argv:['bash','-ec','TK_CHECKS=1 "$@"','ctk','python3','-B',driver,source,'check'],
    arch:['x64','arm64'], jobs:1, minutes:2, timeout:20,
    workspaces, fetch:[data], inputs, expect:{ ok:at(1) }, tiers:ALL,
  });
  g.join('test', { suites:[name], when:'reached', strength:'required', why:what });
  g.timing.replace('bench/timed', t => ({
    ...t, arch:['x64'], list:undefined, build:undefined, workspaces, inputs,
    // 16k reports at >=61/s in baseline VM plus producer, restores,
    // scanner setup, PING and forced semantic validation.
    minutes:7, needs:['timing','data:'+data],
    argv:['bash', scripts+'52-time.sh', '{label}', '{commit}', source, driver],
    results:{ dir:'ctk-uu/results', files:['{label}.jsonl','{label}.state.txt'],
      to:scripts.slice(0,-'scripts/'.length)+'sources' },
  }));
}
