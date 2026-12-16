import type { GateConfig } from '@go-go-golems/ctk-gate';
import { ALL, at, NATIVE_TOOLS, NODE } from '#gate/lib.ts';
import bootstrap, { scripts, data, workspaces, registryInputs, registryArgs } from './50-bootstrap.ts';

export default (g: GateConfig) => {
  if (!g.fetch.get(data)) bootstrap(g);
  const name = 'cl/print-effects', what = 'Diagnose an earlier RT dispatch mutation at two observations of the same print';
  // Same registry setup and small-probe limits as 50-bootstrap.ts.
  g.suite({
    name, what, cwd: '.', report: 'exit',
    argv: [...NODE, scripts + '86-print-effects.mjs', ...registryArgs],
    fetch: [data], arch: ['x64', 'arm64'], jobs: 1, minutes: 2, timeout: 30, workspaces,
    inputs: { paths: [...registryInputs, scripts + '86-*'], tools: NATIVE_TOOLS, npm: true },
    expect: { ok: at(1) }, tiers: ALL,
  });
  g.join('test', { suites: [name], when: 'reached', strength: 'required', why: what });
};
