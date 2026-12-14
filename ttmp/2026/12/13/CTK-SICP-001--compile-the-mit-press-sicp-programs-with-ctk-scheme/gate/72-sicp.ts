import type { GateConfig } from '@go-go-golems/ctk-gate';
import { ALL, NATIVE_TOOLS, NODE, at } from '#gate/lib.ts';

const ticket = 'ttmp/2026/12/13/CTK-SICP-001--compile-the-mit-press-sicp-programs-with-ctk-scheme';
export default (g: GateConfig) => {
  g.suite({
    name: 'scheme/sicp', what: 'Compare pinned SICP programs against Guile on Mid, Wasm and native',
    cwd: '.', argv: [...NODE, ticket + '/scripts/compare.mjs'], report: 'exit',
    arch: ['x64'], jobs: 1, minutes: 1, timeout: 5,
    workspaces: ['apps/scheme'],
    inputs: { paths: [ticket + '/scripts/**', ticket + '/sources/ch*.html', ticket + '/sources/SHA256SUMS'],
      tools: NATIVE_TOOLS, npm: true },
    expect: { ok: at(1) }, tiers: ALL,
  });
  g.join('test', { suites: ['scheme/sicp'], when: 'reached', strength: 'required', why: 'SICP verification using local Guile' });
};
