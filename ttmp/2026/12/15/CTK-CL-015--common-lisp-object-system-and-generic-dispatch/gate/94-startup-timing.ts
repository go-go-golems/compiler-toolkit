import type { GateConfig } from '@go-go-golems/ctk-gate';

const ticket = 'ttmp/2026/12/15/CTK-CL-014D--common-lisp-standard-library-and-bootstrap';
export default (g: GateConfig) => {
  g.timing.replace('bench/timed', t => ({
    ...t, arch: ['x64'], list: undefined, build: undefined,
    workspaces: [...t.workspaces, 'apps/common-lisp'],
    inputs: { ...t.inputs, paths: [...(t.inputs?.paths ?? []), ticket + '/scripts/06-*'] },
    argv: ['bash', ticket + '/scripts/06-measure.sh', '{label}', '{commit}'],
    results: { dir: 'ctk-uu/results', files: ['{label}.jsonl', '{label}.state.txt'], to: 'ttmp/2026/12/15/CTK-CL-015--common-lisp-object-system-and-generic-dispatch/sources' },
  }));
};
