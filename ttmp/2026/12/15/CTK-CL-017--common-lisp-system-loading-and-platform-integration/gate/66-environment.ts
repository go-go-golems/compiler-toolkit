import type { GateConfig } from '@go-go-golems/ctk-gate';
import { ALL, at, NODE } from '#gate/lib.ts';

const ticket = 'ttmp/2026/12/15/CTK-CL-017--common-lisp-system-loading-and-platform-integration';
const coverage = 'ttmp/2026/12/13/CTK-COVERAGE-001--measure-language-coverage-against-pinned-upstream-suites';
const history = 'ttmp/2026/12/13/CTK-CL-006--compile-common-lisp-strings-and-characters/sources/inventory.tsv';
const register = 'ttmp/2026/12/13/CTK-CL-004--inventory-the-complete-common-lisp-ansi-registry/scripts/02-register.lisp';
const fixtures = 'ttmp/2026/12/15/CTK-CL-015--common-lisp-object-system-and-generic-dispatch/scripts/32-vm.mjs';
const shared = 'ttmp/2026/12/14/CTK-CL-011--common-lisp-execution-and-interactive-evaluation/scripts/04-differential.mjs';

export default (g: GateConfig) => {
  const probe = 'cl/environment-probe';
  g.suite({
    name: probe, what: 'Check a private editor hook, a virtual home and the missing macros before implementation',
    cwd: '.', report: 'exit', arch: ['x64'], jobs: 1, minutes: 1, timeout: 10,
    argv: ['bash', '-ec', 'HOME=/ ' + NODE.join(' ') + ' ' + ticket + '/scripts/39a-services.mjs'],
    workspaces: ['apps/common-lisp', 'packages/toolkit', 'packages/mid', 'packages/run'],
    inputs: { paths: [ticket + '/scripts/39a-services.mjs'], tools: ['node'], npm: true },
    expect: { ok: at(1) }, tiers: ALL,
  });
  g.join('test', { suites: [probe], when: 'reached', strength: 'required', why: 'Check reference environmental services' });
  const name = 'cl/platform-ansi';
  const what = 'Pair all 209 ANSI environmental cases with SBCL and check every standard function binding';
  const command = 'HOME=/ ' + NODE.join(' ') + ' ' + ticket + '/scripts/39-environment.mjs "$@"';
  g.suite({
    name, what, cwd: '.', report: 'exit',
    argv: ['bash', '-ec', command + ' && TK_CHECKS=1 ' + command, name,
      '{thirdParty}', coverage, register, history, ticket + '/scripts/39-reference.lisp'],
    arch: ['x64'], jobs: 1, minutes: 5, timeout: 20,
    workspaces: ['apps/common-lisp', 'packages/toolkit', 'packages/mid', 'packages/run'],
    inputs: { paths: [ticket + '/scripts/39-*', shared, fixtures, history, register,
      coverage + '/scripts/registry.lisp', coverage + '/sources/ansi-registry.json'], tools: ['node'], npm: true },
    expect: { ok: at(1) }, fetch: ['ctk-ansi-registry'], tiers: ALL,
  });
  g.join('test', { suites: [name], when: 'reached', strength: 'required', why: what });
};
