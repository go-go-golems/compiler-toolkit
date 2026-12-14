import type { GateConfig } from '@go-go-golems/ctk-gate';

const image = 'ttmp/2026/12/14/CTK-HALIDE-002--multi-stage-image-scheduling-and-native-mid-lowering';
const logic = 'ttmp/2026/12/14/CTK-MK-002--fair-recursive-search-and-specialization-in-minikanren';

// A single CPU reservation for both application studies. Fixture checking,
// digests and reports are outside the per-application measured intervals.
export default (g: GateConfig) => {
  g.timing.replace('bench/timed', t => ({
    ...t, arch: ['x64'], list: undefined, build: undefined,
    workspaces: ['apps/halide', 'apps/minikanren'],
    inputs: { ...t.inputs, paths: [...(t.inputs?.paths ?? []), image + '/scripts/**', logic + '/scripts/**'] },
    argv: ['bash', image + '/scripts/21-paired.sh', '{label}', '{commit}', logic],
    results: { dir: 'ctk-uu/results', files: ['{label}.jsonl', '{label}.state.txt'], to: image + '/sources' },
  }));
};
