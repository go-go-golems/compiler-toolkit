---
Title: Diary
Ticket: CTK-JS-032
Status: active
Topics:
    - tooling
    - testing
DocType: log
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: ""
LastUpdated: 2026-12-12T13:35:16.287486145-05:00
WhatFor: ""
WhenToUse: ""
---

# Diary

## Step 1 — Select the extension boundary

The shared transformation is a guarded enumeration of JavaScript property names. I investigated how to expose a new operation to just one compilation. A narrow probe showed that retaining value provenance and retaining the collector's root mark require separate decisions.

### Prompt Context
**User prompt** See CTK-JS-030, log/01-diary.md, step 1. Additional request verbatim:

> make sure to tell the agents to also note where the whole mid / ctk frmaework could be improved for such approaches, since this is all a big work in progress / work of exploration. I feel mid might have grown a bit too much, when we can probably have a lot of success with these more "ad-hoc / just-in-project" kind of optimization passes and IR definitions that capture rich semantics and thus  make validation and optimization all that much easier

**Assistant interpretation** Isolate one extension on a per-module basis and evaluate the cost of adding a local validation step.

**Inferred user intent** Identify the minimum shared facilities that make domain-specific compiler experiments straightforward.

### What I did

Read the CTK-JS-030 guide, the Mid initialization and poison loop, the runtime builder, and the toolkit implementation of replacement. Ran a two-operation graph under `node --conditions=ctk-source --input-type=module` with a root mark on operation a. Replaced a with b in a builder callback and inspected the result.

### Why

Using the shared Mid definition for an opt-in compiler mode would expose the new operation to other builds. Using the parent pass's suggested boolean parameter would require the runtime builder to know the SSR implementation. Agreed instead to inject a module initialized by the application.

### What worked

The probe printed `root follows false origin follows true remaining 0`. This is a precise reason for explicitly propagating the mark.

### What didn't work

`rg -n 'replaceWith\(|\.loc\(' packages/toolkit/src/value.ts` reported `rg: packages/toolkit/src/value.ts: IO error for operation on packages/toolkit/src/value.ts: No such file or directory (os error 2)`. The implementation lives in `packages/toolkit/src/ir.ts`.

### What I learned

A typed builder is derived from a mutable instruction set. Allocating a module from an existing definition does not change those instructions. A separate definition can use the same fragments and method chain.

### What was tricky to build

The existing post-definition evaluator wrappers must apply to freshly generated Mid operations. Adding operations after the wrappers run requires local treatment of poison.

### What warrants a second pair of eyes

Check root metadata and the ordering before reachability and garbage collection passes.

### What should be done in the future

Compare a dedicated local operation with changing the call target in place and record any additional proof the former enables.

### Code review instructions

Read design-doc/01, then compare the extension setup to packages/mid/src/ir.ts and apps/js/src/rtq/lib.ts.

### Technical details

The normal path must retain its original shared Mid definition. The guarded fallback must keep its call to ordinary enumeration.

## Step 2 — Build and lower a local instruction

Wrapped the existing definition and evaluator setup in a factory. The selected application module has a typed `ssr.enumerate` operation during the local rewrite. By the time the shared compiler runs its call analysis, only ordinary Mid calls remain.

### Prompt Context

See step 1. The objective was an isolated extension with enough evidence to judge the cost of local semantics and validation.

### What I did

Added `createMid()`, a focused factory test and an injectable module parameter to RuntimeModule. Added `apps/js/src/ssr-mid.ts` with the local operation, evaluator and a two-stage rewrite. Reused the sibling intrinsic experiment's `enumerationTargets` to compare signatures and resolve indices. Added `scripts/01-replace.mjs` for the focused graph probe.

### Why

The factory and dependency injection keep SSR knowledge local. The existing toolkit's builder callbacks supply origins and proper operation placement. The two explicit GC_ROOT transfers maintain the value representation contract.

### What worked

`node --conditions=ctk-source "$T/scripts/01-replace.mjs"` printed `root follows false origin follows true remaining 0` and `origin ssr.enumerate site f@12 root true target 1`. The inherited graph passed SSA and Mid verification after lowering. Both the local evaluator and the lowered call selected index 1 on the synthetic input.

### What didn't work

No further execution failure in this probe. Shared native builds and type checking are coordinated by the parent.

### What I learned

An ordinary direct call stores a general result list. The application operation fixes that list to one tagged result. A local checker can verify the whole contract without exposing its name to any shared pass.

### What was tricky to build

The existing runtime builder expects a base Mid module. Two narrow type assertions bridge the local definition, with an operation lookup at the boundary. RuntimeModule itself stays independent of the extension. The CTK-JS-034 intrinsic pass needs no such boundary.

### What warrants a second pair of eyes

Check whether a future operation would benefit from a narrower shared builder interface before expanding the generic signatures in the runtime library. Confirm the helper and original program call have the same representation under the selected tagging.

### What should be done in the future

Use the sibling builds to separate the runtime benefit from the cost of this representation. No inference about SSR wall time follows from the synthetic probe.

### Code review instructions

Read the application selector and follow both replacement callbacks. Compare their marks with the first half of script 01. The focused factory case lives in `packages/mid/test/create-mid.test.ts`.

### Technical details

The additional operation uses a call effect and strict poison handling. The graph contains one local definition for each selected operation until the second pass. Provenance can retain the erased value after the executable graph has no extension instructions.

## Step 3 — Match the selector to the input definition

The first full build reached instruction selection and failed in the x64 lowering. The original command's diagnostic was clipped in the tool output. I isolated the same identity mismatch with a tiny module and kept CTK's identity check intact.

### Prompt Context
See CTK-JS-030 Step 1. The requested exploration includes finding framework barriers and keeping domain rules in the project.

### What I did
Ran `batch bash "$D/scripts/02-compare.sh" tjs separate extended` with D pointing to CTK-JS-034. Reproduced the error with the study's `tk.lower` example. Changed the two native factories and added `packages/backend/test/local-mid.test.ts`.

### Why
Even a module containing only ordinary operations still belongs to its original IR definition. The exported singleton is a different object.

### What worked
`node --conditions=ctk-source --test packages/backend/test/local-mid.test.ts` passed for both targets. `npm run check -w packages/backend` and `npm run check -w packages/mid` passed. `batch bash "$D/scripts/02-compare.sh" extended` returned 51078 891038458 with 432,448,682 instructions.

### What didn't work
The combined run exited 1 at `compileMid` in `packages/backend/src/compile.ts:125:19`. The minimal reproduction reported `select-x64.run(…) takes a mid module, got a Module`. A source search also looked for `packages/toolkit/src/clone.ts` which does not exist. The clone is in ir.ts.

### What I learned
Standard operations and a standard definition are distinct requirements. The former was sufficient once the lowering was constructed correctly.

### What was tricky to build
Using a module clone would retain the same IR. Reconstructing every value would require transferring GC_ROOT and other side metadata.

### What warrants a second pair of eyes
Review shared selector construction and the private module type casts. No architecture-specific instruction rule changed.

### What should be done in the future
Consider making equal-name definition mismatches explicit in CTK diagnostics.

### Code review instructions
Follow compileMid to makeSelect and tk.lower, then inspect the focused test.

### Technical details
The selector is typed against MidIR. The application still removes its extension before root protection. Only AArch64 assembly generation was exercised.

## Step 4 — Integrate and publish

The extended policy is available through WholeOptions.ssrEnumeration. Its six-render checksum matches Node. The detailed report records the limits of this representation and identifies which obligations can remain project-local.

### Prompt Context
See CTK-JS-030 Step 1 and CTK-JS-034 Step 1 for the request and framework follow-up. The deliverable is an independently reviewable experiment.

### Evidence and commits
Implementation d66fac1, shared integration ae17ef1. `batch bash "$D/scripts/02-compare.sh"` with the extended selector counted 432,448,682 instructions. D denotes ticket 034. Its sources directory records all sites and costs. The shared native fixture passed for all policies and the default. Published `Projects/2026/12/12/PROJECT REPORT - CTK-JS-032 - Adding one instruction to a private Mid definition.md` to go-go-parc main in 6b01a49.

### Noteworthy decisions or failures
The coordinator kept the compiler branch local and verified vault publication on origin/main. Integration diagnostics are recorded in CTK-JS-032 Step 3, CTK-JS-033 Step 3 and CTK-JS-034 Step 2.

### Remaining requirements and next action
Comparison complete. The assessment in CTK-JS-030 study 04 is the stopping point.
