import type { GateConfig } from '@go-go-golems/ctk-gate';
import { ALL, at, NODE } from '#gate/lib.ts';

export default (g: GateConfig) => {
  const name = 'task/routes';
  const file = 'ttmp/2026/12/14/CTK-ARCH-005--qualification-and-post-refactoring-architecture-review/scripts/routes.mjs';
  g.suite({
    name, what: 'Check six public compiler graphs before and after edits',
    cwd: '.', argv: [...NODE, file], report: 'exit', arch: ['x64'],
    jobs: 1, minutes: 1, timeout: 10,
    workspaces: ['apps/halide','apps/minikanren','apps/evm','apps/hm','apps/datalog','apps/match'],
    inputs: { paths: [file], npm: true }, expect: {ok: at(1)}, tiers: ALL,
  });
  g.join('test',{suites:[name],when:'reached',strength:'required',why:'Verify stage ownership across clients'});
};
