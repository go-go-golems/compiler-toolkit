import type { GateConfig } from '@go-go-golems/ctk-gate';

const ticket = 'ttmp/2026/12/14/CTK-ARCH-005--qualification-and-post-refactoring-architecture-review';

export default (g: GateConfig) => {
  g.timing.replace('bench/timed', t => ({
    ...t, arch: ['x64'], list: undefined, build: undefined,
    workspaces: [...t.workspaces, 'apps/js'],
    inputs: { ...t.inputs, paths: [...(t.inputs?.paths ?? []), ticket + '/scripts/**', 'apps/js/test/corpus.ts'] },
    argv: ['bash', ticket + '/scripts/strfast.sh', '{label}', '{commit}'],
    results: { dir: 'ctk-uu/results', files: ['{label}.jsonl', '{label}.state.txt'], to: ticket + '/sources' },
  }));
};
