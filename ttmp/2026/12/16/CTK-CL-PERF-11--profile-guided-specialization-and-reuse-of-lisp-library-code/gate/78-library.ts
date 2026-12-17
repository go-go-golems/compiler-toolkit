import type { GateConfig } from '@go-go-golems/ctk-gate';
import { ALL, at, NATIVE_TOOLS } from '#gate/lib.ts';
import pinned, { data, scripts as systems } from '../../../15/CTK-CL-017--common-lisp-system-loading-and-platform-integration/gate/61-pinned.ts';

const services = 'ttmp/2026/12/16/CTK-CL-PERF-07--performance-retrospective-and-release-qualification/scripts/';
const census = 'ttmp/2026/12/16/CTK-CL-PERF-08--attributing-the-common-lisp-performance-gap-with-sbcl/scripts/';
const events = 'ttmp/2026/12/16/CTK-CL-PERF-01--common-lisp-performance-measurement-and-workload-attribution/scripts/';
const scripts = 'ttmp/2026/12/16/CTK-CL-PERF-11--profile-guided-specialization-and-reuse-of-lisp-library-code/scripts/';
const workspaces = ['apps/common-lisp', 'packages/run', 'packages/toolkit', 'packages/mid', 'packages/backend'];

export default (g: GateConfig) => {
  if (!g.fetch.get(data)) pinned(g);
  const driver = scripts + '05-study.py', source = '{thirdParty}/' + data;
  const inputs = {
    paths: [scripts + '05-*', census + '01-*', services + '50-*', services + '52-time.sh', events + '03-*',
      systems + '01-systems.json', systems + '20-reference.mjs', systems + '26-reference.lisp',
      'apps/common-lisp/examples/event-report/*', 'tools/uu/timed.sh', 'tools/uu/calib.c'],
    tools: NATIVE_TOOLS, npm: true,
  };
  const name = 'cl/library-profile', what = 'Train and deploy a real service image across fresh processes';
  g.suite({
    name, what, cwd: '.', report: 'exit', arch: ['x64', 'arm64'], jobs: 1, minutes: 5, timeout: 20,
    argv: ['bash', '-ec', 'TK_CHECKS=1 "$@"', 'ctk', 'python3', '-B', driver, source, 'check'],
    workspaces, inputs, fetch: [data], tiers: ALL, expect: { ok: at(1) },
  });
  const reference = 'cl/library-reference', why = 'Check both event input answers with SBCL';
  g.suite({
    name: reference, what: why, cwd: '.', report: 'exit', arch: ['x64'], jobs: 1, minutes: 1, timeout: 5,
    argv: ['python3', '-B', driver, source, 'reference'],
    workspaces, inputs, fetch: [data], tiers: ALL, expect: { ok: at(1) },
  });
  for (const event of ['test', 'checkpoint'] as const) {
    g.join(event, { suites: [name], when: 'reached', strength: 'required', why: what });
    g.join(event, { suites: [reference], when: 'reached', strength: 'required', why });
  }
  const drift = 'cl/library-state', reason = 'Isolate random-state sensitivity under a fixed Lisp image';
  g.suite({
    name: drift, what: reason, cwd: '.', report: 'exit', arch: ['x64', 'arm64'],
    jobs: 1, minutes: 1, timeout: 5, tiers: ALL, workspaces, fetch: [data],
    argv: ['python3', '-B', scripts + '07-random.py', source], expect: { ok: at(1) },
    inputs: { ...inputs, paths: [...inputs.paths, scripts + '07-*'] },
  });
  g.join('test', { suites: [drift], when: 'reached', strength: 'required', why: reason });
  const setup = 'cl/library-preparation', setupWhy = 'Isolate image identity, receipt reading, training and proof stages';
  const setupInputs = { ...inputs, paths: [...inputs.paths, scripts + '08-*'] };
  g.suite({
    name: setup, what: setupWhy, cwd: '.', report: 'exit', arch: ['x64', 'arm64'],
    jobs: 1, minutes: 1, timeout: 5, tiers: ALL, workspaces, fetch: [data],
    argv: ['python3', '-B', scripts + '08-cost.py', source, 'check'], expect: { ok: at(1) }, inputs: setupInputs,
  });
  g.join('test', { suites: [setup], when: 'reached', strength: 'required', why: setupWhy });
  g.timing.replace('bench/timed', t => ({
    ...t, arch: ['x64'], list: undefined, build: undefined, workspaces, inputs: setupInputs,
    // Prior 16-worker r11142 took 275 s, the 9-worker r11188 calibration 142 s.
    // Timeout budgets those checked launches for all 77 processes including
    // both references and the slowest prior r11054 block (18.26 s) per arm.
    minutes: Math.ceil((66*275/16 + 142)/60), timeout: Math.ceil((77*142/9 + 66*18.26)/60),
    needs: ['timing', 'data:' + data],
    argv: ['bash', scripts + '08-time.sh', '{label}', '{commit}', source, '{args}'],
    results: { dir: 'ctk-uu/results', files: ['{label}.jsonl', '{label}.state.txt'],
      to: scripts.slice(0, -'scripts/'.length) + 'sources' },
  }));
};
