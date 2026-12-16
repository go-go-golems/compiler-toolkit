import type { GateConfig } from '@go-go-golems/ctk-gate';
import { ALL, at, NATIVE_TOOLS, NODE } from '#gate/lib.ts';

export default (g: GateConfig) => {
  const name = 'cl/scheme-snapshot', what = 'Decode a shared Scheme pair on native and WebAssembly re-entry';
  const run = NODE.join(' ') + ' --test test/publication.test.ts';
  g.suite({
    name, what, cwd: 'apps/scheme',
    argv: ['bash', '-c', `${run} && TK_CHECKS=1 ${run}`], report: 'node-test',
    arch: ['x64', 'arm64'], jobs: 1, minutes: 1, timeout: 15,
    workspaces: ['apps/scheme'],
    inputs: { own: ['package.json', 'src/**', 'test/publication.test.ts'], tools: NATIVE_TOOLS },
    expect: { 'checks-off': at(2), 'checks-on': at(2) }, tiers: ALL,
  });
  g.join('test', { suites: [name], when: 'reached', strength: 'required', why: what });
};
