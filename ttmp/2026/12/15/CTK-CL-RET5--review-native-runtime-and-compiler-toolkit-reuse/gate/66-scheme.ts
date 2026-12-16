import type { GateConfig } from '@go-go-golems/ctk-gate';
import { ALL, at, NATIVE_TOOLS, NODE } from '#gate/lib.ts';

export default (g: GateConfig) => {
  const scripts = 'ttmp/2026/12/15/CTK-CL-RET5--review-native-runtime-and-compiler-toolkit-reuse/scripts/';
  const study = scripts + '11-scheme-publication.mjs';
  for (const route of ['direct', 'checked']) {
    const name = 'cl/scheme-roots-' + route, what = 'Exercise Scheme roots across calls and tail transfers via ' + route;
    g.suite({
      name, what, cwd: '.', argv: [...NODE, study, route], report: 'exit',
      arch: ['x64', 'arm64'], jobs: 1, minutes: 1, timeout: 15,
      workspaces: ['apps/scheme', 'packages/run', 'packages/mid', 'packages/backend', 'packages/toolkit'],
      inputs: { paths: [study, scripts + '12-programs.mjs'], tools: NATIVE_TOOLS, npm: true },
      expect: { ok: at(1) }, tiers: ALL,
    });
    g.join('test', { suites: [name], when: 'reached', strength: 'required', why: what });
  }
};
