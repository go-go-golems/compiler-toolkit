import type { GateConfig } from '@go-go-golems/ctk-gate';
import { ALL, at, NODE } from '#gate/lib.ts';

const ticket = 'ttmp/2026/12/15/CTK-CL-013--common-lisp-conditions-restarts-and-debugger';
export default (g: GateConfig) => {
  const name = 'cl/recovery';
  g.suite({
    name, what: 'Compare recovery order with SBCL and probe synchronous debugger input',
    cwd: '.', argv: [...NODE, ticket + '/scripts/02-probe.mjs'],
    report: 'exit', arch: ['x64'], jobs: 1, minutes: 1, timeout: 10,
    workspaces: ['apps/common-lisp', 'packages/toolkit', 'packages/mid'],
    inputs: { paths: [ticket + '/scripts/02-probe.*'], tools: ['node'], npm: true },
    expect: { ok: at(1) }, tiers: ALL,
  });
  g.join('test', { suites: [name], when: 'reached', strength: 'required', why: 'Check observable handler and restart order' });
};
