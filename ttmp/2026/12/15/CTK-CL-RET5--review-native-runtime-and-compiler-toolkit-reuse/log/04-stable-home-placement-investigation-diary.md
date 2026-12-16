---
Title: Stable home placement investigation diary
Ticket: CTK-CL-RET5
Status: active
Topics:
    - frontend
    - testing
DocType: log
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://apps/common-lisp/src/world/native-frame.ts
      Note: Activation offsets
    - Path: repo://apps/common-lisp/test/native-homes.test.ts
      Note: Binding overlap and capture tests
    - Path: repo://packages/mid/src/opt/gcroots.ts
      Note: Collector root plans
    - Path: repo://packages/mid/src/opt/slots.ts
      Note: First-fit slot assignment
    - Path: repo://packages/mid/test/gcroots-precise.test.ts
      Note: Moving collector path tests
    - Path: repo://packages/mid/test/slots.test.ts
      Note: All conflict graphs on five vertices
ExternalSources: []
Summary: Measure the storage constraints of Scheme roots and Lisp activations before extracting a common operation.
LastUpdated: 2026-12-15T21:54:03.030610767-05:00
WhatFor: Choose storage for simultaneously active values in two compilers.
WhenToUse: Reviewing spill layout or GC root placement.
---

# Stable home placement investigation diary


## Step 1 — Observe the actual placement inputs

The baseline is `eb52f45` on `ctk-cl/ret5-homes`. I inspected the existing placement and live-state code before changing production sources. The local Gate probe observed the actual Scheme root groups and a complete Lisp function layout before the call into the linking service.

### Prompt Context

**User prompt (verbatim)**

> ok, the goal is to create an industrial-grade lisp compiler. continue following the roadmap and for whatever tickets ahead of you Create  a detailed analysis / design / implementation guide that is for a new intern, explaining all the parts of the system needed to understand what it is, with prose paragraphs and bullet point sand pseudocode and diagrams and api references and file references. It should be very clear and technical. Store in the ticket and the nupload to remarkable.
>
> As you then go trough the tickets and work (in parallel subagents or serially), before you start a ticket, make sure to flesh out the design document in full with all the gained new knowledge, and then start working on them, commit at appropriate intervals and keep a detailed diary as you work (using the diary format from the skill)
>
> After each ticket is done,  write a detailed project report for the obsidian vault as a deep dive technical analysis blog post using a textbook writing style (no analogies, see skill).
>
> Do add some "retrospective" tickets in there that are used to assess and refactor and tighten up things and take a step back, to stay in line with building a powerful reusable toolkit, using common lisp as a pressure point to make the thing coherent, elegant, reusable, consistent, around a set of sound core components.
>
> Leverage the fact that we can so easily define IRs and compiler passes and different approaches to be bold and not hesitate to run experiments and try different avenues.
>
>  Commit and push the bsidian vault when done (go-go-parc vault).

**Assistant interpretation.** Evaluate whether Lisp activation storage and Scheme root storage should share Mid's stable assignment.

**Inferred user intent.** Keep a small, measured, composable core while improving the industrial compiler. I own the placement experiment in the review. The coordinator owns the final checkpoint and publication.

### What I did

- Read the revised design and followed `keepPreciseRoots`, `nativeFlow`, `frameLayout` and the call to `Native.compile`.
- Created this diary with `docmgr doc add --ticket CTK-CL-RET5 --doc-type log --title 'Stable home placement investigation diary' --summary 'Measure the storage constraints of Scheme roots and Lisp activations before extracting a common operation.'`
- Added `scripts/30-observe.mjs`, `scripts/30-probe.mjs` and `gate/70-homes.ts`. Applied a process-local loader observation to the Scheme compiler in a fresh process. Used the toolkit stage instrument for Lisp.

### Why

Counting emitted reloads misses values whose redundant saves disappear. Counting syntactic lexical uses misses bindings a debugger still observes. Inspect actual pre-elimination Scheme groups and the verified Lisp active sets.

### What worked

Local Gate `r1` passed the one x64 check on tree `663f2917b63809a4` in four seconds. In Scheme, `proc32` had 20 groups and nine assigned identities. Lisp function zero had 17 program points, three identities and four distinct active arrays. The link received the same frame width that the stage reported. See `sources/30-probe-output.txt`.

### What didn't work

No check failed. During navigation `cat apps/scheme/test/examples.test.ts` reported `cat: apps/scheme/test/examples.test.ts: No such file or directory`. `rg -n 'function stage|result:|\\.result =' packages/toolkit/src/{instrument,graph}*.ts` and `ls .gate.d/*local* 2>/dev/null` reported `zsh:1: no matches found: packages/toolkit/src/graph*.ts` and `zsh:1: no matches found: .gate.d/*local*`. I enumerated the actual directories instead. The example checks live in `scheme.test.ts`, `data.test.ts` and `numbers.test.ts`.

### What I learned

Lisp extends the active array on entry and restores an earlier array on scope exit. Identical array references therefore represent repeated constraints. Try ordinal positions as the simplest alternative alongside first-fit coloring. A binding reused at a different position would invalidate the ordinal approach.

### What was tricky to build

The Scheme pass has no public interface for its pre-elimination plans. I used the synchronous source-loader hook from CTK-046 to record the plans at the reservation call. The probe runs through the same named Gate suite as the later experiment.

### What warrants a second pair of eyes

Confirm that instrumentation leaves both assignment and reservation unchanged. The results concern local identity, not an equality relation across workers.

### What should be done in the future

Measure all Scheme examples on both routes, Lisp library sources, examples and the CL-016 workload. Compare total pairs, repeated groups, frame widths and transfer bytes. Try a collision in a verified layout.

### Code review instructions

Read the injection site in `30-observe.mjs` beside `packages/mid/src/opt/gcroots.ts`. Compare the `sites` stage with the actual linker argument in `30-probe.mjs`.

### Technical details

```sh
npm run -s gate -- link ttmp/2026/12/15/CTK-CL-RET5--review-native-runtime-and-compiler-toolkit-reuse/gate/70-homes.ts && CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base eb52f45 --no-supersede --suites cl/stable-homes
```

## Step 2 — Measure both clients and test the ordinal shortcut

After `eceb02f` I ran the private Mid allocator over the full Scheme examples and over the activation sets of real native Lisp programs. The largest Lisp frames shrank enough to justify trying a shared operation. I also checked whether each binding could simply retain its position in the activation array.

### Prompt Context

See Step 1 for the full request.

### What I did

- In `scripts/31-census.mjs` collected 197 Lisp functions from the four bootstrap modules, all five examples and CL-016's eight workloads. Used the real native linker and counted its array capacity once per linked unit. Compared actual results with the repository controls.
- Compiled the 13 Scheme examples by both routes, exercised emitted WebAssembly and observed every root plan including bootstrap procedures. Each example is a separate module, so counts include copies of shared library procedures.
- Checked the active prefix of every regular successor of a non-service operation. None discarded a host-visible identity.
- Reassigned a binding in transformed bytecode at a different depth after `leave`. The verifier accepted `[], [0], [1,0]`. A fixed position based on the first occurrence of zero collides with identity one.
- Compared the original solver to an alternative recording the next free slot at each site. The latter avoids rescanning every earlier neighbor of an already dense group.

### Why

One slot per identity simplifies assignment, but repeated scopes enlarge a frame. Fixed ordinal placement needs a guaranteed position across all binding sites. The public compiler graph allows verified bytecode replacement, which has weaker invariants than Core declarations.

### What worked

Local scoped Gate runs on trees `fe2073396e1f3c53` and `100197fbf2d88eb9` passed in 13 and 15 seconds. Both placements used 23,960 bytes of root homes per Scheme route versus 32,384 and 32,376 bytes for distinct homes. The reference algorithm reduced Lisp lexical storage from 9,504 to 8,624 bytes. Of 87 arrays, the library's largest would drop from 808 to 672 bytes and the workloads' largest from 640 to 480. The examples showed no reduction. The comparative trial agreed on all assignments and on sequential prefixes of depth 14, 56 and 224. The first is measured, the larger two quadruple depth to distinguish quadratic input volume from cubic neighbor scanning.

### What didn't work

An exploratory path glob in `rg -n 'verifyCore|unique|binding.*twice|duplicate.*binding|already bound' apps/common-lisp/src/world/{core,verify*,binding*}.ts` produced `zsh:1: no matches found: apps/common-lisp/src/world/verify*.ts`. A directory search located `analyze.ts`. `rg -n 'NODE=' .gate.d/lib.ts` returned no lines, so I followed the existing CL-016 timing script for Node options. No Gate check failed.

### What I learned

The real Lisp programs always used consistent ordinals, but a graph editor can reuse an identity at a different depth. On Scheme, 314 of 828 functions in each route used inconsistent ordinals. Both clients need stable homes. The active list is longer than the lexical live list because it includes debugger and cleanup state.

### What was tricky to build

A logical argument passed to the machine is distinct from scratch array capacity. The loader borrows an array without copying it. Measure actual input and output words separately from reserved bytes. The census observed 4,124 Lisp program points sharing just 679 active arrays, so identical arrays can be deduplicated by identity before assigning homes.

### What warrants a second pair of eyes

Review the shifted bytecode and how `inputs.lisp` retains the real arrays, including repeated references. The synthetic prefixes are an asymptotic diagnostic, not a measured application workload.

### What should be done in the future

Use the reserved uu timing CPU to compare distinct assignment, first-fit neighbor enumeration, first-fit with per-site cursors and the ordinal approach. Only a rule sound for verified bytecode can ship.

### Code review instructions

Review `scripts/31-census.mjs` against the link and `32-compare.mjs` against the original `homeWords`. Reproduce the pre-change runs at this commit and the probe at `eceb02f`.

### Technical details

Both local comparisons ran after linking `gate/70-homes.ts`. Logs and outputs are paired by prefix in `sources/`.

```sh
CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base eb52f45 --no-supersede --suites cl/stable-homes
```

## Step 3 — Share the rule and challenge the collision checks

The pre-change comparison was committed as `c1a1058`. I replaced Mid's private neighbor scan with a reusable strict first-fit operation. Both callers supply groups of equal-size values. Lisp retains a fixed area for argument and function pairs. I kept the older algorithm only as a ticket benchmark control.

### Prompt Context

See Step 1 for the full request.

### What I did

- Documented and exported `assignSlots` from `@go-go-golems/ctk-mid`. It accepts any iterable of readonly arrays. Its result is one fresh map, consumable directly by each client.
- Replaced the original list of call pairs with the private `liveAcross` map. Each existing entry becomes the sorted filtered root set for that call. The pass computes its reservation from the largest assigned slot, including holes forced by other sites.
- In `frameLayout` used the verifier's entry group for captures and all active arrays for the other lexical identities. Shared array objects are deduplicated. Each assignment occupies the tagged lane and its adjacent state lane. The pair range begins after the reserved header, arguments and direct functions. Variable packets start after all lexical pairs.
- Added all 1,024 labeled graphs on five vertices, two same-shaped object keys, a verified three-scope graph and a three-arm moving-GC program. The moving collector tests each arm and a buffer one root word too small. The Lisp test forces collection at every service, throws multiple values through cleanup and mutates a captured cell.
- Kept the working directory's docmgr diary title and moved its generated sequence from 03 to 04 because another worktree had independently used 03. Related the six implementation and test files with `docmgr doc relate --doc`.

### Why

Each site stores the first free slot above its occupied prefix, plus sparse occupied slots after that hole. A proposed identity must skip the largest prefix at any of its sites. Above that prefix, it must check all its sites for occupancy. This visits the incidences directly in dense-prefix cases. The earlier algorithm enumerated every pair in every group. For growing prefixes the number of incidences is quadratic in nesting depth, but the number of pairs grows cubically.

### What worked

Timing `r7962`, tree `f312895600319f42`, compared methods in rotated order on the same tables. CPU 15's other L3 siblings were 0.1–0.5% active over 36 seconds. The clock was 3,795 MHz before and 3,792 after. The dense cursor trial took a median of 6,372.49 µs per 1,656 Scheme functions and 315.57 µs per 197 Lisp functions. The corresponding paired median ratios to the original were 0.425 and 0.449. The latter took 1.558 times the cost of giving every lexical its own location. This is placement-only time, excluding source compilation and execution.

Local Gate tree `f81260c5862dfa18` passed both typechecks, all 29 then-current tests in each checks mode and the corpus census in 34 seconds. The output of the cleanup test was `44`, `11`, `59`. The live debugger slot remained unique. The negative layout mutation was caught at Mid construction. The linked arrays matched the expected smaller footprints from Step 2. See `sources/33-output.txt`.

### What didn't work

The original `32-homes-trial` control added a call-pair conversion to invoke the private `homeWords` helper. The final timing script removes this bias. While waiting for the first run, `ls -lh ttmp/2026/12/15/CTK-CL-RET5--review-native-runtime-and-compiler-toolkit-reuse/sources/32-homes-trial*` returned `zsh:1: no matches found: ttmp/2026/12/15/CTK-CL-RET5--review-native-runtime-and-compiler-toolkit-reuse/sources/32-homes-trial*`. The Gate explanation gave `waiting for uu to quiet: 11 cores of other work running, at most 8 beside a timed run`.

The command below linked the suite, but the planning stage needed a writable Git object directory. The same plan succeeded outside the sandbox.

```text
npm run -s gate -- link ttmp/2026/12/15/CTK-CL-RET5--review-native-runtime-and-compiler-toolkit-reuse/gate/71-home-tests.ts && npm run -s gate -- plan test --base eb52f45 --suites cl/home-tests,cl/stable-homes,typecheck/packages/mid,typecheck/apps/common-lisp
gate: Command failed: git -C /tmp/ctk-cl-ret5-homes add -A
error: unable to create temporary file: Read-only file system
error: apps/common-lisp/src/world/native-frame.ts: failed to insert into database
error: unable to index file 'apps/common-lisp/src/world/native-frame.ts'
fatal: updating files failed
```

After adding the thirtieth test I deliberately removed `while (sites.some(s => s.taken[slot])) slot++;` from the dense trial. Local Gate tree `6a09783b511a4b2d` detected the change. The command was

```sh
CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base eb52f45 --no-supersede --suites cl/home-tests
```

```text
cl/home-tests/checks-off on laptop: 26 passed, expected at least 30; 4 failed
cl/home-tests/checks-on on laptop: no record with key "checks-on" (expected at least 30 passed); the records have keys: checks-off
```

The failed assertions included `16 !== 24` for the collector, `2 !== 3` in the transformed bytecode and an occupied slot in the graph enumeration. Restored the test condition. `rg 'inconsistent|expected|actual' ttmp/2026/12/15/CTK-CL-RET5--review-native-runtime-and-compiler-toolkit-reuse/sources/34-diagnostics.txt` matched no lines because the saved diagnostics say `Expected`. See `sources/34-diagnostics.txt`.

### What I learned

A fixed order gives a deterministic first-fit coloring. Relative to the original Scheme solver it leaves reserved bytes unchanged. Lisp gives up cheap one-location-per-identity placement in exchange for smaller local scratch arrays. Retained bandwidth and scratch footprint must be measured independently.

### What was tricky to build

A boolean array for each program point can grow to the largest assigned index even if only one high slot occurs there. I switched to a prefix plus an optional sparse set of exceptions for the final variant. Advancing through the prefix consumes exceptions as soon as their preceding holes close.

### What warrants a second pair of eyes

The same physical mask identifies the same live identity until a service because every normal non-service successor extends the existing active prefix. LEAVE and transfers through the host separate distinct occupants. Check any new operation that can shorten the active list. Include lexical identities a debugger can see, including ones never read again.

### What should be done in the future

Recheck the sparse variant on x64 and arm64 and repeat the paired timing on the reserved CPU. Report run-state activity and the cost of every alternative.

### Code review instructions

Start at `packages/mid/src/opt/slots.ts`. For each x, all smaller slots conflict at some site and the chosen slot conflicts at none. Read `native-homes.test.ts` and `gcroots-precise.test.ts` for the triangle case where maximum simultaneous pressure is two, yet valid stable placement needs three. Reproduce the initial timing from `c1a1058` and use the sparse scripts at this commit for the final measurement.

### Technical details

These commands ran in separate tmux sessions. `sources/32-trial-summary.txt` uses `scripts/32-summary.py` on the raw JSON lines. The copied timing state has trailing whitespace stripped.

```sh
PATH="/tmp/ctk-cl-ret5-homes/ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet:$(dirname "$(command -v node)"):/usr/local/bin:/usr/bin:/bin" OUT=/tmp/ctk-cl-ret5-homes/ttmp/2026/12/15/CTK-CL-RET5--review-native-runtime-and-compiler-toolkit-reuse/sources tools/bench/uu.sh 32-homes-trial
```

```sh
CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base eb52f45 --no-supersede --suites cl/home-tests,cl/stable-homes,typecheck/packages/mid,typecheck/apps/common-lisp
```

```sh
ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate test --base eb52f45 --no-supersede --suites cl/home-tests,cl/stable-homes,typecheck/packages/mid,typecheck/apps/common-lisp
```

## Step 4 — Verify both clients on x64 and arm64

Implementation commit `01310d56b13c15af2aabfebb6b17390793e728de` carries the sparse rule and the tests. The corresponding request `r7979` ran all six focused items on tree `a45b7731b8040368`. It passed after 5 minutes 43 seconds including queueing. This is the scoped component check. The coordinator owns the integrated checkpoint.

### Prompt Context

See Step 1 for the full request.

### What I did

Saved the two corpus logs and x64 focused test log using the routed Gate CLI. Rechecked the gate's suite report and typechecks against the code submitted before committing the diary update. Wrote `scripts/37-footprint.py` for the census totals. A small probe parsed the three `scope` rows both from plain output and through the CLI's `|` prefix using `str.partition`. The sums were 24,256 and 23,376 bytes.

### Why

A single native link allocates scratch space for its largest function. Comparing the sum of all function layouts alone can misstate the memory change. A service's actual tagged traffic is a third measurement.

### What worked

Both x64 and arm64 ran all 30 focused tests with checks off and on, both corpus comparisons passed, and the two typechecks passed on x64. The x64 runner reported 16,472.56 and 16,893.08 ms for the two focused batches. The capture and cleanup stress case accounted for 1,993.61 and 1,625.31 ms. Enumerating the 1,024 graphs took 35.39 and 11.37 ms. These are diagnostic execution costs under Gate tracing.

Observed 594 logical Lisp pairs, 539 physical pairs and 87 linked arrays. Total lexical capacity went from 9,504 bytes to 8,624 bytes. Total linked capacity went from 24,256 bytes to 23,376 bytes. Both hosts recorded 2,564 observed requests and 187,960 tagged input plus output bytes. These client-only results precede the separate projection change. Both Scheme routes used 23,960 bytes of stable slots across their example modules. Their distinct controls needed 32,384 and 32,376 bytes.

### What didn't work

No check failed. When the x64 jobs remained queued for several minutes I inspected `ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate explain r7979`. The scheduler showed `waiting for 1 cores on uu; the jobs holding them have run past their estimates`. The requests subsequently ran without resubmission.

### What I learned

Of 197 Lisp functions, 16 had reusable pairs in the measured order. The largest units in the library and CL-016 fell from 808 to 672 and 640 to 480 bytes respectively. The examples showed no benefit. Keeping both positive and negative examples matters for a representative decision.

### What was tricky to build

In the CL-016 driver `session.use()` selects bytecode for the small wrapper submitted after loading the workloads. Each already-compiled function retains its native executable and its own observer. The recorded requests therefore belong to the unit that supplied the executable.

### What warrants a second pair of eyes

Confirm that only tagged traffic is compared here. Flags, packet counts and other raw metadata pass through the ABI but do not enter the word counters. The numbered evidence documents profile the parent-independent implementation.

### What should be done in the future

Compare the final sparse solver to all controls on uu, using the saved CPU state and paired rotations.

### Code review instructions

Inspect `sources/35-remote.txt`, the two architecture logs, `sources/35-tests.txt`, and the combined `sources/37-footprint.txt`. Review the [decision record](../sources/37-stable-homes.md) beside the current native ABI if using the numbers after integration.

### Technical details

```sh
ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate log r7979 cl/stable-homes@arm64 --tail 60
ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate log r7979 cl/stable-homes@x64 --tail 60
ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate log r7979 cl/home-tests@x64 --tail 140
python3 ttmp/2026/12/15/CTK-CL-RET5--review-native-runtime-and-compiler-toolkit-reuse/scripts/37-footprint.py ttmp/2026/12/15/CTK-CL-RET5--review-native-runtime-and-compiler-toolkit-reuse/sources/31-baseline-output.txt ttmp/2026/12/15/CTK-CL-RET5--review-native-runtime-and-compiler-toolkit-reuse/sources/35-x64.txt ttmp/2026/12/15/CTK-CL-RET5--review-native-runtime-and-compiler-toolkit-reuse/sources/35-arm64.txt > ttmp/2026/12/15/CTK-CL-RET5--review-native-runtime-and-compiler-toolkit-reuse/sources/37-footprint.txt
```

## Step 5 — Pair the final solver with both controls on uu

The committed sparse rule was slower than distinct placement on Lisp and faster than the earlier Scheme rule in every paired comparison. It reduced Lisp scratch capacity and kept Scheme's existing widths. This combination justifies retaining one assignment operation and keeping every component of publication in its client.

### Prompt Context

See Step 1 for the full request.

### What I did

Used `tools/bench/uu.sh` in tmux on `01310d5` plus evidence files. Captured the source groups outside the timed region, checked the example results, replayed the actual objects with each strategy and rotated every method through each order position. Saved all JSON lines and CPU states. Preserved both final runs and the earlier dense trial. Removed the two local Gate links after both runs.

### Why

The first final run had activity on a neighboring core. Repeating the same complete experiment gave an independent view of variability. A paired comparison controls for a change of baseline across CPU conditions. It cannot separate all causes of timing variation.

### What worked

`r7990` ran tree `f23f108ce88d2b66` after 6:40 including 36 seconds of measurement on CPU 11. `r8210` ran tree `f2b3c915bfffb709` after 3:21 including 28 seconds of measurement on CPU 11. Checksums were 8,095 Scheme keys and 594 Lisp keys in each run. The median within-rotation Scheme sparse/original ratios were 0.421 and 0.415. The Lisp sparse/distinct ratios were 1.359 and 1.206. In the second run all seven other CPUs of the L3 group reported 0.0% activity and the CPU showed 3,795 MHz at both observations.

In the second run Scheme required 3.121 ms for 1,656 assignments against 7.506 ms for the former algorithm. The Lisp batch of 197 assignments took 205.50 µs against 170.24 µs for the former distinct placement. The difference of medians was 35.26 µs, smaller than the 68.06 µs in the first run. See the [decision record](../sources/37-stable-homes.md) for the complete tables and limits.

### What didn't work

The first run had CPU 8 active for 7.2% of the measurement. The other group members reported 0.1–1.6%. The scheduler indicated `timing on uu: every open slot is in use (15: j7961, 11: j7987)` while waiting. The second request initially showed `waiting for uu to quiet: 12 cores of other work running, at most 8 beside a timed run`. No benchmark check failed. The sandboxed command `tail --pid=1116843 -n 2 -f ttmp/2026/12/15/CTK-CL-RET5--review-native-runtime-and-compiler-toolkit-reuse/sources/36-final-request.txt` exited immediately without an error while the external tmux session was still alive. Following the same log from the session's process namespace ran through completion.

### What I learned

The clean run's depth-224 sequential prefixes required 59.09 ms with full neighbor enumeration and 0.895 ms using sparse cursors. The simpler distinct rule took only 0.199 ms. Deep lexical nesting still costs more with shared stable slots. The peak observed application depth was 14.

### What was tricky to build

The first trial converted each input to call pairs for the private procedure. The final control works on source groups directly. Restrict comparisons to a single request. The two final trees differed only in reporting work. All code and benchmark paths were unchanged.

### What warrants a second pair of eyes

Check the two state files and raw JSON lines before comparing absolute timings. Each state transcript has trailing whitespace stripped. The two runs support the same directional conclusion but different absolute overheads. Counts of service payload bytes do not characterize the cost of scanning the metadata and handling a service.

### What should be done in the future

The coordinator has the implementation and owns combined qualification. Revisit the prefix invariant if future direct instructions or new transfer mechanisms can discard a binding without publishing first.

### Code review instructions

Read [the paired comparison](../scripts/32-compare.mjs), [the state of the first run](../sources/36-homes-sparse.state.txt) and [the quieter repeat](../sources/38-homes-repeat.state.txt). Reproduce the tables with the following commands. The diary, implementation and related tests stay on `ctk-cl/ret5-homes` for integration.

### Technical details

```sh
PATH="/tmp/ctk-cl-ret5-homes/ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet:$(dirname "$(command -v node)"):/usr/local/bin:/usr/bin:/bin" OUT=/tmp/ctk-cl-ret5-homes/ttmp/2026/12/15/CTK-CL-RET5--review-native-runtime-and-compiler-toolkit-reuse/sources tools/bench/uu.sh 36-homes-sparse
```

```sh
PATH="/tmp/ctk-cl-ret5-homes/ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet:$(dirname "$(command -v node)"):/usr/local/bin:/usr/bin:/bin" OUT=/tmp/ctk-cl-ret5-homes/ttmp/2026/12/15/CTK-CL-RET5--review-native-runtime-and-compiler-toolkit-reuse/sources tools/bench/uu.sh 38-homes-repeat
```

```sh
python3 ttmp/2026/12/15/CTK-CL-RET5--review-native-runtime-and-compiler-toolkit-reuse/scripts/32-summary.py ttmp/2026/12/15/CTK-CL-RET5--review-native-runtime-and-compiler-toolkit-reuse/sources/36-homes-sparse.jsonl > ttmp/2026/12/15/CTK-CL-RET5--review-native-runtime-and-compiler-toolkit-reuse/sources/36-final-summary.txt
python3 ttmp/2026/12/15/CTK-CL-RET5--review-native-runtime-and-compiler-toolkit-reuse/scripts/32-summary.py ttmp/2026/12/15/CTK-CL-RET5--review-native-runtime-and-compiler-toolkit-reuse/sources/38-homes-repeat.jsonl > ttmp/2026/12/15/CTK-CL-RET5--review-native-runtime-and-compiler-toolkit-reuse/sources/38-repeat-summary.txt
npm run -s gate -- unlink 70-homes.local.ts 71-home-tests.local.ts
docmgr doctor --ticket CTK-CL-RET5 --stale-after 30
```
