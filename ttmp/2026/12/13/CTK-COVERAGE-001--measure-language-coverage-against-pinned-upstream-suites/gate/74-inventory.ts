import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import type { GateConfig } from '@go-go-golems/ctk-gate';
import { ALL, at, NODE } from '#gate/lib.ts';

const ticket = 'ttmp/2026/12/13/CTK-COVERAGE-001--measure-language-coverage-against-pinned-upstream-suites';
const pin = 'ttmp/2026/12/13/CTK-CL-002--cross-function-common-lisp-values-and-exits/scripts/ansi.json';
const script = ticket + '/scripts/inventory.mjs';
export default (g: GateConfig) => {
  const data = 'ctk-ansi-registry';
  g.dataPins(root => ({ [data]: createHash('sha256').update(readFileSync(root + '/' + script)).update(readFileSync(root + '/' + pin)).digest('hex') }));
  g.fetch({ name: data, what: 'Pinned ANSI Common Lisp suite archive', argv: [...NODE, script, '--fetch'] });
  g.suite({
    name: 'cl/inventory', what: 'Inventory the complete ANSI test registry against CTK translations',
    cwd: '.', argv: [...NODE, script, '{thirdParty}'],
    report: 'exit', arch: ['x64'], jobs: 1, minutes: 1, timeout: 10,
    workspaces: ['apps/common-lisp', 'packages/toolkit', 'packages/mid', 'packages/run'],
    inputs: { paths: [ticket + '/scripts/**', pin, 'apps/common-lisp/test/ansi.ts'], tools: ['node'], npm: true },
    expect: { ok: at(1) }, fetch: [data], tiers: ALL,
  });
  g.join('test', { suites: ['cl/inventory'], when: 'reached', strength: 'required', why: 'Check coverage against the full registry' });
};
