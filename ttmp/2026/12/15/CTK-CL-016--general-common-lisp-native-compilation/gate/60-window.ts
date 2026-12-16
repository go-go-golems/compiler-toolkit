import type { GateConfig } from '@go-go-golems/ctk-gate';
import { ALL, at, NODE } from '#gate/lib.ts';

const ticket = 'ttmp/2026/12/15/CTK-CL-016--general-common-lisp-native-compilation';
export default (g: GateConfig) => {
  const cases = [
    ['cl/window-image-probe', 'Load a runtime-free Mid leaf locally and release all mappings', '10-image'],
    ['cl/window-views', 'Observe a live mapping and changing backing buffers', '11-views'],
    ['cl/window-descriptor', 'Reject incompatible ABI descriptors without retaining their mappings', '12-descriptor'],
  ];
  for (const [name, what, file] of cases) g.suite({
    name, what, cwd: '.', argv: [...NODE, ticket + '/scripts/' + file + '.mjs'],
    report: 'exit', arch: ['x64', 'arm64'], jobs: 1, minutes: 1, timeout: 10,
    workspaces: ['packages/run', 'packages/backend', 'packages/mid', 'packages/toolkit'],
    inputs: { paths: [ticket + '/scripts/' + file + '.*'], tools: ['node', 'cc'], npm: true },
    expect: { ok: at(1) }, tiers: ALL,
  });
  g.join('test', { suites: cases.map(([name]) => name), when: 'reached', strength: 'required', why: 'Check CL-016 loader and memory ownership' });
};
