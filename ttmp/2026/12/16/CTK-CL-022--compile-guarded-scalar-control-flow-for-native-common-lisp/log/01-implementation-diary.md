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
