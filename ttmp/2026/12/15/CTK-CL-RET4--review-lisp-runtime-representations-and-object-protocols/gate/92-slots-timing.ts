import type { GateConfig } from '@go-go-golems/ctk-gate';

const ticket = 'ttmp/2026/12/15/CTK-CL-RET4--review-lisp-runtime-representations-and-object-protocols';
export default (g: GateConfig) => {
  g.timing.replace('bench/timed', t => ({
    ...t, arch: ['x64'], list: undefined, build: undefined,
    workspaces: ['apps/common-lisp', 'packages/toolkit', 'packages/mid', 'packages/run'],
    inputs: { paths: ['tools/uu/timed.sh', ticket + '/scripts/20-slot*'], tools: ['node'], npm: true },
    argv: ['bash', ticket + '/scripts/20-slots.sh', '{label}', '{commit}'],
    results: { dir: 'ctk-uu/results', files: ['{label}.jsonl', '{label}.state.txt'], to: ticket + '/sources' },
  }));
};
