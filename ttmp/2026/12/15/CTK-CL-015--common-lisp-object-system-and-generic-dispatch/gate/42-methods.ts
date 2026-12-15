import type { GateConfig } from '@go-go-golems/ctk-gate';
import { ALL, at, NODE } from '#gate/lib.ts';

const ticket = 'ttmp/2026/12/15/CTK-CL-015--common-lisp-object-system-and-generic-dispatch';
export default (g: GateConfig) => {
  const name = 'cl/methods';
  g.suite({
    name, what: 'CTK-CL-015 method dispatch, combinations and live method object lifetime',
    cwd: '.', argv: [...NODE, ticket + '/scripts/20-methods.mjs'],
    report: 'exit', arch: ['x64'], jobs: 1, minutes: 1, timeout: 10,
    workspaces: ['apps/common-lisp', 'packages/toolkit', 'packages/mid', 'packages/run'],
    inputs: { paths: [ticket + '/scripts/20*', 'apps/common-lisp/test/generics*.test.ts'], tools: ['node'], npm: true },
    expect: { ok: at(1) }, tiers: ALL,
  });
  g.join('test', { suites: [name], when: 'reached', strength: 'required',
    why: 'Exercise multiple dispatch and preserve lexical next method contexts' });
};
