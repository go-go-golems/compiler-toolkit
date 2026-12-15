import type { GateConfig } from '@go-go-golems/ctk-gate';
import { ALL, at, NODE } from '#gate/lib.ts';

export default (g: GateConfig) => {
  const name = 'cl/repl';
  const script = 'ttmp/2026/12/14/CTK-CL-RET2--review-lisp-optimization-and-toolkit-reuse/scripts/01-repl.mjs';
  g.suite({
    name, what: 'Run the shipped example through standard input and check all printed values',
    cwd: '.', argv: [...NODE, script], report: 'exit', arch: ['x64'], jobs: 1, minutes: 1, timeout: 10,
    workspaces: ['apps/common-lisp', 'packages/toolkit', 'packages/mid'],
    inputs: { paths: [script, 'apps/common-lisp/examples/counter.lisp'], tools: ['node'], npm: true },
    expect: { ok: at(1) }, tiers: ALL,
  });
  g.join('test', { suites: [name], when: 'reached', strength: 'required', why: 'Exercise the live CLI across redefinition' });
};
