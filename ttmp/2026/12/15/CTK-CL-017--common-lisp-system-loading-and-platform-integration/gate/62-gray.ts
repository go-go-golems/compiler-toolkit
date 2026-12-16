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
  for (const probe of ['12-gray-probe', 'tgs', 'flexi', 'flexi-corpus', 'flexi-files', 'flexi-probe', 'flexi-transit']) {
    const transit = probe === 'flexi-probe' || probe === 'flexi-transit';
    const script = transit ? '13-transcodes' : probe === '12-gray-probe' ? probe : '12-gray-systems';
    const name = 'cl/' + probe;
    const argv = [...NODE, scripts + script + '.mjs', '{thirdParty}/' + data, probe === 'flexi-probe' ? 'probe' : probe];
    const large = transit || probe === 'flexi-corpus' || probe === 'flexi-files';
    const what = 'Check implementation hooks and upstream Gray stream behavior';
    g.suite({
      name, what, cwd: '.', report: 'exit',
      argv: large ? argv : ['bash', '-ec', '"$@" && TK_CHECKS=1 "$@"', 'two-modes', ...argv],
      arch: large ? ['x64'] : ['x64','arm64'], jobs: 1,
      minutes: probe === 'flexi-files' ? 120 : large ? 15 : 2,
      timeout: probe === 'flexi-files' ? 240 : large ? 60 : 20, fetch: [data],
      workspaces: ['apps/common-lisp','packages/toolkit','packages/mid'],
      inputs: { paths: [scripts + '20-*', scripts + '12-*', ...(transit ? [scripts + '13-*'] : [])], tools: ['node'], npm: true },
      expect: { ok: at(1) }, tiers: ALL,
    });
    g.join('test', { suites: [name], when: 'reached', strength: 'required', why: what });
  }
};
