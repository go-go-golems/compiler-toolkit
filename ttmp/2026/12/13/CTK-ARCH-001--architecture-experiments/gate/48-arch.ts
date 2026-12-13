import type { GateConfig } from '@go-go-golems/ctk-gate';
import { ALL, at, NODE } from '#gate/lib.ts';

const ticket = 'ttmp/2026/12/13/CTK-ARCH-001--architecture-experiments';
export default (g: GateConfig) => {
  g.suite({
    name: 'task/arch', what: 'JS lowering, session ownership, inspectable docs and term layout',
    cwd: '.', argv: [...NODE, '--test', ticket + '/scripts/03-architecture.test.ts'],
    report: 'node-test', arch: ['x64'], jobs: 1, minutes: 0.2, timeout: 5,
    workspaces: ['apps/js', 'apps/typed', 'apps/workbench'],
    inputs: { paths: [ticket + '/scripts/**', 'apps/typed/corpus/gcd/**', 'apps/js/runtime/**'], tools: ['node'] },
    expect: { 'checks-off': at(4) }, tiers: ALL,
  });
  g.suite({
    name: 'task/arch-types', what: 'Check the typed lowering table',
    cwd: '.', argv: ['node_modules/.bin/tsc', '--project', ticket + '/scripts/tsconfig.json'],
    report: 'exit', arch: ['x64'], jobs: 1, minutes: 0.2, timeout: 5,
    workspaces: ['apps/js','apps/typed','apps/workbench'],
    inputs: { paths: [ticket + '/scripts/**'], npm: true },
    expect: {ok: at(1)}, tiers: ALL,
  });
  g.join('test', {suites:['task/arch','task/arch-types'], when:'reached', strength:'required', why:'CTK-ARCH-001 experiments'});
};
