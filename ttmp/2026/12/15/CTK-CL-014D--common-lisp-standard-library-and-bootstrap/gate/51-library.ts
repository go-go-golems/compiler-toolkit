import type { GateConfig } from '@go-go-golems/ctk-gate';
import { ALL, at, NODE } from '#gate/lib.ts';

const ticket = 'ttmp/2026/12/15/CTK-CL-014D--common-lisp-standard-library-and-bootstrap';
export default (g: GateConfig) => {
  g.suite({
    name: 'cl/library-roles', what: 'Compare reference name roles and bootstrap effects',
    cwd: '.', argv: [...NODE, ticket + '/scripts/01-roles.mjs'],
    report: 'exit', arch: ['x64'], jobs: 1, minutes: 1, timeout: 10,
    workspaces: ['apps/common-lisp', 'packages/toolkit', 'packages/mid', 'packages/run'],
    inputs: { paths: [ticket + '/scripts/01-*'], tools: ['node'], npm: true },
    expect: { ok: at(1) }, tiers: ALL,
  });
  g.suite({
    name: 'cl/module-probe', what: 'Check independent compile and load of two interacting library modules',
    cwd: '.', argv: [...NODE, ticket + '/scripts/02-module.mjs'],
    report: 'exit', arch: ['x64'], jobs: 1, minutes: 1, timeout: 10,
    workspaces: ['apps/common-lisp', 'packages/toolkit', 'packages/mid', 'packages/run'],
    inputs: { paths: [ticket + '/scripts/02-*'], tools: ['node'], npm: true },
    expect: { ok: at(1) }, tiers: ALL,
  });
  g.suite({
    name: 'cl/load-time', what: 'Check load-time initialization, portable files and macro phases',
    cwd: '.', argv: [...NODE, ticket + '/scripts/03-sites.mjs'],
    report: 'exit', arch: ['x64'], jobs: 1, minutes: 1, timeout: 10,
    workspaces: ['apps/common-lisp', 'packages/toolkit', 'packages/mid', 'packages/run'],
    inputs: { paths: [ticket + '/scripts/03-*'], tools: ['node'], npm: true },
    expect: { ok: at(1) }, tiers: ALL,
  });
  g.suite({
    name: 'cl/library', what: 'Prepare and link the standard library in independent sessions',
    cwd: '.', argv: [...NODE, ticket + '/scripts/04-start.mjs'],
    report: 'exit', arch: ['x64', 'arm64'], jobs: 1, minutes: 1, timeout: 10,
    workspaces: ['apps/common-lisp', 'packages/toolkit', 'packages/mid', 'packages/run'],
    inputs: { paths: [ticket + '/scripts/04-*'], tools: ['node'], npm: true },
    expect: { ok: at(1) }, tiers: ALL,
  });
  g.suite({
    name: 'cl/startup', what: 'Exercise source and linked startup with the same Lisp caller',
    cwd: '.', argv: [...NODE, ticket + '/scripts/06-measure.mjs'],
    report: 'exit', arch: ['x64', 'arm64'], jobs: 1, minutes: 1, timeout: 10,
    workspaces: ['apps/common-lisp', 'packages/toolkit', 'packages/mid', 'packages/run'],
    inputs: { paths: [ticket + '/scripts/06-*'], tools: ['node'], npm: true },
    expect: { ok: at(1) }, tiers: ALL,
  });
  g.suite({
    name: 'cl/compiler-calls', what: 'Check Lisp compiler operations, documentation and macro calls',
    cwd: '.', argv: [...NODE, ticket + '/scripts/08-compile.mjs'],
    report: 'exit', arch: ['x64', 'arm64'], jobs: 1, minutes: 1, timeout: 10,
    workspaces: ['apps/common-lisp', 'packages/toolkit', 'packages/mid', 'packages/run'],
    inputs: { paths: [ticket + '/scripts/08-*'], tools: ['node'], npm: true },
    expect: { ok: at(1) }, tiers: ALL,
  });
  g.join('test', { suites: ['cl/library-roles', 'cl/module-probe', 'cl/load-time', 'cl/library', 'cl/startup', 'cl/compiler-calls'], when: 'reached', strength: 'required',
    why: 'Exercise the CTK-CL-014D semantic boundary' });
};
