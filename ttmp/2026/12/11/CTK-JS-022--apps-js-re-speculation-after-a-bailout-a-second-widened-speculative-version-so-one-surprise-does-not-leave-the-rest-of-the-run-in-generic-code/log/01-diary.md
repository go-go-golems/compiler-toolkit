---
Title: Diary
Ticket: CTK-JS-022
Status: active
Topics:
    - compiler
    - js
    - speculation
DocType: log
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: ""
LastUpdated: 2026-12-11T21:23:10.066316564-05:00
WhatFor: ""
WhenToUse: ""
---

# Diary

The diary of CTK-JS-022, oldest step first. Each step records the request, the commands with their real output, what
failed, and the commits.

## Step 1: The request, the worktree, the V8 trace of props and the bailout census

The ticket asks for re-speculation after a bailout: apps/js compiles ahead of time, and a failed guard sends the rest
of the invocation to the function's generic region, which for props's one long invocation of `run` is 88 % of the
timed run. Before choosing a design I measured what V8 does on props at the bench size, and which of our workloads
bail out at their timed size, and where.

V8 deoptimizes `run` twice for `overflow` and reoptimizes it by OSR each time; its last version computes the
accumulator chain in float64. Our census (all kernels, then the programs) found the same cliff in gcd, a different
kind (one bailout per invocation of a short function, thousands of times) in deltablue and navier-stokes, and
one-off bailouts at the end of most kernels.

### Prompt Context

**User prompt (verbatim):** The coordinator asked: "Should I open the allocation-regression ticket and the
re-speculation ticket next?" The user said "yes". The standing rules, from the user's earlier messages: "don't
overtest / test just barely enough / set up gate setup up front (and make it part of the design doc)"; "commit at
appropriate intervals and keep a detailed diary as you work (using the diary format from the skill)"; "make sure to
tell the workers not to overtest and instead move swiftly with targeted tests (using the gate runner scripting
capabilities to the best of your abilities, and assessing midcourse how well the testing is going or if it's slowing
us down)"; "we can break any backwards compatibility that would make the design more elegant / streamlined /
composable / consistent". Mid-task, the coordinator relayed: the user said "again, minimal testing, let's move
forward."

**Assistant interpretation:** Design and build re-speculation for apps/js (CTK-JS-022): measure the bailouts, compare
with V8, recommend one of the designs (a)–(d), build it with just enough testing, one narrowed native checkpoint, one
uu timing request, one PR, a vault report.

**Inferred user intent:** props (and any workload like it) should not lose most of its run to generic code after one
surprise; the fix should be a clean part of the speculation machinery, not a props special case.

### What I did

- Worktree `/home/manuel/code/wesen/go-go-golems/compiler-toolkit-wt/respeculate`, branch `ctk-js-022/respeculate`
  from origin/main `08bafb2` (the laptop's main checkout was behind origin), `npm install`.
- `docmgr ticket create --ticket CTK-JS-022 …`, the design doc and this diary.
- Read AGENTS.md, the gate user guide ch. 1 and 8, CTK-JS-018's Q3, §4.6, §5.3 and Track 2's step 7 (props's
  overflow), and whole.ts's speculative and generic regions, the bailout states, narrow.ts, and the passes after
  translation (inline.ts, virtual.ts, access.ts, maps.ts, retype.ts).
- V8 on props at N = 40,000,000 (node v22.23.5, `tools/bench-js/js/node-run.cjs`, as the node build runs it):
  `--trace-opt --trace-deopt` (sources/02-v8-props-40m-trace-opt-deopt.txt), `--print-bytecode` of `run`,
  `--print-opt-code --print-opt-code-filter=run` (sources/v8/props-40m-run-opt-code.txt).
- scripts/02-props-overflows.js: every add of `run`'s accumulator chain, where it first leaves int32 and how often.
- scripts/01-bailout-census.ts: each workload as tools/bench-js builds ours-pgo (trained at its train size), compiled
  with `countBailouts`, run natively at the timed n on the laptop (a count, not a timing):
  `node --conditions=ctk-source --max-old-space-size=8192 scripts/01-bailout-census.ts $SCRATCH/census` →
  sources/01-bailout-census-main.txt.

### What worked

V8 (`--trace-opt --trace-deopt`, abridged to the lines about `run`):

```
[compiling method … <JSFunction run …> (target TURBOFAN) OSR, mode: ConcurrencyMode::kConcurrent]
[bailout (kind: deopt-eager, reason: overflow): begin. deoptimizing … <JSFunction run …>, … opt id 4, bytecode offset 79, …]
[compiling method … <JSFunction run …> (target TURBOFAN) OSR, …]
[bailout (kind: deopt-eager, reason: overflow): begin. deoptimizing … <JSFunction run …>, … opt id 5, bytecode offset 67, …]
[compiling method … <JSFunction run …> (target TURBOFAN) OSR, …]
[completed optimizing … <JSFunction run …> (target TURBOFAN) OSR]
```

Bytecode offsets: `@67 Add r1` is `t + step(acc, a)`, `@79 Add r5` adds `step(acc, b)`; @90, @101, @109 the rest of
the chain before `| 0`. The overflow count (scripts/02-props-overflows.js, node):

```
{"first":{"@79":932725,"@90":932725,"@101":932725,"@109":932725,"@67":4660587},"count":{"@79":18,"@90":21,"@101":21,"@109":21,"@67":7},"t":1966809600}
```

So the chain leaves int32 rarely (7 times at @67 in 40,000,000 iterations), and never for long: `t` is an int32 again
after `| 0`. V8's three versions of `run` (`--print-opt-code`, per optimization id): id 4 adds int32s with 10 overflow
branches (`jo`) and no double add; id 5 (after the @79 deopt) has 6 `addsd`; id 6 (after @67) 9 `addsd`, 4 `jo` left
(the inlined `step`'s field sums and `i++`), and 2 truncations (`cvttsd2si`, the `| 0`). V8 ends with the chain in
float64: its feedback for @67 and @79 went from SignedSmall to Number.

The census (ours-pgo, timed n, laptop), the lines that matter:

```
gcd n=3000000 train=10000: 2 sites, 2 bailouts, same output as node, 10 guards, 10 s
  run#9ac4b932a624@36 checked_int32_mul x1
props n=40000000 train=20000: 3 sites, 3 bailouts, same output as node, 31 guards, 16 s
  run#b0ef7b0d4edd@67 checked_int32_add x1
deltablue …: 6 sites, 203007 bailouts, same output as node, 1279 guards, 54 s
  ScaleConstraint.markInputs#4281dfff603a@8 named_load x101000
  ScaleConstraint.addToGraph#0270f16d9da6@8 named_load x100000
navier-stokes …: 11 sites, 1336 bailouts, same output as node, 479 guards, 62 s
  Field.setVelocity#aca37797571f@28 keyed_store x576
  addFields#afe394b78b01@17 keyed_load x87
  project#7452b4b4cf55@159 keyed_store x60
```

gcd's `@36` is `MulSmi [104729]`: `i * 104729` leaves int32 at i = 20,506 and the training run stops at 10,000, so
99 % of gcd's iterations are in `run`'s generic region, as 88 % of props's is. Every kernel also has a `deopt x1` in the
program's top-level function (`console.log` of the result, a site the training run reached but with another
receiver) and some a `string_add x1` at the end: once, after the work.

### What didn't work

- `cp …/scratchpad/props-overflows.js` failed (`No such file or directory`): the script was in `scratchpad/v8/`;
  copied from there.
- `npm install` warned that esbuild's postinstall did not run (`allow-scripts`); the programs' bundling worked
  without it.

### What I learned

- The bailout counter exists (`compileWhole({ countBailouts })`, `cli.ts run --whole --count-bailouts`); the bench
  harness does not use it, hence the census script.
- Three kinds of bailout at the timed sizes: (1) a long invocation whose loop meets one surprise (props, gcd; also
  navier-stokes's loop functions); (2) a short function that bails out on every invocation (deltablue's two
  `ScaleConstraint` sites never reached in training; navier-stokes's setters); (3) once, at the end (harmless).
- whole.ts's passes after translation (inline, virtual, access, maps, retype) take a function's speculative region to
  be the blocks its entry reaches by edges. A second version entered from a bailout's resume block would be outside
  it, and would get none of inlining, virtual objects, split accesses or load elimination: the things that make
  props's loop 716 instructions instead of 2,157.

### What was tricky to build

- N/A (measurement only).

### What warrants a second pair of eyes

- The census runs on the laptop, loaded by other agents: its seconds are not timings, only its counts matter.

### What should be done in the future

- Kind (2) needs re-speculation at the next invocation (the design doc's E1), not within one.

### Code review instructions

- `scripts/01-bailout-census.ts`, `scripts/02-props-overflows.js`; the sources named above.

### Technical details

- Training sizes are js.ts's `train` column (props 20,000, gcd 10,000); timed n its `n`.

## Step 2: The design — OSR into a widened second version, chosen over a version entered at the resume point

The brief's design (a) enters a second version at the bailout's resume point. Reading the passes after translation
showed why that would not make props fast: inline.ts, virtual.ts, access.ts, maps.ts and retype.ts all take the
speculative region to be the blocks the entry reaches by edges, and a resume block is reached through a bailout state.
A v2 entered there would be treated like the generic region (no inlining, no virtual objects, no split accesses, no load
elimination). Re-entering v1's own loop header (design e) fails on SSA (values defined in v1's preheader) and on R2's
facts.

The design chosen, (a′), makes the second version a separate function entered at a loop header: the generic region runs
to the next arrival at that header and calls `f#osr<k>`, which every pass sees as an ordinary function. That is V8's OSR
structure; its assumptions (every int32 widened to a number, slow paths with generic arms) are chosen ahead of time
because we cannot recompile. Design doc committed in 314b4e7.

### Prompt Context

**User prompt (verbatim):** (see Step 1)
**Assistant interpretation:** Recommend one design, record the alternatives, design the gate setup up front.
**Inferred user intent:** A design that composes with the existing speculation machinery and that the user can review
before the code.
**Commit (code):** 314b4e7 — "CTK-JS-022: ticket, design (OSR into a widened second version), V8 trace of props, bailout census"

### What I did

- Wrote design-doc/01 (problem with numbers, census, V8, designs (a)–(e), the design, interfaces, gate setup,
  measurement).
- The gate plan, before any code, for the files the change would touch:
  `npm run -s gate -- plan checkpoint --base origin/main --changed apps/js/src/whole.ts,…` (pasted in design §6): 13
  demands, 8 suites, no real-world C suite.

### Why

- (b) (wider speculation by heuristic) slows v1 wherever it fires; (c) needs run-time code installation; (a′) keeps
  v1's int32 code and pays one generic iteration when it fails.

### What worked

- The plan: `request 1: checkpoint worktree: 13 demands, 13 items, about 284 core-minutes; expected about 20 min on idle hosts`.

### What didn't work

- N/A.

### What I learned

- A same-request A/B is the trustworthy before → after on uu (CTK-JS-018 saw 14 % between two runs of one build), so
  the design adds `osr: false` and a bench build `ours-pgo-no-osr`, as whole.ts already has `eliminateLoads: false`.

### What was tricky to build

- N/A (design).

### What warrants a second pair of eyes

- Whether OSR_TRIPS (1,000 back edges per invocation in training) is the right selector.

### What should be done in the future

- Re-speculation at the next invocation (design §5.5).

### Code review instructions

- design-doc/01 §3 (the table of designs) and §4.

### Technical details

- N/A.

## Step 3: Building the OSR versions; the focused test; testing cost so far

whole.ts now compiles, for each qualifying loop, `f#osr<k>`: `wholeFunction` with a `version.header`, the blocks the
header reaches, an entry block that converts the incoming values (a narrower representation by a guard that resumes in
the version's own generic region at the header), the widened types T2 and `access.widened` (no slow-path bailouts).
f's generic region routes its edges to such a header through `osrCall`, a block that calls the version and returns.
props and gcd printed node's output at their timed sizes on the first try, each with one OSR version, v1's overflow
guard failing once and no version-2 guard failing.

Building it surfaced one soundness rule that went into the design (§4.4): a header qualifies only if every value live
into it is defined in a block it does not reach, otherwise an enclosing loop's value would have two definitions in the
version with no join.

### Prompt Context

**User prompt (verbatim):** (see Step 1)
**Assistant interpretation:** Build the design with just enough testing.
**Inferred user intent:** props and gcd fast after their overflow, correct everywhere.
**Commit (code):** 80f1fe4 — "apps/js: OSR versions, a bailout in a long loop goes on in a widened second version at
the next loop header (CTK-JS-022)"; dc38b2d — "tools/bench-js: ours-pgo-no-osr, …"

### What I did

- narrow.ts `widenInt32`; whole.ts `osrLoops`, `OSR_TRIPS`, `reachedFrom`, `wholeFunction(…, version)`, `resumeState`
  (factored out of `bailoutState`), `osrCall`, the OSR entry block, `Access.widened` (`slowBails`, `unreached`,
  `methodCall`, R1e's `inBounds`, D3's fallback), `WholeOptions.osr`, `GuardSite.version`, `WholeProgram.osr`,
  `compiled` without the versions; profile.ts `BailoutCount.version` (merged by site, guard and version); cli.ts prints
  `v2`.
- corpus/respeculate.js (props's loop started near the limit, gcd's product; shorter loops when the global `training`
  is defined), `npm run -s corpus -- respeculate`; test/respeculate.test.ts; `respeculate` in GUARDED.
- tools/bench-js: `ours-pgo-no-osr` (not a default build), the compile group per (profile, Wasm, OSR).
- Census with OSR versions for props and gcd (`scripts/01-bailout-census.ts … props gcd`), a rough laptop A/B.

### What worked

```
props n=40000000 train=20000: 3 sites, 3 bailouts, same output as node, 40 guards, OSR versions: run 1, 26 s
  run#b0ef7b0d4edd@67 checked_int32_add x1
gcd n=3000000 train=10000: 2 sites, 2 bailouts, same output as node, 12 guards, OSR versions: run 1, 13 s
  run#9ac4b932a624@36 checked_int32_mul x1
```

The laptop look (native run only, loaded laptop, not a timing): props `osr false: run 6600 ms`, `5606 ms`; `osr true:
run 778 ms`, `904 ms`; gcd 504/506 → 441/431 ms.

Local tests: `node --conditions=ctk-source --test test/respeculate.test.ts` → `ℹ pass 2`, `ℹ fail 0` (13 s);
`TK_CHECKS=1 …` (Wasm) pass 2 (39 s); `CTK_JS_GUARDED_PROGRAMS=respeculate node --conditions=ctk-source --test
test/guarded-right.test.ts test/guarded-wrong.test.ts test/guarded-bailouts.test.ts` → pass 3 (33 s, GC stress
included); `npx tsc -p apps/js/tsconfig.json` and `tools/bench-js/tsconfig.json` clean.

### What didn't work

- The rough A/B script failed twice in `capture` with `code: 'ENOENT', syscall: 'open', path:
  '/tmp/ctk-js-wnyVNU/stdout'` (and with TMPDIR in the scratchpad, `…/scratchpad/tmp/ctk-js-8gHZ5h/stdout`), then
  worked unchanged on the next run. Running the capture driver by hand and `capture()` alone worked every time; cause
  not found (the laptop was at load 9–11).
- First version of the test: `osr is not iterable`: `adversarialProfile` raises every function's invocations to 1,000
  (`main 1000/0; step 5000/0; chain 1000/5000; product 1000/30000`), which hides that one invocation of each loop runs
  long.
- Then `chain's checked_int32_add in v1 … actual []`: with a profile of Smis only, `make(i)`'s result (an object) is
  narrowed to a number, and both versions bail out there (`chain#…@11 untag_float64` with and without `version: 2`)
  before any overflow. Replaced by an honest training run: the program shortens its loops when the global `training`
  is defined (`recordProfile(module, { global })`).
- Then no chain bailout at all: a shorter chain (two adds) and, with the props-shaped chain, a start value whose
  overflow came at the chain's second add: R5 makes the adds after the first wrapping int32 adds (the `| 0` truncates
  them), so only the first add (props's @67) carries a guard. Start value 2,144,700,000: the first add leaves int32 at
  iteration 1,281 (found with a node one-liner over start values).
- `test/bench-js.test.ts` expected two profiled builds (`[4, 4]`, actual `[4, 4, 4]`): updated for the third.

### What I learned

- R5's rule 3 already handles truncated chains past the first add; props's cliff is only the first add.
- `adversarialProfile` is for bailout tests, not for re-speculation tests.

### What was tricky to build

- The OSR entry: constants defined before the header and used after it must be made in the entry block (the
  speculative region shares one value map by dominance, so making them where first used would not dominate later
  uses); H's own parameters come from the jump, the live-in values from the entry's conversions.
- Nested loops: a version contains the enclosing loop, so an inner header's live values defined by the enclosing loop
  would be defined twice without a join; such headers are not selected (design §4.4).

### What warrants a second pair of eyes

- `osrCall` passes `fnOut`'s declared parameters (not the narrowed `out` values) at f's signature's representations,
  matching the version's `sigReps`.
- The version's `meta.direct` is true even when f is not direct; its uniform adapter aborts (non-tagged reps) and is
  never referenced, so `removeDeadFunctions` drops it.

### What should be done in the future

- The join for nested loops if a workload needs it.

### Code review instructions

- apps/js/src/whole.ts: `osrLoops`, `translateAll`, `wholeFunction` (the `header` branches, `osrCall`, the entry block
  before the rpo loop), `slowBails`.
- `node --conditions=ctk-source --test apps/js/test/respeculate.test.ts`.

### Technical details

- Version names: `<f>#osr<k>`, mid names `<f>#osr<k>#direct`.

## Step 4: Mid-course note on testing cost

The user asked twice for minimal testing ("again, minimal testing, let's move forward"). So far: one focused test file
(13 s native, 39 s Wasm under checks), the three guarded files on the one new program (33 s), one bench-js test file (32
s, which found the stale count), two type-checks. No gate request was sent while building; the one checkpoint goes on
the final tree. The cost that dominated was not tests but laptop measurement: the census over every workload at its
timed size (about 25 minutes of a loaded laptop) and the rough A/B. The guarded files take 25–34 s each on respeculate
whatever its loop sizes (shrinking the loops four times did not change it): the time is the native compiles of each
variant, as for every GUARDED program. Testing is not slowing the work down; the census is the measurement the ticket
asked for.

## Step 5: Measurements on the final compiler (laptop): props's counts, the census with OSR versions, React's size

Counts and sizes on the laptop, not timings. props past its bailout costs what v1 costs: the OSR version runs 220.0
instructions per iteration where the generic region ran 1,624.1. Every workload still prints node's output with OSR
versions; the bailout counts are the same as before except one version-2 map check in react-ssr. React's profiled
native `.so` grows 4.8 %.

### Prompt Context

**User prompt (verbatim):** (see Step 1)
**Assistant interpretation:** Report bailout counts per workload, props's instruction counts, code-size growth.
**Inferred user intent:** Evidence that the second versions are fast, correct and cheap.
**Commit (code):** 80f1fe4, dc38b2d (unchanged since)

### What I did

- `scripts/05-props-counts.sh $SCRATCH/counts` → sources/05-props-counts.txt (callgrind, N 6,000,000 and 7,000,000,
  both past iteration 4,660,587; bench's training at 20,000; `scripts/04-build-native.ts` builds both variants).
- `scripts/03-after-measures.sh $SCRATCH/after` → sources/03-bailout-census-osr.txt (the census with OSR versions) and
  sources/03-react-build.txt (`bench.ts build --workloads react-ssr --builds ours-pgo,ours-pgo-no-osr`).
- Opened PR #82 (numbers to follow).

### What worked

```
props no-osr: Ir N 6000000 3205766383, N 7000000 4829924274 -> 1624.1 per iteration after the bailout
props osr: Ir N 6000000 1390635776, N 7000000 1610637831 -> 220.0 per iteration after the bailout
```

At N = 40,000,000 that is about 4.66 M × 220 + 35.3 M × 1,624 ≈ 58.4 G instructions before and 40 M × 220 ≈ 8.8 G after
(0.15). CTK-JS-018's integration counted 222 per unit for v1, so v2 runs at v1's cost.

The census with OSR versions (every workload "same output as node"; lines with versions):

```
loop … OSR versions: run 1          gcd … run 1          collatz … run 1       primes … run 1
mandel … run 1                       series … run 1       numstr … run 1        closures … run 1
strsearch … text 1, run 1            props … run 1        sched … Scheduler.schedule 1
nbody … run 1                        arrays … sieve 2, sums 3, run 2
richards … Scheduler.schedule 1      navier-stokes … addFields 1, lin_solve 2, lin_solve2 2, advect 1, project 2, queryUI 1, reset 1, __checksum 1
splay … SplaySetup 1, SplayTearDown 1                    react-ssr … f0 3, flushSubtree 2
```

Bailout counts are those of the census before (Step 1) site for site, plus `#89897747d70c@643 check_maps v2 x1` in
react-ssr (a map check of an OSR version, which keeps bailing by design §4.3). navier-stokes's `addFields@17
keyed_load x87` and `project@159 keyed_store x60` are v1's; no guard of their OSR versions fails, so each of those
invocations finishes its loop in the version (its keyed accesses have generic arms there).

React (react-ssr's profiled native build, compile records):

```
react-ssr-…pgo.native.compile.json        … "compileWhole":9626.7, … "bytes":2851824
react-ssr-…pgo-no-osr.native.compile.json … "compileWhole":6102.6, … "bytes":2720576
```

`.so` 2,720,576 → 2,851,824 bytes (+131,248, +4.8 %). compileWhole 6.1 → 9.6 s on the loaded laptop (one sample each).

### What didn't work

- N/A.

### What I learned

- Most kernels' `run` qualifies (one invocation, long loop), so most kernels carry a version they do not use (their
  bailouts are once, at the end).

### What was tricky to build

- N/A.

### What warrants a second pair of eyes

- compileWhole's growth on React (one laptop sample): the second number typing of the program (T2) and five versions.

### What should be done in the future

- Re-speculation at the next invocation for the programs' per-invocation bailouts (design §5.5).

### Code review instructions

- sources/05-props-counts.txt, sources/03-bailout-census-osr.txt, sources/03-react-build.txt.

### Technical details

- N/A.

## Step 6: Every script in scripts/, the intermediate files in sources/

The user asked for every script and important intermediate file in the ticket, so the steps can be traced. The commands
I had run inline (Steps 1 and 3) are now numbered scripts; their outputs are in `sources/`.

### Prompt Context

**User prompt (verbatim, relayed by the coordinator):** "save scripts and other important intermediary files in the
ticket's scripts/ and co as well, so we can trace your steps"; also "minimize testing to what is exactly necessary"
(r4450 and r4464 are the one checkpoint and the one timing; nothing to cancel).
**Assistant interpretation:** No inline heredoc without a file in the ticket.
**Inferred user intent:** Reproducible steps.

### Evidence and commits

| script | what it reproduces | output |
|---|---|---|
| scripts/01-bailout-census.ts | the census (Step 1; `CENSUS_OSR=0` the before) | sources/01-bailout-census-main.txt, 03-bailout-census-osr.txt |
| scripts/02-props-overflows.js | where props's adds leave int32 (Step 1) | in Step 1 |
| scripts/03-after-measures.sh | the census with OSR versions, React's builds (Step 5) | sources/03-*.txt |
| scripts/04-build-native.ts, 05-props-counts.sh | props's callgrind counts (Step 5) | sources/05-props-counts.txt |
| scripts/06-v8-props.sh | V8's trace, run's bytecode and optimized code (Step 1) | sources/02-v8-props-40m-trace-opt-deopt.txt, sources/v8/ |
| scripts/07-chain-start-search.js | the corpus program's start value and products (Step 3) | in Step 3 |
| scripts/08-rough-ab.ts | the rough laptop A/B (Step 3) | in Step 3 |
| scripts/09-profile-hotness.ts | the profiles' invocations/back edges (Step 3) | in Step 3 |
| scripts/10-gate-requests.sh | the plan, the checkpoint (r4450), the timing (r4464) | design §6, sources/timing/ |

`sources/v8/props-40m-run-bytecode.txt` was regenerated with 06's command (it had only been grepped in Step 1). The
capture-debugging one-liners of Step 3 (running `src/driver.cjs` by hand, `capture()` alone) are not kept: they found
nothing and their commands are quoted there.

### Noteworthy decisions or failures

- None.

### Remaining requirements and next action

- r4464 (timing) and r4450 (checkpoint) running; then design §8.4, the PR body, the vault report.

## Step 7: r4450's failures, main merged in, the timing results

The laptop ran out of memory and rebooted at 22:53 on 2026-12-11; the worktree was intact, `/tmp` was not. r4450 had
failed with 21 items and the timing r4464 had passed. Neither failure is a fault of the OSR versions: twenty are corpus
inventories I had not updated for the new corpus program, one is a time limit on a program this change does not reach.
I should have seen the first before sending the checkpoint: I had found that every corpus program runs through these
test files (Step 3) and ran none of them.

### Prompt Context

**User prompt (relayed by the coordinator, not verbatim in full):** find r4450's bug, fix it at its source, run only the
failed files, don't weaken an expectation; then "don't send a new checkpoint, the user wants one test run at the end"
(all open tickets merged together); merge origin/main (#78, #81) and resolve tools/bench-js/js.ts.
**Assistant interpretation:** Prove the cause of each failure, fix, confirm locally, finish the report.
**Inferred user intent:** A branch ready for the integration run.
**Commit (code):** 398b997, the merge with the inventories

### What I did

- `npm run gate -- ledger r4450`, `log r4450`: `tjs.test.ts` 110 !== 109, `generic-tjs.test.ts` 159 !== 158, the three
  coverage shares; `gc-native-3`: `native: stopped by SIGTERM (the time limit)` on `strfast.js` after 638 s.
- scripts/11-coverage-delta.ts: the inventories with and without respeculate.js, before and after merging main.
- scripts/12-ir-digest.ts: strfast's unprofiled stress build on this branch and on ../js-018i (main's apps and packages
  before this change): `587 functions, 78bbff1ee36b4337` on both.
- The gate's database, `gc-native-3` on uu: 276, 347, 506, 514, 280, 333, 497, 391 s passed, 676 s failed (file times).
- Merged origin/main (203806b); js.ts: both builds kept, one `CompileKind` per compile. #81's element kinds are lowered
  below the versions and did not conflict with whole.ts.
- scripts/13-rerun-failed.sh: the failed files one at a time under `batch`, respeculate.test.ts, and bench-js.test.ts for
  js.ts's merge.
- r4464's results copied from uu (its client died with the reboot); scripts/14-timing-compare.py; design §8.4, §8.5.

### What worked

```
respeculate.js { functions: 7, int32: 1, generic: 1, tjs: 1 }
without { functions: 520, int32: 109, generic: 158, tjs: 109 }     (main's recorded totals, every share too)
with    { functions: 527, int32: 110, generic: 159, tjs: 110 }
```

r4464: props 3,766 → 545 ms (0.145; 13.3 → 1.93 times node), navier-stokes 514 → 383 ms (0.746); kernels' geometric mean
0.885 (0.998 without props), programs' 0.984 (1.015 without navier-stokes).

### What didn't work

- `scp 'uu:…/js022-osr-ab.{csv,js.csv,…}'`: `No such file or directory` (braces are not expanded remotely); named files.
- The first 11-coverage-delta.ts counted 511 functions, not 514: it read listings as latin1 where the tests read utf8.
- The first conflict script resolved seven of eight conflicts and stopped with StopIteration, the file unchanged.

### What I learned

- A new corpus program changes four recorded totals (generic.ts COVERAGE and its shares, tjs.test.ts).

### What was tricky to build

- N/A.

### What warrants a second pair of eyes

- closures (+14 %) and collatz (−17 %) moved steadily though their OSR versions are never entered; placement is the
  likely cause, not shown.

### What should be done in the future

- `gc-native-3`'s limit (600 s against 276 to 514 s in passing runs).

### Code review instructions

- tools/bench-js/js.ts `CompileKind`; apps/js/test/generic.ts COVERAGE; design §8.4, §8.5.

### Technical details

The rerun on the merged tree (398b997; documents changed after it), `scripts/13-rerun-failed.sh fast` (pass, fail and
file lines), then `gc` in full:

```
== checks=0 test/tjs.test.ts
ℹ pass 5
ℹ fail 0
== checks=1 test/tjs.test.ts
ℹ pass 5
ℹ fail 0
== checks=0 test/generic-tjs.test.ts
ℹ pass 1
ℹ fail 0
== checks=1 test/generic-tjs.test.ts
ℹ pass 1
ℹ fail 0
== checks=0 test/generic-coverage-1.test.ts
ℹ pass 1
ℹ fail 0
== checks=1 test/generic-coverage-1.test.ts
ℹ pass 1
ℹ fail 0
== checks=0 test/generic-coverage-2.test.ts
ℹ pass 1
ℹ fail 0
== checks=1 test/generic-coverage-2.test.ts
ℹ pass 1
ℹ fail 0
== checks=0 test/generic-coverage-3.test.ts
ℹ pass 1
ℹ fail 0
== checks=1 test/generic-coverage-3.test.ts
ℹ pass 1
ℹ fail 0
== checks=0 test/respeculate.test.ts
ℹ pass 2
ℹ fail 0
== checks=0 test/bench-js.test.ts
ℹ pass 6
ℹ fail 0
exit 0

== checks=0 test/stress/gc-native-3.test.ts
✔ strfast.js whole, a collection at every allocation, the heap verified: native (231785.57873ms)
✔ mixed.js whole, a collection at every allocation, the heap verified: native (6561.322853ms)
✔ overflow.js whole, a collection at every allocation, the heap verified: native (7953.111352ms)
ℹ pass 3
ℹ fail 0
exit 0
```

Not rerun: AArch64, `gc-native-3` with checks on, any other suite, the timing after the merge. The integration run
covers the verdict.
