import type { GateConfig } from '@go-go-golems/ctk-gate';
import { ALL, at, NODE } from '#gate/lib.ts';

export default (g: GateConfig) => {
  const file = 'ttmp/2026/12/14/CTK-COMPILER-001--declarative-compiler-construction/scripts/01-demand.mjs';
  g.suite({
    name: 'compiler/demand', what: 'Tutorial examples and cold-stage counts for four compilers', cwd: '.',
    argv: [...NODE, file], report: 'exit', arch: ['x64'], jobs: 1, minutes: 1, timeout: 10,
    workspaces: ['apps/typed', 'apps/halide', 'apps/minikanren', 'apps/query'],
    inputs: { paths: [file], npm: true }, expect: { ok: at(1) }, tiers: ALL,
  });
  g.join('test', { suites: ['compiler/demand'], when: 'reached', strength: 'required', why: 'Run the compiler declaration tutorial' });
};
