// 45-task.ts — a task-specific gate setup, linked as .local: a regression suite, a conformance subset computed per
// engine, a join to `test`, and a campaign (its runner, scripts/fuzz.ts, is one the task would add)
import type { Arch, GateConfig, Suite } from '@go-go-golems/ctk-gate';
import { ALL, at, NODE } from '#gate/lib.ts';

/** a subset of the WebAssembly spec suite: the memory scripts, on one engine */
function memory(engine: 'native' | 'interp', arch: Arch[]): Suite {
  const words = ['v2', 'memory', 'memory_grow', 'memory_copy', 'memory_fill'];
  const flags = engine === 'native' ? ['--native', '--jobs', '{jobs}'] : [];
  return {
    name: `task/spec-memory-${engine}`,
    what: `the spec suite's memory scripts on ${engine}`,
    engine,
    cwd: 'apps/wasm',
    argv: [...NODE, 'src/spec/main.ts', ...words, ...flags, '--work', '{work}'],
    list: [...NODE, 'src/spec/main.ts', ...words, '--list-items'],
    report: 'records',
    arch,
    jobs: engine === 'native' ? 2 : 1,
    minutes: 0.2,
    timeout: 10,
    workspaces: ['apps/wasm'],
    inputs: { own: ['package.json', 'src/**', 'p4/host/**'], tools: engine === 'native' ? ['node', 'cc'] : ['node'] },
    fetch: ['spec'],
    expect: { v2: at(1) },
    tiers: ALL,
  };
}

export default (g: GateConfig) => {
  // a regression suite: one test file of packages/mid, by itself
  g.suite({
    name: 'task/mid-opt',
    what: "packages/mid's optimizer tests alone",
    cwd: 'packages/mid',
    argv: [...NODE, '--test', 'test/opt.test.ts'],
    report: 'node-test',
    arch: ['x64'],
    jobs: 1,
    minutes: 0.2,
    timeout: 5,
    workspaces: ['packages/mid'],
    expect: { 'checks-off': at(1) },
    tiers: ALL,
  });
  for (const engine of ['native', 'interp'] as const) g.suite(memory(engine, engine === 'native' ? ['x64', 'arm64'] : ['x64']));
  g.join('test', { suites: ['task/mid-opt', 'task/spec-memory-native'], when: 'reached', strength: 'required', why: 'this task: the optimizer regression and the memory scripts' });
  // a campaign: one seed per item
  g.campaign({
    name: 'task/fuzz-mid',
    variant: 'engine=native',
    what: 'random mid programs, optimized and not, one seed per item',
    arch: ['x64'],
    jobs: 1,
    minutes: 500 * 0.05,
    timeout: 30,
    items: { prefix: 'seed', count: 500 },
    workspaces: ['packages/mid'],
    argv: [...NODE, 'packages/mid/scripts/fuzz.ts'],
    maxItems: 50,
  });
};
