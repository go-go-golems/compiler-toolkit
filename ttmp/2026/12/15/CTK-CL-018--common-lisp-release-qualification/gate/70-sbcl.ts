import type { GateConfig } from '@go-go-golems/ctk-gate';
import { ALL, at, NODE, NATIVE_TOOLS } from '#gate/lib.ts';
import bootstrap, { scripts, data, workspaces, history, ticket } from './50-bootstrap.ts';

export default (g: GateConfig) => {
  if (!g.fetch.get(data)) bootstrap(g);
  function suite(id: string, what: string, file: string, args: string[] = [], minutes = 2) {
    const name = 'cl/sbcl-rt-' + id;
    const paths = [scripts + '01-archive.mjs', scripts + '70-*'];
    if (args.length) paths.push(history, scripts + '71-run.mjs', scripts + '71-rt.lisp', scripts + '71-measure.mjs', scripts + '74-interrupt.lisp');
    if (file.startsWith('72-') || file.startsWith('76-')) paths.push(scripts + file);
    if (file.startsWith('74-')) paths.push(scripts + '74-*');
    if (file.startsWith('75-')) paths.push(scripts + file, ticket + '/sources/71-discrepancies.tsv');
    g.suite({
      name, what, cwd: '.', report: 'exit', argv: [...NODE, scripts + file, '{thirdParty}', ...args],
      fetch: [data], arch: ['x64'], jobs: 1, minutes, timeout: 30, workspaces,
      inputs: { paths, tools: NATIVE_TOOLS, npm: true },
      expect: { ok: at(1) }, tiers: ALL,
    });
    g.join('test', { suites: [name], when: 'reached', strength: 'required', why: what });
  }
  suite('pilot', 'Check the SBCL filesystem policy, RT registry and debugger hooks', '70-pilot.mjs');
  suite('interrupt', 'Observe RT:CONTINUE-TESTING on the stalled empty NIL vector and its neighbors', '74-pilot.mjs');
  suite('ordered', 'Measure each eligible RT test in archive order on SBCL', '71-run.mjs', [history, 'ordered']);
  suite('effects', 'Isolate the archived scratch directory prerequisite in separate SBCL runs', '72-effects.mjs', [history]);
  // The pilot took seven Gate seconds for one fresh archive and process.
  // The discrepancy inventory has 66 printer and 80 other cases. Include
  // the three extra local-only mismatches with the second group.
  for (const [group, count] of [['printer', 66], ['other', 83]] as const) {
    suite('fresh-' + group, 'Recheck each ' + group + ' discrepancy first in a new SBCL process',
      '75-fresh.mjs', [history, ticket + '/sources/71-discrepancies.tsv', group], Math.ceil(count * 7 / 60));
  }
  suite('history', 'Compare printer and package observations with one original predecessor',
    '76-history.mjs', [history], Math.ceil(8 * 7 / 60));
  suite('stock', 'Validate the ordered SBCL observations against RT:DO-TESTS', '71-run.mjs', [history, 'stock']);
};
