// 46-profiles.ts — CTK-JS-014's tier 1 (tools/gate/docs/playbook-feature-tests.md §4.3), linked as
// .gate.d/46-profiles.local.ts for the life of the branch. S1: the profile module's tests (kinds, keys, what is
// recorded, the series sensitivity, the format and merging, tjs reading a profile), and every corpus program on the ign
// interpreter with a recorder (interp.test.ts), in both checks modes. S2/S4/S7: js/guarded (below). tools/bench-js's tests (the training step, the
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
  // S2, S4, S7: what a profile narrows and the two regions' shape (guards.test.ts), and corpus programs compiled with
  // their own profiles, deliberately wrong ones and failing guards, also under the collector's stress mode
  // (guarded-*.test.ts: native, wasm under TK_CHECKS)
  const GUARDED = ['test/guards.test.ts', 'test/guarded-right.test.ts', 'test/guarded-wrong.test.ts', 'test/guarded-bailouts.test.ts'];
  const runGuarded = `${NODE.join(' ')} --test --test-concurrency=$CTK_TEST_JOBS ${GUARDED.join(' ')}`;
  g.suite({
    name: 'js/guarded',
    what: "CTK-JS-014's tier 1 for guarded code: narrowing, liveness and the two regions, and corpus programs printing node's output with right and wrong profiles and failing guards",
    cwd: 'apps/js',
    argv: ['bash', '-c', `${runGuarded}; r=$?; TK_CHECKS=1 ${runGuarded} || exit 1; exit $r`],
    report: 'node-test',
    env: { CTK_TEST_JOBS: '{jobs}' },
    arch: ['x64', 'arm64'],
    jobs: 4,
    minutes: 12,
    timeout: 40,
    workspaces: ['apps/js'],
    fetch: ['node-22.23.5'],
    inputs: { own: ['package.json', 'src/**', 'runtime/**', 'test/**', 'corpus/**'], tools: NATIVE_TOOLS },
    expect: { 'checks-off': at(41), 'checks-on': at(41) },
    tiers: ALL,
  });
  g.join('test', { suites: ['js/profiles', 'js/guarded'], when: 'reached', strength: 'required', why: 'CTK-JS-014 tier 1' });
};
