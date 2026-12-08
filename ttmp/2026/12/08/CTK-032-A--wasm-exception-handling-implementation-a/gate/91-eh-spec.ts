import type { GateConfig } from '@go-go-golems/ctk-gate';
import { relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { dataName, pins } from '../scripts/01-eh-data.ts';

export default (g: GateConfig) => {
  const path = (name: string) => relative(g.root, fileURLToPath(new URL(`../scripts/${name}`, import.meta.url)));
  const fetch = path('01-eh-data.ts');
  const run = path('02-eh-spec.ts');
  const script = ['node', '--conditions=ctk-source', '--stack-size=4000', run];
  g.dataPins(() => ({ [dataName]: pins }));
  g.onRequest(['eh-interp']);
  const suites = ['interp', 'native', 'checked'];
  for (const name of suites) {
    const interp = name === 'interp';
    g.suite({
      name: `spec/eh-${name}`,
      what: `WebAssembly exception handling on ${name}`,
      cwd: '.',
      argv: [...script, name, '{thirdParty}', '{work}'],
      list: [...script, '--list-items'],
      report: 'records',
      arch: interp ? ['x64'] : ['x64', 'arm64'],
      engine: interp ? 'eh-interp' : 'native',
      jobs: 1,
      minutes: 0.15,
      timeout: 5,
      workspaces: ['apps/wasm'],
      inputs: { own: ['package.json', 'src/**'], paths: [fetch, run], tools: interp ? ['node'] : ['node', 'cc'] },
      // A branch-local fetch is absent from the shared server deployment's data capabilities.
      // The runner fetches and verifies the pins before execution. The pin script is an explicit input.
      expect: { tag: { min: 12 }, throw: { min: 13 }, throw_ref: { min: 22 }, try_table: { min: 72 },
        legacy_rethrow: { min: 16 }, legacy_throw: { min: 11 }, legacy_try_catch: { min: 42 }, legacy_try_delegate: { min: 26 } },
      tiers: ['full'],
    });
  }
  for (const event of ['test', 'checkpoint'] as const)
    g.event.replace(event, old => ({
      ...old,
      take: [...old.take, {
        suites: suites.map(name => `spec/eh-${name}`),
        when: 'reached',
        strength: 'required',
        why: 'exception handling fixtures on the selected engines',
      }],
    }));
};
