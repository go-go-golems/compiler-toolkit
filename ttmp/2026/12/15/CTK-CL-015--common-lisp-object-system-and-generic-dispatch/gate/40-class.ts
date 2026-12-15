import type { GateConfig } from '@go-go-golems/ctk-gate';
import { ALL, at, NODE } from '#gate/lib.ts';

const ticket = 'ttmp/2026/12/15/CTK-CL-015--common-lisp-object-system-and-generic-dispatch';
export default (g: GateConfig) => {
  g.suite({
    name: 'cl/class-probe', what: 'Check the CLOS source example and class identity after detachment on SBCL',
    cwd: '.', argv: [...NODE, ticket + '/scripts/01-class.mjs'],
    report: 'exit', arch: ['x64'], jobs: 1, minutes: 1, timeout: 10,
    workspaces: ['apps/common-lisp', 'packages/toolkit', 'packages/mid', 'packages/run'],
    inputs: { paths: [ticket + '/scripts/01-*'], tools: ['node'], npm: true },
    expect: { ok: at(1) }, tiers: ALL,
  });
  g.suite({
    name: 'cl/object-types', what: 'Check nominal identity and precedence in the object protocols',
    cwd: '.', argv: [...NODE, ticket + '/scripts/02-types.mjs'],
    report: 'exit', arch: ['x64', 'arm64'], jobs: 1, minutes: 1, timeout: 10,
    workspaces: ['apps/common-lisp', 'packages/toolkit', 'packages/mid', 'packages/run'],
    inputs: { paths: [ticket + '/scripts/02-*'], tools: ['node'], npm: true },
    expect: { ok: at(1) }, tiers: ALL,
  });
  g.suite({
    name: 'cl/redirect', what: 'Trace forward calls through collection and class identity changes',
    cwd: '.', argv: [...NODE, ticket + '/scripts/03-redirect.mjs'],
    report: 'exit', arch: ['x64', 'arm64'], jobs: 1, minutes: 1, timeout: 10,
    workspaces: ['apps/common-lisp', 'packages/toolkit', 'packages/mid', 'packages/run'],
    inputs: { paths: [ticket + '/scripts/03-*'], tools: ['node'], npm: true },
    expect: { ok: at(1) }, tiers: ALL,
  });
  g.suite({
    name: 'cl/object-random', what: 'Test random state identity, sampling, binding and readable structure literals',
    cwd: '.', argv: [...NODE, ticket + '/scripts/04-random.mjs'],
    report: 'exit', arch: ['x64', 'arm64'], jobs: 1, minutes: 1, timeout: 10,
    workspaces: ['apps/common-lisp', 'packages/toolkit', 'packages/mid', 'packages/run'],
    inputs: { paths: [ticket + '/scripts/04-*'], tools: ['node'], npm: true },
    expect: { ok: at(1) }, tiers: ALL,
  });
  g.suite({
    name: 'cl/object-protocol', what: 'Check generic operations shared with conditions, documentation and printing',
    cwd: '.', argv: [...NODE, ticket + '/scripts/07-protocol.mjs'],
    report: 'exit', arch: ['x64', 'arm64'], jobs: 1, minutes: 1, timeout: 10,
    workspaces: ['apps/common-lisp', 'packages/toolkit', 'packages/mid', 'packages/run'],
    inputs: { paths: [ticket + '/scripts/07-*'], tools: ['node'], npm: true },
    expect: { ok: at(1) }, tiers: ALL,
  });
  g.suite({
    name: 'cl/object-load', what: 'Relocate load-time results and user-defined instances with cyclic initializers',
    cwd: '.', argv: [...NODE, ticket + '/scripts/08-load.mjs'],
    report: 'exit', arch: ['x64', 'arm64'], jobs: 1, minutes: 1, timeout: 10,
    workspaces: ['apps/common-lisp', 'packages/toolkit', 'packages/mid', 'packages/run'],
    inputs: { paths: [ticket + '/scripts/08-*'], tools: ['node'], npm: true },
    expect: { ok: at(1) }, tiers: ALL,
  });
  g.suite({
    name: 'cl/object-cache', what: 'Check selector reuse, redefinition, keyword checks and object retention',
    cwd: '.', argv: [...NODE, ticket + '/scripts/09-cache.mjs'],
    report: 'exit', arch: ['x64', 'arm64'], jobs: 1, minutes: 1, timeout: 10,
    workspaces: ['apps/common-lisp', 'packages/toolkit', 'packages/mid', 'packages/run'],
    inputs: { paths: [ticket + '/scripts/09-*'], tools: ['node'], npm: true },
    expect: { ok: at(1) }, tiers: ALL,
  });
  g.suite({
    name: 'cl/object-workloads', what: 'Compare dispatch counts and checksums across selectors without timing',
    cwd: '.', argv: [...NODE, ticket + '/scripts/06-dispatch.mjs'],
    report: 'exit', arch: ['x64', 'arm64'], jobs: 1, minutes: 1, timeout: 10,
    workspaces: ['apps/common-lisp', 'packages/toolkit', 'packages/mid', 'packages/run'],
    inputs: { paths: [ticket + '/scripts/06-*'], tools: ['node'], npm: true },
    expect: { ok: at(1) }, tiers: ALL,
  });
  g.join('test', { suites: ['cl/class-probe', 'cl/object-types', 'cl/redirect', 'cl/object-random', 'cl/object-protocol', 'cl/object-load', 'cl/object-cache', 'cl/object-workloads'], when: 'reached', strength: 'required',
    why: 'Exercise the CTK-CL-015 semantic boundary' });
};
