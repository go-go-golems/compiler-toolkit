import type { GateConfig } from '@go-go-golems/ctk-gate';
import { ALL, at, NODE } from '#gate/lib.ts';

const ticket = 'ttmp/2026/12/15/CTK-CL-015--common-lisp-object-system-and-generic-dispatch';
export default (g: GateConfig) => {
  g.suite({
    name: 'cl/sbcl-counters', what: 'Check available process counters on the two reference runtimes',
    cwd: '.', argv: [...NODE, ticket + '/scripts/47-probe.mjs'],
    report: 'exit', arch: ['x64'], jobs: 1, minutes: 1, timeout: 10,
    workspaces: ['apps/common-lisp', 'packages/toolkit', 'packages/mid', 'packages/run'],
    inputs: { paths: [ticket + '/scripts/47-*'], tools: ['node'], npm: true },
    expect: { ok: at(1) }, tiers: ALL,
  });
  g.suite({
    name: 'cl/sbcl-programs', what: 'Compile the same corpus on SBCL and CTK and verify 13 consumed outputs in separate processes',
    cwd: '.', argv: [...NODE, ticket + '/scripts/47-paired.mjs'],
    report: 'exit', arch: ['x64'], jobs: 1, minutes: 1, timeout: 10,
    workspaces: ['apps/common-lisp', 'packages/toolkit', 'packages/mid', 'packages/run'],
    inputs: { paths: [ticket + '/scripts/47-*'], tools: ['node'], npm: true },
    expect: { ok: at(1) }, tiers: ALL,
  });
  g.join('test', { suites: ['cl/sbcl-counters', 'cl/sbcl-programs'], when: 'reached', strength: 'required',
    why: 'Exercise the CTK-CL-015 semantic boundary' });
};
