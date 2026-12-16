import type { GateConfig } from '@go-go-golems/ctk-gate';
import { ALL, at, NODE } from '#gate/lib.ts';
import pinned, { data, scripts } from './61-pinned.ts';

export default (g: GateConfig) => {
  pinned(g);
  const tests = ['gray', 'portable', 'library', 'streams', 'stream-file', 'reader-stream', 'format', 'format-plan'];
  const command = NODE.join(' ') + ' --test ' + tests.map(x => 'test/' + x + '.test.ts').join(' ');
  g.suite({
    name: 'cl/gray', what: 'Extensible Common Lisp streams in both modes',
    cwd: 'apps/common-lisp', argv: ['bash', '-ec', command + '\nTK_CHECKS=1 ' + command], report: 'node-test',
    arch: ['x64', 'arm64'], jobs: 1, minutes: 1, timeout: 10,
    workspaces: ['apps/common-lisp', 'packages/mid', 'packages/toolkit'],
    inputs: { tools: ['node'], npm: true },
    expect: { 'checks-off': at(66), 'checks-on': at(66) }, tiers: ALL,
  });
  g.join('test', { suites: ['cl/gray'], when: 'reached', strength: 'required', why: 'Gray stream operations' });
  for (const probe of ['12-gray-probe', 'tgs', 'flexi', 'flexi-corpus']) {
    const script = probe === '12-gray-probe' ? probe : '12-gray-systems';
    const name = 'cl/' + probe;
    const what = 'Check implementation hooks and upstream Gray stream behavior';
    g.suite({
      name, what, cwd: '.', report: 'exit',
      argv: ['bash', '-ec', '"$@" && TK_CHECKS=1 "$@"', 'two-modes',
             ...NODE, scripts + script + '.mjs', '{thirdParty}/' + data, probe],
      arch: ['x64','arm64'], jobs: 1, minutes: probe === 'flexi-corpus' ? 90 : 2,
      timeout: probe === 'flexi-corpus' ? 180 : 20, fetch: [data],
      workspaces: ['apps/common-lisp','packages/toolkit','packages/mid'],
      inputs: { paths: [scripts + '20-*', scripts + '12-*'], tools: ['node'], npm: true },
      expect: { ok: at(1) }, tiers: ALL,
    });
    g.join('test', { suites: [name], when: 'reached', strength: 'required', why: what });
  }
};
