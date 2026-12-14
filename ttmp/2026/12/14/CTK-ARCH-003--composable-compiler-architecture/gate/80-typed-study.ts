import type { GateConfig } from '@go-go-golems/ctk-gate';
import { ALL, at, NODE } from '#gate/lib.ts';

const ticket = 'ttmp/2026/12/14/CTK-ARCH-003--composable-compiler-architecture';
export default (g: GateConfig) => {
  const file = ticket + '/scripts/04-typed-corpus.mjs';
  const paths = [file, 'apps/typed/corpus/**', 'tools/bench/stats.ts'];
  g.suite({
    name: 'task/typed-study', what: 'Qualify the Typed corpus study without timing', cwd: '.',
    argv: [...NODE, file, '--qualify'], report: 'exit', arch: ['x64'], jobs: 1, minutes: 1, timeout: 10,
    workspaces: ['apps/typed'], inputs: { paths, npm: true },
    expect: { ok: at(1) }, tiers: ALL,
  });
  g.join('test', { suites: ['task/typed-study'], when: 'reached', strength: 'required', why: 'Qualify the study harness' });
  g.timing.replace('bench/timed', t => ({
    ...t, arch: ['x64'], list: undefined, build: undefined,
    workspaces: [...t.workspaces, 'apps/typed'],
    inputs: { ...t.inputs, paths: [...(t.inputs?.paths ?? []), ...paths, ticket + '/scripts/05-typed-timing.sh'] },
    argv: ['bash', ticket + '/scripts/05-typed-timing.sh', '{label}', '{commit}'],
    results: { dir: 'ctk-uu/results', files: ['{label}.jsonl', '{label}.state.txt'], to: ticket + '/sources' },
  }));
};
