import type { GateConfig } from '@go-go-golems/ctk-gate';
import { ALL, at, NATIVE_TOOLS, NODE } from '#gate/lib.ts';

export default (g: GateConfig) => {
  const workspaces = ['apps/common-lisp', 'packages/toolkit', 'packages/run', 'packages/mid', 'packages/backend', 'packages/rv32'];
  function tests(id: string, files: string[], count: number) {
    const name = 'cl/storage-' + id, what = 'Common Lisp bounded allocation regressions in ' + files.join(', ');
    const run = [...NODE, '--test', ...files.map(f => 'test/' + f + '.test.ts')].join(' ');
    g.suite({
      name, what, cwd: 'apps/common-lisp', report: 'node-test',
      argv: ['bash', '-ec', run + '\nTK_CHECKS=1 ' + run],
      arch: ['x64', 'arm64'], jobs: 1, minutes: 1, timeout: 20, workspaces,
      inputs: { tools: NATIVE_TOOLS, npm: true }, tiers: ALL,
      expect: { 'checks-off': at(count), 'checks-on': at(count) },
    });
    g.join('test', { suites: [name], when: 'reached', strength: 'required', why: what });
  }
  tests('heap', ['heap'], 18);
  tests('session', ['storage-pressure'], 7);
  tests('regressions', ['recovery', 'recovery-macros', 'reader', 'reader-stream', 'image', 'native-machine'], 82);
};
