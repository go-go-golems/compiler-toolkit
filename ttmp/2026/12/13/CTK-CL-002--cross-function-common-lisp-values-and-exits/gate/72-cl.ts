import type { GateConfig } from '@go-go-golems/ctk-gate';
import { ALL, at, NODE, NATIVE_TOOLS } from '#gate/lib.ts';

const ticket = 'ttmp/2026/12/13/CTK-CL-002--cross-function-common-lisp-values-and-exits';
export default (g: GateConfig) => {
  const name = 'cl/abi';
  g.suite({
    name, what: 'Compare Common Lisp calls and cleanup with SBCL on Mid, Wasm and native',
    cwd: '.', argv: [...NODE, ticket + '/scripts/compare.mjs'],
    report: 'exit', arch: ['x64'], jobs: 1, minutes: 1, timeout: 10,
    workspaces: ['apps/common-lisp', 'packages/toolkit', 'packages/mid', 'packages/backend', 'packages/run'],
    inputs: { paths: [ticket + '/scripts/**', 'apps/common-lisp/test/transfer.ts'], tools: NATIVE_TOOLS, npm: true },
    expect: { ok: at(1) }, tiers: ALL,
  });
  g.join('test', { suites: [name], when: 'reached', strength: 'required', why: 'Compare the CL calling convention with SBCL' });
};
