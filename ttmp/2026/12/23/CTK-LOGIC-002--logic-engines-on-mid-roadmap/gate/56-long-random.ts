// The long random runs of both logic engines, on both machines: ../scripts/16-long-random.ts. Only by name.
//   npm run gate -- link ttmp/2026/12/23/CTK-LOGIC-002--logic-engines-on-mid-roadmap/gate
//   npm run gate -- test --suites long/logic
import type { GateConfig } from '@go-go-golems/ctk-gate';
import { ALL, NATIVE_TOOLS, NODE, at } from '#gate/lib.ts';

const script = 'ttmp/2026/12/23/CTK-LOGIC-002--logic-engines-on-mid-roadmap/scripts/16-long-random.ts';
export default (g: GateConfig) => {
  g.suite({
    name: 'long/logic',
    what: 'random programs of the logic engines beside the textbook and beside new databases, for a long time',
    cwd: '.',
    argv: [...NODE, script],
    list: [...NODE, script, 'list'],
    report: 'records',
    arch: ['x64', 'arm64'],
    jobs: 2,
    upTo: 16,
    batch: 1,
    minutes: 20,
    timeout: 120,
    workspaces: ['apps/prolog', 'apps/datalog'],
    inputs: { paths: [script, 'logic/textbook/**'], tools: NATIVE_TOOLS },
    expect: { prolog: at(236), datalog: at(122) },
    tiers: ALL,
    optIn: true,
  });
  g.join('test', { suites: ['long/logic'], when: 'reached', strength: 'required', why: 'the long random runs before the pull request (CTK-LOGIC-002)' });
};
