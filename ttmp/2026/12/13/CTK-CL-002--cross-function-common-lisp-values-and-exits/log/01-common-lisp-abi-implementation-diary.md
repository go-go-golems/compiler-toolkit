---
Title: Common Lisp ABI implementation diary
Ticket: CTK-CL-002
Status: active
Topics:
    - backend
    - tooling
DocType: log
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: "Lower Common Lisp multiple values, catch and cleanup across separate Mid functions."
LastUpdated: 2026-12-13T17:25:07.150725981-05:00
WhatFor: ""
WhenToUse: ""
---

# Common Lisp ABI implementation diary

## Step 1. Turn the design into a workspace

I created a new private npm application to test the result and transfer protocol across real functions. The first study is closed in `bbaa365`. This implementation has its own ticket and production source tree.

### Prompt Context

**User prompts (verbatim)**

> which tickets can we start ? all three? we only wrote design docs, right?

The coordinator proposed three implementation tickets with central coordination of shared toolkit changes. The user replied as follows.

> ok

The earlier process request still applies.

> create a ticket and store scripts and experiments and design / analysis docs in the tickets. commit at appropriate intervals and keep a detailed diary as you work (using the diary format from the skill)

### What I did

Reviewed the CTK-CL-001 study, app workspace conventions, gate guide and feature playbook. Created CTK-CL-002, the design and this log with docmgr. Added `apps/common-lisp/package.json` and `tsconfig.json`. The coordinator owns the lockfile, commits and gate submissions across the simultaneous projects.

### Why

The earlier two-value fixture had no separate Lisp callees. It could not reveal a global-buffer bug or an ABI that corrupts pending results on a nested call.

### What worked

The public Mid interfaces include `mid.program`, `MidControl` and frame operations. The public runtime supplies `instantiate`. Existing frame tests demonstrate the stack-pointer global and the Mid verifier.

### What didn't work

Initial path probes returned `ls: cannot access 'apps/common-lisp': No such file or directory`, `rg: packages/mid/test/program.test.ts: IO error for operation on packages/mid/test/program.test.ts: No such file or directory (os error 2)` and `rg: packages/run/src/index.ts: IO error for operation on packages/run/src/index.ts: No such file or directory (os error 2)`. The runtime export resolves to `packages/run/src/runtime.ts`. A search using `packages/mid/test/{gcroots-precise,frame*,stack*}.test.ts` returned `zsh:1: no matches found: packages/mid/test/stack*.test.ts`. I looked up `packages/mid/test/frames.test.ts` directly.

### What I learned

The interpreter and legalized backend both support a stack frame, but the module must identify its stack-pointer global. A caller-owned area can be passed onward until a cleanup requires a scratch area.

### What was tricky to build

Dynamic shadowing must apply to tag destinations as well as to special bindings. A keyword identifies a lookup slot. It cannot uniquely identify the active destination when nested catches use the same keyword.

### What warrants a second pair of eyes

Check that a local catch in cleanup consumes its own transfer and that any later replacement is routed using the restored destination.

### What should be done in the future

Build the compiler, then compare concrete observations against SBCL and check that every path returns through one frame release.

### Code review instructions

Read the design alongside the earlier study's Section 10. This milestone begins with typed forms. A general Common Lisp reader remains future work.

### Technical details

The private workspace is `@go-go-golems/ctk-common-lisp`. The repository test scheduler is coordinated by the parent agent.

## Step 2. Lower direct calls and compare the complete observation

The coordinator committed the workspace registration and initial design in `9178503`. I implemented the calling convention, TypeScript fixture, app tests and independent SBCL comparison. The differential suite exercises actual interpreter, WebAssembly and native calls generated from one program.

### Prompt Context

See Step 1. This is milestone A of the Common Lisp ticket. The implementation begins at resolved forms, leaving reading and expansion for subsequent milestones.

### What I did

Added `src/forms.ts` for the typed input language, integer literal handling and layout walk. Added `src/lower.ts` for the context slots, call arguments, joins, protected regions, token lookup and binding restoration. Added `src/index.ts` to build the Mid program, verify it and expose the host observation. Added a shared six-function fixture and application tests, including recursion. Added an example and the precise input domain to the app README.

I wrote `scripts/compare.mjs` and `gate/72-cl.ts` in the ticket. The script prints the same typed input to Lisp and compiles it through the private workspace. It records all integer values and final specials. The coordinator submitted the ticket-only `cl/abi` request and saved its output.

### Why

A comparison of the primary value alone would miss a dropped result count, a missing dynamic restore and a transfer consumed at the wrong catch. A comparison confined to the Mid interpreter would miss backend differences in frame slots and copying.

### What worked

The [ticket gate](../sources/abi.txt) passed on tree `925fa29838ecb6bd`. [Job b3c15d-j2](../sources/abi-output.txt) used SBCL 2.2.9.debian. Mid, Wasm and native x64 matched SBCL on all 30 observations. The listing reported 7 Mid functions including the wrapper, 6 call sites, 3 replacement copies, 1,639 Wasm bytes and 676 native assembly lines.

### What didn't work

The first scoped differential run had no failure. That run does not include the app type-check or regular tests. The coordinator handles those separately.

### What I learned

A result count must be copied on a replacement transfer even if that count is zero. Mode 8 tests precisely this. A transfer caught inside cleanup and an outward transfer must be distinguished by the cleanup's final token. The shadowing `:done` catch invokes another function in every case.

### What was tricky to build

The largest producer in any body or cleanup bounds every sequence, even across recursive direct calls. A dedicated context depth distinguishes live destination instances. Saving the previous slot and restoring it on every path lets the compiler avoid a second runtime for unwinding.

### What warrants a second pair of eyes

The design relies on every executed transfer selecting a live destination. The dynamic context deliberately does not track out-of-extent lexical exits yet. Review stack usage and the lifetime of scratch buffers when adding allocation.

### What should be done in the future

Complete the standard workspace checks and assess any diagnostics. Put the language frontend over this boundary and add precise scanning before calling allocating runtime functions during cleanup.

### Code review instructions

Follow `preserve` in `apps/common-lisp/src/lower.ts` and modes 5, 6, 7, 8 and 9 of the fixture. Read the native rows in the evidence, particularly the third input base where converting through a JavaScript number would round the input.

### Technical details

Mid's `i64` values are represented by JavaScript `bigint` in these tests. The native protocol receives unsigned hexadecimal bits, which the client converts back to signed 64-bit words before decoding. The script owns its two temporary directories and removes them after use.

## Step 3. Reconcile the gate evidence and write the report

The compiler, application tests and ticket differential landed in `07e98cd`. The corresponding scaffold and lockfile registration landed in `9178503`. I reviewed the final emitted observations, reconciled them with both coordinated gate records and completed the design as a reproducible implementation report.

### Prompt Context

See Step 1 for the accepted implementation request and diary requirement.

### What I did

I added a mode-by-mode explanation, a worked trace of a replacement transfer across two protected regions, an area lifetime diagram and the measured output to the design. I cross-checked the two externally visible destinations with the observed sign of `*OBSERVED*`, reviewed the high integer rows and checked every link to a ticket or source file.

### Why

The primary risk after a working demonstration is that the observations prove less than the report claims. I separated the inferred internal token trace from the effects actually printed by the harness. I distinguished counts of emitted copy instructions from copies executed along any particular path.

### What worked

The first workspace record reported `pass  test/apps/common-lisp @x64` with `checks-off 12, checks-on 12` and `pass  typecheck/apps/common-lisp @x64` with `ok 1`. The [second coordinated request](../../CTK-ROADMAP-001--composable-compilers-and-elixir/sources/language-second.txt) on tree `7b22d99c340b5b7d` passed all 14 selected items. The separate `cl/abi` request passed on all 30 cases per engine.

### What didn't work

The original combined request, `npm run -s gate -- test --here --base bbaa365 --suites test/packages/jvm,typecheck/packages/jvm,test/apps/common-lisp,typecheck/apps/common-lisp`, included failures from the distinct JVM workspace. Its first [record](../../CTK-ROADMAP-001--composable-compilers-and-elixir/sources/language-first.txt) reports `truncated JVM data at 220` and `truncated JVM data at 134` as well as `typecheck/packages/jvm on laptop: exited 1`. The Common Lisp items passed on that request and the follow-up. No Common Lisp executable changes were needed. The link review found two paths to the previous study that went up one extra directory. I fixed them and repeated the check.

### What I learned

A typed argument vector plus caller-owned result area suffices for the tested domain. A separate cleanup result avoids saving and restoring the full pending payload on the normal path. The bounded integer experiment does not establish that moving collection can update pending heap values.

### What was tricky to build

The first draft omitted a definition of the shadow stack and left the difference between result capacity and result count implicit. A second reading prompted me to add both, and to separate the measurements of compiled code shape from the logical transfer trace.

### What warrants a second pair of eyes

Check the cases in which a cleanup performs a locally caught transfer before escaping to a restored catch of the same name. Distinguish the general tagged result design of the earlier study from the untagged integer words implemented here.

### What should be done in the future

Begin the source and binding stage described in the parent study. Before enabling heap allocation in cleanup, add an object-lifetime test with collection forced during each helper call.

### Code review instructions

Start from the [implementation report](../design-doc/01-a-common-lisp-calling-convention-for-values-and-transfers.md). Reproduce the workspace and differential requests separately, then read the code beside mode 6 and mode 7. The report links directly to both gate records and the SBCL source rendered by the test.

### Technical details

The coordinator ran the local gate with base `bbaa365`. The focused suite was `cl/abi`. The evidence documents a native x86-64 run, not an AArch64 verdict. The final report and diary accompany the coordinator's closing commit.

## Step 4. Establish independent coverage from ANSI control tests

The original report landed in `36cd25b`. The next request was to introduce tests maintained outside this compiler. I selected a pinned subset of Paul Dietz's ANSI test suite, translated its result observations into isolated ABI cases and used SBCL to verify the selected upstream bodies and expectations.

### Prompt Context

**User prompt (verbatim)**

> ok, can we pull in some coverage tests? what are the test suites for each language that people commonly use?

**Interpretation and intent** — Cover the Common Lisp portion with actual upstream case IDs and reference execution. A reader is still outside the implementation, so the report must make the translation boundary explicit.

### What I did

I inspected the pinned GitHub tree `sbcl/ansi-test@b9536e286dcff1c221c8aa8aa235e45d1cfc4b4b`, its README, the tests and the RT harness notice. I calculated SHA-256 pins for five files. I wrote 24 corresponding typed cases under `apps/common-lisp/test` and described their substitutions in `ANSI.md`. The ticket has a fetch, source manifest, SBCL selector, comparison driver and `cl/ansi` gate. The application tests use no network or external Lisp runtime.

### Why

Returning all values in order is a stronger test than asserting the primary result. Source authors independent of this compiler selected interesting counts including 19, a cross-function transfer and checks for discarded result sequences. The external source audit prevents a mistranscribed expectation from silently becoming the only oracle.

### What worked

The coordinator ran `npm run -s gate -- test --here --base 4fe4250 --suites test/apps/common-lisp,typecheck/apps/common-lisp`. [Tree 8197df359f1d07bb](../sources/ansi-replay.txt) passed type-checking and 36 tests with checks off and on. The focused command `CTK_THIRD_PARTY=/tmp/ctk-arch-workbench-data npm run -s gate -- test --here --base 36cd25b --suites cl/ansi --no-supersede` passed on tree `6f434af2fc038b87`. [Job 9db3a3-j2](../sources/ansi-output.txt) verified all five hashes and the 24 source observations in SBCL 2.2.9.debian and CTK Mid. The coordinator removed the ticket link afterward.

### What didn't work

`git ls-remote https://github.com/sbcl/ansi-test.git HEAD` returned `ssh: Could not resolve hostname github.com: Name or service not known` and `fatal: Could not read from remote repository.` I used the approved HTTPS GitHub API and pinned raw file downloads instead. The web reader could open the repository but reported the pinned raw URLs as inaccessible. The GitLab project API returned a bot-check page. The direct metadata request `curl -fsSL https://raw.githubusercontent.com/sbcl/ansi-test/b9536e286dcff1c221c8aa8aa235e45d1cfc4b4b/ansi-test.asd` returned `curl: (22) The requested URL returned error: 404`. The actual file was `ansi-test-common.asd`. The alternate EusLisp fork also returned 404 at `master/LICENSE.txt` and `master/README.md`. Its API pointed to another branch. A metadata preview piped through `head -93` ended with `curl: (23) Failure writing output to destination` when the preview closed the pipe. The pin calculation used the complete files. An initial search `rg -n 'ANSI test|ansi-test' apps/common-lisp -g*` returned `zsh:1: no matches found: -g*`. None of these discovery failures occurred in the gated tests.

### What I learned

The permission notice in `rt.lsp` concerns the harness. I found no explicit redistribution license in the selected files or the suite README. The implementation keeps the upstream files external and records the revision, digests, case identities, independent typed expressions and observed counts instead.

### What was tricky to build

The application has neither symbol payloads nor lexical cells. The translations encode selected data-only symbols as distinct negative integers. They substitute two unaliased special cells for local counters in one case. The audit checks the original results before encoding. It cannot verify the full language features those substitutions omit.

### What warrants a second pair of eyes

Check the difference between an empty result and a result containing an integer zero. Review the correspondence of the markers in the SBCL and TypeScript fixtures and the deliberate omission of `if.4`, whose result would require an actual `NIL` object.

### What should be done in the future

Run original integer `VALUES` forms directly through the Common Lisp reader as soon as it exists. Extend the selection by language feature and report the translated and source-level counts independently.

### Code review instructions

Read [the selection and substitutions](../../../../../../apps/common-lisp/test/ANSI.md), then inspect `scripts/ansi.json`, `scripts/read-ansi.lisp` and the [live job output](../sources/ansi-output.txt). The regular tests execute the typed forms and the live job adds independent source verification.

### Technical details

The app replay and live comparison cover the same 24 upstream cases. The earlier 30-input comparison uses a separate fixture on three engines. No extra dependency or external source tree became part of the workspace.
