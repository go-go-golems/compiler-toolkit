import type { GateConfig } from '@go-go-golems/ctk-gate';

const ticket = 'ttmp/2026/12/13/CTK-ARCH-001--architecture-experiments';

// Use the same slot reservation and clock calibration as the benchmark suite.
export default (g: GateConfig) => {
  g.timing.replace('bench/timed', t => ({
    ...t, arch: ['x64'], list: undefined, build: undefined,
    workspaces: [...t.workspaces, 'apps/typed'],
    inputs: { ...t.inputs, paths: [...(t.inputs?.paths ?? []), ticket + '/scripts/**'] },
    argv: ['bash', ticket + '/scripts/01-timing.sh', '{label}', '{commit}', '{work}', '{args}'],
    results: { dir: 'ctk-uu/results', files: ['{label}.jsonl', '{label}.state.txt'], to: ticket + '/sources' },
  }));
};
