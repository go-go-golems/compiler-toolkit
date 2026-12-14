import type { GateConfig } from '@go-go-golems/ctk-gate';
import { ALL, at, NODE } from '#gate/lib.ts';

const ticket = 'ttmp/2026/12/13/CTK-COVERAGE-001--measure-language-coverage-against-pinned-upstream-suites';
const script = ticket + '/scripts/test262-inventory.mjs';

export default (g: GateConfig) => {
  g.suite({
    name: 'js/inventory', what: 'Reconcile Test262 discovery, exclusions and both engine ledgers',
    cwd: '.', argv: [...NODE, script], report: 'exit', arch: ['x64'], jobs: 1, minutes: 1, timeout: 10,
    workspaces: ['apps/js'], fetch: ['js-test262'], tiers: ALL, expect: { ok: at(1) },
    inputs: { paths: [script, ticket + '/sources/test262-snapshot.json'], tools: ['node'], npm: true },
  });
  g.join('test', { suites: ['js/inventory'], when: 'reached', strength: 'required', why: 'Check the pinned Test262 inventory' });
};
