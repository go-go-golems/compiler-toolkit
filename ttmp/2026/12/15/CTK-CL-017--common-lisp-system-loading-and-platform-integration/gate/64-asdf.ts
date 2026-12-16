import type { GateConfig } from '@go-go-golems/ctk-gate';
import { ALL, at, NODE } from '#gate/lib.ts';
import pinned, { data, scripts } from './61-pinned.ts';

export default (g: GateConfig) => {
  pinned(g);
  const name = 'cl/asdf-boot';
  const what = 'Run UIOP and ASDF in CTK with an isolated source registry';
  g.suite({
    name, what, cwd: '.', argv: [...NODE, scripts + '20-port.mjs', '{thirdParty}/' + data], report: 'exit',
    arch: ['x64', 'arm64'], jobs: 1, minutes: 1, timeout: 20, fetch: [data],
    workspaces: ['apps/common-lisp','packages/toolkit','packages/mid'],
    inputs: { paths: [scripts + '20-*', scripts + 'sample/*'], tools: ['node'], npm: true },
    expect: { ok: at(1) }, tiers: ALL,
  });
  g.join('test', { suites: [name], when: 'reached', strength: 'required', why: what });
};
