// 46-profiles.ts — CTK-JS-014's tier 1 (tools/gate/docs/playbook-feature-tests.md §4.3), linked as
// .gate.d/46-profiles.local.ts for the life of the branch. S1: the profile module's tests (kinds, keys, what is
// recorded, the series sensitivity, the format and merging, tjs reading a profile), and every corpus program on the ign
// interpreter with a recorder (interp.test.ts), in both checks modes. tools/bench-js's tests (the training step, the
// profiled builds of fib end to end) are its workspace suite, asked for beside this one. Unlinked before the
// checkpoint (§4.6).
import type { GateConfig } from '@go-go-golems/ctk-gate';
import { ALL, NATIVE_TOOLS, NODE, at } from '#gate/lib.ts';

const FILES = ['test/profile.test.ts', 'test/interp.test.ts'];
const run = `${NODE.join(' ')} --test --test-concurrency=$CTK_TEST_JOBS ${FILES.join(' ')}`;

export default (g: GateConfig) => {
  g.suite({
    name: 'js/profiles',
    what: "CTK-JS-014's tier 1: training-run profiles recorded by the ign interpreter, their format and merging, and every corpus program interpreted while recording",
    cwd: 'apps/js',
    argv: ['bash', '-c', `${run}; r=$?; TK_CHECKS=1 ${run} || exit 1; exit $r`],
    report: 'node-test',
    env: { CTK_TEST_JOBS: '{jobs}' },
    arch: ['x64', 'arm64'],
    jobs: 2,
    minutes: 2,
    timeout: 10,
    workspaces: ['apps/js'],
    fetch: ['node-22.23.5'],
    inputs: { own: ['package.json', 'src/**', 'runtime/**', 'test/**', 'corpus/**', 'bench/**'], tools: NATIVE_TOOLS },
    expect: { 'checks-off': at(99), 'checks-on': at(99) },
    tiers: ALL,
  });
  g.join('test', { suites: ['js/profiles'], when: 'reached', strength: 'required', why: 'CTK-JS-014 tier 1' });
};
