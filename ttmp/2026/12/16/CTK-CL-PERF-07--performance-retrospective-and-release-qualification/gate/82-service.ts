import type { GateConfig } from '@go-go-golems/ctk-gate';
import { ALL, at, NATIVE_TOOLS } from '#gate/lib.ts';
import pinned, { data, scripts as system } from '../../../15/CTK-CL-017--common-lisp-system-loading-and-platform-integration/gate/61-pinned.ts';

const scripts = 'ttmp/2026/12/16/CTK-CL-PERF-07--performance-retrospective-and-release-qualification/scripts/';
const events = 'ttmp/2026/12/16/CTK-CL-PERF-01--common-lisp-performance-measurement-and-workload-attribution/scripts/';
export default (g: GateConfig) => {
  if (!g.fetch.get(data)) pinned(g);
  const source = '{thirdParty}/' + data;
  const workspaces = ['apps/common-lisp', 'packages/run', 'packages/toolkit', 'packages/mid', 'packages/backend'];
  const inputs = {
    paths: [scripts+'50-*', events+'03-*', system+'01-systems.json', system+'20-reference.mjs',
      system+'26-reference.lisp', 'apps/common-lisp/examples/event-report/*', 'tools/uu/timed.sh', 'tools/uu/calib.c'],
    tools: NATIVE_TOOLS, npm: true,
  };
  const probe = 'cl/service-probe';
  g.suite({
    name:probe, what:'Probe the installed SBCL version and counters', cwd: '.', report: 'exit',
    arch: ['x64'], jobs: 1, minutes: 1, timeout: 1,
    argv: ['sbcl','--noinform','--no-sysinit','--no-userinit','--disable-debugger','--script',scripts+'50-probe.lisp'],
    workspaces: ['apps/common-lisp'], inputs: { paths: [scripts+'50-probe.lisp'], tools: NATIVE_TOOLS, npm:true },
    expect: { ok: at(1) }, tiers: ALL,
  });
  g.join('test', { suites:[probe], when:'reached', strength:'required', why:'Check installed SBCL capabilities' });
  for (const subset of ['ctk','sbcl']) {
    const ctk = subset === 'ctk';
    const name = ctk ? 'cl/service' : 'cl/service-sbcl';
    const what = 'Check repeated event-report service replies and counters on '+subset;
    const command = ['python3','-B',scripts+'50-drive.py',source,'check',subset];
    g.suite({
      name, what, cwd: '.', report: 'exit',
      argv: ctk ? ['bash','-ec','TK_CHECKS=1 "$@"','ctk', ...command] : command,
      arch: ctk ? ['x64','arm64'] : ['x64'], jobs: 1, minutes: ctk ? 4 : 1, timeout: 20,
      workspaces, fetch:[data], inputs, expect: { ok: at(1) }, tiers: ALL,
    });
    g.join('test', { suites:[name], when:'reached', strength:'required', why:what });
  }
  g.timing.replace('bench/timed', t => ({
    ...t, arch:['x64'], list:undefined, build:undefined, workspaces, inputs,
    // PERF-07 original repeat up to ~72 ms. Allow 12k CTK requests plus
    // producer, image restores, reference service and PING controls.
    minutes:17, needs:['timing','data:'+data],
    argv:['bash', scripts+'50-time.sh', '{label}', '{commit}', source],
    results:{ dir:'ctk-uu/results', files:['{label}.jsonl','{label}.state.txt'],
      to:scripts.slice(0,-'scripts/'.length)+'sources' },
  }));
};
