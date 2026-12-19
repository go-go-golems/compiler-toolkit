import type { GateConfig } from '@go-go-golems/ctk-gate';
import { ALL, at, NATIVE_TOOLS } from '#gate/lib.ts';
import pinned, { data, scripts as system } from '../../../15/CTK-CL-017--common-lisp-system-loading-and-platform-integration/gate/61-pinned.ts';
import { workspaces, sourceInputs } from '../../../15/CTK-CL-018--common-lisp-release-qualification/gate/81-install.ts';

const scripts = 'ttmp/2026/12/16/CTK-CL-PERF-07--performance-retrospective-and-release-qualification/scripts/';
const events = 'ttmp/2026/12/16/CTK-CL-PERF-01--common-lisp-performance-measurement-and-workload-attribution/scripts/';
export default (g: GateConfig) => {
  if (!g.fetch.get(data)) pinned(g);
  const source = '{thirdParty}/' + data;
  const inputs = {
    paths: [...sourceInputs, scripts + '22-*', events + '03-*', system + '01-systems.json',
      'apps/common-lisp/examples/event-report/*', 'tools/uu/timed.sh', 'tools/uu/calib.c'],
    tools: NATIVE_TOOLS, npm: true,
  };
  const name = 'cl/event-revisions', what = 'Match the event application across the previous, compact and integrated distributions';
  // One original application check for each release, all three in one Gate job.
  g.suite({
    name, what, cwd: '.', report: 'exit', argv: ['python3','-B',scripts+'22-revisions.py',source,'check'],
    arch: ['x64','arm64'], jobs: 1, minutes: 3 * 4, timeout: 3 * 20, workspaces, fetch: [data],
    inputs, expect: { ok: at(1) }, tiers: ALL,
  });
  g.join('test', { suites: [name], when: 'reached', strength: 'required', why: what });
  g.timing.replace('bench/timed', t => ({
    ...t, arch: ['x64'], list: undefined, build: undefined, workspaces, inputs,
    needs: ['timing','data:'+data],
    argv: ['bash', scripts+'22-timing.sh', '{label}', '{commit}', source],
    results: { dir: 'ctk-uu/results', files: ['{label}.jsonl','{label}.state.txt'],
      to: scripts.slice(0,-'scripts/'.length)+'sources' },
  }));
};
