import type { GateConfig } from '@go-go-golems/ctk-gate';
import { ALL, at, NODE } from '#gate/lib.ts';

export default (g: GateConfig) => {
  const name = 'cl/storage';
  const script = 'ttmp/2026/12/14/CTK-CL-RET1--review-lisp-runtime-and-compiler-boundaries/scripts/01-storage.mjs';
  g.suite({
    name, what: 'Measure closure storage on the persistent Lisp machine',
    cwd: '.', argv: [...NODE, script], report: 'exit', arch: ['x64'], jobs: 1, minutes: 1, timeout: 10,
    workspaces: ['apps/common-lisp', 'packages/toolkit', 'packages/mid'],
    inputs: { paths: [script], tools: ['node'], npm: true }, expect: { ok: at(1) }, tiers: ALL,
  });
  g.join('test', { suites: [name], when: 'reached', strength: 'required', why: 'Verify allocation experiments with results' });
};
