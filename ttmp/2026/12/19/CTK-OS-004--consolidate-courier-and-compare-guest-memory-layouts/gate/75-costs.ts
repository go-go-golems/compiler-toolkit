// Use the same experiment and protocol as the reference build.
import type { GateConfig } from '@go-go-golems/ctk-gate';
import { NATIVE_TOOLS } from '#gate/lib.ts';

const study = 'ttmp/2026/12/19/CTK-OS-002--continuations-and-the-right-to-resume/scripts/05-courier-costs.mjs';
export default (g: GateConfig) => {
  g.timing.replace('bench/timed', t => ({
    ...t, arch: ['x64'], list: undefined, build: undefined, workspaces: ['os/courier'], needs: ['timing'], minutes: 3,
    inputs: { paths: [study, 'tools/uu/timed.sh', 'tools/uu/calib.c'], tools: NATIVE_TOOLS, npm: true },
    argv: ['bash', '-c', `bash tools/uu/timed.sh ~/ctk-uu/results/{label} node --conditions=ctk-source --stack-size=4000 ${study} time ~/ctk-uu/results/{label}.tsv`],
    results: { dir: 'ctk-uu/results', files: ['{label}.tsv', '{label}.state.txt'], to: 'ttmp/2026/12/19/CTK-OS-004--consolidate-courier-and-compare-guest-memory-layouts/sources' },
  }));
};
