// `npm run speed` of apps/datalog on a timing CPU of uu, for the README: ../scripts/20-speed-on-uu.sh.
//   npm run gate -- link ttmp/2026/12/24/CTK-DATALOG-003--datalog-negation-and-best-values/gate
//   npm run gate -- timing --label LABEL --out DIR
import type { GateConfig } from '@go-go-golems/ctk-gate';

const script = 'ttmp/2026/12/24/CTK-DATALOG-003--datalog-negation-and-best-values/scripts/20-speed-on-uu.sh';
export default (g: GateConfig) => {
  g.timing.replace('bench/timed', ({ build, ...t }: any) => ({
    ...t,
    what: 'examples/speed.ts of apps/datalog',
    workspaces: ['apps/datalog'],
    inputs: { ...t.inputs, paths: [...t.inputs.paths, 'ttmp/2026/12/24/**'] },
    list: ['bash', script, 'items'],
    argv: ['bash', script, 'measure', '{label}', '{commit}'],
    results: { ...t.results, files: ['{label}.md', '{label}.state.txt'] },
  }));
};
