import type { GateConfig } from '@go-go-golems/ctk-gate';
import { ALL, NATIVE_TOOLS, NODE, at } from '#gate/lib.ts';

const ticket = 'ttmp/2026/12/13/CTK-SCHEME-002--compile-the-scheme-lexical-core-to-mid';
export default (g: GateConfig) => {
  g.suite({
    name: 'scheme/guile', what: 'Compare trusted lexical Scheme examples with Guile, Mid, Wasm and native execution',
    cwd: '.', argv: [...NODE, ticket + '/scripts/01-guile.mjs'], report: 'exit',
    arch: ['x64'], jobs: 1, minutes: 1, timeout: 5,
    workspaces: ['apps/scheme'],
    inputs: { paths: [ticket + '/scripts/**', 'apps/scheme/examples/**'], tools: NATIVE_TOOLS, npm: true },
    expect: { ok: at(1) }, tiers: ALL,
  });
  for (const event of ['test', 'checkpoint'] as const)
    g.join(event, { suites: ['scheme/guile'], when: 'reached', strength: 'required', why: 'Compare the Scheme examples against Guile' });
};
