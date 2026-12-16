import type { GateConfig } from '@go-go-golems/ctk-gate';
import { ALL, at, NODE } from '#gate/lib.ts';
import pinned, { data, scripts } from './61-pinned.ts';

export default (g: GateConfig) => {
  pinned(g);
  const coverage = 'cl/flexi-coverage', evidence = scripts.replace(/scripts\/$/, 'sources');
  g.suite({
    name: coverage, what: 'Audit every upstream Flexi source row and comparison count',
    cwd: '.', argv: [...NODE, scripts + '13-coverage.mjs', '{thirdParty}/' + data, evidence], report: 'exit',
    arch: ['x64'], jobs: 1, minutes: 1, timeout: 10, fetch: [data],
    workspaces: ['apps/common-lisp'],
    inputs: { paths: [scripts + '13-coverage.mjs', evidence + '/13-files-*.txt'], tools: ['node'] },
    expect: { ok: at(1) }, tiers: ALL,
  });
  g.join('test', { suites: [coverage], when: 'reached', strength: 'required', why: 'Disjoint upstream matrix results' });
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
  // Ceilings of the per-family projections in sources/13-estimate.txt.
  // Unicode is split by input encoding and byte order into five groups.
  const runs = new Map(Object.entries({
    kafka: 16, tilton: 6, mac_chars: 2, hebrew: 5, russian: 2, xjt: 2, 'xjt-probe': 2,
    'unicode_demo-utf8': 19, 'unicode_demo-ucs2_le': 20, 'unicode_demo-ucs2_be': 21,
    'unicode_demo-ucs4_le': 28, 'unicode_demo-ucs4_be': 25,
  }).map(([key, minutes]) => ['flexi-files-' + key, minutes] as const));
  for (const probe of ['12-gray-probe', 'tgs', 'flexi', 'flexi-corpus', 'flexi-probe', 'flexi-transit', ...runs.keys()]) {
    const matrix = runs.get(probe);
    const transit = matrix !== undefined || probe === 'flexi-probe' || probe === 'flexi-transit';
    const script = transit ? '13-transcodes' : probe === '12-gray-probe' ? probe : '12-gray-systems';
    const name = 'cl/' + probe;
    const argv = [...NODE, scripts + script + '.mjs', '{thirdParty}/' + data, probe === 'flexi-probe' ? 'probe' : probe];
    const large = transit || probe === 'flexi-corpus';
    const what = 'Check implementation hooks and upstream Gray stream behavior';
    g.suite({
      name, what, cwd: '.', report: 'exit',
      argv: large ? argv : ['bash', '-ec', '"$@" && TK_CHECKS=1 "$@"', 'two-modes', ...argv],
      arch: large ? ['x64'] : ['x64','arm64'], jobs: 1,
      minutes: matrix ?? (probe === 'flexi-probe' ? 2 : probe === 'flexi-transit' ? 4 : large ? 15 : 2),
      // Retain the 4:1 timeout margin of the corpus suite for the long
      // groups. The local XJT check needed 147 s for 63 s of quiet-host work.
      timeout: large ? Math.max(60, (matrix ?? 0) * 4) : 20, fetch: [data],
      workspaces: ['apps/common-lisp','packages/toolkit','packages/mid'],
      inputs: { paths: [scripts + '20-*', scripts + '12-*', ...(transit ? [scripts + '13-*'] : [])], tools: ['node'], npm: true },
      expect: { ok: at(1) }, tiers: ALL,
    });
    g.join('test', { suites: [name], when: 'reached', strength: 'required', why: what });
  }
};
