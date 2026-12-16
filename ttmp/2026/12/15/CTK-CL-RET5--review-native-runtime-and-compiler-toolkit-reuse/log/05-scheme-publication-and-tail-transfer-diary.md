---
Title: Scheme publication and tail transfer diary
Ticket: CTK-CL-RET5
Status: active
Topics:
    - frontend
    - testing
DocType: log
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://apps/scheme/src/heap.ts
      Note: Compiler-generated copying collector
    - Path: repo://apps/scheme/test/publication.test.ts
      Note: Scheme, native snapshot and WebAssembly alias checks
    - Path: repo://packages/mid/src/opt/gcroots.ts
      Note: Root placement and repair
    - Path: repo://ttmp/2026/12/15/CTK-CL-RET5--review-native-runtime-and-compiler-toolkit-reuse/scripts/11-scheme-publication.mjs
      Note: Program counters and stress observations
    - Path: repo://ttmp/2026/12/15/CTK-CL-RET5--review-native-runtime-and-compiler-toolkit-reuse/scripts/12-programs.mjs
      Note: Source cases and expected observations
    - Path: repo://ttmp/2026/12/15/CTK-CL-RET5--review-native-runtime-and-compiler-toolkit-reuse/sources/14-compare.txt
      Note: Two-architecture scoped Gate verdict
    - Path: repo://ttmp/2026/12/15/CTK-CL-RET5--review-native-runtime-and-compiler-toolkit-reuse/sources/15-scheme-publication.md
      Note: Observed results, interpretation and reproduction
ExternalSources: []
Summary: Measure precise root publication, forwarding and tail transfer with real Scheme programs.
LastUpdated: 2026-12-15T21:53:48.953315224-05:00
WhatFor: Reproduce the Scheme side of the native publication review.
WhenToUse: When changing root placement, tail transfer or native instance memory reads.
---

# Scheme publication and tail transfer diary


## Step 1 — Observe a real optimized Scheme call before designing counters

I began from `eb52f45` in `/tmp/ctk-cl-ret5-scheme`. The RET5 design asks which mechanisms apply equally to Common Lisp and Scheme. I needed to distinguish a root saved by the compiler from an object that the collector actually relocates. I tested the existing profiler with a small program that allocates a dead pair before a live one, enters a procedure and then reads the live pair.

### Prompt Context

**User request (verbatim)**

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

**Assignment**

Measure the Scheme side of the review and return reproducible scripts, verdicts and findings to the coordinator. Keep the collector and compiler mechanisms reusable. The coordinator handles shared documents and publication.

### What I did

- Read the RET5 guide, the Gate guide and playbook, toolkit documentation, current Scheme heap and engine tests, and Mid's precise root pass.
- Created a dedicated log via `docmgr doc add` and linked `gate/66-scheme.ts`.
- Tested `compiler` with both routes, `keepCollectorsCalled`, `mid.standard`, `profileMid` in block mode and `readProfile`. Checked SSA and Mid before emitting Wasm.

### Why

Profiling basic blocks already works on every target. Adding counters to every save and reload would duplicate that feature. The bounded data area also allows independent measurement of stack usage after optimization.

### What worked

Local Gate `r1` passed on x86-64 tree `dd2da09c3db53ab9`. Both routes returned 42, exported one collection and recorded one call to `collect`. Each ran 29 distinct profiled blocks. `enter` was inlined but the volatile root save and reload both retained the call origin at `probe.scm:3:5`. The reload also identified the pair constructor at `probe.scm:2:35`.

### What didn't work

A file lookup with `sed -n '1,92p' packages/run/src/web.ts` reported `sed: can't read packages/run/src/web.ts: No such file or directory`. The package manifest points to `src/run/web.ts`. The command `ls -lt /home/manuel/.cache/ctk-gate/gated/local-jobs | head -8` found the probe job and then printed `ls: write error: Broken pipe` after the consumer stopped. The Gate request itself passed.

### What I learned

The collector compacts live objects back to the original heap base after copying them to a temporary area. A collection alone does not prove that an object's address changed. Scheme roots are volatile i64 loads and stores in Mid, and frame initialization stores have no call origin.

### What was tricky to build

The profiler places counters immediately after the initial memory size. Scheme may claim more than its initial pages. The probe fixes the minimum equal to the bounded maximum before reserving profiling pages, so the collector never touches the counters.

### What warrants a second pair of eyes

An instrumented block may have a nominal return after a tail transfer. Do not attribute instructions past the transfer to that block's dynamic executions.

### What should be done in the future

Measure real forwarding, merges, call forms and peak root usage. Then test an intentionally stale reference and a held-out shared result.

### Code review instructions

Read `scripts/10-scheme-probe.mjs` with `sources/10-probe-job.txt`. Compare the origins with `keepPreciseRoots` in `packages/mid/src/opt/gcroots.ts` and the copying loop in `apps/scheme/src/heap.ts`.

### Technical details

```sh
docmgr doc add --ticket CTK-CL-RET5 --doc-type log --title 'Scheme publication and tail transfer diary'
npm run -s gate -- link ttmp/2026/12/15/CTK-CL-RET5--review-native-runtime-and-compiler-toolkit-reuse/gate/66-scheme.ts && CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base eb52f45 --no-supersede --suites cl/scheme-roots
```

## Step 2 — Measure real root traffic and detect one deliberately stale operand

The probe in `ffe9bb7` established that Mid's profiler survives Scheme lowering. I added counters for stack usage and the addresses changed by collection. Each instrumented program had to match its uninstrumented optimized result and collection count. A pair allocated immediately after discarded garbage supplied a counterexample to relying on structural verification alone.

### Prompt Context

See Step 1 for the user request. This step covers the design's publication, root-depth and negative-control experiments on Wasm.

### What I did

- Added a ticket-only pass to `scripts/11-scheme-publication.mjs`. Tagged the volatile saves, reloads and frame zeros with their original identities and call locations before inline expansion.
- Reserved three i32 observations above the entire bounded copying heap. Measured high water, return SP and changed root words. Reused `profileMid` and `readProfile` for dynamic block counts.
- Wrote `scripts/12-programs.mjs` with a branch merge, cyclic vector and sibling closures, three tail transfer forms, ordinary recursion and a list containing two occurrences of one pair.
- Substituted the original SSA value for the sole reload of a separate stale-pointer control, only inside the Wasm test.

### Why

The source programs should select real direct, indirect and loop transfers. Counting their optimized basic blocks checks this property. The ordinary recursive control validates the depth observer. The heap bound is the one used by the existing cyclic test, and the 1,024-byte stack follows the pressure test. Two transitions are the minimum to exercise both directions of mutual recursion. 129 transitions exceed the number of root words that fit in the stack, even with just one leaked word per transition.

### What worked

- On x86-64 via local Gate, both routes passed calibration tree `210aebb490f50b62`. For the one-root case, peak depth was 8 bytes and the collector changed one root. The valid car was `168n`, or 42. The modified program passed both verifiers and read `-1n` from the poisoned old pair.
- Selection tree `02572ebe096c0a63` passed in 28 seconds. Self, known and indirect versions executed 129 of the intended transfers, 130 collections and respectively 523, 523 and 653 saves. Their respective depth peaks were 56, 56 and 64 bytes at both tested depths. Ordinary recursion grew from 120 bytes at depth 2 to 312 bytes at depth 8. The deeper sample is a preliminary calibration for the 32-byte growth per recursive call observed here.
- Both routes observed the branch save and reload exactly once despite entering the function twice. The cyclic program completed two mutations and returned 42. The held-out shared pair printed as `((42) (42))` after Scheme verified identity.

### What didn't work

The source search `rg -n 'removeDeadFunctions|addFunctionImport|tail\.call' packages/mid/test/{*.test.ts}` reported `zsh:1: no matches found: packages/mid/test/{*.test.ts}`. Searching the directory directly succeeded. No unexpected Gate failure occurred.

### What I learned

A volatile store associated with a source call can be elided when the same home already holds its value. A reload can therefore execute without an immediate preceding save. In the cycle run, 40 saves covered 41 reloads. Arithmetic helpers dominate static counts in the module even though most never run.

### What was tricky to build

Mid's inliner keeps a copy's source location and changes its origin to the inline call. I preserved the original site as a diagnostic location before optimization so exact call identities survive. I stop block attribution at an actual tail transfer even though Mid also requires a syntactic return.

### What warrants a second pair of eyes

The collector changes counted here are rewritten root slots, including aliases. The count does not measure unique moved objects. The full evidence still requires the native hosts.

### What should be done in the future

Audit direct tail target remapping and effect summaries before relying on function pruning or timed profiling. The coordinator approved a focused Mid correction if the probes demonstrate it. Repeat the Scheme suite on both native hosts with bounded snapshots.

### Code review instructions

Compare `sources/11-calibrate-job.txt` and `sources/12-select-job.txt`. Inspect `observe` and `count` in the driver with `packages/mid/src/instrument/profile.ts`.

### Technical details

```sh
CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base eb52f45 --no-supersede --suites cl/scheme-roots
CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base eb52f45 --no-supersede --suites cl/scheme-roots
```

## Step 3 — Decode shared objects from the stateful native host

The Wasm selection and stress controls landed in `1c9b795`. I merged the stateful native host change `8415440` as `57509ed` and used its explicit-range snapshot in a Scheme regression test. The test makes one branch enter a second procedure and observe a mutation through an alias.

### Prompt Context

See Step 1 for the user request. The held-out comparison needs the identical client source and collector policy on both native and WebAssembly instances.

### What I did

- Added `apps/scheme/test/publication.test.ts` for the two compiler routes, plus ticket suite `gate/67-scheme-snapshot.ts`. Added a caller and ownership notes to the Scheme README.
- Checked the Scheme `eq?` result before decoding, compared printed text and then read the two pair fields separately to verify their object identities.
- Ran each instance twice to exercise re-entry and kept cleanup in `finally`. Renamed this log from prefix 03 to 05 because the parallel transport checkout also started with prefix 03.

### Why

A decoder can print equal values even when a collector has incorrectly duplicated an object. An alias test inside Scheme and a direct equality test between the two words in each memory show more than the printed text alone. This avoids comparing raw address placement between backends.

### What worked

Local Gate tree `09ba0a9b409e337c` passed Scheme type checking and both checks modes, two tests each. The Node test runner reported 2,343.15 ms and 1,257.91 ms for the new file locally. Both runs decoded `((42) (42))` and retained one shared pair.

### What didn't work

`rg -n 'global.addr|tableFunctions|GlobalEscapes|\.mods' packages/mid/test/{opt,alias}.test.ts` referenced a missing `alias.test.ts` during the separate audit. Searching `packages/mid/test` directly located the alias tests in `opt.test.ts`. No Scheme test failed.

### What I learned

The snapshot returns an owned `DataView`. Prefix reads are necessary for the current decoder because encoded references use absolute addresses. The fixed test layout guarantees that all data are in its initial pages.

### What was tricky to build

Calling `main` resets the instance heap and can reuse the previous addresses. Snapshotting immediately keeps each result paired with the exact instance contents at return. The test reads the new view before each call to `main` can run again.

### What warrants a second pair of eyes

The two paths intentionally demand different call behavior. The later pass over the branch fixture will check actual call-site counts after optimization.

### What should be done in the future

The coordinator is handling the separate Mid tail index and reachability findings. My remaining work is the native profile comparison and the two-host evidence.

### Code review instructions

Start with `apps/scheme/test/publication.test.ts`. The setup shares one compiler graph between the direct and checked branches. Inspect the new `snapshot` operation in `packages/run/src/native/instance.ts`.

### Technical details

```sh
git merge --no-edit 8415440
npm run -s gate -- link ttmp/2026/12/15/CTK-CL-RET5--review-native-runtime-and-compiler-toolkit-reuse/gate/67-scheme-snapshot.ts && CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base eb52f45 --no-supersede --suites cl/scheme-snapshot,typecheck/apps/scheme
```

## Step 4 — Compare the same optimized programs with and without instrumentation on both engines

With the archive and snapshot checks in `11b14ae`, I expanded the selection study into two independent route suites for the two native hosts. A single source case is now compiled into Mid once per route. The runner captures the uninstrumented result before inserting the ticket-only observation pass. The evidence for this step is the submission and launcher configuration. The outcome is recorded separately after the request completes.

### Prompt Context

See Step 1 for the user request. The remaining comparison must verify the real native paths under the same GC stress and input distribution used on WebAssembly.

### What I did

- Added `onNative` to `scripts/11-scheme-publication.mjs` and compared the source result, collection count, peak depth, moved slot count and per-site traffic.
- Required actual control flow to exhibit the intended number of transitions. Added pressure at the measured ordinary recursion limit and branch-specific slot assertions.
- Split `gate/66-scheme.ts` by compiler route. Wrote `scripts/13-root-summary.py` to group existing JSON observations and the methodology in `sources/15-scheme-publication.md`.
- Submitted `r7971` to Gate on tree `04235c672602ec1f` and kept the waiting client in tmux.

### Why

Separating the route jobs keeps the per-host work parallelizable. The same source meaning and the root observer must survive native code generation. A test that only executed WebAssembly could overlook errors in native tail transfer, stack storage or memory loads.

### What worked

The local archive probe `python3 <ticket>/scripts/13-root-summary.py <ticket>/sources/12-select-job.txt` grouped the two compiler routes into matching rows for the selection run. Docmgr accepted the five dedicated file relations and `docmgr doctor --ticket CTK-CL-RET5 --stale-after 30` passed. Gate accepted seven items, including four route and architecture combinations.

### What didn't work

No submission failed. At 87 seconds `explain r7971` reported every job queued at rank 1 because existing jobs held the required cores on uu and bling. I kept the original request.

### What I learned

The native snapshot can read a short 12-byte observation region independently of the full profiling buffer. A page prefix is necessary for this decoder's heap objects, while profile data carries its own relative layout.

### What was tricky to build

The checked and direct routes run their own prepared program. Comparing per-site observations between native and WebAssembly within each route avoids requiring identical optimized shapes between the routes.

### What warrants a second pair of eyes

Review the counter layout and the lack of production switches. Only the study modifies the program's minimum pages and adds instrumentation. The workspace test uses an uninstrumented module.

### What should be done in the future

Inspect the host verdicts and raw job logs. The coordinator owns the integrated checkpoint, including tests outside these educational suites.

### Code review instructions

See `sources/15-scheme-publication.md` for the methodology and reproduction commands.

### Technical details

```sh
ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate test --base eb52f45 --no-supersede --suites cl/scheme-roots-direct,cl/scheme-roots-checked,cl/scheme-snapshot,typecheck/apps/scheme
ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate explain r7971
python3 ttmp/2026/12/15/CTK-CL-RET5--review-native-runtime-and-compiler-toolkit-reuse/scripts/13-root-summary.py ttmp/2026/12/15/CTK-CL-RET5--review-native-runtime-and-compiler-toolkit-reuse/sources/12-select-job.txt
```

## Step 5 — Qualify the Scheme comparison on two architectures

The cross-engine driver and archive parser landed in `6b52cce` following the re-entry test in `11b14ae`. Gate `r7971` exercised the same source changes while they were still pending on `57509ed`, on submitted tree `04235c672602ec1f`. I preserved that tree identifier with the verdict because the next commit also contains evidence generated after submission.

### Prompt Context

See Step 1 for the user request. The requested retrospective needs evidence of state publication and transfer semantics on both architectures.

### What I did

- Archived the original client verdict and the three suite logs in `sources/14-*.txt`. Generated the table in `sources/15-scheme-publication.md` from the raw observations.
- Related the evidence and report to this diary through docmgr and removed both local suite links.

### Why

Grouping equal rows after execution makes divergences across compiler routes or architectures visible. The driver separately enforces source results, aliasing and dynamic transfers. The archive can be inspected without another build.

### What worked

All seven scoped items passed, including the Scheme typecheck on uu. The two alias tests passed with checks off and on on each host. On uu (x64, Node v24.18.0) and bling (arm64, Node v26.8.1), eleven cases, two compiler routes and two execution engines matched both with the observer and without it. This covers 176 matrix executions before counting the deliberate stale reload and re-entry tests. Gate took 10 minutes 7 seconds from submission, including at least four minutes while all seven jobs were queued.

### What didn't work

`tail --pid=1042610 -n 2 -f ttmp/2026/12/15/CTK-CL-RET5--review-native-runtime-and-compiler-toolkit-reuse/sources/14-compare.txt` exited early without printing an error from inside the sandbox, where the tmux client PID was not visible. Repeating the same observation in the client's context followed the request through completion. No suite failed.

### What I learned

At 129 transfers, self and mutual calls both used 56 bytes of root stack at peak, versus 64 bytes for indirect calls. Ordinary recursion used 1,016 bytes after 30 calls, matching the two-point estimate. Self and mutual calls each executed 523 saves and 523 reloads. The self loop needed only seven clearing stores while the mutual transfer used 523. The held-out shared result `((42) (42))` retained one common inner pair after collection.

### What was tricky to build

The static and dynamic observations count different things. The cyclic case has 451 static saves and 646 static reloads, yet executes only 40 and 41 respectively. Timing and root-stack pressure cannot be inferred from code size alone.

### What warrants a second pair of eyes

Confirm that the read of the two returned inner references in `apps/scheme/test/publication.test.ts` is retained alongside the textual comparison. Equal text alone would also describe two independent but equal pairs.

### What should be done in the future

The coordinator owns the combined checkpoint and the separate Mid call-index repair. Testing a change to frame clearing first requires a proof that each exposed slot is initialized on every path to collection. Any speed comparison belongs on the reserved timing CPUs.

### Code review instructions

Start with the report and archived logs. Recreate the two local suite links as documented in the report before rerunning the following Gate command. The final Python command also works offline with the checked-in data.

### Technical details

```sh
ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate test --base eb52f45 --no-supersede --suites cl/scheme-roots-direct,cl/scheme-roots-checked,cl/scheme-snapshot,typecheck/apps/scheme
ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate log r7971 cl/scheme-roots-direct --tail 40 >ttmp/2026/12/15/CTK-CL-RET5--review-native-runtime-and-compiler-toolkit-reuse/sources/14-scheme-roots-direct.txt && ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate log r7971 cl/scheme-roots-checked --tail 40 >ttmp/2026/12/15/CTK-CL-RET5--review-native-runtime-and-compiler-toolkit-reuse/sources/14-scheme-roots-checked.txt && ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate log r7971 cl/scheme-snapshot --tail 40 >ttmp/2026/12/15/CTK-CL-RET5--review-native-runtime-and-compiler-toolkit-reuse/sources/14-scheme-snapshot.txt
python3 ttmp/2026/12/15/CTK-CL-RET5--review-native-runtime-and-compiler-toolkit-reuse/scripts/13-root-summary.py ttmp/2026/12/15/CTK-CL-RET5--review-native-runtime-and-compiler-toolkit-reuse/sources/14-scheme-roots-{direct,checked}.txt
npm run -s gate -- unlink 66-scheme.local.ts
npm run -s gate -- unlink 67-scheme-snapshot.local.ts
docmgr doctor --ticket CTK-CL-RET5 --stale-after 30
```
