import type { GateConfig } from '@go-go-golems/ctk-gate';
import { ALL, at, NODE } from '#gate/lib.ts';

export default (g: GateConfig) => {
  const files = [
    "ttmp/2026/12/14/CTK-ARCH-005--qualification-and-post-refactoring-architecture-review/scripts/probe.mjs",
    "ttmp/2026/12/14/CTK-HM-001--hindley-milner-language/scripts/probe.mjs",
    "ttmp/2026/12/14/CTK-DATALOG-001--incremental-datalog/scripts/probe.mjs",
    "ttmp/2026/12/14/CTK-MATCH-001--pattern-matching-compiler/scripts/probe.mjs"
];
  const name = 'task/design-studies';
  g.suite({
    name, what: 'Reproduce numerical examples in the four designs',
    cwd: '.', argv: ['bash','-ec',files.map(f=>[...NODE,f].join(' ')).join(' && ')],
    report:'exit', arch:['x64'], jobs:1, minutes:1, timeout:10,
    workspaces: [], inputs:{paths:files}, expect:{ok:at(1)}, tiers:ALL,
  });
  g.join('test',{suites:[name],when:'reached',strength:'required',why:'Exercise the ticket examples'});
};
