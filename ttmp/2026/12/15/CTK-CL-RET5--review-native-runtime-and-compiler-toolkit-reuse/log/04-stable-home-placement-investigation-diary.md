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
