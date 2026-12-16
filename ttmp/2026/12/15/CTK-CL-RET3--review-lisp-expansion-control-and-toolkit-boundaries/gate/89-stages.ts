import type { GateConfig } from '@go-go-golems/ctk-gate';
import { ALL, at, NODE } from '#gate/lib.ts';

export default (g: GateConfig) => {
  const name = 'cl/stages';
  const script = 'ttmp/2026/12/15/CTK-CL-RET3--review-lisp-expansion-control-and-toolkit-boundaries/scripts/02-stages.mjs';
  g.suite({
    name, what: 'Compare demand, hygiene and expansion effects in Scheme and Common Lisp',
    cwd: '.', argv: [...NODE, script], report: 'exit', arch: ['x64', 'arm64'], jobs: 1, minutes: 1, timeout: 10,
    workspaces: ['apps/common-lisp', 'apps/scheme', 'packages/toolkit', 'packages/mid', 'packages/run', 'packages/backend', 'packages/workbench'],
    inputs: { paths: [script], tools: ['node'], npm: true },
    expect: { ok: at(1) }, tiers: ALL,
  });
  g.join('test', { suites: [name], when: 'reached', strength: 'required', why: 'Verify cross-client inspection and single evaluation' });
};
