---
Title: Implementation diary
Ticket: CTK-CL-RET5
Status: active
Topics:
    - frontend
    - testing
DocType: log
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: "Compare root publication, ABI, call transfers, guard cost and reuse across real clients before extending shared infrastructure."
LastUpdated: 2026-12-15T10:05:34.224719795-05:00
WhatFor: "Compare root publication, ABI, call transfers, guard cost and reuse across real clients before extending shared infrastructure."
WhenToUse: "Read before planning or changing this subsystem."
---

# Implementation diary

## Step 1 — Reproduce both call boundaries at the native baseline

I pinned the review to `ff32cdc` in its own checkout while CL-016's qualification continued. I wanted a direct observation of a suspended computation on both clients before proposing a shared API.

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

### What I did

- Created `/tmp/ctk-cl-ret5-review`, linked workspace packages from the offline cache and read the Run, Scheme and Lisp implementations.
- Added `scripts/00-boundaries.mjs` and `gate/65-boundaries.ts`. Captured the verdict and job log in `sources/`.
- Described both Scheme routes before requesting output, invoked a scalar entry, and decoded a list of exact numbers with WebAssembly memory.
- Asked the Lisp compiler graph for `sites` without linking. Recorded entry and exit PCs for each of the eight CL-016 workload families with two iterations per batch, including both parity cases.

### Why

CL-016 delivered two different ways to enter native code. A comparison between Scheme and the old scalar-only Lisp experiment would miss the cost of materializing activations.

### What worked

The scoped Gate request passed on x86-64 in four seconds. Both routes returned `28n` for Scheme integer 7. The rational test used 131,072 bytes of available memory. Lisp site inspection ran no linker and fired no observer.

### What didn't work

No command failed. The expected negative checks were useful. `decode` without memory reported `expected result memory` and `nativeWindow` rejected the stateful Scheme module with `requires one memory and no imports…`. Those assertions passed.

### What I learned

The visitor had 182 same-PC service candidates out of 388 logical regions and the parser 677 out of 1,433. Such a region might still include a guard. Determine legality from the selected operation and the kernel proof before attempting elision.

### What was tricky to build

A Scheme pointer names bytes in a stateful instance. A Lisp frame is a borrowed prefix of an array whose contents the caller must publish before the next callback. They have incompatible ownership rules.

### What warrants a second pair of eyes

Recheck the separation between observed same-PC exits and eligibility proved from instruction effect. Inspect the raw counts in `sources/00-boundaries.log`.

### What should be done in the future

Update the design before starting any production work. Recheck repeated invocation and collection with both native architectures.

### Code review instructions

Start at the two client imports in `scripts/00-boundaries.mjs` and compare `native.ts` with `packages/run/src/native/instance.ts`. The local result is narrow by construction.

### Technical details

```sh
git worktree add -b ctk-cl/ret5-review /tmp/ctk-cl-ret5-review ff32cdc
cd /tmp/ctk-cl-ret5-review
npm install --offline --ignore-scripts --no-audit --no-fund
npm run -s gate -- link ttmp/2026/12/15/CTK-CL-RET5--review-native-runtime-and-compiler-toolkit-reuse/gate/65-boundaries.ts && CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base ff32cdc --no-supersede --suites cl/review-boundaries; npm run -s gate -- unlink 65-boundaries.local.ts
```

## Step 2 — Keep immediate service requests on the host

Committed the review guide and probe in `eb52f45` before implementation. The first production change is `189326d`. I separated requests handled entirely by the machine from regions that actually invoked generated code.

### Prompt Context

Continuing the request in Step 1.

### What I did

- Uploaded the revised 5,875-word guide to the Common Lisp directory on reMarkable, checked docmgr health, and started the three independent reviews in their own worktrees.
- Added `transfers` to the compilation graph and a single `needsService` rule shared with the Mid emitter. Replaced linear resume membership checks with a map. Immediate cases carry a frozen request.
- Preserved activation shape checks for both paths, callback timing and service execution. Exposed `event.invoked` and `native.invocations`. Extended the README.
- Added counting-link, guarded call, active cleanup and invalid entry tests. Ran the existing activation, workload and policy controls.
- Corrected the Scheme design after checking `heap.ts`. The collector uses temporary storage above the previous top and compacts back to the heap base.

### Why

Only the machine uses an unconditional service's inputs. Reentering a native leaf to request it materialized unrelated state and incurred a call even when the native step count was necessarily zero.

### What worked

The local Gate tree `1f615ecb4809c4a3` passed all five selected checks, including 45 native application tests per mode. The two-iteration parser probe still requested 1,433 services and transferred 6,926 input values in place of 12,528. All eight programs retained the same counts of immediate events. See `sources/40-immediate.log`.

### What didn't work

No test failed. While reading source I used a malformed zsh glob (`cat ttmp/2026/12/15/CTK-CL-016--general-common-lisp-native-compilation/gate/{8[0-5]*.ts}`, `zsh:1: no matches found`) and included `packages/toolkit/src/view.ts` in an rg query (`No such file or directory`). I listed the gate directory and read the actual definitions in `function.ts`. Piping the list of local Gate job directories to `head` printed `ls: write error: Broken pipe` after the requested lines.

### What I learned

The native invocation count must come from the selected plan. Observed zero steps can also result from a lookup failure or a successful integer kernel. A counting linker cross-checks the machine totals.

### What was tricky to build

The same entry may be reached recursively during a callback. The shared immediate request has to remain immutable. The machine copies its fields into an event before user code runs.

### What warrants a second pair of eyes

Review the handling of the first PC with an eligible kernel and callback failure before SCOPE. Both checks exercise real effects that a same-PC heuristic could lose.

### What should be done in the future

Measure the unchanged CL-016 protocol with this revision on uu under `r7957`. Evaluate whether projected inputs improve the remaining calls.

### Code review instructions

Start in `src/world/native-transfer.ts`, read the specialization decision in `native-abi.ts` and the `resume` branch in `native.ts`, then compare the counting link in `test/native-transfer.test.ts`.

### Technical details

```sh
remarquee upload bundle /tmp/ctk-cl-ret5-review/ttmp/2026/12/15/CTK-CL-RET5--review-native-runtime-and-compiler-toolkit-reuse/design-doc/01-reviewing-native-call-boundaries-across-common-lisp-and-scheme.md --name "CTK-CL-RET5 Reviewing call boundaries and frame ownership after native compilation" --remote-dir "/ai/2026/12/15/Compiler-Toolkit/Common-Lisp" --latex-header-file ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/03-wrapping.tex --toc-depth 2 --non-interactive
npm run -s gate -- link ttmp/2026/12/15/CTK-CL-RET5--review-native-runtime-and-compiler-toolkit-reuse/gate/72-transfers.ts && CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base ff32cdc --no-supersede --suites cl/native-application,typecheck/apps/common-lisp,cl/flow-observe,cl/review-boundaries,cl/native-policies; npm run -s gate -- unlink 72-transfers.local.ts
npm run -s gate -- link ttmp/2026/12/15/CTK-CL-RET5--review-native-runtime-and-compiler-toolkit-reuse/gate/72-transfers.ts && PATH="/tmp/ctk-cl-ret5-review/ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet:$(dirname "$(command -v node)"):/usr/local/bin:/usr/bin:/bin" OUT=/tmp/ctk-cl-ret5-review/ttmp/2026/12/15/CTK-CL-RET5--review-native-runtime-and-compiler-toolkit-reuse/sources tools/bench/uu.sh ret5-skip; npm run -s gate -- unlink 72-transfers.local.ts
```

## Step 3 — Project the values a native region can read

In `67a2a42` I used the existing toolkit solver to compute the demand on each resume. Each set is a bigint mask of physical input positions. There is one entry in the plan per verified resume point.

### Prompt Context

Continuing the request in Step 1.

### What I did

- Read `bytecode.ts` and `native-flow.ts`. The bytecode verifier permits back edges to known addresses, so a reverse traversal alone would not be sound.
- Applied `tk.std.dataflow` with union and an empty boundary. Propagation stops at an unconditional service. A branch merges both arms. Kernel attempts add the argument and dependency inputs at entry zero.
- Changed `pack` to follow pre-resolved offsets. It still clears write markers and counts, and `publish` still owns validation and installation of changed values. No host root was removed.
- Verified the original cases and wrote direct checks for a branch, a replaced lexical, repeated execution and a primary projection from an empty packet.

### Why

Complete activation liveness pre-dates specialization. An activation needed for a handler, debugger or GC can have no current use in the native computation. Retaining it in the machine is sufficient in that case. An input cache across invocations would have to account for every callback and function cell change.

### What worked

Local Gate `e532df4ae118f616` passed all five focused items. The targeted rerun `5b534feb85a91afe` included 47 checks per mode. The parser at n = 2 now transfers 1,492 input words. The three observed totals were 12,528, 6,926 and 1,492. No timing conclusion follows from this count alone.

### What didn't work

Two lookups during repository inspection failed. `rg -n 'interface GraphView|…' packages/toolkit/src/{function,view}.ts` reported `packages/toolkit/src/view.ts: No such file or directory`. The actual interface is in `function.ts`. Looking for `ttmp/2026/12/15/CTK-CL-RET4--review-lisp-runtime-representations-and-object-protocols/scripts/*.lisp` gave `zsh:1: no matches found`. The visitor is embedded in `31-holdout.mjs`.

### What I learned

Every write mark must be cleared on resume because the scratch array also serves nested invocations. The demand set limits values crossing into the native leaf. It never supplies validation evidence for a leaf result.

### What was tricky to build

The `one` operation may change only the count word and preserve the old primary. Include a demand on that primary when the packet was not built locally. Repeated zero-value cases make a stale primary visible.

### What warrants a second pair of eyes

Read the `bind`, `values` and `call` rules alongside the delayed stores in the Mid emitter. Verify the home assignment relies on service boundaries to shorten an active prefix.

### What should be done in the future

Repeat the exact CL-016 timing through Gate and pair the alternatives inside a single measurement if host interference obscures comparisons.

### Code review instructions

The projection phase appears as `g.get('transfers')`. Check that imperative callbacks run in exactly the same phase as before. Compare `sources/40-immediate.log` and `41-projection.log`.

### Technical details

```sh
CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base ff32cdc --no-supersede --suites cl/native-application,typecheck/apps/common-lisp,cl/flow-observe,cl/review-boundaries,cl/native-policies
CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base ff32cdc --no-supersede --suites cl/native-application,typecheck/apps/common-lisp
if test -L .gate.d/72-transfers.local.ts; then PATH="/tmp/ctk-cl-ret5-review/ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet:$(dirname "$(command -v node)"):/usr/local/bin:/usr/bin:/bin" OUT=/tmp/ctk-cl-ret5-review/ttmp/2026/12/15/CTK-CL-RET5--review-native-runtime-and-compiler-toolkit-reuse/sources tools/bench/uu.sh ret5-project; else npm run -s gate -- link ttmp/2026/12/15/CTK-CL-RET5--review-native-runtime-and-compiler-toolkit-reuse/gate/72-transfers.ts && PATH="/tmp/ctk-cl-ret5-review/ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet:$(dirname "$(command -v node)"):/usr/local/bin:/usr/bin:/bin" OUT=/tmp/ctk-cl-ret5-review/ttmp/2026/12/15/CTK-CL-RET5--review-native-runtime-and-compiler-toolkit-reuse/sources tools/bench/uu.sh ret5-project; npm run -s gate -- unlink 72-transfers.local.ts; fi
```

## Step 4 — Make function identities survive Mid transformations

The Scheme comparison turned up a defect outside both Lisp implementations. Mid could drop a target referenced only by a tail operation. In another program, profiling by adding an import silently changed the destination. I treated both as correctness issues in shared code.

### Prompt Context

Continuing the request in Step 1.

### What I did

- Reproduced wrong indices, incomplete effects, an invisible recursive cycle and accepted signature errors. Saved the red runs in `sources/42-tails-before.log` and `42-ref-before.log`.
- In `9537e06` updated the existing Mid passes and verifier. The function-index walker includes references and direct tail calls. Effect analysis propagates both kinds of tail call. The recursion analysis sees the direct tail edge. Added eight permanent regression cases and executable clients with an observable store.
- Checked the executable form with and without moving the indices, using serialization, native execution and WebAssembly as appropriate. Then ran the two language clients through Gate.

### Why

Each consumer must interpret a reference in the same function index space. An operation can affect the caller even when it does not return to that activation.

### What worked

`09146877acc3fedb` passed 27 items locally, including 110 Mid tests per mode. The executable inputs returned `[42,0,1,-2147483648,-2147483647]` with the expected memory effects. `368c6c84fb9771a2` passed 32 items with 103 Scheme and 28 Elixir tests per mode and their type checks.

### What didn't work

The first recursion test passed because the prospective inlinee already ended in a tail call. Moving the ordinary edge and testing from a separate caller made all seven original cases fail. The first removal assertion reported `2 !== 1`. The separate reference case also reported `2 !== 1`. See the commands below and the saved logs for the other assertions. The first selection with `--suites` only ran planned suites, so I used `--also` to reach the two other clients. `head -80 packages/run/src/web.ts` reported `No such file or directory`. The file is `packages/run/src/run/web.ts`.

### What I learned

The term of a block is a separate carrier of function identities from instructions in its body. Checking only body opcodes misses both the reachability constraint and the callee's effect.

### What was tricky to build

An unknown indirect target must contribute conservative effects even without a statically known index. The direct case can propagate the callee summary. The negative recursion test needs an otherwise profitable callee.

### What warrants a second pair of eyes

Check the correspondence between the rewriting cases in functions.ts and the verifier. Compare the pre-change and post-change indices under a removed definition and an inserted import.

### What should be done in the future

Exercise all the reached clients in a combined checkpoint.

### Code review instructions

Start with packages/mid/test/tail-references.test.ts. Follow one direct and one indirect case through functions.ts, opt/alias.ts, opt/inline.ts, gcroots.ts and verify.ts. Look at sources/43-tail-programs.log to see what actually ran.

### Technical details

```sh
npm run -s gate -- link ttmp/2026/12/15/CTK-CL-RET5--review-native-runtime-and-compiler-toolkit-reuse/gate/74-tail-references.ts && CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base ff32cdc --no-supersede --suites cl/tail-references,typecheck/packages/mid; npm run -s gate -- unlink 74-tail-references.local.ts
npm run -s gate -- link ttmp/2026/12/15/CTK-CL-RET5--review-native-runtime-and-compiler-toolkit-reuse/gate/74-tail-references.ts && CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base ff32cdc --no-supersede --suites cl/tail-references; npm run -s gate -- unlink 74-tail-references.local.ts
npm run -s gate -- link ttmp/2026/12/15/CTK-CL-RET5--review-native-runtime-and-compiler-toolkit-reuse/gate/74-tail-references.ts && CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base ff32cdc --no-supersede --suites cl/tail-references,typecheck/packages/mid,test/packages/mid; npm run -s gate -- unlink 74-tail-references.local.ts
npm run -s gate -- link ttmp/2026/12/15/CTK-CL-RET5--review-native-runtime-and-compiler-toolkit-reuse/gate/74-tail-references.ts && CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base ff32cdc --no-supersede --suites cl/tail-references,typecheck/packages/mid; npm run -s gate -- unlink 74-tail-references.local.ts
npm run -s gate -- link ttmp/2026/12/15/CTK-CL-RET5--review-native-runtime-and-compiler-toolkit-reuse/gate/75-tail-programs.ts && CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base ff32cdc --no-supersede --suites cl/tail-programs; npm run -s gate -- unlink 75-tail-programs.local.ts
npm run -s gate -- link ttmp/2026/12/15/CTK-CL-RET5--review-native-runtime-and-compiler-toolkit-reuse/gate/74-tail-references.ts && npm run -s gate -- link ttmp/2026/12/15/CTK-CL-RET5--review-native-runtime-and-compiler-toolkit-reuse/gate/75-tail-programs.ts && CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base ff32cdc --no-supersede --suites cl/tail-references,cl/tail-programs,typecheck/packages/mid,test/packages/mid,test/apps/scheme,test/apps/elixir; npm run -s gate -- unlink 75-tail-programs.local.ts; npm run -s gate -- unlink 74-tail-references.local.ts
npm run -s gate -- link ttmp/2026/12/15/CTK-CL-RET5--review-native-runtime-and-compiler-toolkit-reuse/gate/74-tail-references.ts && npm run -s gate -- link ttmp/2026/12/15/CTK-CL-RET5--review-native-runtime-and-compiler-toolkit-reuse/gate/75-tail-programs.ts && CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base ff32cdc --no-supersede --suites cl/tail-references,cl/tail-programs --also test/apps/scheme,test/apps/elixir,typecheck/apps/scheme,typecheck/apps/elixir; npm run -s gate -- unlink 75-tail-programs.local.ts; npm run -s gate -- unlink 74-tail-references.local.ts
```

## Step 5 — Isolate the contribution of each transfer choice

A dense transfer, an empty native entry and the combination of the two incur different costs. A comparison between independent reservations would mix those costs with changes in CPU load. I added an experiment in which each strategy sees the same generated program within one reservation.

### Prompt Context

Continuing the request in Step 1.

### What I did

- Retained the earlier independent reservations. `r7957` on `189326d` completed with 600 rows. Submitted `r7960` for `67a2a42` with the same protocol.
- Committed `scripts/45-paired.mjs` and its Gate configuration in `ee579f0`. Configured each alternative through the existing Native graph. Compared full event traces and poisoned unneeded inputs in a separate functional run.
- Submitted `r7986` with a cyclic order of five policies. Five rounds put each policy at each position once per workload. Count calibration follows CL-016's 1 ms scheduling allowance and 1% goal.

### Why

A low input count can coexist with a slow implementation. Both the time and the work done must be measured.

### What worked

Gate tree `6cf3b8a4547a09ef` passed. The combined strategy tolerated 14,692 poisoned cells. Physical calls fell from 2,208 to 1,165 with unchanged service histories. The larger parser dropped from 181,646 to 96,006 invocations when empty entries were skipped.

### What didn't work

`git diff --cached --check` reported `sources/ret5-skip.state.txt:3: trailing whitespace.` Trimmed line endings in the captured state log. Neighboring CPUs recorded 6.7–9.7% activity on the first timing. The 1.9166 combined/VM wall ratio describes that reservation only.

### What I learned

The observer describes logical requests, which include those supplied directly from metadata. It is not a counter of foreign function calls.

### What was tricky to build

A projected plan that still invokes empty entries needs an explicit empty set. Giving it a dense default would measure two independent changes in the same column.

### What warrants a second pair of eyes

Check that all variants change only the transfers property. In the short run, poison writes must exclude all live inputs and the raw markers.

### What should be done in the future

Check checksums and complete ordering on every record. Compute paired ratios, CPU time and ranges. Report the noise alongside the results.

### Code review instructions

Read the plan and checkingLink functions in scripts/45-paired.mjs. Compare the logical traces with the invocation counters in sources/45-exchange.log.

### Technical details

```sh
npm run -s gate -- link ttmp/2026/12/15/CTK-CL-RET5--review-native-runtime-and-compiler-toolkit-reuse/gate/76-exchange.ts && CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base ff32cdc --no-supersede --suites cl/exchange; npm run -s gate -- unlink 76-exchange.local.ts
npm run -s gate -- link ttmp/2026/12/15/CTK-CL-RET5--review-native-runtime-and-compiler-toolkit-reuse/gate/76-exchange.ts && PATH="/tmp/ctk-cl-ret5-review/ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet:$(dirname "$(command -v node)"):/usr/local/bin:/usr/bin:/bin" OUT=/tmp/ctk-cl-ret5-review/ttmp/2026/12/15/CTK-CL-RET5--review-native-runtime-and-compiler-toolkit-reuse/sources tools/bench/uu.sh ret5-factorial; npm run -s gate -- unlink 76-exchange.local.ts
```

## Step 6 — Integrate the shared changes and exercise a complete client

The layout, transport and root-publication studies use the same vocabulary for only part of their work. I kept one shared slot allocator in Mid and the bounded result-copy operation in Run. The two languages still specify their own roots, transfers and control conventions.

### Prompt Context

Continuing the request in Step 1.

### What I did

- Merged the Run implementation through `5955998` in `26fe7fb`, Scheme checks through `6b52cce` in `a738650` and the shared slot assignment through `01310d5` in `03c99ed`. Included Scheme's final evidence `d361ba4` in `0c87795`. See the contributors' separate diary files.
- In `fed7d84` exercised the recursive visitor, changed class layout and methods, nested calls and nonlocal control, and reloaded code with an old closure still reachable. Added the combined study selection. Fixed the selection in `7a2a98a`.
- Requested `r7994` (2,655 demands) and `r8054` (155 Lisp study demands) from a clean checkout in /tmp/ctk-cl-ret5-qualify.

### Why

The combined test needs evidence that a new generic method runs and that the previous entry is still safe for a retained closure. A benchmark of an isolated leaf answers neither question.

### What worked

Tree `732a44c552740dbc` agreed with SBCL on seven observations in VM and both native modes. The native variants released all 28 links. Observers counted 966 and 881 events for 523 and 471 invocations. The two-host Scheme study `r7971` checked 176 executions. The Run checks `r7965` passed 19 demands. The slot study `r7979` passed six. Its 197 functions and 4,124 point sets reduced reserved bytes from 24,256 to 23,376.

### What didn't work

A local planning probe without access to the common Git object store failed at `git -C /tmp/ctk-cl-ret5-qualify add -A` with `error: unable to create temporary file: Read-only file system` and `package-lock.json: failed to insert into database`. Ran the planner with permission to prepare its index. The first selection also matched `cl/flow-probe:` in a note. Anchored selection to required rows. The exact probe and submissions follow.

### What I learned

A root verifier can accept a stale but well-formed value. Scheme's injected stale reload and the separate Lisp activation-prefix test show why both execution and verification are necessary.

### What was tricky to build

Keep measurement-specific local configurations out of the combined source snapshot. A second checkout at the same source revision made the requests independent.

### What warrants a second pair of eyes

Review the normal and nonlocal visitor return values. A quoted multi-value packet and a zero-value packet must stay distinguishable across a nested callback.

### What should be done in the future

Read both complete verdicts and the timing evidence before accepting a default or closing the review.

### Code review instructions

Read scripts/46-visitor.lisp and the observers in 46-visitor.mjs. See sources/15-scheme-publication.md, sources/24-transfer-review.md and the slot study for independent evidence.

### Technical details

```sh
npm run -s gate -- link ttmp/2026/12/15/CTK-CL-RET5--review-native-runtime-and-compiler-toolkit-reuse/gate/77-visitor.ts && CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base ff32cdc --no-supersede --suites cl/visitor-sbcl,cl/visitor-resume; npm run -s gate -- unlink 77-visitor.local.ts
npm run -s gate -- link ttmp/2026/12/15/CTK-CL-RET5--review-native-runtime-and-compiler-toolkit-reuse/gate/87-review.ts && npm run -s gate -- plan test --base ff32cdc --also cl/flow-probe | sed -n '1,20p;/cl\/visitor/p;/cl\/flow-probe/p;/cl\/ansi-control/p'; npm run -s gate -- unlink 87-review.local.ts; git status --short
npm run -s gate -- plan checkpoint --base ff32cdc --also test/packages/toolkit,typecheck/packages/toolkit && ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate checkpoint --base ff32cdc --no-supersede --also test/packages/toolkit,typecheck/packages/toolkit
bash ttmp/2026/12/15/CTK-CL-RET5--review-native-runtime-and-compiler-toolkit-reuse/scripts/48-replay.sh
```

## Step 7 — Repeat the paired experiment in a quieter group

The two changes make a consistent difference against the original native interface. The measurement does not support a general change of default. This step records the small numeric exception and the inconvenient cases alongside the improvements.

### Prompt Context

Continuing the request in Step 1.

### What I did

Committed `f56cd4e` with the initial timing analysis and the combined replay. Checked the 155-item r8054 verdict. Collected r8212 and reran the audit over all 200 repeat rows. Added both paired experiments, the six-engine comparison and the separate client decisions to the design.

### Why

A current timing reservation cannot reproduce another reservation's frequency or neighboring jobs. Comparing each alternative against the matching controls inside each reservation is more convincing than dividing old medians by new ones.

### What worked

r8212 measured on CPU 15 for 47 seconds after a queue wait. Its neighbors peaked at 0.3%. Combined / all measured 0.6161 for wall time and 0.6162 for CPU time. Every paired wall trial favored the combined variant. Combined / VM was 1.6919 with three wins out of 40. The raw output retains a high visitor outlier for input projection alone.

### What didn't work

The first staged whitespace check for `f56cd4e` reported `sources/44-summary.txt:63: new blank line at EOF.` Removed the trailing empty line and repeated the check. No result was filtered or edited for performance.

### What I learned

The parser's logical services and the number of output words did not change. Removing redundant native transitions cannot eliminate the remaining 96,006 invocations or 114,182 outgoing words in one measured batch.

### What was tricky to build

The previous Lisp slot assignment was the distinct map. Comparing its sparse assignment to the older Scheme method would overstate a cross-client benefit. The guide now gives the local cost of both comparisons explicitly.

### What warrants a second pair of eyes

Check the pairing order, the CPU group readings and the interpretation of numeric results within a percent of parity. Do not use a single numeric median as a compiler-wide claim.

### What should be done in the future

Finish the reached repository checkpoint. Record any new failures independently of the historical Lisp replay.

### Code review instructions

Compare 47-repeat.txt, 47-paired.txt and 44-summary.txt to the table in the guide. See the raw JSONL and CPU state files for each reservation.

### Technical details

```sh
npm run -s gate -- link ttmp/2026/12/15/CTK-CL-RET5--review-native-runtime-and-compiler-toolkit-reuse/gate/76-exchange.ts && PATH="/tmp/ctk-cl-ret5-review/ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet:$(dirname "$(command -v node)"):/usr/local/bin:/usr/bin:/bin" OUT=/tmp/ctk-cl-ret5-review/ttmp/2026/12/15/CTK-CL-RET5--review-native-runtime-and-compiler-toolkit-reuse/sources tools/bench/uu.sh ret5-repeat; npm run -s gate -- unlink 76-exchange.local.ts
python3 ttmp/2026/12/15/CTK-CL-RET5--review-native-runtime-and-compiler-toolkit-reuse/scripts/47-paired.py ret5-repeat > ttmp/2026/12/15/CTK-CL-RET5--review-native-runtime-and-compiler-toolkit-reuse/sources/47-repeat.txt
git diff --cached --check
```

## Step 8 — Review the cross-host verdict and publish the measurements

This closes the fifth retrospective. The application, Mid and Run trees of the verdict commit `7a2a98a` and the latest evidence commit `d1665c3` are identical. The implementation keeps the VM default, sparse placement and both exchange changes.

### Prompt Context

Continuing the request in Step 1.

### What I did

Checked the checkpoint log, repeated the three offline summaries, updated the guide, uploaded the measured results and the Scheme, transport and allocation studies together, verified the listing, wrote the technical chapter and pushed the explicitly staged note to go-go-parc. Closed the review with docmgr.

### Why

The earlier 155-item replay verifies the Lisp research exercises. The shared Mid changes also affect clients outside the Lisp workspaces. Their checkpoint is a distinct requirement.

### What worked

r7994 passed tree `59e2805933770bff` with 2,655 items, 2,638 executed and 17 prior proofs. The two architectures each passed 686 Common Lisp, 105 Scheme and 23 Run cases per mode. The native spec counts and skips are recorded in the design. The vault's main ref was verified at `8396e3a2e347df3e8284721d2f9927c95dec4e67`. Docmgr reported `All checks passed`.

### What didn't work

The final ARM64 Wasm suite waited for a reservation while active single-core jobs were charged for measured capacity. The initial near-zero estimate was not a reliable indication of wait time. There was no failed verdict. Gate printed `after 248:02` including queue time.

### What I learned

A measured improvement in the transfer protocol and 40 paired wins against the old implementation still leave only three wins against the VM. The next review needs to distinguish code generation cost from execution and account for which functions produce useful machine work.

### What was tricky to build

The two assignments must be compared with the prior policy of each client. I retained the Lisp cost increase and the real Scheme improvement in the article.

### What warrants a second pair of eyes

Check the input-demand proof if any new implementation ends a binding scope within uninterrupted native code. Confirm that the capacity and transfer observations are never conflated.

### What should be done in the future

CL-017 covers application loading, deployment and foreign operations. CL-018 qualifies live sessions and independent systems. A further review should measure lowering and linking per unit.

### Code review instructions

Start at `sources/ret5-checkpoint.txt` and `sources/ret5-replay.txt`. Follow the guide's three linked studies and the vault publication in the index.

### Technical details

```sh
npm run -s gate -- plan checkpoint --base ff32cdc --also test/packages/toolkit,typecheck/packages/toolkit && ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate checkpoint --base ff32cdc --no-supersede --also test/packages/toolkit,typecheck/packages/toolkit
git diff --stat 7a2a98a..HEAD -- apps packages tools
(cd ttmp/2026/12/15/CTK-CL-RET5--review-native-runtime-and-compiler-toolkit-reuse && python3 scripts/13-root-summary.py sources/14-scheme-roots-direct.txt sources/14-scheme-roots-checked.txt && python3 scripts/23-summary.py && python3 scripts/47-paired.py ret5-repeat)
remarquee upload bundle /tmp/ctk-cl-ret5-review/ttmp/2026/12/15/CTK-CL-RET5--review-native-runtime-and-compiler-toolkit-reuse/design-doc/01-reviewing-native-call-boundaries-across-common-lisp-and-scheme.md /tmp/ctk-cl-ret5-review/ttmp/2026/12/15/CTK-CL-RET5--review-native-runtime-and-compiler-toolkit-reuse/sources/15-scheme-publication.md /tmp/ctk-cl-ret5-review/ttmp/2026/12/15/CTK-CL-RET5--review-native-runtime-and-compiler-toolkit-reuse/sources/24-transfer-review.md /tmp/ctk-cl-ret5-review/ttmp/2026/12/15/CTK-CL-RET5--review-native-runtime-and-compiler-toolkit-reuse/sources/37-stable-homes.md --name "CTK-CL-RET5 Native call boundaries in Lisp and Scheme with measured decisions" --remote-dir "/ai/2026/12/16/Compiler-Toolkit/Common-Lisp" --latex-header-file ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/03-wrapping.tex --toc-depth 2 --non-interactive
remarquee cloud ls /ai/2026/12/16/Compiler-Toolkit/Common-Lisp | grep CTK-CL-RET5
docmgr task check --ticket CTK-CL-RET5 --id tgcp && docmgr doc relate --ticket CTK-CL-RET5 --file-note "apps/common-lisp/src/world/native-transfer.ts:Backward region input analysis and direct service requests" --file-note "packages/mid/src/opt/slots.ts:Stable assignment for Scheme roots and Lisp lexicals" --file-note "packages/mid/src/functions.ts:Shared interpretation of function references" --file-note "packages/run/src/native/snapshot.ts:Owned ranges from persistent guest memory" && docmgr ticket close --ticket CTK-CL-RET5 --changelog-entry "Both publication studies, stable placement, transfers and tail references completed. r8054 passed 155 items and r7994 passed 2,655. Delivered the expanded guide with the three technical studies. Vault report 8396e3a pushed." && docmgr doctor --ticket CTK-CL-RET5 --stale-after 30
```
