---
Title: 'Diary: PR #28 review fixes'
Ticket: CTK-029
Status: active
Topics:
    - tooling
    - testing
    - ci
DocType: log
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: ""
LastUpdated: 2026-12-07T22:10:22.586533074-05:00
WhatFor: ""
WhenToUse: ""
---

# Diary: PR #28 review fixes

The three P2 review comments of chatgpt-codex-connector on PR #28 (CTK-029, gated), fixed one commit each in worktree
`compiler-toolkit-wt/gated-review`, branch `ctk-029/review` from `origin/ctk-029/gated` at 3c5034f. The coordinator
merges the branch into `ctk-029/gated` and replies on GitHub; this agent does not push, reply or merge.

## Step 1: compile-only compiles again (comment 4835325508)

`corpus/gcc-torture.ts --compile-only` compiled nothing. It sets no engine, and the per-item filter that phase 3 added
(`engines.some(e => wants(e, p.name))`) then rejects every program. Without an engine there are no items to select by,
so compile-only now compiles every applicable test. A new apps/c test runs the runner on two programs of its own and
fails without the fix.

### Prompt Context
**User prompt (verbatim):** the coordinator's brief, with the user's standing instruction quoted in it: "merge PRs once
you address their code review comments". The brief: "Fix the **three P2 review comments on PR #28** (CTK-029, gated) in
the compiler-toolkit monorepo. … For each finding: 1. Reproduce it first … 2. Fix it at the cause. 3. Add a test that
fails without the fix, and check that it does (revert, run, restore). … Commit there, one commit per finding … Don't
push, reply on GitHub, or merge. … don't touch [tools/gate/README.md and tools/gate/docs/*]."
The comment (verbatim): "With `--compile-only`, line 49 deliberately sets `engines` to an empty array, so this new
`engines.some(...)` filter rejects every applicable program. Consequently, the command compiles zero tests and writes an
empty results map instead of reporting compiler refusals. This breaks the diagnostic explicitly recommended in
`apps/c/docs/testing.md`: "`corpus/gcc-torture.ts --compile-only` for the refusals". Preserve all applicable programs in
compile-only mode rather than requiring a selected runtime engine."
**Assistant interpretation:** compile every applicable test when no engine runs.
**Inferred user intent:** the documented diagnostic works again.
**Commit (code):** e9157d1 — "apps/c: gcc-torture --compile-only compiles every applicable test again"

### What I did
- `npm install` in the worktree (exit 0; it adds a `bin` entry for `@go-go-golems/ctk-gate` to package-lock.json, which
  I restored and did not commit).
- The corpus is at `compiler-toolkit-wt/_third_party` (corpus.ts's default, `CTK_THIRD_PARTY` unset). Reproduced on the
  `nest` slice (names are prefixes): `node --conditions=ctk-source --stack-size=4000 apps/c/corpus/gcc-torture.ts
  --compile-only --work /tmp/ctk-review-tort --out /tmp/ctk-review-tort/before.json nest`.
- Fix: `const progs = engines.length ? applicable.filter(...) : applicable;` (apps/c/corpus/gcc-torture.ts).
- New test apps/c/test/gcc-torture.test.ts: `ok.c` and `nested.c` (a nested function) in a temporary `--dir`, run with
  `--compile-only`; asserts both compiled, `ok` passes, `nested` is `unsupported: … nested functions are not supported`,
  and the refusal is printed. The child gets the environment without `GATED_*` (in a gated job those are the test
  process's).

### Why
- apps/c/docs/testing.md recommends the command for the refusal counts.

### What worked
- Before: `9 tests, 4 for this target; compiling 0`, `compile: 0 compiled  {}`, results map with 0 entries.
- After: `9 tests, 4 for this target; compiling 4`, `compile: 1 compiled  {"compile error (unsupported)":3,"pass":1}`,
  then `compile errors:` listing `nest-align-1`, `nest-stdar-1`, `nestfunc-7`, each `unsupported: …: error: nested
  functions are not supported`.
- The test passes with the fix (`ℹ pass 1`, 1.2 s); with corpus/gcc-torture.ts stashed it fails: `AssertionError
  [ERR_ASSERTION]: The input did not match the regular expression /2 compiled/. Input: 'gcc torture execute: 2 tests, 0
  not for this target, 0 compiled …'`.
- `npx tsc -p tsconfig.json` in apps/c: exit 0.

### What didn't work
- N/A

### What I learned
- The first reproduction run took 17 s, the later ones about 1 s: the first one paid for something cached (the C
  library's analysis, I assume; not checked).

### What was tricky to build
- N/A

### What warrants a second pair of eyes
- test/apps/c's expected minimum stays 218 (.gate.d/10-suites-packages.ts); this adds one test. I did not raise the
  floor because I did not run apps/c's whole `npm test` (the brief keeps testing narrow).

### What should be done in the future
- Raise test/apps/c's minimum by one once a gated run counts it.

### Code review instructions
- `git show e9157d1`; run `node --conditions=ctk-source --stack-size=4000 --test test/gcc-torture.test.ts` in apps/c.

### Technical details
- c-testsuite.ts has the same filter shape, but no `--compile-only`, so it is not affected.

## Step 2: a suite named exactly in --suites is planned (comment 4835325515)

The client filtered the planner's demands by `--suites`, after the planner had already left out every suite that runs
only on request. The selection is now the planner's: a name without `*` asks for that suite as `--engines` asks for an
engine, and then the patterns filter the plan as before. `gate plan` takes `--suites` too.

### Prompt Context
**User prompt (verbatim):** see Step 1. The comment (verbatim): "When a user explicitly selects an interpreter or
RV32-emulator suite through `--suites`, the planner has already discarded it because `o.engines` does not contain that
engine. Filtering the resulting demands cannot restore it. For example, I checked `npm run gate -- pr --changed
apps/c/src/index.ts --suites corpus/torture/interp --dry-run`, which exits successfully with "nothing to submit". This
contradicts `.gate.d/60-inputs.ts`, which documents opting in "by its exact name in `--suites`". Pass exact suite
selections into planning so explicitly requested checks actually run." The brief adds: "For (2), also check
`checkpoint`, `test` and `plan` with an exact opt-in name."
**Assistant interpretation:** move `--suites` into planning; exact names opt in.
**Inferred user intent:** an explicitly requested slow-engine or opt-in suite runs.
**Commit (code):** 0bbe17d — "gate: a suite named exactly in --suites is planned even when it runs only on request"

### What I did
- Reproduced: `npm run -s gate -- pr|test|checkpoint --changed apps/c/src/index.ts --suites corpus/torture/interp
  --dry-run` → each printed only `nothing to submit` (exit 0).
- src/plan.ts: `PlanOptions.suites` and `TreePlanOptions.suites`; exact names (no `*`) lift the on-request rule; the
  patterns filter the chosen suites, the timing family and the campaigns (the matching the client did: the suite's
  name or the family's); the on-request count is filtered the same way; a named suite the event's table does not take
  for the change gets a note. `gate plan --suites`.
- src/cli.ts: `--suites` goes to the planner (`o.suites`); its own filter and the `only` plumbing are gone.
- Tests: plan.test.ts "--suites: a suite on request named exactly is taken; a prefix or a glob only filters";
  toy.test.ts "toy: a suite that runs only on request runs when --suites names it exactly (plan, test --here)".

### Why
- The selection has to reach the planner's on-request rule; a filter after it cannot add anything back.

### What worked
- After the fix: `pr` and `checkpoint` dry runs print `required    corpus/torture/interp               x64`; `test`
  prints `corpus/torture/interp: named in --suites, but test does not take it for this change (the event table)` and
  `nothing to submit` (test's table takes no corpus); `gate plan checkpoint … --suites corpus/torture/interp` →
  `required    corpus/torture engine=interp            x64        1 item    5.8 min on 4`; `gate plan test …` → 0
  demands and the note; `--suites corpus/torture` (a prefix) → only `engine=native`.
- Without the fix (src/plan.ts and src/cli.ts stashed): both new tests fail. plan.test.ts: `expected: [
  'corpus/torture/interp' ]`; the toy: `actual: 'config: … here: here, 2 cores; every job enforced (strace)\n
  fingerprints with the toolchains of x64 (from this machine)\nnothing to submit\n'`, `expected: /required
  +test\/b/`. With it: pass.
- tools/gate `npm test` (type-check, then all tests): `ℹ tests 142`, `ℹ pass 142`, `ℹ fail 0` (25 s).

### What didn't work
- N/A

### What I learned
- At `test`, no suite of this repository on request can be taken: test's table takes `typecheck/*`, `test/*`,
  `spec/native` and `bench`. An exact name there only explains itself.

### What was tricky to build
- Keeping the type-check rule and the "nothing below pr selects every suite" check on the unfiltered choice, as before:
  the filter applies after them.

### What warrants a second pair of eyes
- An exact name the configuration does not know is accepted silently, as the old filter did.
- tools/gate/README.md documents `--suites` only in the CLI header; README and docs are another agent's (not touched).

### What should be done in the future
- The README's CLI list could mention `plan --suites` (the docs agent).

### Code review instructions
- `git show 0bbe17d`; `node --test test/plan.test.ts test/toy.test.ts` in tools/gate.

### Technical details
- N/A

## Step 3: a campaign's runner reaches its demands and runs its items (comment 4835325518)

A campaign declared with `argv` was planned but never submitted: nothing put the command into the demand's
`params.argv`, so the client's runner check dropped it. Carrying the argv was not enough. The executor ran every command
job whole (no `GATED_ITEMS`, one line for the first item), which suits a timed run but not a campaign runner, whose
contract (types.ts, `Campaign.argv`) is "run in the tree's root with GATED_ITEMS". Both are fixed, and a toy campaign
now runs its seeds end to end through `pr --here`.

### Prompt Context
**User prompt (verbatim):** see Step 1. The comment (verbatim): "For a campaign declared with the supported
`g.campaign({ ..., argv: [...] })` option, the planner calls `cat.demand()` without transferring `decl.argv` into
`params.argv`, and `Catalogue.demand()` does not transfer it either. The CLI subsequently removes every such demand
because it has neither `suite` nor `params.argv`, incorrectly reporting that no runner is configured. Thus even
supplying a campaign runner cannot make it execute, and a pull-request gate can succeed without running its configured
campaign. Populate the command parameters before the CLI's runner-presence filter." The brief adds: "Don't add Csmith's
runner here; the fix is the plumbing, tested with a toy campaign."
**Assistant interpretation:** a configured campaign runner is submitted and runs; Csmith stays without one.
**Inferred user intent:** a `pr` gate never passes while silently skipping a campaign that can run.
**Commit (code):** d7849af — "gate: a campaign's runner (g.campaign argv) reaches its demands and runs its items"

### What I did
- A toy test first (toy.test.ts, "toy: a campaign with a runner (g.campaign argv) is submitted at pr and runs its
  seeds, by the job contract"): the toy gets `a/fuzz.mjs` (reads `GATED_ITEMS`, writes a line per seed) and an
  uncommitted `.gate.d/95-fuzz.ts` declaring `g.campaign({ name: 'fuzz', …, items: { prefix: 'seed', count: 100 },
  argv: ['node', 'a/fuzz.mjs'], maxItems: 2 })` and `pr` with `campaigns: 'once', campaignItems: 5`.
- Reproduced on the kept toy (`KEEP=1`): `node vendor/gate/bin/gate.ts pr --here --base main --suites fuzz` →
  `fuzz: no runner in the configuration (g.campaign's argv), not submitted`, `nothing to submit`, `exit=0`.
- src/catalogue.ts `demand()`: a campaign with `argv` gets `params: { argv: JSON.stringify(argv), runner: 'items' }`.
- src/remote.ts `start()`: a command job runs whole unless `params.runner === 'items'`; suites as before.

### Why
- `params` is where the executor looks for a command (the timed run's path), and it enters the scheduler's work key,
  so two campaigns with different commands are never the same work. The planner and every other caller of
  `cat.demand()` get it from one place.

### What worked
- With the fix the toy test passes: `PASS  campaign work/fuzz (r1) on tree … after 0:00: 5 items, 5 run, 0 shared, 0
  already proven`, `pass  fuzz @x64  here  5 of 5 items`; every job file has `coarse: false`, `argv` `node
  a/fuzz.mjs`, at most two items.
- Without either half it fails. catalogue.ts and remote.ts stashed: `actual: [ 'fuzz', 5, undefined ]` (no params).
  remote.ts alone stashed: `FAIL  fuzz @x64  here  3 of 5 items`, `fuzz @x64 on here: 0 of 5 items passed; seed1
  fail: exited 1, seed3 fail: exited 1, seed5 fail: exited 1; 2 not run`.
- This repository: `npm run -s gate -- pr --changed apps/c/src/index.ts --suites csmith --dry-run` still prints
  `csmith: no runner in the configuration (g.campaign's argv), not submitted` (Csmith has no `argv`).
- tools/gate `npm test`: `ℹ tests 143`, `ℹ pass 143`, `ℹ fail 0`, `ℹ skipped 0`.

### What didn't work
- First toy attempt named the script `50-fuzz.ts`: `gate: 50-fuzz.ts: event pr: replace of an event nobody declared`
  (the toy's events are 90-events.ts). Renamed to `95-fuzz.ts`.
- The test first expected the task `pr/fuzz`; the toy's branch is `work`, so the campaign's task is `work/fuzz`.

### What I learned
- The coarse rule was the second half of the bug the reviewer did not see: even with params, every campaign job would
  have reported one line and left the rest "not run".

### What was tricky to build
- Telling a timed run (one item, its command knows nothing of items) from a campaign runner at the server, which sees
  only the demand: an explicit `runner: 'items'` param rather than a guess from the item count.

### What warrants a second pair of eyes
- A campaign's fingerprint still excludes its command (catalogue.ts: "not its command"); the command is in `params`,
  which is part of the scheduler's work key, so evidence is not shared across different commands.

### What should be done in the future
- Csmith's runner (CTK-011's scripts/40-csmith.ts) moves into the repository and into `50-campaigns.ts` as `argv`.

### Code review instructions
- `git show d7849af`; `node --test --test-name-pattern="campaign with a runner" test/toy.test.ts` in tools/gate.

### Technical details
- N/A

## Step 4: test --here on the three fixes

`npm run gate -- test --here --base 3c5034f` (the commit the branch started from, as AGENTS.md asks of agents; against
origin/main the plan was the whole PR's 19 demands) planned `test/apps/c` and `test/tools/gate` on x64 and passed
after one rerun with the third-party directory given.

### Evidence and commits
- First run: `FAIL  test ctk-029/review (r1) … after 0:42`, `FAIL  test/apps/c @x64 … not run: no item has an
  outcome`, ledger `error    test/apps/c @x64  test/apps/c  (no x64 host has data:wasi-libc-wasi-sdk-34,
  data:compiler-rt-18.1.8)`; `pass  test/tools/gate @x64  laptop  checks-off 140 (3 skipped)`. The laptop host has no
  `thirdParty` and `CTK_THIRD_PARTY` was unset (here.ts takes it from the environment).
- Rerun: `CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/compiler-toolkit-wt/_third_party npm run -s gate -- test
  --here --base 3c5034f` → `PASS  test ctk-029/review (r1) on tree 4084b33d8528e04d after 13:38: 2 items, 2 run, 0
  shared, 0 already proven`, `pass  test/apps/c @x64  laptop  checks-off 222, checks-on 222`, `pass  test/tools/gate
  @x64  laptop  checks-off 140 (3 skipped)`, exit 0. Another agent's `test --here --dashboard` shared the laptop.

### Noteworthy decisions or failures
- test/apps/c passes 222 against its minimum 218; the floor is left for the coordinator (Step 1).

### Remaining requirements and next action
- The coordinator's six further problems found by the docs agent, after merging origin/main (PR #28 merged as 7ceb55b).
