import type { GateConfig } from '@go-go-golems/ctk-gate';
import { ALL, at, NATIVE_TOOLS, NODE } from '#gate/lib.ts';

export default (g: GateConfig) => {
  const name = 'cl/grid';
  const script = 'ttmp/2026/12/14/CTK-CL-RET2--review-lisp-optimization-and-toolkit-reuse/scripts/02-grid.mjs';
  g.suite({
    name, what: 'Compare the two-level arithmetic grammar with SBCL across boundary inputs',
    cwd: '.', argv: [...NODE, script], report: 'exit', arch: ['x64'], jobs: 1, minutes: 1, timeout: 10,
    workspaces: ['apps/common-lisp', 'packages/toolkit', 'packages/mid', 'packages/backend', 'packages/run'],
    inputs: { paths: [script, 'apps/common-lisp/test/native-web.ts'], tools: NATIVE_TOOLS, npm: true }, expect: { ok: at(1) }, tiers: ALL,
  });
  g.join('test', { suites: [name], when: 'reached', strength: 'required', why: 'Check exact arithmetic and guard decisions' });
};
