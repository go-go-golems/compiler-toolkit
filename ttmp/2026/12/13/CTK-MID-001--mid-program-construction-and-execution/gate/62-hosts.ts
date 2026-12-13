import type { GateConfig } from '@go-go-golems/ctk-gate';
import { ALL, at, NODE, NATIVE_TOOLS } from '#gate/lib.ts';

const ticket = 'ttmp/2026/12/13/CTK-MID-001--mid-program-construction-and-execution';
export default (g: GateConfig) => {
  g.suite({
    name: 'task/hosts', what: 'Browser imports and repeated JS builds of the same prepared program',
    cwd: '.', argv: [...NODE, '--expose-gc', ticket + '/scripts/01-hosts.mjs'],
    report: 'exit', arch: ['x64'], jobs: 1, minutes: 1, timeout: 10,
    workspaces: ['apps/js', 'apps/workbench'],
    inputs: { paths: [ticket + '/scripts/**'], tools: NATIVE_TOOLS, npm: true },
    expect: { ok: at(1) }, tiers: ALL,
  });
  g.join('test', { suites: ['task/hosts'], when: 'reached', strength: 'required', why: 'Node and browser separation' });
};
