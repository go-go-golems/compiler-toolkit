import type { GateConfig } from '@go-go-golems/ctk-gate';
import { ALL, at, NODE, NATIVE_TOOLS } from '#gate/lib.ts';
import bootstrap, { scripts, data, workspaces, history } from './50-bootstrap.ts';

export default (g: GateConfig) => {
  if (!g.fetch.get(data)) bootstrap(g);
  function suite(id: string, what: string, file: string, args: string[] = []) {
    const name = 'cl/sbcl-rt-' + id;
    const paths = [scripts + '01-archive.mjs', scripts + '70-*'];
    if (args.length) paths.push(history, scripts + '71-*');
    g.suite({
      name, what, cwd: '.', report: 'exit', argv: [...NODE, scripts + file, '{thirdParty}', ...args],
      fetch: [data], arch: ['x64'], jobs: 1, minutes: 2, timeout: 30, workspaces,
      inputs: { paths, tools: NATIVE_TOOLS, npm: true },
      expect: { ok: at(1) }, tiers: ALL,
    });
    g.join('test', { suites: [name], when: 'reached', strength: 'required', why: what });
  }
  suite('pilot', 'Check the SBCL filesystem policy, RT registry and debugger hooks', '70-pilot.mjs');
  suite('ordered', 'Measure each eligible RT test in archive order on SBCL', '71-run.mjs', [history, 'ordered']);
  suite('stock', 'Validate the ordered SBCL observations against RT:DO-TESTS', '71-run.mjs', [history, 'stock']);
};
