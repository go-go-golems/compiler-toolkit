import type { GateConfig } from '@go-go-golems/ctk-gate';
import { ALL, at, NODE, NATIVE_TOOLS } from '#gate/lib.ts';
import bootstrap, { scripts, data, workspaces } from './50-bootstrap.ts';

export default (g: GateConfig) => {
  if (!g.fetch.get(data)) bootstrap(g);
  const name = 'cl/print-oracle', what = 'SBCL RT outcomes for reviewed fixed and exponential fields';
  g.suite({
    name, what, cwd: '.', report: 'exit', argv: [...NODE, scripts + '88-oracle.mjs', '{thirdParty}'],
    fetch: [data], arch: ['x64'], jobs: 1, minutes: 2, timeout: 30, workspaces,
    inputs: { paths: [scripts + '01-archive.mjs', scripts + '88-oracle.*'], tools: NATIVE_TOOLS, npm: true },
    expect: { ok: at(1) }, tiers: ALL,
  });
  g.join('test', { suites: [name], when: 'reached', strength: 'required', why: what });
};
