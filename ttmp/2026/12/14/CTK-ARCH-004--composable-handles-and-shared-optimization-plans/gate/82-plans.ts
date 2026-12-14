import type { GateConfig } from '@go-go-golems/ctk-gate';
import { ALL, at, NODE } from '#gate/lib.ts';

export default (g: GateConfig) => {
  const scripts = 'ttmp/2026/12/14/CTK-ARCH-004--composable-handles-and-shared-optimization-plans/scripts/';
  const files = [scripts + '05-run-guides.mjs', scripts + '06-compare-plans.mjs', scripts + '08-typed-clients.mjs'];
  const name = 'task/editable-plans';
  g.suite({
    name, what: 'Run the API guides and compare independently edited Typed occurrences',
    cwd: '.', argv: ['bash', '-ec', files.map(f => [...NODE, f].join(' ')).join(' && ')],
    report: 'exit', arch: ['x64'], jobs: 1, minutes: 1, timeout: 10,
    workspaces: ['packages/toolkit', 'apps/typed'],
    inputs: { paths: [...files, 'packages/toolkit/docs/*.md', 'apps/typed/corpus/**', 'apps/typed/scripts/corpus.ts', 'apps/typed/test/fixtures/reference-r0.json'], npm: true },
    expect: { ok: at(1) }, tiers: ALL,
  });
  g.join('test', { suites: [name], when: 'reached', strength: 'required', why: 'Qualify the API examples and corpus experiment' });
};
