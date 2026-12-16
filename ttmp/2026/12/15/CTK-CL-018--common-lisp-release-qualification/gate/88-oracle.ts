import type { GateConfig } from '@go-go-golems/ctk-gate';
import { ALL, at, NODE, NATIVE_TOOLS } from '#gate/lib.ts';
import bootstrap, { ticket, scripts, data, workspaces } from './50-bootstrap.ts';

export default (g: GateConfig) => {
  if (!g.fetch.get(data)) bootstrap(g);
  const name = 'cl/print-oracle', what = 'SBCL RT outcomes for reviewed fixed and exponential fields';
  g.suite({
    name, what, cwd: '.', report: 'exit', argv: [...NODE, scripts + '88-oracle.mjs', '{thirdParty}'],
    fetch: [data], arch: ['x64'], jobs: 1, minutes: 2, timeout: 30, workspaces,
    inputs: { paths: [scripts + '01-archive.mjs', scripts + '88-oracle.*'], tools: NATIVE_TOOLS, npm: true },
    expect: { ok: at(1) }, tiers: ALL,
  });
  g.join('test', { suites: [name], when: 'reached', strength: 'required', why: what });

  const compare = 'cl/print-compare', detail = 'Compare the three complete printer selections and SBCL observations';
  const logs = ['main', 'context', 'qualified'].flatMap(group =>
    ['vm', 'native'].map(mode => ticket + '/sources/88-' + group + '-' + mode + '.*'));
  const fields = ['87-scale-log', '87-rounded-log', '87-decimal-vm', '87-decimal-native', '88-oracle-log']
    .map(stem => ticket + '/sources/' + stem + '.txt');
  g.suite({
    name: compare, what: detail, cwd: '.', report: 'exit', argv: ['python3', scripts + '88-compare.py'],
    arch: ['x64'], jobs: 1, minutes: 1, timeout: 10, workspaces: [],
    inputs: { paths: [scripts + '88-compare.py', ...fields, ...logs], tools: [] },
    expect: { ok: at(1) }, tiers: ALL,
  });
  g.join('test', { suites: [compare], when: 'reached', strength: 'required', why: detail });
};
