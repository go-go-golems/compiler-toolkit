import type { GateConfig } from '@go-go-golems/ctk-gate';
import { ALL, at, NODE, NATIVE_TOOLS } from '#gate/lib.ts';

const ticket = 'ttmp/2026/12/14/CTK-MID-002--composable-mid-optimization-and-backend-preparation';
export default (g: GateConfig) => {
  g.suite({
    name: 'mid/policies', what: 'Check selection of editable Mid strategies by the C, Wasm and JS frontends',
    cwd: '.', argv: [...NODE, '--test', '--test-name-pattern', 'C strategy|Wasm validates first|only standard preparation',
      'apps/c/test/compile.test.ts', 'apps/js/test/mid-strategy.test.ts', 'apps/wasm/test/mid-strategy.test.ts'],
    report: 'exit', arch: ['x64'], jobs: 1, minutes: 1, timeout: 5,
    workspaces: ['apps/c', 'apps/js', 'apps/wasm'], inputs: { tools: NATIVE_TOOLS, npm: true },
    expect: { ok: at(1) }, tiers: ALL,
  });
  g.join('test', { suites: ['mid/policies'], when: 'reached', strength: 'required', why: 'Isolate the client policy tests' });
  g.timing.replace('bench/timed', t => ({
    ...t, arch: ['x64'], list: undefined, build: undefined,
    inputs: { ...t.inputs, paths: [...(t.inputs?.paths ?? []), ticket + '/scripts/**'] },
    argv: ['bash', ticket + '/scripts/01-timing.sh', '{label}', '{commit}', '{work}', '{args}'],
    results: { dir: 'ctk-uu/results', files: ['{label}.jsonl', '{label}.state.txt'], to: ticket + '/sources' },
  }));
};
