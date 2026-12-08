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

## Step 5: main merged; six problems the docs agent found

PR #28 was merged into main as 7ceb55b while I worked; the coordinator asked me to merge `origin/main` (clean) and fix
six problems the documentation agent found by running the gate's commands, one commit each or grouped, each with a
test that fails without the fix, and to update the doc lines the fixes change.

### Prompt Context
**User prompt (verbatim):** the coordinator: "six more gate problems, found by the agent that documented the gate. Fix
them on your branch with the three review comments, one commit each or grouped where related, each with a test that
fails without the fix. … 1. **`plan` never shows a row's `why`.** … 2. **A read outside the declared inputs doesn't
appear in the text verdict.** … 3. **The verdict's log path is wrong.** … 4. **An `optIn` suite with no `engine` can
never be selected.** … This overlaps with review comment 2 (4835325515): fix both with one mechanism, and decide
whether `--with` exists or the comments change. 5. **The "left out for their engine (--engines …)" hint lists the last
part of each suite's name, not its engine.** … 6. **Stale pointers.** …" Then: "PR #28 has been merged into main as
7ceb55b … Merge `origin/main` into your branch … you may update the doc lines your fixes change, in
`tools/gate/README.md` and `tools/gate/docs/*` … Don't push."
**Assistant interpretation:** fix the six at their causes on top of main, with tests and the docs they change.
**Inferred user intent:** the follow-up PR leaves the gate saying what it does, and the docs saying what the gate says.
**Commit (code):** ea738de (2, 3), 8e41fe3 (1), 3caf197 (4, 5), d43696e (6), 17f2081 (docs: the campaign runner);
merge 85abf7e.

### What I did
- Waited for Step 4's run to end before touching the worktree (its queued job copies the tree when it starts), then
  committed the diary (e2368fe) and `git merge origin/main` (85abf7e, no conflicts).
- (2, 3) Reproduced with a toy test whose `a/run.mjs` reads `../b/src/answer.txt`: the verdict was `test/a on here:
  exited 1; log here:gated/jobs/j2/log`, nothing about the read. Cause: src/verdict.ts builds the JobResult it judges
  from the demand's jobs but never copied their `outside`, so verdict.ts's `#inputs` line could not fire; and it printed
  the scheduler's job id, while hostd's directory is `<root>/gated/jobs/<server id>-<job>/`. Fix: `Remote.records()`
  gives each job `dir: gated/jobs/<server id>-<job>`; `judgeRequest(recs, suites, roots)` takes each host's root from
  the configuration (cli.ts `rootsOf`); the jobs' `outside` reach `judge()`; the message points at `.gate.d/` and the
  guide §5.3.
- (1) `Demand.why` (shown, not part of the work's identity): the row's `why`, the campaign's reason, the timing
  family's; the table prints `why: …` above each run of demands with the same reason.
- (4, 5) One mechanism with review comment 2: an exact name in `--suites` (0bbe17d). No `--with`; types.ts's comment
  now says so. An `optIn` suite with an engine is no longer admitted by `--engines` ("only when named"). `Plan.askFor`
  keeps the engines of what was left out for its engine and the opt-in names; the hint prints them.
- (6) verdict.ts's "raise it in suites.ts" and the README section pointers in messages and headers now point at
  `.gate.d/`, `docs/user-guide.md §N` and `docs/config-api.md`; a test checks every such pointer.
- Docs: user guide §4.3, §4.4 and §2.4 examples (the `why:` lines), §5.3 and §11 (the verdict's new lines, the log
  path, `nothing to submit`), cli.md (the `--suites` rows for `plan` and the events, the hint, the dry-run example),
  config-api.md (`optIn`, the note on on-request suites, `why`, a campaign's `argv`), README (the native-only note, the
  stale-pointer list removed).

### Why
- Each problem was a message or option that said something the gate did not do.

### What worked
- Every new test fails without its fix (revert, run, restore):
  - toy "read outside the declared inputs": without the fix the stdout lacks `read outside its inputs:
    b/src/answer.txt (declare them in the suite's inputs in .gate.d/…`; with it the verdict prints that line and `log
    here:/tmp/ctk-gate-toy-…/outside-host/gated/jobs/8125a4-j2/log`, a file that exists and ends with `#gate read
    outside its inputs: b/src/answer.txt`.
  - plan.test.ts "each demand says why" and the toy plan test: `actual: undefined, expected: 'the tests of the
    workspaces it changed, checks off and on'` and `actual: undefined, expected: 'reached'`.
  - the hint: `actual: [ '  left out for their engine (--engines interp,rv32,rv32-emu,rt-interp,rt-rv32-emu,rv32emu):
    57 suites' ]`; the toy: `left out for their engine (--engines b): 1 suites`. With the old admission rule (sed back
    to `!(f.engine && engines.includes(f.engine))`): `planned(['--engines', 'slow'])` → `actual: [ 'test/b' ]`.
  - selfcontained.test.ts's pointer check, without item 6's edits: 19 entries, e.g. `verdict.ts: README.md,
    "Verdicts": no such section`, `verdict.ts: names suites.ts, which is gone (.gate.d/)`.
- tools/gate `npm test`: `ℹ tests 146`, `ℹ pass 146`, `ℹ fail 0`.

### What didn't work
- My first item-6 edit broke `verdicts: expected counts reached, skips reported, a higher count passes with a hint`
  (`The input did not match the regular expression /expected 20: raise it/`): the hint's wording changed; the test now
  matches the new one.
- load.ts's message first named `tools/gate/docs/…`, a path of this repository in the gate's code; it now says "the
  gate's docs/user-guide.md §2".

### What I learned
- At `pr` the `why:` lines alternate (the required and recommended rows interleave by catalogue order); accurate, a
  little noisy.

### What was tricky to build
- Telling the verdict where a job's log is: only the server knows its id and only the configuration knows the roots,
  so `records()` gives the directory and the client adds the root.

### What warrants a second pair of eyes
- `Demand.why` travels to the server with the request; the scheduler ignores it (not in the work key).
- An `optIn` suite on an engine no longer comes with `--engines`: no suite of this repository is `optIn`.

### What should be done in the future
- N/A

### Code review instructions
- `git show ea738de 8e41fe3 3caf197 d43696e 17f2081`; `npm test` in tools/gate.

### Technical details
- The docs' plan examples got their `why:` lines by hand from the rows of `.gate.d/90-events.ts` and the toy's table;
  `plan pr --changed apps/c/src/sema/decl.ts` confirmed the pr and campaign lines.

## Step 6: test --here on the follow-up

`CTK_THIRD_PARTY=…/compiler-toolkit-wt/_third_party npm run -s gate -- test --here --base origin/main` on HEAD 17f2081
planned `test/apps/c` and `test/tools/gate` (x64) and passed.

### Evidence and commits
- `PASS  test ctk-029/review (r1) on tree 44b4f25a34b645de after 6:36: 2 items, 2 run, 0 shared, 0 already proven`,
  `pass  test/apps/c @x64  laptop  checks-off 222, checks-on 222`, `pass  test/tools/gate @x64  laptop  checks-off
  142 (4 skipped)`, exit 0.

### Noteworthy decisions or failures
- Four tests skip inside a gated job now, one more than in Step 4: the new toy test of a read outside the inputs needs
  strace, which does not nest. The suite's minimum (137) holds.

### Remaining requirements and next action
- The coordinator pushes the branch and opens the follow-up PR against main; nothing pushed here.

## Step 7: PR #30's review: campaign runners enforced, evidence only from enforced jobs (comment 4835871357)

The branch became PR #30 (gate r228 PASS, CI passed). The reviewer found that d7849af's campaign runners ran
unenforced, but their passes were still stored as evidence under the campaign's declared-input fingerprint. I applied
both fixes the coordinator offered. The general one: no job that ran without enforcement leaves evidence. The better
one: a campaign runner carries its resolved inputs and runs enforced like a suite.

### Prompt Context
**User prompt (verbatim):** the coordinator: "your branch is now PR #30 … chatgpt-codex-connector left one P2
comment. **`tools/gate/src/catalogue.ts:270` (id 4835871357), "Enforce campaign inputs before reusing their seed
results":** "For a configured campaign whose runner reads a file omitted from its declared inputs, the newly enabled
execution path can produce stale cross-tree passes. `Catalogue.run()` supplies only `{ tool }` for campaigns, while
`Remote.enforced()` excludes jobs without a suite, so these commands bypass both input isolation and read validation.
Nevertheless, `Scheduler.jobEnded()` stores their passing seed results as reusable evidence keyed by the declared-input
fingerprint. Changing the omitted file can therefore reuse the old passes without rerunning the campaign; campaign
requests also fall outside the configured `pr` audit. Carry and enforce the campaign's resolved inputs, or restrict its
evidence…" … the minimum fix is to store no evidence from a job that didn't run enforced. - **Check the rule in
general** … - **Better, if it's small:** carry the campaign's resolved inputs and enforce them like a suite's. …
Choose, and say why in the commit. … push `ctk-029/review` yourself"
**Assistant interpretation:** make evidence come only from enforced runs, everywhere; enforce campaign runners if
cheap; test, diary, push.
**Inferred user intent:** reused passes always stand for the inputs they are keyed by.
**Commit (code):** b1ed7b3 — "gate: campaign runners run enforced, and only enforced jobs leave evidence"

### What I did
- Reproduced first with two remote.test.ts tests, written to the fixed behaviour and run before the fix:
  - a campaign demand as the planner makes it, whose runner (`items-runner.mjs peek`) looks for `secret.txt`, which
    its inputs (workspace `w`) do not declare. Before: `actual: true, expected: false`: the campaign passed;
  - a suite (`listed`) and a campaign run twice with `enforce: false`. Before: `listed: nothing already proven`,
    `actual: 20`: the second request took all 20 items from the first job's unenforced passes.
- `JobEnd.evidence` (src/types.ts). The scheduler stores proofs only when it is not `false`. Remote's `evidence(j,
  end)` holds when the job ran enforced, its end says `traced` or `unenforced` (a declared-unenforced suite's
  fingerprint covers the whole tree), and nothing was read outside.
- Catalogue.run(): a campaign with `argv` carries `inputs: f.inputs`. Remote.enforced(): a suite's job, or any job
  whose run carries inputs. job.ts enforces a job without a suite when its run has inputs, with cwd the copy's root.
- toy.test.ts: the planned campaign's `run.inputs.own` is `['a']`, and its jobs' `enforce` equals `haveStrace()`.
- Docs: scheduler.md (which jobs are enforced, and only such passes are evidence), config-api.md (a campaign's argv
  runs enforced), user-guide §6.2 and §10.

### Why
- Both fixes, because each is small and they cover different cases. The general rule closes every path that is not
  enforced (a timed run, a server or `--here` without strace), not only campaigns. Enforcing campaigns makes their
  passes real evidence, and makes a read outside fail by name.

### What worked
- After the fix both new tests pass. With catalogue.ts, job.ts and `enforced()` reverted, the campaign test and the toy
  campaign test fail. With scheduler.ts reverted, the enforcement-off test fails (`actual: 20`).
- tools/gate `npm test`: `ℹ tests 148`, `ℹ pass 148`, `ℹ fail 0`, `ℹ skipped 0`.

### What didn't work
- My first toy assertion used `workspaces.some(w => w.dir === 'a')`, but `Resolved.workspaces` is a list of strings.
  It now checks `own`, which is `['a']`.

### What I learned
- A declared-`unenforced` suite may stay evidence: `reads()` takes every path but the inert ones, so its fingerprint
  changes with any change it could see.

### What was tricky to build
- Keeping the scheduler policy-free: it is told whether a job's end proves anything; Remote decides from the end.

### What warrants a second pair of eyes
- Campaign requests are still outside the audit (`AUDIT.events` is `['pr']`); their evidence is now enforced, so it
  is as safe as a suite's, not audited.
- A timed run no longer leaves evidence; a timing request always runs (it had a per-label key anyway).

### What should be done in the future
- N/A

### Code review instructions
- `git show b1ed7b3`; `node --test test/remote.test.ts test/toy.test.ts` in tools/gate.

### Technical details
- N/A
