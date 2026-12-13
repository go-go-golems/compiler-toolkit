import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import type { GateConfig } from '@go-go-golems/ctk-gate';
import { ALL, at, NODE, NATIVE_TOOLS } from '#gate/lib.ts';

const ticket = 'ttmp/2026/12/13/CTK-CL-002--cross-function-common-lisp-values-and-exits';
export default (g: GateConfig) => {
  const data = 'ctk-cl-ansi-b9536e286dcff1c221c8aa8aa235e45d1cfc4b4b';
  g.dataPins(root => ({ [data]: createHash('sha256').update(readFileSync(root + '/' + ticket + '/scripts/ansi.json')).digest('hex') }));
  g.fetch({ name: data, what: 'Pinned ANSI Common Lisp control tests', argv: ['node', ticket + '/scripts/fetch-ansi.mjs'] });
  g.suite({
    name: 'cl/ansi', what: 'Compare ANSI control tests in SBCL with their translated Mid observations',
    cwd: '.', argv: [...NODE, ticket + '/scripts/compare-ansi.mjs', '{thirdParty}'],
    report: 'exit', arch: ['x64'], jobs: 1, minutes: 1, timeout: 10,
    workspaces: ['apps/common-lisp', 'packages/toolkit', 'packages/mid', 'packages/run'],
    inputs: { paths: [ticket + '/scripts/**', 'apps/common-lisp/test/ansi.ts'], tools: ['node'], npm: true },
    expect: { ok: at(1) }, fetch: [data], tiers: ALL,
  });
  g.join('test', { suites: ['cl/ansi'], when: 'reached', strength: 'required', why: 'Check ANSI fixture provenance and outcomes' });
  const name = 'cl/abi';
  g.suite({
    name, what: 'Compare Common Lisp calls and cleanup with SBCL on Mid, Wasm and native',
    cwd: '.', argv: [...NODE, ticket + '/scripts/compare.mjs'],
    report: 'exit', arch: ['x64'], jobs: 1, minutes: 1, timeout: 10,
    workspaces: ['apps/common-lisp', 'packages/toolkit', 'packages/mid', 'packages/backend', 'packages/run'],
    inputs: { paths: [ticket + '/scripts/**', 'apps/common-lisp/test/transfer.ts'], tools: NATIVE_TOOLS, npm: true },
    expect: { ok: at(1) }, tiers: ALL,
  });
  g.join('test', { suites: [name], when: 'reached', strength: 'required', why: 'Compare the CL calling convention with SBCL' });
};
