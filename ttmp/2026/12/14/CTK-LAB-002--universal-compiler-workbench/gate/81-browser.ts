// Local Chromium only. Keep the three standalone builds and their checks in the same job.
import type { GateConfig } from '@go-go-golems/ctk-gate';
import { ALL, at, NODE } from '#gate/lib.ts';

export default (g: GateConfig) => {
  const file = 'ttmp/2026/12/14/CTK-LAB-002--universal-compiler-workbench/scripts/01-graph-browser.ts';
  const name = 'browser/lab-graphs';
  const builds = ['languages', 'typed', 'js'].map(id => 'npm run build -w apps/workbench -- --' + id);
  g.suite({
    name, what: 'Standalone language routes and the Graph tab in Chromium', cwd: '.',
    argv: ['bash', '-ec', [...builds, [...NODE, file].join(' ')].join(' && ')],
    report: 'exit', arch: ['x64'], jobs: 1, minutes: 3, timeout: 30,
    workspaces: ['apps/workbench'],
    inputs: { paths: [file], unenforced: 'Local Playwright Chromium binary and its temporary browser profile' },
    expect: { ok: at(1) }, tiers: ALL,
  });
  g.join('test', { suites: [name], when: 'reached', strength: 'required', why: 'Exercise three file: pages in local Chromium' });
};
