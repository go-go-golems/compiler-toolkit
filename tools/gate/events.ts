// events.ts — how much each event tests: the planner's policy table (CTK-029 design §5), as data. tools/gated's
// planner (tools/gated/src/plan.ts, `npm run gate -- plan EVENT`) reads it and turns an event and a change into
// demands; its tests check the rules below on every row and on the pull requests of 2026-12-07.
//
// An agent sends `test` while iterating and `checkpoint` at a milestone; the coordinator or the user sends `pr` on a
// pull request's final tree and `integrate` on a combined branch; `timing` is a timed run; `sweep` and `campaign` come
// from a schedule or the user. The rules every row keeps:
//
//   - nothing below `pr` selects every suite, even when the change reaches everything;
//   - the slow engines (the interpreter, the RV32 emulator) only with `--engines` (select.ts ON_REQUEST), as today;
//   - Csmith once, at `pr` on the final tree (none extra at `integrate` when every part ran its campaign);
//   - a `pr` lists every required item: its required demands are never cut, and an item without an outcome is
//     `not-run` or `error`, never a pass (the scheduler's ledger).
//
// How a row picks suites: each `take` names suite patterns (select.ts `matches`) and which of them it takes:
//
//   own      suites of a workspace the change edits itself (a workspace's own tests also when one of its Markdown
//            files changed);
//   reached  suites of a workspace the change reaches: it, or a workspace it depends on, changed (select.ts
//            `affected`; a change outside the workspaces reaches all of them);
//   rest     the suites it does not reach.
//
// A type-check is dropped where the same workspace's tests run (they type-check first), as in the quick tier.

/** the events, in the order of their rank (tools/gated/src/policy.ts) */
export type Event = 'timing' | 'test' | 'checkpoint' | 'integrate' | 'pr' | 'sweep' | 'campaign';
export const EVENTS: readonly Event[] = ['test', 'checkpoint', 'pr', 'integrate', 'timing', 'sweep', 'campaign'];

export interface Take {
  suites: string[];
  when: 'own' | 'reached' | 'rest';
  strength: 'required' | 'recommended';
  why: string;
}

export interface EventPolicy {
  sentBy: string;
  /** what it runs, in a sentence (the design's table) */
  runs: string;
  take: Take[];
  /** only suites of this tier of tools/gate (null: the patterns alone decide) */
  tier: 'full' | null;
  /** may it select every suite (false below `pr`) */
  mayTakeEverything: boolean;
  /** none; once: on this tree, when the change reaches the C compiler; unless-parts: as once, unless every part ran
   * its own; campaign: it is the campaign */
  csmith: 'none' | 'once' | 'unless-parts' | 'campaign';
  /** Csmith's seeds (the campaigns of 2026-12-07 were 440 programs) */
  seeds?: number;
  /** a timed run on the reserved CPUs (tools/uu/timed.sh) */
  timing: boolean;
  /** recommended work is cut to fit this many minutes; required work never is */
  budgetMin?: number;
  /** its long jobs may be stopped for more urgent work and continued */
  preemptible: boolean;
  /** at most this many items in one job */
  maxItems?: number;
}

const TEST_TAKES: Take[] = [
  { suites: ['typecheck/*'], when: 'reached', strength: 'required', why: 'the type-check of every workspace the change reaches' },
  { suites: ['test/*'], when: 'own', strength: 'required', why: 'the tests of the workspaces it changed, checks off and on' },
  { suites: ['spec/native', 'bench'], when: 'reached', strength: 'required', why: 'for a compiler change: the spec suites natively and the benchmarks\' checksums' },
];

export const POLICY: Record<Event, EventPolicy> = {
  test: {
    sentBy: 'an agent, while iterating',
    runs: "the checks of the workspaces it changed, at their quick variant: the package tests in both modes, and for a compiler change spec native and the bench checksums",
    take: TEST_TAKES,
    tier: null,
    mayTakeEverything: false,
    csmith: 'none',
    timing: false,
    preemptible: false,
  },
  checkpoint: {
    sentBy: 'an agent, at a milestone',
    runs: 'everything in test, the tests of the workspaces it reaches, the representative real-world programs natively (SQLite, Lua, zstd, Doom), and the conformance corpora of a changed front end; not the round trips, not the slow engines',
    take: [
      ...TEST_TAKES,
      { suites: ['test/*'], when: 'reached', strength: 'required', why: "the tests of the workspaces that depend on it: minutes, and otherwise `pr` is the first to see a dependent's unit test break" },
      { suites: ['realworld/sqlite/*', 'realworld/lua/*', 'realworld/zstd/*', 'realworld/doom/*'], when: 'reached', strength: 'required', why: 'the representative real-world programs, natively, not round-tripped' },
      { suites: ['corpus/*', 'libc-test/*', 'spec/native-checked'], when: 'own', strength: 'required', why: 'the conformance corpora of a changed front end (apps/c: c-testsuite, torture, libc-test; apps/wasm: the spec suite checked)' },
    ],
    tier: null,
    mayTakeEverything: false,
    csmith: 'none',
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
    csmith: 'once',
    seeds: 440,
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
    csmith: 'unless-parts',
    seeds: 440,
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
    csmith: 'none',
    timing: true,
    preemptible: false,
  },
  sweep: {
    sentBy: 'a schedule, or the user',
    runs: 'every suite the change reaches, on the engines asked for (the slow ones with --engines), in pieces that yield',
    take: [{ suites: ['*'], when: 'reached', strength: 'required', why: 'every suite the change reaches' }],
    tier: 'full',
    mayTakeEverything: true,
    csmith: 'none',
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
    csmith: 'campaign',
    seeds: 2000,
    timing: false,
    preemptible: true,
    maxItems: 50,
  },
};
