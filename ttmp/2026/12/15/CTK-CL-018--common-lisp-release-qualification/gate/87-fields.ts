import type { GateConfig } from '@go-go-golems/ctk-gate';
import { ALL, at, NATIVE_TOOLS, NODE } from '#gate/lib.ts';
import { scripts, workspaces } from './50-bootstrap.ts';

export default (g: GateConfig) => {
  const name = 'cl/print-fields', what = 'Observe small argument generation and float rendering in SBCL and CTK';
  g.suite({
    name, what, cwd: '.', report: 'exit', argv: [...NODE, scripts + '87-fields.mjs'],
    arch: ['x64'], jobs: 1, minutes: 1, timeout: 20, workspaces,
    inputs: { paths: [scripts + '87-*'], tools: NATIVE_TOOLS, npm: true },
    expect: { ok: at(1) }, tiers: ALL,
  });
  g.join('test', { suites: [name], when: 'reached', strength: 'required', why: what });
};
