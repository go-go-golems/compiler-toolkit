---
Title: Investigation diary
Ticket: CTK-JS-ASYNC-001
Status: active
Topics:
    - js
    - backend
DocType: log
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://apps/js/src/runtime.ts
      Note: Host closure and exception state
    - Path: repo://ttmp/2026/12/12/CTK-JS-ASYNC-001--async-functions-and-await-in-the-ctk-javascript-host-runtime/scripts/01-host-order.mjs
      Note: Host-only experiment comparing a synchronous step with native async functions
ExternalSources: []
Summary: Build hooks, async host experiment and design decisions at CTK 3d99208.
LastUpdated: 2026-12-12T19:32:16.374751278-05:00
WhatFor: Reproduce the observations that motivate CTK-JS-ASYNC-001.
WhenToUse: Before turning this proposal into compiler changes.
---

# Investigation diary

## Step 1. Establish the dependency boundary and measure the host behavior

I created this worktree from `origin/main` at `3d992083636851c43c436425178d47c0ee950d98`, the exact compiler revision in PatchOS. The existing compiler-toolkit main checkout contains unrelated work. Nothing in this investigation changes a compiler source file or the application's submodule.

### Prompt Context

**User prompt (verbatim)**

```text
ok, create a new docmgr ticket in the compiler toolkit in a worktree, so we can PR later on. Create  a detailed analysis / design / implementation guide that is for a new intern, explaining all the parts of the system needed to understand what it is, with prose paragraphs and bullet point sand pseudocode and diagrams and api references and file references. It should be very clear and technical. Store in the ticket and the nupload to remarkable.


(document is detailed, but the design is simple, elegant, effective, composable).
```

**Follow-up questions (verbatim)**

- do you have ctk code to PR?
- so you didn't have to change anything in compiler-toolkit so far?
- would you need to apply those changes to the CTK repository and PR? how do they work, modifying CTK while being in PatchOS repo?

**Assistant interpretation** — Prepare the native async function proposal on its own branch, then distinguish the proposal from existing browser adaptations.

**Inferred user intent** — Make future CTK changes reviewable independently and make program execution easy to inspect in the workstation.

**Commit (code)** — No compiler implementation. The investigation and proposal are ticket artifacts.

### What I did

- Fetched the compiler repository's main ref, checked its worktrees and created `ctk-js-027/async-await` with `git worktree add --no-track -b ctk-js-027/async-await /home/manuel/code/wesen/go-go-golems/compiler-toolkit-wt/js-async-await origin/main`.
- Checked `docmgr status --summary-only`, created CTK-JS-027 with design-doc and log documents, and populated its tasks.
- Traced `compileComponent → compileSource → encode → decode → translate → HostRuntime` against PatchOS `6ecc33260492dace2b6a0a4ef8ad2da437fd3ed0`. Inspected CTK's scopes, handler layout, register SSA, interpreter, closure creation and tier selection.
- Ran both real esbuild load callbacks with the four corresponding absolute source paths from the pinned submodule. Compared the resulting strings with the files and checked the checkout again.
- Recorded a standalone Node experiment in [scripts/01-host-order.mjs](../scripts/01-host-order.mjs). It runs no CTK suites and imports no compiler code.

### Why

The bundler already changes which source the browser executes. A clean Git tree cannot tell us whether we have local compiler behavior. The next feature also needs an experiment that distinguishes resuming an existing call from calling the function again.

### What worked

- All four loader outputs differed. The Wasm units were `structure.ts`, `emit.ts` and `pipeline.ts`. The browser copy of `apps/js/src/program.ts` contained no `node:crypto`. For bytes `[0, 1, 128, 255]`, Node crypto and the browser hash library both produced function-key suffix `0ff830e8c68a`. `git -C ../compiler-toolkit status --short --branch` from workbench printed only `## HEAD (no branch)`.
- Node v24.18.0 produced the same event order and result for the proposed driver and the native example on a plain number, an already fulfilled promise, a rejected promise and a thenable. The guide explains what the queued marker discriminates.

### What didn't work

- `docmgr doctor --ticket CTK-JS-027` reported `[warning] Unknown vocabulary value for Topics` for `js`. The neighboring JS tickets use that topic. I registered it with `docmgr vocab add --category topics --slug js --description 'JavaScript compiler and runtimes'`.
- During source location checks, `ls docs` reported `ls: cannot access 'docs': No such file or directory`. The toolkit manual lives under `packages/toolkit/docs`. An initial `rg` against `workbench/workstation/bytecode.ts` and `cat workbench/component.ts` reported `No such file or directory`. The actual paths are `workbench/bytecode.ts` and `workbench/workstation/jsx.ts`.

### What I learned

The bytecode table already describes generator suspension. Its existence does not implement async semantics. The source generator refuses async functions and the translator has no host continuation path. Meanwhile the runtime already calls real JavaScript functions, including Promise methods.

### What was tricky to build

The experiment has to return a raw value from a synchronous step. Making that step async would insert another assimilation and potentially move the marker between events. Passing a request through an extra wrapper that awaits the result also changes when completion becomes visible.

### What warrants a second pair of eyes

Check the difference between function identity, activation identity and broker request identity. Check that rejection returns to the handler covering the await even inside a nested finally.

### What should be done in the future

Review output provenance and browser hashing as independent upstream changes. Neither is a prerequisite for the async compiler design.

### Code review instructions

Read `workbench/toolkit.mjs` and `workbench/document.mjs` in PatchOS, then inspect `apps/js/src/front/generate.ts`, `apps/js/src/translate.ts` and `apps/js/src/runtime.ts` at the base commit. Run `node scripts/01-host-order.mjs` from the ticket directory to reproduce the host observation.

### Technical details

```text
value match start / caller / value / cleanup / tick / clean / result 12
resolved match start / caller / value / cleanup / tick / clean / result 12
rejected match start / caller / catch E / cleanup / tick / clean / result 10
thenable match start / caller / tick / value / cleanup / clean / result 12
return finally / escaped reason
return await finally / caught reason
```

## Step 2. Document the proposed implementation and deliver the guide

The guide follows Inventory through the actual JSX transform, bytecode, register SSA and host call. It then specifies how to add a paired suspension and resumption, how to reuse existing exception control flow, and how an inspector can associate two storage requests with a single invocation. The frontend and backend integration work remains open.

### Prompt Context

**User prompt** — The original request and follow-up questions are recorded verbatim in Step 1.

**Assistant interpretation** — Write a complete design with a small implementation surface, enough evidence for an intern to reproduce the decisions, and a clear delivery record.

**Inferred user intent** — Give the next contributor a concrete compiler change to implement without coupling this repository to PatchOS.

**Commit (documentation and host experiment)** — `49fd1b0`, `docs(js): design host async functions and await in CTK-JS-027`.

### What I did

- Wrote the guide, related its source references through docmgr and linked the guide, diary, experiment and tasks from the index.
- Reviewed the graph against `RegSsa` sealing, handler placement, private parameter handling and `Module.run`. Compared the proposed lifecycle to the actual React session and UI inspector refresh logic.
- Recorded the host experiment and design in a local commit. Uploaded only the guide to the requested cloud folder.

### Why

The source generator already expresses deferred returns and cleanup as ordinary register operations. Saving registers and the active context preserves that work. The host loop handles Promise ordering. The shared synchronous interpreter can remain unchanged.

### What worked

- `docmgr doctor --ticket CTK-JS-027` reported `All checks passed` after registering the JS topic. `git diff --cached --check` was clean.
- The reMarkable command exited successfully. The receipt below confirms cloud delivery. No physical tablet sync was checked.

### What didn't work

The first draft put observer installation ahead of `runtime.main()` but assumed a signal created later in `ReactSession.tsx`. Reading the startup sequence exposed that mismatch. The revised guide moves the signal and tracking map before any code can run. It also shows where the host pending message is saved and restored.

### What I learned

The UI inspector currently refreshes on window, revision or call count changes. A resumed invocation needs its own change notification. Counting it as another call would misreport how often the handler ran.

### What was tricky to build

The control-flow graph needs reachability from the suspend to its resume during discovery, and an actual predecessor from the entry switch during translation. Counting both would prevent the SSA builder from sealing the block. The guide assigns exactly one incoming edge to the pair.

### What warrants a second pair of eyes

Review how the CTK-specific paired instruction convention is separated from imported V8 listings. Check that the guest never receives the private frame, that untrusted package counts are validated before expansion and that tier eligibility also handles async functions without awaits.

### What should be done in the future

Implement the open tasks in this worktree. Use the repository gate for compiler tests. Integrate the new CTK revision in PatchOS after review. No compiler gate was run for this documentation-only change.

### Code review instructions

Start with `git show --stat 49fd1b0`. Review the guide's sections 3 through 5 alongside `front/generate.ts`, `translate.ts` and `runtime.ts` under `apps/js/src`. Compare section 6 with the host script and section 7 with the actual session lifecycle.

### Technical details

```text
OK: uploaded CTK JS 027 Async Functions and Await.pdf -> /ai/2026/12/12/CTK-JS-027
```

## Step 3. Rebase the async proposal after the browser changes merged

PR #86 merged at `1769a75`. The existing async worktree contained the design and the standalone host experiment. PR #85 introduced a React SSR ticket with the same number. Renaming the async ticket before rebase kept docmgr operations unambiguous and preserved the existing upload record.

### Prompt Context

**User prompt (verbatim)**

> merged, rebase. DO we need ticket / docmgr for the async await? and do you have a list of all we need to properly support JS UI apps?

**Assistant interpretation** — Rebase the outstanding async branch, keep one compiler ticket and inventory the work required on both sides of the browser interface.

**Inferred user intent** — Provide a clean starting point for the language work and show how it relates to usable UI apps.

**Commits** — The rebased design and receipt are `ab16069` and `90de87a`. The ID change is `d1ba427`. Earlier entries retain the historical hashes and remote folder names.

### What I did

- Verified PR #86 was merged, fetched main, checked both worktrees, and confirmed the async branch had only two local documentation commits.
- Used `docmgr ticket rename --ticket CTK-JS-027 --new-ticket CTK-JS-ASYNC-001 --dry-run` before renaming. Updated file references and moved the branch to `ctk-js-async-001/async-await`. Ran `git rebase origin/main`.
- Updated the implementation guide's baseline, browser entry and gate commands. Audited the PatchOS session, package checks, service requests and inspector. Added the [readiness checklist](../reference/01-js-ui-application-readiness-in-patchos.md).

### Why

The same feature should have one working ticket. The browser interface is already upstream. Applying it in the consumer and implementing async functions are separate changes.

### What worked

The rebase completed without conflicts. `git merge-base HEAD origin/main` returned `1769a75e0ba120ed53399d6f9d4626f006cda748`. The renamed ticket passed docmgr doctor. The diff outside ttmp was empty.

### What didn't work

In the older PatchOS submodule, `git -C compiler-toolkit cat-file -t 1769a75` reported `fatal: Not a valid object name 1769a75`. Its checkout is still pinned at `3d99208`. I verified the merge using the independently fetched compiler repository.

### What I learned

The existing app path already handles JSX, real React hooks, Promise-based service access, package verification and a per-window error boundary. The outstanding trace problem is associating several service requests with one activation without conflating their sender and parent fields.

### What was tricky to build

The rename updates metadata but leaves ticket IDs in prose and repository file links. I updated the current references and preserved the verbatim upload receipt and earlier investigation steps.

### What warrants a second pair of eyes

The checklist distinguishes trusted applications in the current React realm from untrusted code. A window's service grants do not isolate arbitrary JavaScript.

### What should be done in the future

Use the existing implementation tasks for the compiler. Adopt #86 in the consumer before changing the application examples.

### Code review instructions

Compare `git diff --stat origin/main...HEAD` with the ticket's reading order. Check that the unrelated SSR ticket is unchanged.

### Technical details

The CTK branch is local. The PatchOS checkout and its submodule were only inspected.

## Step 4. Compile and resume async functions

The browser API now executes async functions. I exercised independent invocations of the same closure and a rejected await crossing a catch and an asynchronous finally.

### Prompt Context

**User prompt (verbatim)**

```text
then work on all these:    CTK-JS-ASYNC-001         Critical
  ───────────────────────  ──────────
   CTK-JS-MODULES-001       Critical
  ───────────────────────  ──────────
   CTK-JS-CLASSES-001       High
  ───────────────────────  ──────────
   CTK-JS-GENERATORS-001    Medium
  ───────────────────────  ──────────
   CTK-JS-ASYNC-ITER-001    Medium
  ───────────────────────  ──────────
   CTK-JS-TEMPLATES-001     Medium


---

commit at appropriate intervals and keep a detailed diary as you work (using the diary format from the skill)
```

**Assistant interpretation** — Implement CTK-JS-ASYNC-001 in the compiler worktree, record the evidence and commit a reviewable change.

**Inferred user intent** — Let browser applications use ordinary JavaScript while keeping compiled code and execution inspectable.

**Commit (code)** — `c408744`

### What I did

- Installed the locked dependencies with npm ci --ignore-scripts --no-audit --no-fund and verified the source entry with a program returning 42.
- Used the existing SuspendGenerator and ResumeGenerator layouts with an explicit function kind. Verified adjacent sites and their register ranges before translation.
- Added a dispatcher and frame operations to ign. Kept Module.run synchronous. Added a promise driver and per-runtime activation observation.
- Declined resumable functions in the speculative and whole-program tiers.

### Why

Changing the shared interpreter would affect every compiler. A hidden parameter and explicit edges keep all saved state local to this JS call.

### What worked

From apps/js, `node --conditions=ctk-source --test test/language.test.ts` passed 3 tests both normally and with TK_CHECKS=1. Gate r4782 passed typecheck/apps/js on x64.

### What didn't work

The first BYTECODES.filter probe returned [] because entries are tuples. Reading bytecodes.ts confirmed both register-list layouts.

### What I learned

The resume instruction can throw through the same ign exception edge as a normal call. The promise driver only has to deliver the completion.

### What was tricky to build

Reachability counts a logical edge from the suspend to the resume. SSA sealing consumes it once, from the dispatcher, while the actual suspend ends in a return.

### What warrants a second pair of eyes

Check handler data registers and the separation of mutable parameters from the original arguments array.

### What should be done in the future

Exercise the shared checkpoint after the remaining language changes and prepare a review summary. Consumer changes live in PatchOS.

### Code review instructions

Run `git show c408744`. Read front/generate.ts suspend, verify.ts, translate.ts entry construction and runtime.ts. Follow the rejection test through frame_resume.

### Technical details

The slots hold context, receiver, parameters and the allocated prefix of registers. A saved message is swapped around each synchronous slice. The leave event describes return or throw from the body, before promise adoption.

## Step 5. Verify the browser package and publish the project report

The combined browser test in `f382a88` compiled a three-file package, cloned it and ran the default browser bundle under a fresh VM. Its statically imported class inherits a synchronous generator. Its private field supplies an offset to an asynchronous sequence. The entry dynamically imports a formatting tag and collects `row 41, row 42`.

### Prompt Context

**User prompt (verbatim)**

```text
after each ticket,  write a detailed project report for the obsidian vault as a deep dive technical analysis blog post using a textbook writing style (no analogies, see skill).
 Commit and push the bsidian vault when done (go-go-parc vault).
```

**Assistant interpretation** — Publish a separate technical explanation with an executable example and evidence for this ticket.

**Inferred user intent** — Make the implementation reviewable independently of the conversation.

**Commit (code)** — `f382a88` for integration, `4400679` for this project's vault article.

### What I did

- Wrote `Projects/2026/12/12/PROJECT REPORT - CTK-JS-ASYNC-001 How an async function resumes in CTK - A Technical Deep Dive.md` in go-go-parc. Cross-linked the series and checked the YAML, Markdown fences and targets.
- Confirmed that the vault diff contained just these reports. Pushed the reviewed head and verified `git ls-remote origin refs/heads/main` returned `d5e4441b89790490cf44740dfdb7e258d527d033`.

### Why

The combined case checks several interfaces at once. Isolated tests cannot establish that file identity, class lowering, resumption and call receivers survive the browser bundle.

### What worked

In apps/js, `node --conditions=ctk-source --test test/language.test.ts test/front.test.ts test/browser.test.ts` passed 22 cases. The same command with TK_CHECKS=1 passed all 22 again. The typecheck/apps/js item of the final checkpoint passed.

### What didn't work

The first local `npm run -s gate -- plan checkpoint --base dcc5c0a` encountered `error: unable to create temporary file: Read-only file system` while taking the tree snapshot. Retried with worktree write access. The early test estimates were hours. r4796 superseded r4784, r4809 superseded r4796 and I cancelled r4809 after the final checkpoint included the corrected class behavior. No earlier test request is counted as a full verdict.

### What I learned

The consumer can exercise the six features with the public browser entry and a structured clone. The runtime bindings remain session-local.

### What was tricky to build

The package crosses a realm boundary. File and site identifiers must survive cloning while callable objects are created in the destination runtime.

### What warrants a second pair of eyes

The x64 and ARM64 checkpoint is asynchronous. A passed typecheck alone leaves the remaining suites unverified.

### What should be done in the future

Check the eventual checkpoint verdict and integrate the package with the PatchOS worker and UI server.

### Code review instructions

Read the report and `apps/js/test/browser.test.ts`. The shared review note is in CTK-JS-ASYNC-001 reference/02.

### Technical details

Checkpoint r4813 runs against f382a88. A tmux client named ctk-js-checkpoint-r4813 waits for the remote verdict. This closes the implementation work separately from the integration gate.

## Step 6. Reproduce and correct the review findings on PR 87

I published the nine implementation and ticket commits through `5a93168` on `ctk-js-async-001/async-await` and opened [PR 87](https://github.com/go-go-golems/compiler-toolkit/pull/87) against main. Both review findings identified observable evaluation order bugs. I reproduced each before editing the implementation. The existing checkpoint finished during review and exposed a separate coverage omission.

### Prompt Context

**User prompt (verbatim)**

```text
and can you open a PR for the CTK-JS work?
```

```text
Address code review comments: https://github.com/go-go-golems/compiler-toolkit/pull/87
```

**Assistant interpretation** — Verify the review findings, fix them on the submitted branch and exercise the changed paths.

**Inferred user intent** — Have one reviewable compiler PR that PatchOS can use directly.

**Commit (code)** — `e62c421` corrects both orderings and tests them. `b1863e4` executes the missing module and template instructions in the coverage corpus.

### What I did

- In `ModuleSession`, lookup still converts the specifier immediately. Waiting one microtask before `evaluate` lets the importing code finish. The session's existing instance handles concurrent requests.
- Moved the synthetic inner class declaration below the member registration loop. Its lexical binding exists during key evaluation. Initialization takes place just before the call to `finish`, which runs static initializers.
- Added a linked module to `test/coverage.test.ts`. It imports a tag from a supplied library, formats a value, and asserts that the export is `value 42` before recording its bytecodes.

### Why

The original async arrow already returned a promise, yet its entire body executed synchronously. Adding a suspension at the evaluation boundary preserves specifier conversion and sharing. The existing lexical analysis already knows how to check pre-initialization reads, so moving one declaration also handles a named expression shadowing an outer binding.

### What worked

In `apps/js`, `node --conditions=ctk-source --test --test-isolation=none test/language.test.ts test/front.test.ts test/browser.test.ts` passed 23 cases. The same command with `TK_CHECKS=1` passed all 23. Running the same pair with `test/coverage.test.ts` passed. `npm run check` passed.

### What didn't work

The initial CTK probe produced `['lazy', 'caller']` immediately after entry evaluation. Node threw ReferenceError for the computed class key while CTK returned `C`. The normal test process only printed `test failed` for the file. Running `node --conditions=ctk-source --test --test-isolation=none --test-name-pattern 'linked live cells|computed keys' test/language.test.ts` before the fix exposed `1 !== 0` and `Missing expected exception (ReferenceError).`

Checkpoint `r4813` passed 1,047 of 1,051 items. The same test failed on both architectures with both check modes. `node --conditions=ctk-source --test --test-isolation=none --test-name-pattern 'every bytecode' test/coverage.test.ts` reported `['GetTemplateObject', 'LdaModuleVariable']` missing. The new example exercises both without exceptions to the coverage assertion. The first sandboxed `npm run gate -- plan checkpoint --base origin/main` with a changed file reported `unable to create temporary file: Read-only file system`. The approved worktree invocation succeeded.

### What I learned

A callback can capture an uninitialized class binding safely. The regression test saves a closure during key evaluation and calls it from a static field once the name is initialized.

### What was tricky to build

The lazy import test must read the initialization counter after issuing both imports and before awaiting either. A check only after awaiting sees one execution with both implementations.

### What warrants a second pair of eyes

The dynamic import change controls the boundary with synchronous code. It makes no claim about matching ordering between unrelated host loaders.

### What should be done in the future

Review the updated CI verdict and the replacement scoped checkpoint before merging.

### Code review instructions

Read the assertions in `apps/js/test/language.test.ts`, then compare `lowerClass` in `src/front/classes.ts` with `add` and `finish` in `src/classes.ts`. Check that `src/modules.ts` retains the original instance cache.

### Technical details

The final application tree is `b1863e4`. The checkpoint plan reaches 13 demands on x64 and ARM64. The request covers every suite reached by `apps/js` and leaves shared compiler packages unchanged. The scheduler accepted `r4828` with 1,051 items. Use `npm run gate -- wait r4828` for the verdict.
