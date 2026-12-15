import type { GateConfig } from '@go-go-golems/ctk-gate';

const ticket = 'ttmp/2026/12/15/CTK-CL-RET3--review-lisp-expansion-control-and-toolkit-boundaries';
export default (g: GateConfig) => {
  g.timing.replace('bench/timed', t => ({
    ...t, arch: ['x64'], list: undefined, build: undefined,
    workspaces: [...t.workspaces, 'apps/common-lisp'],
    inputs: { ...t.inputs, paths: [...(t.inputs?.paths ?? []), ticket + '/scripts/04-*'] },
    argv: ['bash', ticket + '/scripts/04-measure.sh', '{label}', '{commit}'],
    results: { dir: 'ctk-uu/results', files: ['{label}.jsonl', '{label}.state.txt'], to: ticket + '/sources' },
  }));
};
