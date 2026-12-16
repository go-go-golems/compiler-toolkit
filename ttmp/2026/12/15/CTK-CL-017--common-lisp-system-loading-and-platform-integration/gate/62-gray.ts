import type { GateConfig } from '@go-go-golems/ctk-gate';
import { ALL, at, NODE } from '#gate/lib.ts';
import pinned, { data, scripts } from './61-pinned.ts';

export default (g: GateConfig) => {
  pinned(g);
  const command = NODE.join(' ') + ' --test test/gray.test.ts test/portable.test.ts test/library.test.ts';
  g.suite({
    name: 'cl/gray', what: 'Extensible Common Lisp streams in both modes',
    cwd: 'apps/common-lisp', argv: ['bash', '-ec', command + '\nTK_CHECKS=1 ' + command], report: 'node-test',
    arch: ['x64', 'arm64'], jobs: 1, minutes: 1, timeout: 60,
    workspaces: ['apps/common-lisp', 'packages/mid', 'packages/toolkit'],
    inputs: { tools: ['node'], npm: true },
    expect: { 'checks-off': at(9), 'checks-on': at(9) }, tiers: ALL,
  });
  g.join('test', { suites: ['cl/gray'], when: 'reached', strength: 'required', why: 'Gray stream operations' });
  for (const probe of ['12-gray-probe', 'tgs', 'flexi']) {
    const script = probe === '12-gray-probe' ? probe : '12-gray-systems';
    const name = 'cl/' + probe;
    const what = 'Check implementation hooks and upstream Gray stream behavior';
    g.suite({
      name, what, cwd: '.', argv: [...NODE, scripts + script + '.mjs', '{thirdParty}/' + data, probe], report: 'exit',
      arch: ['x64','arm64'], jobs: 1, minutes: 3, timeout: 180, fetch: [data],
      workspaces: ['apps/common-lisp','packages/toolkit','packages/mid'],
      inputs: { paths: [scripts + '20-*', scripts + '12-*'], tools: ['node'], npm: true },
      expect: { ok: at(1) }, tiers: ALL,
    });
    g.join('test', { suites: [name], when: 'reached', strength: 'required', why: what });
  }
};
