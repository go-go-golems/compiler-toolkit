// The timed command of the logic engines' tickets in the place of tools/bench: ../scripts/04-timed.sh.
//   npm run gate -- link ttmp/2026/12/23/CTK-LOGIC-002--logic-engines-on-mid-roadmap/gate
//   npm run gate -- timing --label LABEL --out DIR -- [ITEM…]
import type { GateConfig } from '@go-go-golems/ctk-gate';

const script = 'ttmp/2026/12/23/CTK-LOGIC-002--logic-engines-on-mid-roadmap/scripts/04-timed.sh';
export default (g: GateConfig) => {
  g.timing.replace('bench/timed', ({ build, ...t }: any) => ({
    ...t,
    what: 'timed runs of the logic engines, one item per script',
    workspaces: ['apps/datalog', 'apps/prolog'],
    inputs: { ...t.inputs, paths: [...t.inputs.paths, 'ttmp/2026/12/23/**', 'ttmp/2026/12/24/**'] },
    list: ['bash', script, 'items', '{args}'],
    argv: ['bash', script, 'measure', '{label}', '{commit}', '{item}'],
    results: { ...t.results, files: ['{label}.md', '{label}.state.txt'] },
  }));
};
