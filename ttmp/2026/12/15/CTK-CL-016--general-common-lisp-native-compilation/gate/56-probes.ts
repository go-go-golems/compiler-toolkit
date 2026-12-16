import type { GateConfig } from '@go-go-golems/ctk-gate';
import { ALL, at, NODE } from '#gate/lib.ts';

const ticket = 'ttmp/2026/12/15/CTK-CL-016--general-common-lisp-native-compilation';
export default (g: GateConfig) => {
  const cases = [
    ['cl/window-probe', 'Check synchronous Node-API access to a signed, offset, bounded buffer', '00-window.mjs'],
    ['cl/counter-vm', 'Inspect verified control flow and results on the counter example', '00-counter.mjs'],
    ['cl/counter-sbcl', 'Compare the counter with the reference implementation', '00-counter.mjs', '--reference'],
  ] as const;
  for (const [name, what, file, arg] of cases) {
    g.suite({
      name, what, cwd: '.', argv: [...NODE, ticket + '/scripts/' + file, ...arg ? [arg] : []],
      report: 'exit', arch: arg ? ['x64'] : ['x64', 'arm64'], jobs: 1, minutes: 1, timeout: 10,
      workspaces: ['apps/common-lisp', 'packages/run'],
      inputs: { paths: [ticket + '/scripts/00-*'], tools: ['node', 'cc'], npm: true },
      expect: { ok: at(1) }, tiers: ALL,
    });
  }
  g.join('test', { suites: cases.map(([name]) => name), when: 'reached', strength: 'required',
    why: 'Check CL-016 design assumptions about buffers, callbacks and effect order' });
};
