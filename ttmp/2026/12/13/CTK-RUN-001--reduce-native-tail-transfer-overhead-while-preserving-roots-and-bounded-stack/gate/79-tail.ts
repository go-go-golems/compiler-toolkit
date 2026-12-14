import type { GateConfig } from '@go-go-golems/ctk-gate';
import { ALL, NODE, NATIVE_TOOLS, at } from '#gate/lib.ts';

const ticket = 'ttmp/2026/12/13/CTK-RUN-001--reduce-native-tail-transfer-overhead-while-preserving-roots-and-bounded-stack';
const sicp = 'ttmp/2026/12/13/CTK-SICP-001--compile-the-mit-press-sicp-programs-with-ctk-scheme';
const calls = 'ttmp/2026/12/13/CTK-SCHEME-006--specialize-known-scheme-calls-and-eliminate-redundant-closures';
const paths = [ticket + '/scripts/**', calls + '/scripts/corpus.mjs', sicp + '/scripts/programs.mjs',
  sicp + '/sources/ch*.html', sicp + '/sources/SHA256SUMS', sicp + '/sources/final.jsonl'];
export default (g: GateConfig) => {
  g.suite({
    name: 'run/tail', what: 'Exercise native tail entries, reentry and GC',
    cwd: '.', argv: [...NODE, '--test', 'packages/run/test/tail.test.ts', 'apps/scheme/test/engines.test.ts'],
    report: 'exit', arch: ['x64', 'arm64'], jobs: 1, minutes: 1, timeout: 5,
    workspaces: ['packages/run', 'apps/scheme'], inputs: { tools: NATIVE_TOOLS, npm: true },
    expect: { ok: at(1) }, tiers: ALL,
  });
  g.join('test', { suites: ['run/tail'], when: 'reached', strength: 'required', why: 'Check native tails' });
  g.suite({
    name: 'run/tail-counts', what: 'Count requests and allocations without timing',
    cwd: '.', argv: [...NODE, ticket + '/scripts/time.mjs', 'probe'],
    report: 'exit', arch: ['x64'], jobs: 1, minutes: 1, timeout: 5,
    workspaces: ['packages/run', 'apps/scheme'], inputs: { paths, tools: NATIVE_TOOLS, npm: true },
    expect: { ok: at(1) }, tiers: ALL,
  });
  g.join('test', { suites: ['run/tail-counts'], when: 'reached', strength: 'required', why: 'Measure runtime request ownership' });
  g.timing.replace('bench/timed', t => ({
    ...t, arch: ['x64'], list: undefined, build: undefined,
    workspaces: [...t.workspaces, 'apps/scheme'], inputs: { ...t.inputs, paths: [...(t.inputs?.paths ?? []), ...paths] },
    argv: ['bash', ticket + '/scripts/time.sh', '{label}', '{commit}'],
    results: { dir: 'ctk-uu/results', files: ['{label}.jsonl', '{label}.state.txt'], to: ticket + '/sources' },
  }));
};
