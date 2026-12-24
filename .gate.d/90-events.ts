// 90-events.ts — how much each event tests: the planner's policy table (CTK-029 design §5). An agent sends `test` while
// iterating and `checkpoint` at a milestone; the coordinator or the user sends `pr` on a pull request's final tree and
// `integrate` on a combined branch; `timing` is a timed run; `sweep` and `campaign` come from a schedule or the user.
// The rules every row keeps (the gate refuses a table that breaks the first two):
//
//   - nothing below `pr` selects every suite, even when the change reaches everything;
//   - every pattern names a suite;
//   - the slow engines (the interpreter, the RV32 emulator) only with `--engines` (60-inputs.ts, onRequest);
//   - a campaign (Csmith) once, at `pr` on the final tree (none extra at `integrate` when every part ran its own);
//   - a `pr` lists every required item: its required demands are never cut, and an item without an outcome is
//     `not-run` or `error`, never a pass (the scheduler's ledger).
//
// How a row picks suites: each `take` names suite patterns (a name, a prefix up to a slash, or a glob) and which of
// them it takes: `own`, suites of a workspace the change edits itself (a workspace's own tests also when one of its
// Markdown files changed); `reached`, suites of a workspace the change reaches (it, or a workspace it depends on,
// changed; a change outside the workspaces reaches the suites that declare it); `rest`, the suites it does not reach.
// A workspace's type-check (typecheck/<ws>) is a suite of its own wherever it is taken: its tests do not type-check
// (CTK-JS-010).
//
// A branch adds its own suite to an event with g.join('test', row) from its ticket's script, whatever that file's number:
// joined rows come after these, so they add suites and never change what this table decides (docs/config-api.md §6).

import type { Event, EventPolicy, GateConfig, Take } from '@go-go-golems/ctk-gate';

const TEST_TAKES: Take[] = [
  { suites: ['jvm/*'], when: 'reached', strength: 'required', why: 'verify JVM classes and compare integer methods with OpenJDK' },
  { suites: ['typecheck/*'], when: 'reached', strength: 'required', why: 'the type-check of every workspace the change reaches' },
  { suites: ['test/*', 'os/*', 'logic/*'], when: 'own', strength: 'required', why: 'the tests of the workspaces it changed, checks off and on' },
  { suites: ['spec/native', 'bench'], when: 'reached', strength: 'required', why: 'for a compiler change: the spec suites natively and the benchmarks\' checksums' },
  // apps/js's package ladder compiles whole programs since CTK-JS-003 (its columns mid, wasm, native run apps/c's WASI
  // runners, mid and the backends): a change to any of them changes what it measures, so `reached`
  { suites: ['ladder/*'], when: 'reached', strength: 'required', why: "apps/js's package ladder (the measure of its progress): real npm packages against node, interpreted and compiled whole" },
];

const POLICY: Record<Event, EventPolicy> = {
  test: {
    sentBy: 'an agent, while iterating',
    runs: "the checks of the workspaces it changed, at their quick variant: the package tests in both modes, apps/js's package ladder, and for a compiler change spec native and the bench checksums",
    take: TEST_TAKES,
    tier: null,
    mayTakeEverything: false,
    campaigns: 'none',
    timing: false,
    preemptible: false,
  },
  checkpoint: {
    sentBy: 'an agent, at a milestone',
    runs: 'everything in test, the tests of the workspaces it reaches, the representative real-world programs natively (SQLite, Lua, zstd, Doom), and the conformance corpora of a changed front end; not the round trips, not the slow engines',
    take: [
      ...TEST_TAKES,
      { suites: ['test/*', 'os/*', 'logic/*'], when: 'reached', strength: 'required', why: "the tests of the workspaces that depend on it: minutes, and otherwise `pr` is the first to see a dependent's unit test break" },
      { suites: ['realworld/sqlite/*', 'realworld/lua/*', 'realworld/zstd/*', 'realworld/doom/*'], when: 'reached', strength: 'required', why: 'the representative real-world programs, natively, not round-tripped' },
      { suites: ['bench-js'], when: 'reached', strength: 'required', why: "the JS kernels' outputs against node 22's on every JS build (CTK-JS-008); at `test`, apps/js's own tests compile whole programs on every engine" },
      { suites: ['corpus/*', 'libc-test/*', 'spec/native-checked'], when: 'own', strength: 'required', why: "the conformance corpora of a changed front end (apps/c: c-testsuite, torture, libc-test; apps/wasm: the spec suite checked; apps/js's package ladder is in test)" },
    ],
    tier: null,
    mayTakeEverything: false,
    campaigns: 'none',
    timing: false,
    preemptible: false,
  },
  pr: {
    sentBy: 'the coordinator or the user, on a pull request\'s final tree',
    runs: 'every suite the change reaches, natively, required; the others recommended, within a budget',
    take: [
      { suites: ['*'], when: 'reached', strength: 'required', why: 'every suite the change reaches' },
      { suites: ['*'], when: 'rest', strength: 'recommended', why: 'the others, as far as the budget goes (their inputs did not change)' },
    ],
    tier: 'full',
    mayTakeEverything: true,
    campaigns: 'once',
    campaignItems: 440,
    timing: false,
    budgetMin: 30,
    preemptible: true,
  },
  integrate: {
    sentBy: 'the coordinator, on a combined branch',
    runs: "as pr; items proven on the parts' trees with unchanged inputs count as evidence (once inputs are enforced, phase 6)",
    take: [
      { suites: ['*'], when: 'reached', strength: 'required', why: 'every suite the combined change reaches' },
      { suites: ['*'], when: 'rest', strength: 'recommended', why: 'the others, as far as the budget goes' },
    ],
    tier: 'full',
    mayTakeEverything: true,
    campaigns: 'unless-parts',
    campaignItems: 440,
    timing: false,
    budgetMin: 30,
    preemptible: true,
  },
  timing: {
    sentBy: 'an agent or the coordinator',
    runs: 'a timed run through tools/uu/timed.sh on the reserved CPUs',
    take: [],
    tier: null,
    mayTakeEverything: false,
    campaigns: 'none',
    timing: true,
    preemptible: false,
  },
  sweep: {
    sentBy: 'a schedule, or the user',
    runs: 'every suite the change reaches, on the engines asked for (the slow ones with --engines), in pieces that yield',
    take: [{ suites: ['*'], when: 'reached', strength: 'required', why: 'every suite the change reaches' }],
    tier: 'full',
    mayTakeEverything: true,
    campaigns: 'none',
    timing: false,
    preemptible: true,
    maxItems: 200,
  },
  campaign: {
    sentBy: 'a schedule, or the user',
    runs: 'long fuzzing: a Csmith campaign',
    take: [],
    tier: null,
    mayTakeEverything: false,
    campaigns: 'all',
    campaignItems: 2000,
    timing: false,
    preemptible: true,
    maxItems: 50,
  },
};

export default (g: GateConfig) => {
  for (const [name, p] of Object.entries(POLICY)) g.event(name as Event, p);
};
