---
Title: Implementation diary
Ticket: CTK-CL-RET6
Status: active
Topics:
    - frontend
    - testing
DocType: log
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: ""
LastUpdated: 2026-12-16T02:44:37.19308048-05:00
WhatFor: ""
WhenToUse: ""
---

# Implementation diary

## Step 1 — Count whole units, active duplicates and calls before choosing a layer

The release build installs thousands of native images in a real system. I started at the compiler boundary and compared two possible sources of unnecessary work. The first is repeated assembly while an equivalent image is still alive. The second is compiling a new unit that is never entered.

A complete saved ASDF application gave a much stronger answer than an isolated expression. Two starts reached only one of the 1,043 linked units. This makes entry time a more promising place to reduce work than caching shared objects.

### Prompt Context

**User request (verbatim)**

ok, the goal is to create an industrial-grade lisp compiler. continue following the roadmap and for whatever tickets ahead of you Create  a detailed analysis / design / implementation guide that is for a new intern, explaining all the parts of the system needed to understand what it is, with prose paragraphs and bullet point sand pseudocode and diagrams and api references and file references. It should be very clear and technical. Store in the ticket and the nupload to remarkable.

As you then go trough the tickets and work (in parallel subagents or serially), before you start a ticket, make sure to flesh out the design document in full with all the gained new knowledge, and then start working on them, commit at appropriate intervals and keep a detailed diary as you work (using the diary format from the skill)

After each ticket is done,  write a detailed project report for the obsidian vault as a deep dive technical analysis blog post using a textbook writing style (no analogies, see skill).

Do add some "retrospective" tickets in there that are used to assess and refactor and tighten up things and take a step back, to stay in line with building a powerful reusable toolkit, using common lisp as a pressure point to make the thing coherent, elegant, reusable, consistent, around a set of sound core components.

Leverage the fact that we can so easily define IRs and compiler passes and different approaches to be bold and not hesitate to run experiments and try different avenues.

 Commit and push the bsidian vault when done (go-go-parc vault).

**Continuation (verbatim)**

continue

### What I did

Created this worktree at `8df03f6` and registered the ticket before editing any production code. Read `Session.use`, `Machine.installPool`, `Native.compile`, `withWindowImage`, the N-API loader and the toolkit instrumentation and stage contracts. Used isolated local Gate trees for a minimal probe, a cold system, ordinary FASL loads, repeated EVAL and a restored application. Split the observer from the first driver for the second experiment. Retained both original receipts.

### Why

A string duplicate in the generated assembly gives only an upper bound on live sharing. A delayed decision can avoid work before target emission and avoid a new sharing protocol.

### What worked

The stage hook yielded two equal 3,482-character assembly strings for two evaluations of the same arithmetic form. In the full cold build 120 of 2,276 requests coincided with another live copy. On restore the two starts returned 43 and 44 and entered one function eight times in total. Local Gate trees `3070db3954129ce6`, `1217db3dd786a288` and `f27683b2cc07ac07` passed.

### What didn't work

An initial directory check `ls ttmp/2026/12/16/CTK-CL-RET6--review-native-compilation-units-and-ownership-across-compiler-clients/gate/` returned `No such file or directory`. I created the directory for this ticket's Gate scripts. Two exploratory searches included nonexistent filenames. `rg -n 'graph\(|tk.stages|formGraph|bytecode.*node' apps/common-lisp/src/world/{core,image,bytecode,unit,compiler,session,machine}.ts` reported `rg: apps/common-lisp/src/world/compiler.ts: No such file or directory (os error 2)`. `rg -n 'define\w*\(|.cache\b' packages/toolkit/src/graph.ts` reported `rg: packages/toolkit/src/graph.ts: No such file or directory (os error 2)`. I read `world/bytecode.ts` and `packages/toolkit/src/stages.ts`. No Gate verdict failed.

### What I learned

A link per installed pool is an appropriate ownership boundary. It is an unnecessarily early decision point on restore. The experiment deliberately keeps all assembly strings for exact comparison. The executable must never acquire that responsibility.

### What was tricky to build

A single region can return an immediate request without calling native code. I counted actual calls to each generated function separately from linked images, total functions and resumptions.

### What warrants a second pair of eyes

A restored image and a fresh program have different initial entries. Keep active callers in their original execution mode when another entry switches a shared pool. Preserve the existing publication of roots before a user callback.

### What should be done in the future

Deliver the design before implementation, including the eager control, observable policy timing, real workloads and a measurement plan on uu.

### Code review instructions

Compare the exact aggregation in `scripts/01-observe.mjs` to the UNITS records in `sources/01-census.txt` and `sources/02-restore.txt`. Start with `scripts/00-probe.mjs` to trace a single link.

### Technical details

```sh
docmgr ticket create --ticket CTK-CL-RET6 --title "Review native compilation units and ownership across compiler clients" --topics frontend,testing && docmgr doc add --ticket CTK-CL-RET6 --doc-type design-doc --title "Choosing a native compilation unit and measuring repeated compiler work" && docmgr doc add --ticket CTK-CL-RET6 --doc-type log --title "Implementation diary"
docmgr task add --ticket CTK-CL-RET6 --text 'Count declared functions, exact duplicate images and simultaneous ownership on real Lisp workloads' && docmgr task add --ticket CTK-CL-RET6 --text 'Specify a measured compilation strategy with explicit scope, lifetime, diagnostics and a second caller' && docmgr task add --ticket CTK-CL-RET6 --text 'Exercise both native targets, observer failure, registry cleanup, equivalent program results and isolation' && docmgr task add --ticket CTK-CL-RET6 --text 'Measure the cost of preparation, linking, execution and release on uu, keep only a justified design' && docmgr task add --ticket CTK-CL-RET6 --text 'Publish the review with limitations and concrete next steps for production Lisp'
npm run -s gate -- link ttmp/2026/12/16/CTK-CL-RET6--review-native-compilation-units-and-ownership-across-compiler-clients/gate/50-census.ts && CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base 8df03f6 --no-supersede --also cl/window-probe --suites cl/window-probe; npm run -s gate -- unlink 50-census.local.ts
npm run -s gate -- link ttmp/2026/12/16/CTK-CL-RET6--review-native-compilation-units-and-ownership-across-compiler-clients/gate/50-census.ts && CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base 8df03f6 --no-supersede --also cl/window-census --suites cl/window-census; npm run -s gate -- unlink 50-census.local.ts
if test -L .gate.d/50-census.local.ts; then CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base 8df03f6 --no-supersede --also cl/window-restore --suites cl/window-restore; else npm run -s gate -- link ttmp/2026/12/16/CTK-CL-RET6--review-native-compilation-units-and-ownership-across-compiler-clients/gate/50-census.ts && CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base 8df03f6 --no-supersede --also cl/window-restore --suites cl/window-restore; npm run -s gate -- unlink 50-census.local.ts; fi
```

## Step 2 — Select a pool at program entry and preserve the current frame

Committed the baseline as `63b8498` and the 5,947-word pre-implementation guide as `b6a9837`. The guide was available on reMarkable before editing the machine. Its recommendation follows from the difference between two simultaneous copies and completely unused code.

Keeping the policy in the Lisp runtime is a deliberate boundary. The monitoring hook is reusable toolkit infrastructure. First-entry activation needs the particular language's ownership and resumption rules.

### Prompt Context

Continuing the request in Step 1.

### What I did

Documented the target interface, lifecycle, alternatives, evidence, callback order, workload controls, verification and file map. Identified `fromCore(...).set('bytecode',...)` as the existing graph operation used for relocated files. Related the design to the key owners and checked the ticket.

### Why

Rebuilding from the two stable installed program fields allows a delayed link without retaining expansion state, stage closures or loader temporaries.

### What worked

docmgr doctor reported all checks passed. The upload and independent directory listing show `CTK-CL-RET6 Native compilation by program entry` in the December 16 folder.

### What didn't work

The first `git diff --cached --check -- ttmp/2026/12/16/CTK-CL-RET6--review-native-compilation-units-and-ownership-across-compiler-clients/{index.md,tasks.md,changelog.md,README.md,gate,log,sources,scripts}` reported `log/01-implementation-diary.md:35: trailing whitespace.` I trimmed trailing spaces from the reproduced prompt line and reran the scoped check before committing.

### What I learned

Only `Machine.drive` reads `frame.unit`. It can keep a borrowed executable, which makes nested activation local to future calls with no polling in the hot loop.

### What was tricky to build

A top-level installer already publishes its frame before linking. Preserve that order for both modes. A restored program has no new entry frame.

### What warrants a second pair of eyes

Verify the entry count is per offered program entry, not per service request. Inspect both the existing eager control and the schedule that rejects the initializer.

### What should be done in the future

Implement selection and its caller-facing documentation, then check both execution paths in isolation before launching the complete matrix.

### Code review instructions

Read the two experimental tables, the entry contract and the nested-call timeline before reviewing machine.ts.

### Technical details

```sh
docmgr task check --ticket CTK-CL-RET6 --id v43i && docmgr doc relate --doc ttmp/2026/12/16/CTK-CL-RET6--review-native-compilation-units-and-ownership-across-compiler-clients/design-doc/01-choosing-a-native-compilation-unit-and-measuring-repeated-compiler-work.md --file-note "apps/common-lisp/src/world/machine.ts:Entry publication, program ownership and release" --file-note "apps/common-lisp/src/world/backend.ts:Portable language backend and executable contract" --file-note "apps/common-lisp/src/world/image.ts:Recovered pools and independent verification" --file-note "packages/toolkit/src/stages.ts:Fixed Core and bytecode inputs" --file-note "packages/run/src/native/window-image.ts:Private verified native mappings" && docmgr doctor --ticket CTK-CL-RET6 --stale-after 30
remarquee upload bundle /tmp/ctk-cl-ret6-units/ttmp/2026/12/16/CTK-CL-RET6--review-native-compilation-units-and-ownership-across-compiler-clients/design-doc/01-choosing-a-native-compilation-unit-and-measuring-repeated-compiler-work.md --name "CTK-CL-RET6 Native compilation by program entry" --remote-dir "/ai/2026/12/16/Compiler-Toolkit/Common-Lisp" --latex-header-file ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/03-wrapping.tex --toc-depth 2 --non-interactive
remarquee cloud ls /ai/2026/12/16/Compiler-Toolkit/Common-Lisp |grep RET6
```

## Step 3 — Keep the execution choice local to a frame

Implemented the entry policy in `d1d11ad`. A pool owns the pending decision. An individual frame retains the executable that was present when it entered. The distinction matters when a callback recursively calls an older unit and that second call activates it.

### Prompt Context

Continuing the request in Step 1.

### What I did

- Added `onEntry(backend).when(predicate)` with contextual documentation, passive inspection and public types in the app. Kept the existing eager backend, which is the control in the experiment.
- Reused the checked Core and bytecode when a program becomes active. Recheck relocated code at install even if the future entry never arrives.
- Captured the decision on the frame before running it. Removed the pending decision during author callbacks and linking, restored it after decline or failure and kept finalization on the pool.
- Documented explicit lifecycle examples and exercised source definitions, file relocation, saved worlds, refusal and retry, observer failure, reentry, replacement and collection.

### Why

A reentrant policy is allowed to execute Lisp. Changing the execution engine of a suspended caller would require converting its state halfway through the call. Pinning the current frame costs one reference and prevents that conversion.

### What worked

The first run already executed the focused tests. The last expanded run on tree `06a7150ee91da7d0` passed type checking and 46 tests in each mode. See `sources/03-entry.txt`.

### What didn't work

The first command below failed type checking at `test/entry.test.ts(47,39): error TS2339: Property 'file' does not exist on type 'never'.` See `sources/03-typecheck-first.txt` for all nine diagnostics. An assertion of deep equality against the empty array narrowed `offers` to `never[]`. Checking the count preserves the element type through callbacks. Re-ran the same command after correction and again with two more tests.

### What I learned

Restore installs relocated code without a top-level evaluation. Both installation paths have to retain the policy. A valid image must pass verification independently of any later backend call.

### What was tricky to build

Re-entering the pool while choosing or linking must never recursively activate it. The original closure can execute on the VM during this interval.

### What warrants a second pair of eyes

Check the temporary removal of the pending selector and the finally path. Inventory all references to `frame.executable` and ensure that releases still happen at the pool.

### What should be done in the future

Measure the compilation we avoid, the cost deferred to the first call, and the first library access after a restore.

### Code review instructions

Read `apps/common-lisp/test/entry.test.ts`, then follow `Machine.installPool`, frame creation and the drive loop in `src/world/machine.ts`.

### Technical details

```sh
npm run -s gate -- link ttmp/2026/12/16/CTK-CL-RET6--review-native-compilation-units-and-ownership-across-compiler-clients/gate/51-entry.ts && CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base 8df03f6 --no-supersede --also typecheck/apps/common-lisp,cl/entry --suites typecheck/apps/common-lisp,cl/entry; npm run -s gate -- unlink 51-entry.local.ts
```

## Step 4 — Rotate six policies against the same saved Lisp world

In `4575cc0` the CL017 system worker acquired first-entry, first-function and source-filtered entry policies. The new driver imports the original worker and uses its action and packet checks. The extra configuration fix is `1d36da4`.

### Prompt Context

Continuing the request in Step 1.

### What I did

- Produced a VM image containing an already advanced application counter. SHA-256 the image before and after each independent restore.
- Split out first and second calls, construction of the steady-state driver, calibrated throughput and a subsequent request to load an already loaded ASDF system.
- Rotate every policy through every position in both the cold and restored series. Submit the measurement on uu and the independent correctness runs from a clean worktree.

### Why

The earlier cold and restored costs answer different questions. The first call can be cheap if compilation already happened during restore. First-entry linking can still be expensive on the first subsequent library operation, even when ASDF schedules no actions.

### What worked

Pilot `7a490b423fe470ef` read back the expected counter and checked action sets. The first application call took links from zero to one, the driver to two. The later ASDF call brought the unrestricted entry policy to 176 links and left the application-only policy at two. Both produced zero new compile and load actions. The pilot read no clocks. See `sources/04-pilot.txt`.

### What didn't work

The clients request below failed before submission with `gate: 87-review.local.ts: suite cl/window-probe: declared already (in 50-census.local.ts); a later file changes it with suite.replace`. The earlier review and this census both had a probe with the same name. Renamed the latter to `cl/entry-assembly` in `1d36da4`, advanced the clean worktree and repeated the identical command as r9265.

### What I learned

A first application call and a no-change ASDF request have different activation distributions. Their combined elapsed time would conceal the difference.

### What was tricky to build

The producer is outside the rotations. The first cold call returns 41. A restore starts with 43. A separate driver returns 45 before calibration, which changes the series checksum.

### What warrants a second pair of eyes

Check that the calibration increments persist, that the ASDF request occurs after the timed batches, and that every process exits.

### What should be done in the future

Audit the raw timed rows for completeness and compare the actual first-result and recurring costs.

### Code review instructions

Start with `scripts/04-measure.py` and `CTK-CL-017/scripts/46-runs.py`. The command lines after the timing request were issued from the qualification worktree.

### Technical details

```sh
npm run -s gate -- link ttmp/2026/12/16/CTK-CL-RET6--review-native-compilation-units-and-ownership-across-compiler-clients/gate/52-measure.ts && CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base 8df03f6 --no-supersede --also cl/entry-probe --suites cl/entry-probe; npm run -s gate -- unlink 52-measure.local.ts
npm run -s gate -- link ttmp/2026/12/16/CTK-CL-RET6--review-native-compilation-units-and-ownership-across-compiler-clients/gate/52-measure.ts && PATH="/tmp/ctk-cl-ret6-units/ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet:$(dirname "$(command -v node)"):/usr/local/bin:/usr/bin:/bin" OUT=/tmp/ctk-cl-ret6-units/ttmp/2026/12/16/CTK-CL-RET6--review-native-compilation-units-and-ownership-across-compiler-clients/sources tools/bench/uu.sh clret6-units; npm run -s gate -- unlink 52-measure.local.ts

npm run -s gate -- plan checkpoint --base 8df03f6 >ttmp/2026/12/16/CTK-CL-RET6--review-native-compilation-units-and-ownership-across-compiler-clients/sources/clret6-plan.txt && ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate checkpoint --base 8df03f6 --no-supersede
bash ttmp/2026/12/15/CTK-CL-RET5--review-native-runtime-and-compiler-toolkit-reuse/scripts/48-replay.sh 8df03f6
npm run -s gate -- link ttmp/2026/12/16/CTK-CL-RET6--review-native-compilation-units-and-ownership-across-compiler-clients/gate/50-census.ts && npm run -s gate -- link ttmp/2026/12/16/CTK-CL-RET6--review-native-compilation-units-and-ownership-across-compiler-clients/gate/51-entry.ts && npm run -s gate -- link ttmp/2026/12/16/CTK-CL-RET6--review-native-compilation-units-and-ownership-across-compiler-clients/gate/52-measure.ts && ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate test --base 8df03f6 --no-supersede --also cl/entry,cl/entry-restore,cl/entry-cold,cl/window-census,cl/window-restore --suites cl/entry,cl/entry-restore,cl/entry-cold,cl/window-census,cl/window-restore; npm run -s gate -- unlink 52-measure.local.ts; npm run -s gate -- unlink 51-entry.local.ts; npm run -s gate -- unlink 50-census.local.ts
```

## Step 5 — Use the pinned executable in the white-box flow observer

The independent replay found a stale reference in the instrumentation for CL-016. Its observation occurs inside Machine.step and therefore sees the private frame. The new owner of the active executable is that frame. I changed the field access and retained all the assertions comparing live requests with the checked flow graph.

### Prompt Context

Continuing the request in Step 1.

### What I did

- Committed the prior implementation record as `9e7ea04`. Collected the qualification client's changed plan and results, then fetched both original failure logs.
- Searched the ticket scripts for `.unit.executable` and found this one use. Replaced it with `frame.executable`. Ran the same observer on both hosts.

### Why

The code pool may have become native during a nested call. Asking which backend the pool currently owns is the wrong question for an earlier suspended frame.

### What worked

r9265 passed all eight entry, system and census jobs. r9470 executed both corrected observer cases and passed. No compiler behaviour was changed in this step.

### What didn't work

r9129 failed two of 155 items. Both `cl/flow-observe` jobs reported `Error: lib/package.lisp:145: Cannot read properties of undefined (reading 'executable')`. Jobs j9244 and j9245 pointed to `21-activation-observer.mjs`. The first command below was issued from the qualification worktree. Its original failure is retained.

### What I learned

White-box diagnostics are part of a private representation refactor. Other clients using the backend interface needed no such change.

### What was tricky to build

Unchanged input paths do not imply unchanged contents. The RET7 audit is investigating a general reuse issue. The two repaired jobs both ran anew under the independent script registration.

### What warrants a second pair of eyes

Check that the probe compares point depth, ordered active slots, live slots and transfer targets before the operation and did not relax any checks.

### What should be done in the future

Compare the six policies and qualify the complete replay against the updated observer.

### Code review instructions

The one-line access change is in `CTK-CL-016/scripts/21-activation-observer.mjs` near line 136. Compare both logs under `sources/06-flow-*.txt` and the independent r9470 verdict.

### Technical details

```sh
bash ttmp/2026/12/15/CTK-CL-RET5--review-native-runtime-and-compiler-toolkit-reuse/scripts/48-replay.sh 8df03f6
for a in x64 arm64; do ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate log r9129 "cl/flow-observe@$a" --tail 56 >ttmp/2026/12/16/CTK-CL-RET6--review-native-compilation-units-and-ownership-across-compiler-clients/sources/06-flow-"$a".txt && tail -19 ttmp/2026/12/16/CTK-CL-RET6--review-native-compilation-units-and-ownership-across-compiler-clients/sources/06-flow-"$a".txt|cut -c1-168;done
npm run -s gate -- link ttmp/2026/12/15/CTK-CL-016--general-common-lisp-native-compilation/gate/61-flow-observe.ts && ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate test --base 8df03f6 --no-supersede --also cl/flow-observe --suites cl/flow-observe; npm run -s gate -- unlink 61-flow-observe.local.ts
```

## Step 6 — Measure the cost of avoiding and deferring compilation separately

The six-policy experiment in `4575cc0` completed on uu. I retained the original default and direct-backend behavior and recommend source-filtered activation to applications that explicitly need native execution in a large restored session. I also repeated the complete historical suite after the diagnostic fix in `681dc7e`.

### Prompt Context

Continuing the request in Step 1.

### What I did

- Reconstructed the 72 measured workers and the separate producer. Checked each order position, compile and load actions, exact counter sequence, calibrated batch sums, CPU and resident memory. Saved a [summary with ranges](../sources/05-summary.tsv).
- Reconciled the checkpoint and the full application replay with the change to frame-local execution choice. The isolated qualification branch combined the native revision with the client fix in `e9d46aa` and was tested as `a8b1d1a`.
- Expanded the guide with the cost decision, failed hypotheses and exact reproduction instructions.

### Why

A shorter delay before the first application call can hide expensive activation inside that call or in a later request. A linked-unit count alone says little about end-to-end cost.

### What worked

The [run](../sources/clret6-units.txt) completed 948 records on tree `fc63dee64c47c789`, request `r9121`. Eager restoration and first result took a median 72.055 s. Unconditional first entry took 2.387 s, but repeating ASDF took 13.615 s. Source-filtered activation took 2.364 s and 0.816 s respectively. The VM remained fastest for the steady counter. The 366-item checkpoint and 155-item fresh historical replay passed, with all demands executed in the latter.

### What didn't work

First-entry-only activation failed to avoid any cold compilation. Both cold policies made 2,291 links. In the qualification checkout `git merge --ff-only 681dc7e` reported `error: The following untracked working tree files would be overwritten by merge:` for the four previously copied client, historical and plan files. It stopped before changing the branch. I compared each against the committed copy ignoring only trailing spaces, preserved the original reports in a subdirectory and repeated the fast forward.

### What I learned

In this program the choice of which files to compile is at least as important as the time of compilation. A source span stored at compilation time is sufficient to keep ASDF in the VM after restoration.

### What was tricky to build

The batch driver is another function in its own program. Make its first activation explicit and start the calibration checksum at 45. A steady batch must consume a fresh range of values.

### What warrants a second pair of eyes

Check the direction of paired ratios and the distinction between peak process memory and live generated bytes. Do not mix the earlier census program counts into this deployment study.

### What should be done in the future

Publish the complete result and exercise the entry strategy with the new private loop backend and the integrated application.

### Code review instructions

Inspect the phase names in `04-measure.py` and `05-summary.py`. Then read the final three sections of the guide with the JSON records, state file and fresh replay.

### Technical details

```sh
npm run -s gate -- link ttmp/2026/12/16/CTK-CL-RET6--review-native-compilation-units-and-ownership-across-compiler-clients/gate/52-measure.ts && PATH="/tmp/ctk-cl-ret6-units/ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet:$(dirname "$(command -v node)"):/usr/local/bin:/usr/bin:/bin" OUT=/tmp/ctk-cl-ret6-units/ttmp/2026/12/16/CTK-CL-RET6--review-native-compilation-units-and-ownership-across-compiler-clients/sources tools/bench/uu.sh clret6-units; npm run -s gate -- unlink 52-measure.local.ts
npm run -s gate -- plan checkpoint --base 8df03f6 >ttmp/2026/12/16/CTK-CL-RET6--review-native-compilation-units-and-ownership-across-compiler-clients/sources/clret6-plan.txt && ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate checkpoint --base 8df03f6 --no-supersede
git merge --ff-only 681dc7e && git merge --no-ff e9d46aa -m 'Exercise retained compiler work with declared Gate inputs' && git log -1 --oneline
set -e; mkdir -p ttmp/2026/12/16/CTK-CL-RET6--review-native-compilation-units-and-ownership-across-compiler-clients/sources/preserved; for l in clients clients2 historical plan; do f=ttmp/2026/12/16/CTK-CL-RET6--review-native-compilation-units-and-ownership-across-compiler-clients/sources/clret6-$l.txt; diff -q -Z "$f" /tmp/ctk-cl-ret6-units/"$f"; mv "$f" ttmp/2026/12/16/CTK-CL-RET6--review-native-compilation-units-and-ownership-across-compiler-clients/sources/preserved/; done; git merge --ff-only 681dc7e && git merge --no-ff e9d46aa -m 'Exercise retained compiler work with declared Gate inputs' && git log -1 --oneline
bash ttmp/2026/12/15/CTK-CL-RET5--review-native-runtime-and-compiler-toolkit-reuse/scripts/48-replay.sh e9d46aa
python3 ttmp/2026/12/16/CTK-CL-RET6--review-native-compilation-units-and-ownership-across-compiler-clients/scripts/05-summary.py >ttmp/2026/12/16/CTK-CL-RET6--review-native-compilation-units-and-ownership-across-compiler-clients/sources/05-summary.tsv && cat ttmp/2026/12/16/CTK-CL-RET6--review-native-compilation-units-and-ownership-across-compiler-clients/sources/05-summary.tsv
python3 ttmp/2026/12/16/CTK-CL-RET6--review-native-compilation-units-and-ownership-across-compiler-clients/scripts/05-summary.py ttmp/2026/12/16/CTK-CL-RET6--review-native-compilation-units-and-ownership-across-compiler-clients/sources/clret6-units.jsonl |diff - ttmp/2026/12/16/CTK-CL-RET6--review-native-compilation-units-and-ownership-across-compiler-clients/sources/05-summary.tsv && sed -i -E 's/[[:blank:]]+$//' ttmp/2026/12/16/CTK-CL-RET6--review-native-compilation-units-and-ownership-across-compiler-clients/sources/clret6-units.state.txt && docmgr task check --ticket CTK-CL-RET6 --id ifad,gego && docmgr doctor --ticket CTK-CL-RET6
```

## Step 7 — Keep the default VM, publish the measured policy and close the review

The complete six-policy analysis is in `4b04a4f`. I published [Compiling a Common Lisp program when it is first called](https://github.com/go-go-golems/go-go-parc/blob/main/Projects/2026/12/16/PROJECT%20REPORT%20-%20CTK-CL-RET6%20-%20Compiling%20a%20Common%20Lisp%20program%20when%20it%20is%20first%20called.md) to the project vault and delivered the expanded guide.

### Prompt Context

Continuing the request in Step 1.

### What I did

- Verified the two remote PDF titles. The final edition contains both the negative cold result and the effective restore policy.
- Wrote the technical chapter from the actual lifetime code, recursive control tests and measured workers. Verified the vault reference after pushing.

### Why

A general claim about faster startup would omit the unchanged number of cold links and the activation costs of a later return to ASDF. The guide and report are organized around distinct phases.

### What worked

The vault push advanced main to `d727eba745abd9855d87e197103f4a4ebbb16545`. The same identifier was returned by ls-remote. The production compiler retains its previous VM default and eager semantics for explicitly supplied backends.

### What didn't work

No failed commands in this step.

### What I learned

The observation belongs to a restored application with a small set of active definitions. The same entry plan on an eager source bootstrap has no opportunity to skip initializers.

### What was tricky to build

The initial duplicate experiment and the measured workload differ by the definitions of the protocol. Their program counts remain separate in both publications.

### What warrants a second pair of eyes

The execution mode belongs to an invocation. Any later code that re-reads the executable from a mutable program record would invalidate the recursion experiment.

### What should be done in the future

Verify the policy on the combined runtime revision and distinguish successful private loop activation from the cost of installing it.

### Code review instructions

Read the example in `apps/common-lisp/README.md` and the two timing tables in the guide. Use the analysis script against the archived JSONL to examine ranges and CPU costs.

### Technical details

```sh
remarquee upload bundle /tmp/ctk-cl-ret6-units/ttmp/2026/12/16/CTK-CL-RET6--review-native-compilation-units-and-ownership-across-compiler-clients/design-doc/01-choosing-a-native-compilation-unit-and-measuring-repeated-compiler-work.md --name "CTK-CL-RET6 Native compilation on entry - policy, lifetime and measured costs" --remote-dir "/ai/2026/12/16/Compiler-Toolkit/Common-Lisp" --latex-header-file ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/03-wrapping.tex --toc-depth 2 --non-interactive
remarquee cloud ls /ai/2026/12/16/Compiler-Toolkit/Common-Lisp | grep RET6
test ! -e '../go-go-parc/Projects/2026/12/16/PROJECT REPORT - CTK-CL-RET6 - Compiling a Common Lisp program when it is first called.md' && test -z "$(git -C ../go-go-parc log --oneline origin/main..HEAD)" && mkdir -p '../go-go-parc/Projects/2026/12/16' && mv ttmp/2026/12/16/CTK-CL-RET6--review-native-compilation-units-and-ownership-across-compiler-clients/sources/article.md '../go-go-parc/Projects/2026/12/16/PROJECT REPORT - CTK-CL-RET6 - Compiling a Common Lisp program when it is first called.md' && git -C ../go-go-parc add -- 'Projects/2026/12/16/PROJECT REPORT - CTK-CL-RET6 - Compiling a Common Lisp program when it is first called.md' && git -C ../go-go-parc diff --cached --check -- 'Projects/2026/12/16/PROJECT REPORT - CTK-CL-RET6 - Compiling a Common Lisp program when it is first called.md' && git -C ../go-go-parc commit -m 'Measure compilation on entry, activation ownership and ASDF restore costs' -- 'Projects/2026/12/16/PROJECT REPORT - CTK-CL-RET6 - Compiling a Common Lisp program when it is first called.md' && git -C ../go-go-parc push origin main && git -C ../go-go-parc rev-parse HEAD && git -C ../go-go-parc ls-remote origin refs/heads/main
docmgr task check --ticket CTK-CL-RET6 --id vdri && docmgr doc relate --ticket CTK-CL-RET6 --file-note "apps/common-lisp/src/world/backend.ts:ProgramEntry, EntryPlan and onEntry" --file-note "apps/common-lisp/src/world/machine.ts:Invocation, activation and frame-local ownership" --file-note "apps/common-lisp/test/entry.test.ts:Reentry and lifetime regression cases" --file-note "ttmp/2026/12/16/CTK-CL-RET6--review-native-compilation-units-and-ownership-across-compiler-clients/scripts/05-summary.py:Independent six-policy audit" && docmgr ticket close --ticket CTK-CL-RET6 --changelog-entry "Verified onEntry ownership with 366 checkpoint items and fresh 155-item historical replay. Measured cold and restored workloads in r9121. Published guide and vault report d727eba. VM remains the default." && docmgr doctor --ticket CTK-CL-RET6 --stale-after 30
```
