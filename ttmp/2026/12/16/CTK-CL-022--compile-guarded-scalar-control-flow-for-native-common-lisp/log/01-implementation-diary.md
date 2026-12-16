---
Title: Implementation diary
Ticket: CTK-CL-022
Status: active
Topics:
    - frontend
    - testing
DocType: log
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: Measure native service transfers and compile private arithmetic loops through Mid SSA.
LastUpdated: 2026-12-16T03:25:29.472440826-05:00
WhatFor: Guard exact arithmetic and retain a correct ordinary fallback for general Common Lisp.
WhenToUse: Review the proof of entry specialization or compare native compiler costs.
---

# Implementation diary

## Step 1 — Separate successful arithmetic from control transfers

The native backend can inline every arithmetic operation in a loop and still spend much of the execution time outside generated code. I counted both kinds of events before choosing the next optimization. A second spelling of the same computation supplied a useful control.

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

Created an isolated worktree at `1d36da4`, installed the locked workspace offline and created the ticket. Read the checked bytecode lowering, flow, specialization, transfer and activation interfaces. Added a Gate-only probe overriding `Native.extend` to request the existing `sites` node once, before the normal compiler consumes the same graph. Counted runtime requests after definition, excluding the top-level driver. Verified each full one-value result packet.

### Why

The previous native review reduced the work performed at a boundary. Reducing the number of boundaries requires identifying which operations stop generated code despite successful arithmetic.

### What worked

`6f9a6de0fabd9fb2` completed ten programs. The `incf` sum at n = 10 needed 104 requests, the `setq` variant 64 and the explicit `tagbody` 18. Each executed 31 fast calls with zero misses. Nested sums needed 559 requests. The mutation control called through CAR and must stay observable. See `sources/00-scalar.txt`. Columns are PC, incoming packet depth, effect initial, active slots, opcode, parameters, ordinary edges, possible transfers and inline operator. The three counts after the function index are reachable points, resumption PCs and frame words.

### What didn't work

An exploratory source search in `apps/common-lisp/src/library` reported `No such file or directory`. The first Gate probe below failed on tree `6e107c353b3ff578` with `TypeError: Cannot convert undefined to a BigInt` at `Inspect.extend` in `00-scalar.mjs:19:30`. The function name in bytecode is optional. Replaced its use with the test case name and repeated the same command.

### What I learned

`dotimes` expands into nested scopes, block and tagbody keys and local transfers. A guarded call has edges for possible condition transfers. They are essential to ordinary execution but are unreachable on a successful primitive-only path. The normal edge after a pure call and the exact local destination of a GO have different meanings.

### What was tricky to build

Macro expansion for LOOP itself caused another compilation. The observation window for runtime counters starts after DEFUN completes.

### What warrants a second pair of eyes

Check PC 12 through 18, 33, 47 and 51 of triangle. Check the scope markers and ordinary branch directions. Compare the 31 inline calls against the 104 observed requests.

### What should be done in the future

Choose a proof that excludes observable writes on a failed attempt, reuse the existing guarded arithmetic and lower local control through Mid.

### Code review instructions

Read `scripts/00-cases.mjs`, `scripts/00-scalar.mjs` and `gate/50-scalar.ts` with `apps/common-lisp/src/world/native-flow.ts`.

### Technical details

```sh
git worktree add -b ctk-cl/022-regions /tmp/ctk-cl-022-regions 1d36da4
cd /tmp/ctk-cl-022-regions
npm ci --offline
docmgr ticket create --ticket CTK-CL-022 --title "Compile guarded scalar control flow for native Common Lisp" --topics frontend,testing && docmgr doc add --ticket CTK-CL-022 --doc-type design-doc --title "Compiling complete arithmetic loops with guarded native regions" && docmgr doc add --ticket CTK-CL-022 --doc-type log --title "Implementation diary"
docmgr task add --ticket CTK-CL-022 --text 'Inspect real loop expansions, service requests, native instruction maps and source checksums' && docmgr task add --ticket CTK-CL-022 --text 'Specify the supported control flow, guard placement, proof checks, measurements and handoff to the runtime' && docmgr task add --ticket CTK-CL-022 --text 'Implement guarded control flow using toolkit and Mid primitives with an inspectable selection policy' && docmgr task add --ticket CTK-CL-022 --text 'Exercise positive cases, invalid proofs, late guard failure and ordinary effects on both targets' && docmgr task add --ticket CTK-CL-022 --text 'Measure against the VM, current native and SBCL with isolated uu timing and publish the report'
npm run -s gate -- link ttmp/2026/12/16/CTK-CL-022--compile-guarded-scalar-control-flow-for-native-common-lisp/gate/50-scalar.ts && CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base 1d36da4 --no-supersede --also cl/scalar-probe --suites cl/scalar-probe; npm run -s gate -- unlink 50-scalar.local.ts
```

## Step 2 — Exercise nested SSA and choose a private execution domain

The expansion census landed as `4a243f8`. I used a small generated function to check whether the existing Mid SSA builder can be confined to one region of a non-SSA dispatcher. A failed guard exits to an ordinary label and a successful exit supplies one value to the outer commit label. That is the construction the Lisp task requires.

### Prompt Context

Continuing the request in Step 1.

### What I did

Read MidControl, SsaBuilder and VariableSsa. Verified the internal edge registration and outer fallback with `01-ssa.mjs`. Repeated the experiment at the scale of a complete character-code scan. Documented the input domain, chooser timing, structural proof, two exits, rollback reasoning and test strategy. Linked the implementation sources, checked docmgr and uploaded the guide to reMarkable before touching the compiler.

### Why

A private SSA calculation is easier to abandon safely than a partially published activation. Existing stack shape facts establish packet depth but not packet width. Both properties must be known for a private local return.

### What worked

Tree `fd43a60874085aa6` returned 45 for ten terms and −1 after a deliberately late guard, with 0 on the empty input. Tree `0ac66eabd1b81345` verified the same construction over 1,114,112 terms and returned 620,622,217,216. A forced guard failure after 1,114,111 successful additions took the ordinary exit. The cloud list verified the uploaded guide.

### What didn't work

Exploration using `rg -n 'class VariableSsa|^  (read|write|seal|resolve)\\(' packages/toolkit/src/*ssa*.ts` and `rg 'function install|invoke\\(|export ' packages/run/src/*window*` encountered zsh's `no matches found` for the flat directory globs. Recursive search found `std/ssa.ts` and `native/window.ts`. The Gate experiments themselves both passed.

### What I learned

A private SSA builder can adopt the fallback block. An ordinary control object can emit the final publication jump. Neither requires changes to the toolkit.

### What was tricky to build

The synchronous leaf must not retain control indefinitely when an input has a backward jump but no progress. Use a finite count of backward transfers and take the ordinary path at exhaustion. The scale probe justifies the initial bound. The budget applies per attempt.

### What warrants a second pair of eyes

Keep every successful transfer inside the private graph until completion. The ordinary entry may not observe any tentative lexical or packet write.

### What should be done in the future

Implement analysis at the site stage, validate the summary at the lowering boundary and test actual guarded arithmetic in emitted code.

### Code review instructions

Read `scripts/01-ssa.mjs`, `sources/01-scale.txt` and sections 3 through 7 of the implementation guide.

### Technical details

```sh
npm run -s gate -- link ttmp/2026/12/16/CTK-CL-022--compile-guarded-scalar-control-flow-for-native-common-lisp/gate/51-ssa.ts && CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base 1d36da4 --no-supersede --also cl/scalar-ssa --suites cl/scalar-ssa; npm run -s gate -- unlink 51-ssa.local.ts
npm run -s gate -- link ttmp/2026/12/16/CTK-CL-022--compile-guarded-scalar-control-flow-for-native-common-lisp/gate/51-ssa.ts && CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base 1d36da4 --no-supersede --also cl/scalar-ssa --suites cl/scalar-ssa; npm run -s gate -- unlink 51-ssa.local.ts
docmgr task check --ticket CTK-CL-022 --id pecs && docmgr doc relate --doc ttmp/2026/12/16/CTK-CL-022--compile-guarded-scalar-control-flow-for-native-common-lisp/design-doc/01-compiling-complete-arithmetic-loops-with-guarded-native-regions.md --file-note "apps/common-lisp/src/world/bytecode.ts:Checked packet and scope control" --file-note "apps/common-lisp/src/world/native-flow.ts:Direct and nonlocal edges" --file-note "apps/common-lisp/src/world/native-sites.ts:Policy invocation and validation" --file-note "apps/common-lisp/src/world/native-mid.ts:Guarded word arithmetic and resumable dispatch" --file-note "apps/common-lisp/src/world/native-transfer.ts:Frame projection" --file-note "packages/mid/src/control.ts:Open labels and branch edges" --file-note "packages/mid/src/ssa.ts:Translation of lexical locations into SSA" --file-note "packages/toolkit/src/std/ssa.ts:Sealed SSA construction" && docmgr doctor --ticket CTK-CL-022
remarquee upload bundle /tmp/ctk-cl-022-regions/ttmp/2026/12/16/CTK-CL-022--compile-guarded-scalar-control-flow-for-native-common-lisp/design-doc/01-compiling-complete-arithmetic-loops-with-guarded-native-regions.md --name "CTK-CL-022 Compiling arithmetic loops as guarded native regions" --remote-dir "/ai/2026/12/16/Compiler-Toolkit/Common-Lisp" --latex-header-file ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/03-wrapping.tex --toc-depth 2 --non-interactive
remarquee cloud ls /ai/2026/12/16/Compiler-Toolkit/Common-Lisp | grep 022
```

## Step 3 — Compile lexical control to a bounded private Mid graph

The proof probe landed in `fab85eb` after the initial guide. I reused the verified bytecode maps, arithmetic guards, Mid control builder and existing native dispatcher. I exercised the result through both the native window and the independent WebAssembly linker.

### Prompt Context

Continuing the request in Step 1.

### What I did

- Factored operator recognition and arithmetic emission into `native-arithmetic.ts`. Shared the evaluated-callee and original-primitive test with ordinary inline calls.
- Tracked the width of each incoming value packet through normal edges and exact local transfers, discarding candidates with ambiguous results, boxed locations or visible state. Offered a detached loop summary and reconstructed the private plan at the replacement boundary.
- Generated tentative values with Mid `SsaBuilder`. Carried a backward-edge allowance in SSA. On a miss, took the original entry. On success, published the actual lexical slots and one complete result packet.
- Updated the application reference and separated the old scalar probe from an assertion on the optimized entries. Added eleven checks covering both linkers, service rejection, alternate plans, redefinition, tracing, exhaustion, bad evidence and restored deployments.

### Why

A change in the number of calls crossing the host boundary is a direct and measurable property. Arithmetic was already inline. The durable improvement must come from avoiding repeated scope and transfer services while preserving real effects.

### What worked

The first integrated [request census](../sources/02-integrated.txt) showed one invocation in each of nine eligible functions and 146 requests in the store control at n = 10. With the original control pinned, both census variants passed on `bb3e539d781e9b17`. [Eleven checks in both modes](../sources/02-coverage.txt) and the type check passed on `6cb2d41eadf47fad`. The full code-space descent succeeded and the next count and a conditional self-loop both handed off at entry.

### What didn't work

The first `cl/regions` request on `9beefd4be2d0ca63` exhausted Node with `FATAL ERROR: Ineffective mark-compacts near heap limit Allocation failed - JavaScript heap out of memory`. My replacement for + used INCF on the invocation counter. The place expander lowers that form to + and thus invoked the replacement recursively. I changed the update to SETQ and 1+. The next request on `f9af4f41825ab597` passed ten tests and reported `The validation function is expected to return "true". Received false`. The observed error was `Error: definitions.lisp:0: ordinary path is observable`. Machine.drive attached source context and preserved the original exception as the cause. The test now checks that identity. See [first](../sources/02-reflexive.txt) and [second](../sources/02-miss.txt) logs. The `cl022-proof` command below was issued three times with the edits between invocations.

### What I learned

A selected private loop can coexist with a controller that declines ordinary call guards. The first entry has to request its own function cells even when the first ordinary operation is an unconditional service.

### What was tricky to build

Private table edges into the dispatcher never consume a private SSA variable. Success has to read all live assignments before the external jump. Keep logical binding numbers separate from reusable ABI lanes.

### What warrants a second pair of eyes

Review packet-prefix movement at GO and RETURN-FROM, overflow on each arithmetic step, and the exact set of operations admitted by planLoop. Check that re-entering PC zero cannot accidentally use previous scratch fields.

### What should be done in the future

Run both host architectures with the fixed Gate client, compare full workloads with an independent reference and retain the results of timed paired runs.

### Code review instructions

Start with the graph inspection test and the early return containing an evaluated addition prefix. Follow `native-sites.ts`, `native-loop.ts` and `native-mid.ts`, then inspect `native-transfer.ts` and the complete request census.

### Technical details

```sh
npm run -s gate -- link ttmp/2026/12/16/CTK-CL-022--compile-guarded-scalar-control-flow-for-native-common-lisp/gate/50-scalar.ts && CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base 1d36da4 --no-supersede --also cl/scalar-probe,typecheck/apps/common-lisp --suites cl/scalar-probe,typecheck/apps/common-lisp; npm run -s gate -- unlink 50-scalar.local.ts
npm run -s gate -- test --here --base 1d36da4 --no-supersede
npm run -s gate -- link ttmp/2026/12/16/CTK-CL-022--compile-guarded-scalar-control-flow-for-native-common-lisp/gate/52-regions.ts && CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base 1d36da4 --no-supersede --also cl/regions,typecheck/apps/common-lisp --suites cl/regions,typecheck/apps/common-lisp; npm run -s gate -- unlink 52-regions.local.ts
npm run -s gate -- link ttmp/2026/12/16/CTK-CL-022--compile-guarded-scalar-control-flow-for-native-common-lisp/gate/50-scalar.ts && CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base 1d36da4 --no-supersede --also cl/scalar-probe,cl/scalar-lowered --suites cl/scalar-probe,cl/scalar-lowered; npm run -s gate -- unlink 50-scalar.local.ts
docmgr task check --ticket CTK-CL-022 --id gctm
```

## Step 4 — Extend the existing CTK and SBCL workers to measure complete deployed functions

The implementation is in `462e514`. I combined the diagnostic and evidence fixes at `f7a7ac1`, opened a separate checkpoint worktree, and tested the measurement path without timing.

### Prompt Context

Continuing the request in Step 1.

### What I did

- Preserved the first app check on `1a658fc38ac5134c`. That tree ran the 812 existing cases in both modes before the new eleven cases were added. Requested the complete revised application, workbench and historical studies separately.
- Reused CL-016's process protocol and calibration, now exposing the source, independent checksum callback and calibrated request to both experiments. Replaced the private V8 field serialization with the real compiled-file codec from CL-017. Original CL-016 file sizes remain historical.
- Included the original AFFINE-NORM case, a second equivalent local program, an integer line raster, a nested simplex sum, a parallel recurrence, a final-iteration promotion and a heap-write control. Six execution policies compare VM, ordinary guards, loops, deferred compilation, baseline Mid and SBCL.

### Why

Each measurement needs to distinguish the incremental compiler cost, time in the linked target and the number of service requests. The visible write and user call must not be optimized merely to make the measured code faster.

### What worked

[First complete probe](../sources/03-paired.txt) on `b6770530dfb10993` passed every unclocked request including SBCL. The two norm functions both returned 11,184,896 at 256. The local expression went from 1,798 invocations to one. The call through AFFINE-NORM stayed at 2,054. The nested loop went from 197,894 invocations to one. These counts are observations, not timing claims.

### What didn't work

The first remote combined command printed `gate: 87-review.local.ts: suite cl/native-paired: declared already (in 64-paired.local.ts); a later file changes it with suite.replace`. The older historical replay still had the aggregate suite linked in that checkout. Its submission was already independent. I separated the next measurement checkout so its local files could not overlap.

### What I learned

The late-guard control must start with a fixnum. Subtracting from a literal beyond the fixnum boundary would have tested immediate rejection. Subtract n−1 from the greatest positive fixnum, then add one n times.

### What was tricky to build

The paired worker module used to execute the whole CL-016 run on import. Moving the driver under its main guard permits both workloads to use one subprocess implementation and an identical reporting protocol.

### What warrants a second pair of eyes

Check the independent formulas and the exact number of calls in the separately calibrated batch. The instrumented profiles run in other processes.

### What should be done in the future

Repeat the legacy and new workers through the independent client. Only after the unclocked correctness request passes, submit the isolated uu measurement.

### Code review instructions

Compare `03-workload.lisp` and `03-paired.py` with `41-ctk.mjs`. A grep for CHECK in the probe pairs each source with the worker's observed answers and native counters.

### Technical details

```sh
git merge --no-ff a8b1d1a -m 'Use verified native frame diagnostics and the corrected Gate client for loop qualification'
git worktree add -b ctk-cl/022-qualify /tmp/ctk-cl-022-qualify HEAD && cd /tmp/ctk-cl-022-qualify && npm ci --offline --no-fund --no-audit
npm run -s gate -- plan checkpoint --base a8b1d1a >ttmp/2026/12/16/CTK-CL-022--compile-guarded-scalar-control-flow-for-native-common-lisp/sources/cl022-plan.txt && ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate checkpoint --base a8b1d1a --no-supersede
bash ttmp/2026/12/15/CTK-CL-RET5--review-native-runtime-and-compiler-toolkit-reuse/scripts/48-replay.sh a8b1d1a
npm run -s gate -- link ttmp/2026/12/16/CTK-CL-022--compile-guarded-scalar-control-flow-for-native-common-lisp/gate/53-paired.ts && CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base a8b1d1a --no-supersede --also cl/region-paired --suites cl/region-paired; npm run -s gate -- unlink 53-paired.local.ts
npm run -s gate -- link ttmp/2026/12/16/CTK-CL-022--compile-guarded-scalar-control-flow-for-native-common-lisp/gate/50-scalar.ts && npm run -s gate -- link ttmp/2026/12/16/CTK-CL-022--compile-guarded-scalar-control-flow-for-native-common-lisp/gate/52-regions.ts && npm run -s gate -- link ttmp/2026/12/15/CTK-CL-016--general-common-lisp-native-compilation/gate/64-paired.ts && npm run -s gate -- link ttmp/2026/12/16/CTK-CL-022--compile-guarded-scalar-control-flow-for-native-common-lisp/gate/53-paired.ts && ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate test --base a8b1d1a --no-supersede --also cl/regions,cl/native-paired,cl/region-paired,cl/scalar-probe,cl/scalar-lowered --suites cl/regions,cl/native-paired,cl/region-paired,cl/scalar-probe,cl/scalar-lowered; npm run -s gate -- unlink 53-paired.local.ts; npm run -s gate -- unlink 64-paired.local.ts; npm run -s gate -- unlink 52-regions.local.ts; npm run -s gate -- unlink 50-scalar.local.ts
```

## Step 5 — Compare deployed programs and inspect every signed overflow decision in a finite domain

The workload implementation is `8599848`. The [workload replay](../sources/cl022-cross2.txt) and the independent branch checkpoint passed. I collected two full timing rotations on uu and then exercised the machine arithmetic near both signed limits on each hardware worker and the portable WebAssembly link.

The timing result depends on a specific proof. A loop that calls a helper, performs a visible store or needs exact promotion cannot sustain the observed gain of the eligible nested loop.

### Prompt Context

Continuing the request in Step 1.

### What I did

- Kept all 928 rows, machine conditions and a reduction for each of r9877 and r9883. Used [an independent checksum and phase checker](../scripts/04-summary.py) to replay the two rotations.
- Reviewed the program through the compiler and execution phases, measuring first-use and steady costs separately. Calculated ordered payback ranges including the additional eager load.
- Added the signed campaign to the design and uploaded that revision. Implemented 8,670 exact integer and branch cases, ran the existing VM, standard native, baseline WebAssembly and ordinary native deployments, and compared SBCL on the same source.

### Why

The first rotation had between 2.5% and 9.1% activity on the other CPUs in the cache group. The repeat was quieter. The timing data leaves most signed edge cases untested. An explicit check against exact host arithmetic can also tell whether the optimized path was taken when a partial result requires promotion.

### What worked

r9700 ran all 370 checkpoint items, including 823 application tests in each mode on both machines. r9706 passed all 155 historical items. r9848 passed six workload items. In r9883 the inline norm at length 256 took 5.024 µs compared with 2,842.84 µs on the ordinary path. The helper version remained around 4 milliseconds. Local tree 485f0bc44e2c3f8e passed both checks. r10172 executed three fresh jobs. Every combination of hardware, checks and optimized link saw 6,315 private completions and 2,355 misses. Both returned values agreed with SBCL and the mathematical model.

### What didn't work

I attempted to select the second reduction output through global string replacement in the command. That changed the ticket slug as well. The command `python3 ttmp/2026/12/16/CTK-CL-022--compile-repeat-scalar-control-flow-for-native-common-lisp/scripts/04-summary.py ttmp/2026/12/16/CTK-CL-022--compile-guarded-scalar-control-flow-for-native-common-lisp/sources/cl022-repeat.jsonl >ttmp/2026/12/16/CTK-CL-022--compile-repeat-scalar-control-flow-for-native-common-lisp/sources/04-repeat.tsv` failed during redirection with `zsh:1: no such file or directory: ttmp/2026/12/16/CTK-CL-022--compile-repeat-scalar-control-flow-for-native-common-lisp/sources/04-repeat.tsv`. I restored the ticket slug and changed only the filename, then diffed both archived outputs against regenerated results.

### What I learned

Changing the inline norm from 1 to 256 inputs changed steady combined time from 3.24 to 5.02 µs. The one-element SBCL case took about 16 ns. A per-call floor remains visible even when the full loop completes inside one request.

### What was tricky to build

Doubling a tagged operand before signed multiplication is already implicit in its representation. The critical boundary is the high 64-bit half relative to the sign of the lower half. The signed campaign checks both asymmetrical limits and uses exact partial values, including a product whose last operand is zero.

### What warrants a second pair of eyes

Check the order of the 52 worker records, whether the setup difference is paired within orders, and that the counts of misses are derived from each executed partial operation. The held helper is essential to the interpretation.

### What should be done in the future

Publish the implementation review. Preserve the helper and visible-store cases for future work on calls and effects.

### Code review instructions

Read sections 6–8 of the guide. Run the stored auditors on both sets of measurements. The hardware counts and the three-job verdict are linked from the boundary results.

### Technical details

```sh
git worktree add -b ctk-cl/022-measure /tmp/ctk-cl-022-measure 8599848 && cd /tmp/ctk-cl-022-measure && npm ci --offline --no-fund --no-audit
npm run -s gate -- link ttmp/2026/12/16/CTK-CL-022--compile-guarded-scalar-control-flow-for-native-common-lisp/gate/50-scalar.ts && npm run -s gate -- link ttmp/2026/12/16/CTK-CL-022--compile-guarded-scalar-control-flow-for-native-common-lisp/gate/52-regions.ts && npm run -s gate -- link ttmp/2026/12/15/CTK-CL-016--general-common-lisp-native-compilation/gate/64-paired.ts && npm run -s gate -- link ttmp/2026/12/16/CTK-CL-022--compile-guarded-scalar-control-flow-for-native-common-lisp/gate/53-paired.ts && ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate test --base a8b1d1a --no-supersede --also cl/regions,cl/native-paired,cl/region-paired,cl/scalar-probe,cl/scalar-lowered --suites cl/regions,cl/native-paired,cl/region-paired,cl/scalar-probe,cl/scalar-lowered; npm run -s gate -- unlink 53-paired.local.ts; npm run -s gate -- unlink 64-paired.local.ts; npm run -s gate -- unlink 52-regions.local.ts; npm run -s gate -- unlink 50-scalar.local.ts
npm run -s gate -- plan checkpoint --base a8b1d1a >ttmp/2026/12/16/CTK-CL-022--compile-guarded-scalar-control-flow-for-native-common-lisp/sources/cl022-plan.txt && ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate checkpoint --base a8b1d1a --no-supersede
bash ttmp/2026/12/15/CTK-CL-RET5--review-native-runtime-and-compiler-toolkit-reuse/scripts/48-replay.sh a8b1d1a
npm run -s gate -- link ttmp/2026/12/16/CTK-CL-022--compile-guarded-scalar-control-flow-for-native-common-lisp/gate/53-paired.ts && PATH="/tmp/ctk-cl-022-measure/ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet:$(dirname "$(command -v node)"):/usr/local/bin:/usr/bin:/bin" OUT=/tmp/ctk-cl-022-measure/ttmp/2026/12/16/CTK-CL-022--compile-guarded-scalar-control-flow-for-native-common-lisp/sources tools/bench/uu.sh cl022-guarded; npm run -s gate -- unlink 53-paired.local.ts
python3 ttmp/2026/12/16/CTK-CL-022--compile-guarded-scalar-control-flow-for-native-common-lisp/scripts/04-summary.py >ttmp/2026/12/16/CTK-CL-022--compile-guarded-scalar-control-flow-for-native-common-lisp/sources/04-guarded.tsv && head -n1 ttmp/2026/12/16/CTK-CL-022--compile-guarded-scalar-control-flow-for-native-common-lisp/sources/04-guarded.tsv && grep '^repay' ttmp/2026/12/16/CTK-CL-022--compile-guarded-scalar-control-flow-for-native-common-lisp/sources/04-guarded.tsv|grep ordinary |cut -c1-168
npm run -s gate -- link ttmp/2026/12/16/CTK-CL-022--compile-guarded-scalar-control-flow-for-native-common-lisp/gate/53-paired.ts && PATH="/tmp/ctk-cl-022-measure/ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet:$(dirname "$(command -v node)"):/usr/local/bin:/usr/bin:/bin" OUT=/tmp/ctk-cl-022-measure/ttmp/2026/12/16/CTK-CL-022--compile-guarded-scalar-control-flow-for-native-common-lisp/sources tools/bench/uu.sh cl022-repeat; npm run -s gate -- unlink 53-paired.local.ts
cp /tmp/ctk-cl-022-measure/ttmp/2026/12/16/CTK-CL-022--compile-guarded-scalar-control-flow-for-native-common-lisp/sources/cl022-repeat.* ttmp/2026/12/16/CTK-CL-022--compile-guarded-scalar-control-flow-for-native-common-lisp/sources/ && sed -i -E 's/[[:blank:]]+$//' ttmp/2026/12/16/CTK-CL-022--compile-guarded-scalar-control-flow-for-native-common-lisp/sources/cl022-{repeat,guarded}.state.txt && python3 ttmp/2026/12/16/CTK-CL-022--compile-guarded-scalar-control-flow-for-native-common-lisp/scripts/04-summary.py ttmp/2026/12/16/CTK-CL-022--compile-guarded-scalar-control-flow-for-native-common-lisp/sources/cl022-repeat.jsonl >ttmp/2026/12/16/CTK-CL-022--compile-guarded-scalar-control-flow-for-native-common-lisp/sources/04-repeat.tsv && head -n1 ttmp/2026/12/16/CTK-CL-022--compile-guarded-scalar-control-flow-for-native-common-lisp/sources/04-repeat.tsv && grep '^repay' ttmp/2026/12/16/CTK-CL-022--compile-guarded-scalar-control-flow-for-native-common-lisp/sources/04-repeat.tsv|grep ordinary |cut -c1-168
set -o pipefail;for k in guarded repeat;do python3 ttmp/2026/12/16/CTK-CL-022--compile-guarded-scalar-control-flow-for-native-common-lisp/scripts/04-summary.py ttmp/2026/12/16/CTK-CL-022--compile-guarded-scalar-control-flow-for-native-common-lisp/sources/cl022-$k.jsonl | diff -u ttmp/2026/12/16/CTK-CL-022--compile-guarded-scalar-control-flow-for-native-common-lisp/sources/04-$k.tsv - || break;done
remarquee upload bundle /tmp/ctk-cl-022-regions/ttmp/2026/12/16/CTK-CL-022--compile-guarded-scalar-control-flow-for-native-common-lisp/design-doc/01-compiling-complete-arithmetic-loops-with-guarded-native-regions.md --name "CTK-CL-022 Guarded loop implementation and independent signed arithmetic campaign" --remote-dir "/ai/2026/12/16/Compiler-Toolkit/Common-Lisp" --latex-header-file ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/03-wrapping.tex --toc-depth 2 --non-interactive
npm run -s gate -- link ttmp/2026/12/16/CTK-CL-022--compile-guarded-scalar-control-flow-for-native-common-lisp/gate/54-edges.ts && CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base a8b1d1a --no-supersede --also cl/loop-edges,cl/loop-edges-sbcl --suites cl/loop-edges,cl/loop-edges-sbcl; npm run -s gate -- unlink 54-edges.local.ts
npm run -s gate -- link ttmp/2026/12/16/CTK-CL-022--compile-guarded-scalar-control-flow-for-native-common-lisp/gate/54-edges.ts && ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate test --base a8b1d1a --no-supersede --also cl/loop-edges,cl/loop-edges-sbcl --suites cl/loop-edges,cl/loop-edges-sbcl; npm run -s gate -- unlink 54-edges.local.ts
set -o pipefail;for profile in x64 arm64 sbcl;do case "$profile" in sbcl) job=cl/loop-edges-sbcl@x64;; *) job=cl/loop-edges@$profile;;esac;ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate log r10172 "$job" --tail 18 |sed -E 's/[[:blank:]]+$//' >ttmp/2026/12/16/CTK-CL-022--compile-guarded-scalar-control-flow-for-native-common-lisp/sources/05-"$profile".txt || exit 1;done
python3 ttmp/2026/12/16/CTK-CL-022--compile-guarded-scalar-control-flow-for-native-common-lisp/scripts/05-audit.py >ttmp/2026/12/16/CTK-CL-022--compile-guarded-scalar-control-flow-for-native-common-lisp/sources/05-audit.txt && cat ttmp/2026/12/16/CTK-CL-022--compile-guarded-scalar-control-flow-for-native-common-lisp/sources/05-audit.txt
```

## Step 6 — Publish the measured scope of the optimization

Commit `c438aa2` preserves the two measurements and the signed edge campaign. I published the [project chapter](https://github.com/go-go-golems/go-go-parc/blob/main/Projects/2026/12/16/PROJECT%20REPORT%20-%20CTK-CL-022%20-%20Compiling%20Common%20Lisp%20loops%20as%20guarded%20native%20control%20flow.md) and checked the remote branch at `2bcb116faaa4a48fbed4070b3a29e553e0d015c7`. The updated implementation, edge coverage and timing PDF appears in the Common Lisp collection on reMarkable.

### Prompt Context

Continuing the request in Step 1.

### What I did

I gave the reader a complete call example, traced packet shapes through the graph, derived the signed arithmetic checks and compared two spellings of the same computation in the same file. I reduced the independent edge logs again with the instructions in the article.

### Why

Reporting both compile and execution work explains why choosing this pass for a short application is a separate question from recognizing an eligible loop.

### What worked

The two offline reductions reproduce the archived evidence. The paired crossing counts for the inline norm at width 256 against ordinary execution run from 29 to 85. Against the VM they run from 277 to 309.

### What didn't work

The inspection `head -40 ttmp/2026/12/16/CTK-CL-022--compile-guarded-scalar-control-flow-for-native-common-lisp/scripts/03-*.mjs` produced `zsh:1: no matches found: ttmp/2026/12/16/CTK-CL-022--compile-guarded-scalar-control-flow-for-native-common-lisp/scripts/03-*.mjs`. The rotation is Python. It uses the earlier CL-016 worker.

### What I learned

The alternative which only specializes arithmetic in a helper performs 256 successful computations for the helper and still needs 2,054 native entries into generated code. This is a worthwhile next experiment.

### What was tricky to build

The median for the paired combined-to-SBCL time ratio is 1.022 on the nested sum and 1,475 for the helper variant. Explaining both requires identifying the protocol for every call, including host-side integer extraction.

### What warrants a second pair of eyes

Check the live definition and primitive dependencies before trying to include a call in this optimization. A direct source substitution would break redefinition and tracing.

### What should be done in the future

Recheck the results in CTK-CL-023 alongside current storage, compiler, printer and entry behavior.

### Code review instructions

Start with `test/native-loop.test.ts`, then read the selection and publication points in `native-loop.ts` with the paired records in `sources/04-repeat.tsv`.

### Technical details

```sh
remarquee upload bundle /tmp/ctk-cl-022-regions/ttmp/2026/12/16/CTK-CL-022--compile-guarded-scalar-control-flow-for-native-common-lisp/design-doc/01-compiling-complete-arithmetic-loops-with-guarded-native-regions.md --name "CTK-CL-022 Guarded native loops - implementation, signed boundary checks and timing results" --remote-dir "/ai/2026/12/16/Compiler-Toolkit/Common-Lisp" --latex-header-file ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/03-wrapping.tex --toc-depth 2 --non-interactive
remarquee cloud ls /ai/2026/12/16/Compiler-Toolkit/Common-Lisp
python3 ttmp/2026/12/16/CTK-CL-022--compile-guarded-scalar-control-flow-for-native-common-lisp/scripts/05-audit.py | diff -u ttmp/2026/12/16/CTK-CL-022--compile-guarded-scalar-control-flow-for-native-common-lisp/sources/05-audit.txt -
test ! -e '../go-go-parc/Projects/2026/12/16/PROJECT REPORT - CTK-CL-022 - Compiling Common Lisp loops as guarded native control flow.md' && test -z "$(git -C ../go-go-parc log --oneline origin/main..HEAD)" && mkdir -p '../go-go-parc/Projects/2026/12/16' && mv ttmp/2026/12/16/CTK-CL-022--compile-guarded-scalar-control-flow-for-native-common-lisp/sources/article.md '../go-go-parc/Projects/2026/12/16/PROJECT REPORT - CTK-CL-022 - Compiling Common Lisp loops as guarded native control flow.md' && git -C ../go-go-parc add -- 'Projects/2026/12/16/PROJECT REPORT - CTK-CL-022 - Compiling Common Lisp loops as guarded native control flow.md' && git -C ../go-go-parc diff --cached --check -- 'Projects/2026/12/16/PROJECT REPORT - CTK-CL-022 - Compiling Common Lisp loops as guarded native control flow.md' && git -C ../go-go-parc commit -m 'Explain guarded Common Lisp loops, arithmetic proofs, execution costs and the remaining helper call problem' -- 'Projects/2026/12/16/PROJECT REPORT - CTK-CL-022 - Compiling Common Lisp loops as guarded native control flow.md' && git -C ../go-go-parc push origin main && git -C ../go-go-parc rev-parse HEAD && git -C ../go-go-parc ls-remote origin refs/heads/main
docmgr task check --ticket CTK-CL-022 --id 6qji && docmgr doc relate --ticket CTK-CL-022 --file-note "apps/common-lisp/src/world/native-loop.ts:Static proof and Mid emission for fixed shape control flow" --file-note "apps/common-lisp/src/world/native-arithmetic.ts:Checked arithmetic for speculative value computation" --file-note "apps/common-lisp/src/world/native.ts:Selection and observer timing" --file-note "apps/common-lisp/test/native-loop.test.ts:Execution guards, replay, packets and restored session tests" && docmgr ticket close --ticket CTK-CL-022 --changelog-entry "Implementation 462e514, measurement 8599848 and independent verification c438aa2. Verified r9700, r9706, r9848 and r10172 and measured r9877 and r9883. Guide and vault report 2bcb116 delivered. The helper call remains a measured limitation." && docmgr doctor --ticket CTK-CL-022 --stale-after 30
```
