// The long random runs of both logic engines: ../scripts/16-long-random.ts. Only by name. On AArch64 only what is machine code:
// the interpreter and WebAssembly get the same input there as on x86-64.
//   npm run gate -- link ttmp/2026/12/23/CTK-LOGIC-002--logic-engines-on-mid-roadmap/gate
//   npm run gate -- test --suites long/logic,long/logic-arm64        or long/logic-4,long/logic-4-arm64
import type { GateConfig } from '@go-go-golems/ctk-gate';
import { ALL, NATIVE_TOOLS, NODE, at } from '#gate/lib.ts';

const script = 'ttmp/2026/12/23/CTK-LOGIC-002--logic-engines-on-mid-roadmap/scripts/16-long-random.ts';
export default (g: GateConfig) => {
  const long = {
    what: 'random programs of the logic engines beside the textbook and beside new databases, for a long time',
    cwd: '.',
    argv: [...NODE, script],
    report: 'records' as const,
    batch: 1,
    timeout: 120,
    workspaces: ['apps/prolog', 'apps/datalog'],
    inputs: { paths: [script, 'logic/textbook/**'], tools: NATIVE_TOOLS },
    tiers: ALL,
    optIn: true,
  };
  g.suite({ ...long, name: 'long/logic', list: [...NODE, script, 'list'], arch: ['x64'], jobs: 2, upTo: 16, minutes: 35, expect: { prolog: at(296), datalog: at(162) } });
  g.suite({ ...long, name: 'long/logic-arm64', list: [...NODE, script, 'list', 'native'], arch: ['arm64'], jobs: 8, upTo: 10, minutes: 25, expect: { prolog: at(112) } });
  // what phase 4 brought, and two items of each comparison that was there before
  g.suite({ ...long, name: 'long/logic-4', list: [...NODE, script, 'list', 'phase4'], arch: ['x64'], jobs: 2, upTo: 16, minutes: 15, expect: { prolog: at(98), datalog: at(70) } });
  g.suite({ ...long, name: 'long/logic-4-arm64', list: [...NODE, script, 'list', 'native', 'phase4'], arch: ['arm64'], jobs: 8, upTo: 10, minutes: 10, expect: { prolog: at(40) } });
  g.join('test', { suites: ['long/logic', 'long/logic-arm64', 'long/logic-4', 'long/logic-4-arm64'], when: 'reached', strength: 'required', why: 'the long random runs before the pull request (CTK-LOGIC-002)' });
};
