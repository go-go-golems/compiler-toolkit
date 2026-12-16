import type { GateConfig } from '@go-go-golems/ctk-gate';
import { data, scripts } from './61-pinned.ts';

// Run cl/flexi first to stage the pinned archive on the timing host.
export default (g: GateConfig) => {
  g.timing.replace('bench/timed', t => ({
    ...t, arch: ['x64'], list: undefined, build: undefined,
    what: 'Measure 51 Flexi source and destination files with both upstream copying strategies',
    workspaces: ['apps/common-lisp', 'packages/toolkit', 'packages/mid'],
    inputs: { ...t.inputs, npm: true, paths: [...(t.inputs?.paths ?? []),
      scripts + '01-systems.json', scripts + '12-*', scripts + '13-*', scripts + '20-*'] },
    argv: ['bash', scripts + '13-measure.sh', '{label}', '{commit}', data],
    results: { dir: 'ctk-uu/results', files: ['{label}.jsonl', '{label}.state.txt'], to: scripts.replace(/scripts\/$/, 'sources') },
  }));
};
