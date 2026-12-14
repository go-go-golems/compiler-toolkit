import type { GateConfig } from '@go-go-golems/ctk-gate';
import { ALL, at, NODE } from '#gate/lib.ts';

export default (g: GateConfig) => {
  const file = 'ttmp/2026/12/14/CTK-DOCS-001--repository-navigation-and-runnable-first-examples/scripts/readme.mjs';
  const name = 'task/readme';
  g.suite({
    name, what: 'Exercise the repository tour, toolkit tutorial, backend examples and Workbench build',
    cwd: '.', argv: [...NODE, file], report: 'exit', arch: ['x64'], jobs: 1, minutes: 1, timeout: 10,
    workspaces: ['packages/toolkit', 'packages/backend', 'apps/scheme', 'apps/automata', 'apps/halide',
      'apps/minikanren', 'apps/egraph', 'apps/evm', 'apps/wasm', 'apps/workbench'],
    inputs: { paths: [file, 'README.md', 'packages/{toolkit,backend}/README.md', 'apps/scheme/examples/**',
      'apps/minikanren/examples/**', 'apps/elixir/examples/demo.json', 'apps/workbench/build/**'], npm: true },
    expect: { ok: at(1) }, tiers: ALL,
  });
  g.join('test', { suites: [name], when: 'reached', strength: 'required', why: 'Verify the README examples' });
};
