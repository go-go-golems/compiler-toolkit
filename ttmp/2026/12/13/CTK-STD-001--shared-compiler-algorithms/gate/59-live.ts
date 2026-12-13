import type { GateConfig } from '@go-go-golems/ctk-gate';
import { ALL, at, NODE } from '#gate/lib.ts';

const ticket = 'ttmp/2026/12/13/CTK-STD-001--shared-compiler-algorithms';
export default (g: GateConfig) => {
  g.suite({
    name: 'task/live', what: 'Liveness visits and recorded operand slots on JS and C',
    cwd: '.', argv: [...NODE, ticket + '/scripts/01-live.mjs'],
    report: 'exit', arch: ['x64'], jobs: 1, minutes: 1, timeout: 5,
    workspaces: ['apps/c', 'apps/js'],
    inputs: { paths: [ticket + '/scripts/**', 'apps/workbench/projects/js/sort/**', 'apps/workbench/projects/examples/freestanding.c'], tools: ['node'] },
    expect: { ok: at(1) }, tiers: ALL,
  });
  g.join('test', { suites: ['task/live'], when: 'reached', strength: 'required', why: 'Record only the requested live sets' });
};
