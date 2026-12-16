import type { GateConfig } from '@go-go-golems/ctk-gate';
import { ALL, at, NATIVE_TOOLS, NODE } from '#gate/lib.ts';
import bootstrap, { scripts, data, workspaces, registryInputs, registryArgs } from '../../../15/CTK-CL-018--common-lisp-release-qualification/gate/50-bootstrap.ts';

// Preserve the CL-018 original order, random-state seed, active exclusions,
// runner and receipts. Include FILES before STREAMS to create its work directory.
const selection = 'symbols,hash-tables,packages,strings,characters,pathnames,files,streams,printer,reader';
export default (g: GateConfig) => {
  if (!g.fetch.get(data)) bootstrap(g);
  for (const mode of ['vm', 'native']) {
    const name = 'cl/readability-rt-' + mode;
    const what = 'Observe original RT chapters touched by readable Lisp files under ' + mode;
    // Same allowance as CL-018's original chapter replay, gate/54-chapters.ts.
    g.suite({
      name, what, cwd: '.', report: 'exit',
      argv: [...NODE, scripts + '03-run.mjs', mode, selection, ...registryArgs],
      fetch: [data], arch: ['x64', 'arm64'], jobs: 1, minutes: 134, timeout: 268, workspaces,
      inputs: { paths: [...registryInputs, scripts + '03-*'], tools: NATIVE_TOOLS, npm: true },
      expect: { ok: at(1) }, tiers: ALL,
    });
    g.join('test', { suites: [name], when: 'reached', strength: 'required', why: what });
  }
};
