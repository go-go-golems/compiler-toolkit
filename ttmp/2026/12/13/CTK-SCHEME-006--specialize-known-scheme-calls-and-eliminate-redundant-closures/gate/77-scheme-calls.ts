import type { GateConfig } from '@go-go-golems/ctk-gate';
import { ALL, NODE, NATIVE_TOOLS, at } from '#gate/lib.ts';

const ticket = 'ttmp/2026/12/13/CTK-SCHEME-006--specialize-known-scheme-calls-and-eliminate-redundant-closures';
const corpus = 'ttmp/2026/12/13/CTK-SICP-001--compile-the-mit-press-sicp-programs-with-ctk-scheme';
const paths = [ticket + '/scripts/**', corpus + '/scripts/programs.mjs', corpus + '/sources/ch*.html',
  corpus + '/sources/SHA256SUMS', corpus + '/sources/final.jsonl'];
export default (g: GateConfig) => {
  g.suite({
    name: 'scheme/calls', what: 'Probe i64 indirect tails and measure all SICP programs',
    cwd: '.', argv: [...NODE, ticket + '/scripts/calls.mjs'], report: 'exit',
    arch: ['x64'], jobs: 1, minutes: 1, timeout: 5, workspaces: ['apps/scheme'],
    inputs: { paths, tools: NATIVE_TOOLS, npm: true }, expect: { ok: at(1) }, tiers: ALL,
  });
  g.join('test', { suites: ['scheme/calls'], when: 'reached', strength: 'required', why: 'Check Scheme call lowering' });
  g.timing.replace('bench/timed', t => ({
    ...t, arch: ['x64'], list: undefined, build: undefined,
    workspaces: [...t.workspaces, 'apps/scheme'], inputs: { ...t.inputs, paths: [...(t.inputs?.paths ?? []), ...paths] },
    argv: ['bash', ticket + '/scripts/time.sh', '{label}', '{commit}'],
    results: { dir: 'ctk-uu/results', files: ['{label}.jsonl', '{label}.state.txt'], to: ticket + '/sources' },
  }));
};
