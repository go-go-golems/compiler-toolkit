import type { GateConfig } from '@go-go-golems/ctk-gate';

const ticket = 'ttmp/2026/12/14/CTK-DATALOG-001--incremental-datalog';

export default (g: GateConfig) => {
  g.timing.replace('bench/timed', t => ({
    ...t, arch: ['x64'], list: undefined, build: undefined,
    workspaces: [...t.workspaces, 'apps/datalog'],
    inputs: { ...t.inputs, paths: [...(t.inputs?.paths ?? []), ticket + '/scripts/**', 'tools/bench/stats.ts'] },
    argv: ['bash', ticket + '/scripts/measure.sh', '{label}', '{commit}'],
    results: { dir: 'ctk-uu/results', files: ['{label}.jsonl', '{label}.state.txt'], to: ticket + '/sources' },
  }));
};
