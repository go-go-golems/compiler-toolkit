---
Title: Common Lisp research diary
Ticket: CTK-CL-001
Status: active
Topics:
    - backend
    - tooling
DocType: log
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://ttmp/2026/12/13/CTK-CL-001--port-common-lisp-to-compiler-toolkit/scripts/01-transfer.lisp
      Note: SBCL fixture and reference
    - Path: repo://ttmp/2026/12/13/CTK-CL-001--port-common-lisp-to-compiler-toolkit/scripts/02-lower.mjs
      Note: Typed control lowering
    - Path: repo://ttmp/2026/12/13/CTK-CL-001--port-common-lisp-to-compiler-toolkit/scripts/03-compare.mjs
      Note: Execution paths and negative controls
    - Path: repo://ttmp/2026/12/13/CTK-CL-001--port-common-lisp-to-compiler-toolkit/sources/observer-output.txt
      Note: Observed results, IR and counterexamples
ExternalSources: []
Summary: How a Common Lisp implementation could use CTK, with an executable transfer experiment compared to SBCL.
LastUpdated: 2026-12-13T17:05:14.388734733-05:00
WhatFor: ""
WhenToUse: ""
---

# Common Lisp research diary

## Step 1. Establish a falsifiable language boundary

I chose a program that forces the compiler to account separately for the number of returned values, for the current binding of a special variable and for the destination of a pending transfer. This is a useful early decision because it affects the shape of every call and cleanup, even when a particular user program is arithmetic.

### Prompt Context

**User prompt (verbatim)**

> Do you think we can stasrt an agent to research how to port scheme to ctk, and how to port common lisp. Two in depth documnts, textbook authoring style, references, experiments, etc...

> create a ticket and store scripts and experiments and design / analysis docs in the tickets. commit at appropriate intervals and keep a detailed diary as you work (using the diary format from the skill)

**Interpretation and intent** — This ticket owns the Common Lisp study. The Scheme ticket is independent. The reader should be able to choose a first implementation and identify where differences between the two languages preclude a shared frontend. The coordinator owns commits.

### What I did

Created `CTK-CL-001` with `docmgr ticket create` and added this log and a design document. I inspected the toolkit guide, the current Mid construction and control APIs, the native host protocol, the ticket gate examples and the [Common Lisp HyperSpec entry on UNWIND-PROTECT](https://www.lispworks.com/documentation/HyperSpec/Body/s_unwind.htm). Searched current ticket documents for Common Lisp and SBCL. The initial study began on `a4ece2a` with a concurrent JS refactor in progress.

### Why

A direct port of an existing Lisp implementation would confound compiler reuse with that implementation's native object model. A source fixture consumed by a real Common Lisp and lowered independently through Mid isolates the language obligations.

### What worked

`docmgr status --summary-only` identified the existing repository ticket root. `sbcl --version` returned `SBCL 2.2.9.debian`. The Mid interface exposes typed block arguments and a fixed result vector. The native runner accepts multiple results in its spec host protocol.

### What didn't work

The local search `rg -il 'Common Lisp|\bSBCL\b' ttmp --glob '*.md'` found no previous dedicated Common Lisp design before this ticket was created. No failed compiler runs at this stage.

### What I learned

A special binding established in a protected form must be gone by the time its enclosing cleanup runs. An outer binding must remain until control leaves its extent. The value of a regular cleanup is discarded, but an exit taken by the cleanup can replace the saved result and destination. Those observations need to be tested independently of arithmetic.

### What was tricky to build

The first design question was how to read an actual fixture without adding an incomplete general reader. The restricted experiment can ask SBCL to read the trusted fixture and emit its syntax in a small, explicit interchange format. The production design must own source positions, reader state and symbol identity.

### What warrants a second pair of eyes

Check that the cleanup replacement targets an outer catch still active at that point. Reusing a tag whose destination was already crossed during unwinding can put the example outside defined language behavior.

### What should be done in the future

Run the shared fixture against SBCL and actual Mid execution. Record both positive agreement and negative controls for incorrect lowering. Then specify the larger frontend in terms of compiler-owned identities and explicit runtime state.

### Code review instructions

Follow `packages/mid/src/program.ts`, `packages/mid/src/control.ts`, `packages/run/src/native/host.c` and the ticket experiment in that order. The design will distinguish observed behavior from proposed implementation.

### Technical details

All executable checks use the ticket's own gate script and a local `--here` request. Only the ticket files belong to this investigation. The worktree's other local gate configurations and concurrent source edits are independent.

### Initial capability probe

I linked `gate/72-cl.ts` with `npm run -s gate -- link ttmp/2026/12/13/CTK-CL-001--port-common-lisp-to-compiler-toolkit/gate`, then used `npm run -s gate -- test --here --base a4ece2a --suites cl/transfer --no-supersede`. The test used SBCL with both initialization files disabled and CTK's Mid builder to return the two integers 6 and 7. The output was `SBCL (6 7), Mid and Wasm agree`. The single gate item passed on tree `4dfe3d5430cbe060`. The small probe is preserved as `scripts/00-probe.mjs`. The original gate used its temporary name `03-compare.mjs`, which will hold the full experiment. The saved log still names that path.

## Step 2. Compare a protected transfer against SBCL and expose a blind spot

The initial ticket and capability probe landed in `d53cd9a`. I implemented a compiler for the small syntax tree supplied by SBCL. Its first version agreed with SBCL on all 15 inputs. A deliberately broken catch implementation then exposed a weakness in the original test. Capturing an exit at the wrong destination produced exactly the expected values.

The second fixture inserts an observable side effect between two destinations. That one difference distinguishes the broken lowering on three inputs. Its correct lowering agrees with SBCL under Mid interpretation, WebAssembly and native x86-64 execution.

### Prompt Context

See [Step 1](#step-1-establish-a-falsifiable-language-boundary). The experiment must test behavior that matters to a port, provide evidence of the current APIs and specify the limits of the conclusion.

### What I did

- `scripts/01-transfer.lisp` constructs the fixture, emits a restricted syntax tree and compiles the same form with SBCL. It captures separate result counts and values with `MULTIPLE-VALUE-LIST`.
- `scripts/02-lower.mjs` translates the tree to Mid through `mid.program()` and `MidControl`, then applies `tk.std.verifySSA` and `verifyMid`. Each destination receives a tag, result count, two integer payloads, an observation and the current special value.
- `scripts/03-compare.mjs` queries the reference, executes Mid, instantiates the generated Wasm and invokes the native spec host. I used `buildHost` and `compileNative` from `@go-go-golems/ctk-run/native`. Each run owns a fresh temporary directory.
- `gate/72-cl.ts` now runs the capability check once, followed by the two experiments with checks disabled and enabled. I used the same local command recorded in Step 1 for each run.

### Why

The first version handled a new throw during cleanup with a distinct outer destination. Because both catch forms ultimately returned the same values, an incorrect inner interception of that outer throw was invisible. The revised fixture places a `MULTIPLE-VALUE-PROG1` around the inner catch and negates a previously positive observation if the inner catch returns normally. An exit that is still in progress must bypass this effect.

### What worked

The first full gate passed on `609cbeb6785939da`. The comparison with the second fixture passed on `c54b7dd542ee10cb`. The final guest processes were SBCL 2.2.9.debian, Node's WebAssembly implementation and the repository's native spec host. Both checks modes produced 15 matches per fixture on each CTK path. Two fixtures × five branches × three initial bindings give 30 distinct inputs across these programs. The branches exercise ordinary completion, a two-value throw, a new cleanup exit, zero values and one zero. Base 0 tests restoration of a zero value, 3 is the worked example and 41 checks that restoration depends on the supplied argument.

### What didn't work

There was no failed gate. The negative result was the undetected catch fault. On `npm run -s gate -- test --here --base a4ece2a --suites cl/transfer --no-supersede`, `Planted fault catch-any mismatches 0 / 15` for the plain variant and `Planted fault catch-any mismatches 3 / 15` with the observer. Dropping the second value, ignoring the new exit and omitting unbinding gave 9, 3 and 15 mismatches respectively on each variant. The negative controls run through Mid alone.

### What I learned

The special variable's value during cleanup and its value after the outer transfer are separate assertions. Preserving the number of values also matters when the payload words coincide. In this fixture a zero-value and a one-zero result occupy the same zero-filled data slots. Only the count distinguishes them.

### What was tricky to build

A cleanup needs its incoming state and the pending result simultaneously. The `cleanup` block parameters dominate the resume block. A `select` per pending component chooses the cleanup's new completion if its destination is nonzero. The observation and dynamic binding instead always come from the cleanup's outgoing state. This makes cleanup effects visible while ignoring normal cleanup values.

### What warrants a second pair of eyes

The experiment uses two closed keyword identities. It cannot distinguish two simultaneous catches of the same tag, allocate general objects or support transfer across a real call. The syntax encoder is for these trusted forms only. No inference about ANSI coverage, allocation cost or fast call conventions follows from the results.

### What should be done in the future

The design must address call boundaries, saved values during a collection, object identity, package-sensitive reading and compile-time execution. The next implementation test should replace the fixed packet with a call returning a dynamic number of results and collect during cleanup.

### Code review instructions

Read the source fixture and `emit`, then compare the `cleanup5`, `resume6` and `unbind7` blocks of the first listing in [the complete output](../sources/observer-output.txt). The unbinding jump uses the saved outer value before entering cleanup. Compare the two `catch-any` lines before looking at code size.

### Technical details

The plain module used 16 blocks, 100 Mid values and 275 Wasm bytes. The observed variant used 17 blocks, 109 Mid values and 287 Wasm bytes. CTK emitted 197 and 202 assembly lines respectively. These are observations from the recorded tree, not test thresholds or binary code sizes. No timed performance study was run. The transcript records `TK_CHECKS` explicitly and includes the IR once for each variant.

## Step 3. Obtain language reference outputs for the unimplemented stages

The comparison landed in `972b6d1`. I added nine executable Common Lisp examples to make the study's subsequent design obligations independently checkable. These are reference-only cases. They distinguish what the proposed compiler should do from what the Mid experiment already implements.

### Prompt Context

See Step 1. The request includes experiments and references. The follow-up scenarios cover language features the transfer fixture alone cannot exercise.

### What I did

Added `scripts/04-oracle.lisp`, extended the scoped suite and reran the command in Step 1 including the same two checked modes of the transfer prototype. Recorded the last ten lines of job `0ada3e-j2` as `sources/teaching-oracle-output.txt`. Unlinked only `72-cl.local.ts` afterward with `npm run -s gate -- unlink 72-cl.local.ts`.

### Why

Source-level examples of closures, dynamic recovery, generic functions and place expansion easily admit plausible but wrong explanations. A reference implementation supplied the concrete observations for the chapters.

### What worked

Gate tree `e17cf5e8244c957c` passed the single focused item. The recovery probe returned 42 and reported handler 20, cleanup 10, restart 10. The generic function selected integer, seven and integer for 8, 7 and 8. The place test incremented its index only once.

### What didn't work

No gate failure. The script is a corpus of semantic targets, not CTK coverage. No package loader, macro expander or collector was built here.

### What I learned

The recovery sequence gives a sharper design test than a condition that simply aborts. Signaling must first call user code in the context where the issue arose. Only the subsequent choice of a transferring restart unwinds through the cleanup.

### What was tricky to build

The observation log must capture the special before a restart invocation. Capturing only the restart clause's final value would leave the ordering ambiguous.

### What warrants a second pair of eyes

Check the separation of declining handlers and transferring restarts. Dispatch cache soundness depends on argument identity tests as well as classes. Neither concern is captured by the current control-only prototype.

### What should be done in the future

Use these probes as the first oracle cases as each stage becomes executable. Expand them into independent differential suites when real implementations exist.

### Code review instructions

Review the syntax and expected results in the last script, then read the transfer trace in the design. The two sets of tests use different levels of implementation.

### Technical details

The script creates its own package. Its hand-selected symbols, classes and literals make every assertion closed over definitions in that fresh SBCL process. No generated binaries or implementation images are part of the ticket.

## Step 4. Complete the implementation study and check its claims

The reference cases landed in `f9dc003`. I wrote the technical study with the observed control-flow experiment first, then worked outward to binding, runtime and compilation decisions. The reader can now separate measured properties of this checkout from the design of a future Common Lisp workspace.

### Prompt Context

See Step 1 for both user requests. This step completes the textbook-style analysis, references and reproduction instructions in the ticket. The coordinator owns commits and any publication.

### What I did

I checked the control rules against the Common Lisp HyperSpec, especially sections 3.2.3.1 and 5.2. I traced CTK's existing evaluator hook, Mid result and control builders, precise roots pass and workbench trace types. I examined the earlier CTK-JS-005 collector design and the CTK-RTQ-001 object-model experiment. I compared a new TypeScript implementation with a host frontend and the ECL C route.

I added source links, two control diagrams, the abbreviated Mid listing, the corpus observations and a staged plan. I associated seven files with the design using `docmgr doc relate`. The work is confined to this ticket.

### Why

A tested fixed-width return and a proposed arbitrary-count return have different proof obligations. Keeping those mechanisms separate prevents a working two-value example from imposing a language-wide limit. The next experiment should exercise another call during cleanup before generalizing the API.

### What worked

Both checked modes and all three engines were already covered in the recorded experiment. No executable code changed in this step. I rechecked the observer result rows, the primary reference titles, all ticket-relative and repository-relative file links, the diary anchor and the paired code fences. The study has 75 distinct external references. `docmgr doctor --ticket CTK-CL-001 --stale-after 30` reported `All checks passed` after `docmgr task check --ticket CTK-CL-001 --id dun1`.

### What didn't work

`rg 'pointer|i32' packages/mid/src/types.ts` returned `rg: packages/mid/src/types.ts: IO error for operation on packages/mid/src/types.ts: No such file or directory (os error 2)`. The type lives in `packages/mid/src/ir.ts`. I corrected the reference. The first local path check also treated a same-page diary fragment as an empty filename. I checked the heading and excluded fragment-only links from filesystem lookup.

`git diff --check -- ttmp/2026/12/13/CTK-CL-001--port-common-lisp-to-compiler-toolkit` reported `ttmp/2026/12/13/CTK-CL-001--port-common-lisp-to-compiler-toolkit/design-doc/01-compiling-common-lisp-with-the-compiler-toolkit.md:542: new blank line at EOF.` I removed the trailing blank line and repeated the check successfully.

### What I learned

Precise roots must be placed before Mid optimization. The pass can repair uses of marked SSA definitions, but it cannot trace CL result areas and dynamic binding records on its own. A pending result held only in a caller's protected descriptor is a concrete stress case. A consumer of this design should test that case before deciding which runtime helpers merit extraction.

### What was tricky to build

The first reading left a gap between the assembly-level evidence and the recommendation for a new calling convention. On a second reading I added the exact role of `%36` in the four resumption selects, made the general call's two obligations explicit and distinguished the linear-memory address width from the Lisp word width. I also clarified the distinction between the execution loop of top-level processing and the acyclic dependencies needed for an incremental workbench.

### What warrants a second pair of eyes

Review the distinction between an exit being abandoned and a binding being restored. Check that the caller scans both the pending and scratch results. Audit the default package and readtable assumptions before broadening the source profile.

### What should be done in the future

Start with the three-function differential experiment in Section 10. Do not infer whole-language conformance or timing claims from this ticket's gate.

### Code review instructions

Start with Sections 1.1–1.3 alongside `sources/observer-output.txt`. Then read Sections 5 and 8 together and check the result-area ownership at every call. The last section links the proposed stages to the relevant ticket artifacts and includes the replay commands.

### Technical details

The initial study and minimal probe landed in `d53cd9a`, the cross-engine transfer experiment in `972b6d1`, and the additional SBCL semantic cases in `f9dc003`. The final document and this log entry are delivered together for the coordinator's next commit.
