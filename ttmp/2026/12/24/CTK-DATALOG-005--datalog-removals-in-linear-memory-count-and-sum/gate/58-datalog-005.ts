// The timed scripts of this ticket on a timing CPU of uu, one item per script: ../scripts/06-on-uu.sh.
//   npm run gate -- link ttmp/2026/12/24/CTK-DATALOG-005--datalog-removals-in-linear-memory-count-and-sum/gate
//   npm run gate -- timing --label LABEL --out DIR -- [ITEM…]
import type { GateConfig } from '@go-go-golems/ctk-gate';

const script = 'ttmp/2026/12/24/CTK-DATALOG-005--datalog-removals-in-linear-memory-count-and-sum/scripts/06-on-uu.sh';
export default (g: GateConfig) => {
  g.timing.replace('bench/timed', ({ build, ...t }: any) => ({
    ...t,
    what: 'the scripts of CTK-DATALOG-005',
    workspaces: ['apps/datalog'],
    inputs: { ...t.inputs, paths: [...t.inputs.paths, 'ttmp/2026/12/23/**', 'ttmp/2026/12/24/**'] },
    list: ['bash', script, 'items', '{args}'],
    argv: ['bash', script, 'measure', '{label}', '{commit}', '{item}'],
    results: { ...t.results, files: ['{label}.md', '{label}.state.txt'] },
  }));
};
