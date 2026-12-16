import type { GateConfig } from '@go-go-golems/ctk-gate';
import { NATIVE_TOOLS } from '#gate/lib.ts';

const ticket = 'ttmp/2026/12/15/CTK-CL-RET5--review-native-runtime-and-compiler-toolkit-reuse';
export default (g: GateConfig) => {
  g.timing.replace('bench/timed', t => ({
    ...t, arch: ['x64'], list: undefined, build: undefined,
    workspaces: ['apps/scheme', 'packages/toolkit', 'packages/mid', 'packages/backend', 'packages/run'],
    inputs: { paths: ['tools/uu/timed.sh', 'tools/uu/calib.c', ticket + '/scripts/21-results.mjs', ticket + '/scripts/22-timing.sh'], tools: NATIVE_TOOLS, npm: true },
    argv: ['bash', ticket + '/scripts/22-timing.sh', '{label}', '{commit}'],
    results: { dir: 'ctk-uu/results', files: ['{label}.jsonl', '{label}.state.txt'], to: ticket + '/sources' },
  }));
};
