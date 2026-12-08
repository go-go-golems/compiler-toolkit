import { fileURLToPath } from 'node:url';
import { relative } from 'node:path';
import type { Arch, GateConfig, Suite } from '@go-go-golems/ctk-gate';
import { ALL, at, NODE } from '#gate/lib.ts';
import { DATA, PIN, SCRIPTS } from './eh-data.ts';

function eh(name: string, engine: string, flags: string[], arch: Arch[], jobs = 1): Suite {
  return {
    name: `spec/${name}`,
    what: `the pinned WebAssembly exception-handling scripts on ${name}`,
    engine,
    cwd: 'apps/wasm',
    argv: [...NODE, 'src/spec/main.ts', 'eh', ...flags, '--dir', `{thirdParty}/${DATA}`, '--work', '{work}'],
    // Item listing precedes the fetch. Execution reads the fetched script directory.
    list: ['node', '-e', `process.stdout.write(${JSON.stringify(SCRIPTS.map(s => `eh/${s}\n`).join(''))})`],
    report: 'records',
    arch, jobs,
    minutes: 0.3,
    timeout: 10,
    workspaces: ['apps/wasm'],
    inputs: { own: ['package.json', 'src/**', 'p4/host/**'], tools: engine === 'native' ? ['node', 'cc'] : ['node'] },
    fetch: ['eh-g'],
    expect: { eh: at(90) },
    tiers: ALL,
  };
}

export default (g: GateConfig) => {
  g.dataPins(() => ({ 'eh-g': PIN }));
  g.fetch({
    name: 'eh-g', dir: DATA, what: 'four pinned upstream final EH WAST scripts and their JSON conversion',
    argv: ['node', relative(g.root, fileURLToPath(new URL('./eh-data.ts', import.meta.url)))],
  });
  g.suite(eh('native-eh-g', 'native', ['--native', '--jobs', '{jobs}'], ['x64', 'arm64'], 2));
  g.suite(eh('native-eh-checked-g', 'native', ['--native', '--checked', '--jobs', '{jobs}'], ['x64', 'arm64'], 2));
  g.suite(eh('interp-eh-g', 'interp', [], ['x64']));
  const row = {
    suites: ['spec/native-eh-g', 'spec/native-eh-checked-g', 'spec/interp-eh-g'],
    when: 'reached', strength: 'required', why: 'CTK-032-G final exception handling',
  } as const;
  g.join('test', row);
  g.join('checkpoint', row);
};
