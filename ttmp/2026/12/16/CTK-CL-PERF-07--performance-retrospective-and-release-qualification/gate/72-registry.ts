import type { GateConfig } from '@go-go-golems/ctk-gate';
import { ALL, at, NATIVE_TOOLS, NODE } from '#gate/lib.ts';
import bootstrap, { data, history, registryArgs, registryInputs, scripts, ticket, workspaces } from '../../../15/CTK-CL-018--common-lisp-release-qualification/gate/50-bootstrap.ts';

const own = 'ttmp/2026/12/16/CTK-CL-PERF-07--performance-retrospective-and-release-qualification/scripts/';
const recent = 'ttmp/2026/12/16/CTK-CL-PERF-01--common-lisp-performance-measurement-and-workload-attribution/sources/r10231/';
const join = 'ttmp/2026/12/16/CTK-CL-023--qualify-the-combined-common-lisp-compiler-and-runtime/scripts/';
const ledger = [history, scripts + '03-ledger.py', scripts + '15-matrix.py', join + '02-compare.py',
  own + '02-compare.py', recent + '15-*.gate.txt'];

export default (g: GateConfig) => {
  if (!g.fetch.get(data)) bootstrap(g);
  const name = 'cl/registry-sample', what = 'Compare actual system construction cases on VM, native and native stack';
  g.suite({
    name, what, cwd: '.', report: 'exit',
    argv: ['python3', '-B', own + '03-smoke.py', ...registryArgs, '--', ...NODE],
    arch: ['x64', 'arm64'], fetch: [data], jobs: 1, workspaces, tiers: ALL,
    // Three independent registrations with CL-018's bootstrap estimate and allowance.
    minutes: 3 * 2, timeout: 3 * 30,
    inputs: { paths: [...registryInputs, ...ledger, scripts + '03-run.mjs', own + '01-*', own + '03-*'],
      tools: [...NATIVE_TOOLS, 'python3'], npm: true },
    expect: {ok: at(1)},
  });
  g.join('test', { suites: [name], when: 'reached', strength: 'required', why: what });

  const proof = 'cl/registry-proof', reason = 'Reconcile both archives and check negative evidence controls';
  g.suite({
    name: proof, what: reason, cwd: '.', report: 'exit', argv: ['python3', '-B', own + '04-controls.py'],
    workspaces: [], arch: ['x64'], jobs: 1, minutes: 1, timeout: 10, tiers: ALL,
    inputs: {paths: [...ledger, scripts + '15-receipt.py', join + '02-negative.py', own + '04-controls.py',
      ticket + '/sources/71-reference.tsv', ticket + '/sources/71-failures.json.gz',
      ticket + '/sources/15-*.gate.txt'], tools: ['python3']},
    expect: {ok: at(1)},
  });
  g.join('test', { suites: [proof], when: 'reached', strength: 'required', why: reason });
};
