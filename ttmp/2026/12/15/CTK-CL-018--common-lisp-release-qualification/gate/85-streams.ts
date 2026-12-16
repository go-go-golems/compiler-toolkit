import type { GateConfig } from '@go-go-golems/ctk-gate';
import { ALL, at, NODE, NATIVE_TOOLS } from '#gate/lib.ts';
import bootstrap, { scripts, data, workspaces, registryInputs, registryArgs } from './50-bootstrap.ts';

export default (g: GateConfig) => {
  const name = 'cl/qual-printing', what = 'Stream direction, Gray, printing, logical layout and FORMAT';
  const files = ['streams', 'gray', 'printing', 'format', 'format-plan', 'format-numbers'];
  const run = [...NODE, '--test', ...files.map(file => 'test/' + file + '.test.ts')].join(' ');
  g.suite({
    name, what, cwd: 'apps/common-lisp', report: 'node-test', argv: ['bash', '-ec', run + '\nTK_CHECKS=1 ' + run],
    arch: ['x64', 'arm64'], jobs: 1, minutes: 1, timeout: 20, workspaces,
    inputs: { tools: NATIVE_TOOLS, npm: true }, expect: { 'checks-off': at(63), 'checks-on': at(63) }, tiers: ALL,
  });
  g.join('test', { suites: [name], when: 'reached', strength: 'required', why: what });

  if (!g.fetch.get(data)) bootstrap(g);
  // ENSURE-DIRECTORIES-EXIST.8 creates scratch/ for four subsequent stream tests.
  const selections = { streams: 'files,streams', printing: 'files,streams,printer' };
  for (const mode of ['vm', 'native']) for (const [label, selection] of Object.entries(selections)) {
    const name = 'cl/rt-' + mode + '-' + label, what = 'Collect ' + selection + ' in ' + mode;
    // Use the same limits and target configuration as the chapter runner in 54-chapters.ts.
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
