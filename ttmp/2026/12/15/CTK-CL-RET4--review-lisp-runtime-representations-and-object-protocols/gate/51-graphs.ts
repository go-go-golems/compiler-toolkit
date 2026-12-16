import type { GateConfig } from '@go-go-golems/ctk-gate';
import { ALL, at, NODE } from '#gate/lib.ts';

const ticket = 'ttmp/2026/12/15/CTK-CL-RET4--review-lisp-runtime-representations-and-object-protocols';
export default (g: GateConfig) => {
  const name = 'cl/ret4-graphs';
  g.suite({
    name, what: 'Compare graph identity and reclamation on the Common Lisp and Scheme heaps',
    cwd: '.', argv: [...NODE, ticket + '/scripts/10-graphs.mjs'],
    report: 'exit', arch: ['x64', 'arm64'], jobs: 1, minutes: 1, timeout: 10,
    workspaces: ['apps/common-lisp', 'apps/scheme'],
    inputs: { paths: [ticket + '/scripts/10-*'], tools: ['node'], npm: true },
    expect: { ok: at(1) }, tiers: ALL,
  });
  g.join('test', { suites: [name], when: 'reached', strength: 'required',
    why: 'Check RET4 graph observations with both collectors' });
};
