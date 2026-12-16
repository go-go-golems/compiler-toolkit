import type { GateConfig } from '@go-go-golems/ctk-gate';
import { ALL, at, NATIVE_TOOLS, NODE } from '#gate/lib.ts';
import { workspaces } from '../../../15/CTK-CL-018--common-lisp-release-qualification/gate/50-bootstrap.ts';

const scripts = 'ttmp/2026/12/16/CTK-CL-020--common-lisp-readable-external-representations-and-lexical-case/scripts/';
export default (g: GateConfig) => {
  const name = 'cl/readability-coefficients', what = 'Compare the two FORMAT.E.26 fractions from the selected original RT chapters';
  g.suite({
    name, what, cwd: '.', report: 'exit', argv: [...NODE, scripts + '04-coefficients.mjs'],
    // Same launch as the CL-018 decimal probe and the CL-020 file comparison.
    arch: ['x64'], jobs: 1, minutes: 1, timeout: 20, workspaces,
    inputs: { paths: [scripts + '04-*'], tools: NATIVE_TOOLS, npm: true },
    expect: { ok: at(1) }, tiers: ALL,
  });
  g.join('test', { suites: [name], when: 'reached', strength: 'required', why: what });
};
