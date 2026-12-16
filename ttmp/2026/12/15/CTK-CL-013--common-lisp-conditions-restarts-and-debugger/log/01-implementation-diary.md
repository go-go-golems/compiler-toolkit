---
Title: Implementation diary
Ticket: CTK-CL-013
Status: active
Topics:
    - frontend
    - testing
DocType: log
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: "Preserve live VM state at signaling, support condition handlers and associated restarts, and expose source-aware recovery to interactive and batch clients."
LastUpdated: 2026-12-15T10:02:22.012842233-05:00
WhatFor: "Preserve live VM state at signaling, support condition handlers and associated restarts, and expose source-aware recovery to interactive and batch clients."
WhenToUse: "Read before planning or changing this subsystem."
---

# Implementation diary

## Step 1 — Measure the missing semantics and select a recovery protocol

The expansion milestone `b7dd4f7` and stronger replay `ca43b40` are the new starting point. `c94d12a` links this ticket to the roadmap. The ticket files and work lists are in `0c0205a`.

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

**Assistant interpretation** Continue the industrial Common Lisp roadmap in measured, independently reviewed increments.

**Inferred user intent** Produce a usable compiler and a reusable toolkit, preserving evidence that a new contributor can independently evaluate.

### What I did

- Created the ticket and its initial guide with `docmgr ticket create-ticket --ticket CTK-CL-013 --title 'Common Lisp conditions restarts and debugger' --topics frontend,testing && docmgr doc add --ticket CTK-CL-013 --doc-type design-doc --title 'Signaling conditions and recovering with restarts in a live Lisp machine' && docmgr doc add --ticket CTK-CL-013 --doc-type log --title 'Implementation diary'`. Added tasks in dependency order.
- Ran `python3 ttmp/2026/12/15/CTK-CL-013--common-lisp-conditions-restarts-and-debugger/scripts/01-baseline.py` to compare earlier registration metadata with the reviewed replay. No source evaluation in this count.
- Ran `npm run -s gate -- link ttmp/2026/12/15/CTK-CL-013--common-lisp-conditions-restarts-and-debugger/gate && npm run -s gate -- test --here --base 8345863 --no-supersede --suites cl/recovery; npm run -s gate -- unlink 86-conditions.local.ts` and extracted the SBCL observations and the four negative VM checks into sources/probe.txt.
- Reviewed the HyperSpec provisions for dynamic handler groups, associated restarts, signaling, PROGV and debugger invocation. Revised the guide from sources/guide-review.txt. Related the measured results and source files with docmgr and ran docmgr doctor.
- Uploaded with `remarquee upload bundle ttmp/2026/12/15/CTK-CL-013--common-lisp-conditions-restarts-and-debugger/design-doc/01-signaling-conditions-and-recovering-with-restarts-in-a-live-lisp-machine.md --name "CTK-CL-013 Conditions restarts and debugger" --remote-dir "/ai/2026/12/15/Compiler-Toolkit/Common-Lisp" --latex-header-file ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/03-wrapping.tex --toc-depth 2 --non-interactive`.

### Why

The 800 expressions from CL-012 establish the existing execution behavior. None exercises the conditions chapter or the SIGNALS-ERROR helper. This implementation needs its own positive and negative observations.

### What worked

Tree `3d83cadd6b8b429d` passed the SBCL and Node probes. The handler ran before cleanup, cleanup before the recovery clause, and recovery returned 12 and 13. The synchronous UTF-8 reader returned two lines in order. The doctor reported all checks passed and the upload returned OK.

### What didn't work

The four parent-probed operations on the baseline reported `unbound function HANDLER-CASE`, `unbound function FIND-RESTART`, `unbound function MAKE-CONDITION` and `unbound function SIGNAL` with source positions. `sed -n 1,104p apps/common-lisp/scripts/repl.ts` reported `sed: can\x27t read apps/common-lisp/scripts/repl.ts: No such file or directory`. The npm script points to src/repl.ts. `ls docs/*api*` returned `zsh:1: no matches found: docs/*api*`. The API reference is packages/toolkit/docs/api-design.md.

### What I learned

Of the 673 condition entries and 2,801 helper mentions, only 24 overlap. Counting both sets as independent would overstate the target.

### What was tricky to build

Machine.target currently marks abandoned destinations even if it never finds a matching target. A missing tag should signal a recoverable CONTROL-ERROR with the handler block still active.

### What warrants a second pair of eyes

Check handler invisibility and the semantics of a returning restart. Check heap reachability during callbacks initiated from a fault.

### What should be done in the future

Implement dynamic bindings and fault delivery, condition representation and the interactive client, then compare selected source bodies against SBCL.

### Code review instructions

Read the trial and expected trace in scripts/02-probe.lisp before reviewing the guide.

### Technical details

One host callback is sufficient for a handler invocation. Existing Lisp dynamic binding regions can store the groups without one extra host call per establishment.

## Step 2 — Compile dynamic binding regions and preserve recovery destinations

The reviewed guide and initial measurements are in `5b92a52`. I implemented the first cross-cutting part of the protocol before installing Lisp-level condition services.

### Prompt Context

Continuing the request in Step 1.

### What I did

- Added PROGV to Core, lexical resolution, capture analysis, bytecode emission and verification, and the VM. The existing scope and leave pair restores ordinary and exceptional paths.
- Added a Lisp-only fault carrier at argument, keyword, cell lookup and transfer checks. Machine.target now commits abandonment only after a destination is known.
- Exposed a scoped dynamic binding for synchronous service calls and an expansion registration point for standard macros.
- Ran `npm run -s gate -- test --here --base c94d12a --no-supersede --suites test/apps/common-lisp,typecheck/apps/common-lisp`.

### Why

An absent dynamic value must hide an outer bound cell. A failed search for a transfer destination must leave all recovery blocks usable.

### What worked

Gate tree `8335d4bbc8b473f1` passed 47 items, 279 tests per mode, and typechecking. The new coverage includes missing PROGV values, ignored surplus values, operand order, dynamic observation by a called function, relocated cleanup and malformed bytecode.

### What didn't work

No failure on this run. The condition service is not connected at this intermediate commit. The missing-tag handler test requires that integration.

### What I learned

The VM can consume two primary values and extend its existing dynamic stack. A second kind of restore record would have duplicated the existing scope behavior.

### What was tricky to build

A temporary binding can have an absent value. The dynamic roots enumerator must skip it and dynamic lookup must distinguish it from a missing entry.

### What warrants a second pair of eyes

Check that the bytecode verifier consumes exactly two input packets and that nested lexical captures of the PROGV body survive relocation.

### What should be done in the future

Connect the Lisp condition hierarchy, dynamic groups, debugger and terminal policies.

### Code review instructions

Read test/progv.test.ts and then the new switch branches in resolve.ts, analyze.ts, bytecode.ts and machine.ts.

### Technical details

The transfer search collects candidate intervening records, abandoning them only once a destination is selected.

## Step 3 — Dispatch before unwind and expose live recovery to an embedder

The control mechanism from `eaabb8c` now also carries a host continuation over Lisp cleanups. A dynamic service on the session handles condition objects, restarts, reports, debugger entry and interactive corrections. The source and stack remain observable during that callback.

### Prompt Context

Continuing the request in Step 1.

### What I did

- Integrated the macro lowering from `50709d3` and `d0632d4` with the ancestry and slot code in `a4f6b88` and `73e88e9`. The other diaries document the parallel implementation.
- Changed the internal list decoder to accept a world. Its callers can now pass a meaningful type and actual Lisp object to a handler. Removed the old one-string ERROR procedure. Attached arity checks to the expander entry points.
- Added string stream output, basic formatting, detached frame descriptions and live action handles. Kept debugger evaluation on the existing read and process path.
- Added nine behavioral groups including host continuation transfers, expiry, rooted evaluator results, debugger hooks, nested warning cleanup and condition reports.

### Why

An outer JavaScript catch would observe the stack only after Lisp handlers and applicable restarts had disappeared. The synchronous service inspects the activation at the detection site. One search protocol serves both Lisp and the debugger.

### What worked

`npm run -s gate -- test --here --base c94d12a --no-supersede --suites test/apps/common-lisp,typecheck/apps/common-lisp` returned 53 of 53 local items on `09aa766909a62aa2`, including 310 tests per mode and a clean typecheck. The earlier installation on `9b3b4e30c0d22753` passed 292 per mode. The logs are `sources/cl013-typed.txt` and `sources/cl013-integrated.txt`.

### What didn't work

On tree `925ef15dba3e85ae` the same command passed all 52 test items but failed typecheck. The exact diagnostics from `8f25ae-j3/log` were

```text
src/world/machine.ts(97,13): error TS6133: 'heap' is declared but its value is never read.
test/primitives.test.ts(127,11): error TS6133: 'h' is declared but its value is never read.
```

I removed the two destructured fields after switching list decoding to World. See `sources/cl013-runtime.txt`.

### What I learned

The debug hook and an embedding policy require different dynamic scopes. A hook may resume execution without any host debugger running. BREAK temporarily disables the hook. A debugger can also invoke a returning action, inspect several values and then choose another action.

### What was tricky to build

An escaping CONTINUE or MUFFLE-WARNING needs a dynamically scoped destination owned by the host operation. `Machine.withEscape` uses a unique closure for its destination and the existing Crossing protocol. A pending cleanup may supersede it. `Restarts.offer` removes the reference on every exit. No per-signal function remains in the permanent host procedure table.

### What warrants a second pair of eyes

Check allocation order around a Lisp fault, dynamic group hiding in nested SIGNAL and the extent of words borrowed from a stop. Check that report functions only execute on request.

### What should be done in the future

Integrate the terminal client and qualify with the upstream oracle. Recheck the full previously accepted corpus. Measure retained objects after repeated recovery.

### Code review instructions

Read `test/recovery.test.ts` alongside `conditions.ts`, `restarts.ts`, `debugger.ts` and the `drive` catch in `machine.ts`. Trace the case where a warning handler transfers to an outer catch from its cleanup.

### Technical details

`*HANDLERS*`, `*RESTARTS*` and `*ASSOCIATIONS*` live in CTK. Handler groups preserve source order. A condition query tests identity in the association set. String streams store a reverse list of chunks traced by the heap. Debugger-owned word roots expire when its callback leaves.

## Step 4 — Exercise the terminal, repeated recovery and the upstream observations

`764d206` integrated the handler and debugger API. I connected the CLI to that service, verified it with both a script and a pseudo-terminal, and measured retention across repeated operations. The new recovery corpus exposed one behavior missing in that commit.

### Prompt Context

Continuing the request in Step 1.

### What I did

- Implemented a buffered synchronous reader, source and lexical frame display, live evaluation, action invocation, interactive arguments and abort. One reader owns stdin across nested submissions. Redirected input uses batch mode unless explicitly requested.
- Extended `scripts/02-probe.mjs` with the original SBCL example, CLI transcripts and five allocation experiments. Saved stdout without terminal carriage returns or trailing spaces in `sources/terminal-and-retention.txt`.
- Corrected how an already constructed condition handles extra arguments and added a regression. Recorded that correction after the implementation commit in the comparison report.

### Why

A handler can choose a restart only within its dynamic extent. Returning to an asynchronous line loop before selecting the restart would make the action stale. Reading bytes into a reusable buffer also keeps two consecutive commands separate when the device sends them together.

### What worked

`npm run -s gate -- link ttmp/2026/12/15/CTK-CL-013--common-lisp-conditions-restarts-and-debugger/gate/86-conditions.ts && npm run -s gate -- test --here --base c94d12a --no-supersede --suites cl/recovery; npm run -s gate -- unlink 86-conditions.local.ts` passed tree `556292a415e2fa61`. SBCL and CTK returned the same two values and the same three ordered events. The terminal probe observed a real tty using `node:tty`. The application displayed two frames, an argument 4 and local 5. It evaluated a dynamic value of 12 before cleanup and returned 16 and 1 afterwards. CHECK-TYPE accepted an interactive expression evaluating to 42. The batch client consumed the next form after cleanup and exited 1. The PTY case continued a BREAK and evaluated the next expression to 15.

The independent Gate run on `15d9405c5f107f26` confirmed 866 new matches and 800 prior ones. A join of the ID columns in the two TSVs found zero overlap. See `log/03-ansi-recovery-validation-diary.md` for the reference and replay commands.

### What didn't work

The first complete VM replay returned `["NIL","NIL"]` on WARN.14 instead of `["T"]`. The existing condition path now checks its argument list and signals TYPE-ERROR for the extra arguments. CERROR retains its continuation report arguments. This is a checked implementation behavior in the selected corpus.

With the same `cl/recovery` command in `sources/cl013-tty.txt`, the probe failed with `AssertionError [ERR_ASSERTION]: The input did not match the regular expression /tty: true/.` The actual terminal printed the boolean with ANSI color escapes. Formatting one string before printing removed those escapes. No change was needed in the recovery algorithm.

### What I learned

The returning restart workload allocated 1,577 objects per 393 invocations including submission setup. The nonlocal recovery workload allocated 5,521 for 394 invocations. Both retained exactly their initial live objects, heap words, one code pool and 385 permanent host procedures after each collection. The count measures Lisp objects and two machine tables. It does not cover the host symbol map.

### What was tricky to build

A command such as `:invoke 0 *x* (length "a  b")` must preserve both spaces inside the literal. I slice the original command after parsing its prefix. A nonlocal transfer through the debugger leaves the command loop. The loop reports ordinary input errors and allows correction.

### What warrants a second pair of eyes

Confirm that explicit `:abort` returns through a single cleanup. Compare the full corpus labels with the declaration data used in the specialized SIGNALS-ERROR helper. The named condition and datum checks matter to the result.

### What should be done in the future

Complete the broad checkpoint with the Workbench dependency set. Next measure generated symbol retention over repeated compilation in RET3.

### Code review instructions

Start in `apps/common-lisp/src/repl.ts` and `scripts/02-probe.mjs`. Compare the nonlocal action and the returning action. Inspect the raw measurements in `sources/terminal-and-retention.txt`.

### Technical details

Each allocation round uses one invocation per initially live Lisp object. A per-call leak of one object would thus double that count. The second round repeats the same calls on the same session. The probe compares both rounds and verifies the VM result, handler count and cleanup count.

## Step 5 — Qualify all local consumers and publish the measured chapter

The final user-facing changes are in `3166060`. I expanded the checkpoint to cover the Workbench application and qualified all local items. I also repeated the three reference suites and checked their actual ledgers. The user can read the resulting article in go-go-parc.

### Prompt Context

Continuing the request in Step 1.

### What I did

- Provisioned exactly the three dependency directories required by the existing Workbench suite. Saved the explicit helper in `scripts/04-workbench-data.mjs`. It calls the repository's C project downloaders. Each archive matched the pinned digest in `sources/workbench-data.txt`.
- Repeated the broad checkpoint and the three separate reference suites. The ticket-local suites join the test event, so their verdict is recorded separately from checkpoint.
- Ran `sh ttmp/2026/12/15/CTK-CL-013--common-lisp-conditions-restarts-and-debugger/scripts/04-extract-ansi.sh /home/manuel/.cache/ctk-gate/gated/local-jobs/f3b552-j2/log /home/manuel/.cache/ctk-gate/gated/local-jobs/f3b552-j4/log`. The saved ledger values stayed unchanged.
- Reviewed and revised the implementation guide and chapter to distinguish checked SBCL behavior from a language requirement. Added a returning-restart example and corrected the account of the three events.
- Uploaded the measured guide and verified the remote file list. Committed the chapter as `4338367` and pushed go-go-parc main (`f92e867..4338367`).

### Why

The same compiler package is consumed by a workbench with tests and dependencies outside the Lisp directory. Reaching its typecheck alone would miss build and execution problems.

### What worked

The local x64 result in `sources/cl013-full.txt` covers 70 of 70 items on tree `159e8092601bd79a`. Common Lisp passed 311 per mode, Workbench passed 56 per mode and both typechecks passed. Tree `c08875604eedc254` passed the three reference suites. `remarquee cloud ls /ai/2026/12/15/Compiler-Toolkit/Common-Lisp --long` confirmed 15 entries including the two editions of this guide.

### What didn't work

`npm run -s gate -- checkpoint --base c94d12a --no-supersede --suites test/apps/common-lisp,typecheck/apps/common-lisp` failed with `gate: ssh to manuel@uu.local failed (exit 255): ssh: Could not resolve hostname uu.local: Name or service not known`. The local plan command `npm run -s gate -- plan checkpoint --base c94d12a` initially reported `error: unable to create temporary file: Read-only file system` while writing the Git snapshot. Repeating with authorized metadata access enumerated the consumer suite.

The first local checkpoint in `sources/cl013-combined.txt` reported `no x64 host has data:wasi-libc-wasi-sdk-34, data:sqlite-3.54.1, data:doom-e257a09-freedoom-0.13.0`. The script below populated the project cache and an explicit path made it visible to Gate.

### What I learned

One may pass all 311 tests in a mode and still have an incomplete checkpoint. The scheduler reports the affected consumers independently. The remote address remains unresolved, so the x64 evidence cannot establish AArch64 behavior.

### What was tricky to build

The first checkpoint used local links expecting test joins to extend checkpoint. Inspection of the actual plan showed four native demands. The additional three ticket-specific suites ran through the test event with explicit selection.

### What warrants a second pair of eyes

Review `sources/ansi-negative.txt`, the original selection manifest and the six independent controls. The report describes the scope of those checks and the transient allocations left by each path.

### What should be done in the future

The outstanding remote recheck has a parent task. RET3 should measure retention of symbols across compilation as well as execution.

### Code review instructions

Read `sources/cl013-full.txt` and `sources/cl013-qualification.txt`. The external chapter is `Projects/2026/12/15/PROJECT REPORT - CTK-CL-013 - Condition handling and restart selection in a live Common Lisp machine.md`.

### Technical details

```sh
npm run -s gate -- link ttmp/2026/12/13/CTK-COVERAGE-001--measure-language-coverage-against-pinned-upstream-suites/gate/74-inventory.ts && npm run -s gate -- link ttmp/2026/12/14/CTK-CL-011--common-lisp-execution-and-interactive-evaluation/gate/79-vm-oracle.ts && npm run -s gate -- link ttmp/2026/12/15/CTK-CL-013--common-lisp-conditions-restarts-and-debugger/gate/86-conditions.ts && npm run -s gate -- link ttmp/2026/12/15/CTK-CL-013--common-lisp-conditions-restarts-and-debugger/gate/87-ansi-recovery.ts && npm run -s gate -- checkpoint --here --base c94d12a --no-supersede; npm run -s gate -- unlink 87-ansi-recovery.local.ts; npm run -s gate -- unlink 86-conditions.local.ts; npm run -s gate -- unlink 79-vm-oracle.local.ts; npm run -s gate -- unlink 74-inventory.local.ts
CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party node --conditions=ctk-source ttmp/2026/12/15/CTK-CL-013--common-lisp-conditions-restarts-and-debugger/scripts/04-workbench-data.mjs
CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- checkpoint --here --base c94d12a --no-supersede
npm run -s gate -- link ttmp/2026/12/13/CTK-COVERAGE-001--measure-language-coverage-against-pinned-upstream-suites/gate/74-inventory.ts && npm run -s gate -- link ttmp/2026/12/14/CTK-CL-011--common-lisp-execution-and-interactive-evaluation/gate/79-vm-oracle.ts && npm run -s gate -- link ttmp/2026/12/15/CTK-CL-013--common-lisp-conditions-restarts-and-debugger/gate/86-conditions.ts && npm run -s gate -- link ttmp/2026/12/15/CTK-CL-013--common-lisp-conditions-restarts-and-debugger/gate/87-ansi-recovery.ts && npm run -s gate -- test --here --base c94d12a --no-supersede --suites cl/vm-oracle,cl/ansi-recovery,cl/recovery; npm run -s gate -- unlink 87-ansi-recovery.local.ts; npm run -s gate -- unlink 86-conditions.local.ts; npm run -s gate -- unlink 79-vm-oracle.local.ts; npm run -s gate -- unlink 74-inventory.local.ts
remarquee upload bundle ttmp/2026/12/15/CTK-CL-013--common-lisp-conditions-restarts-and-debugger/design-doc/01-signaling-conditions-and-recovering-with-restarts-in-a-live-lisp-machine.md --name "CTK-CL-013 Recovering with restarts and the debugger - measured edition" --remote-dir "/ai/2026/12/15/Compiler-Toolkit/Common-Lisp" --latex-header-file ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/03-wrapping.tex --toc-depth 2 --non-interactive
```
