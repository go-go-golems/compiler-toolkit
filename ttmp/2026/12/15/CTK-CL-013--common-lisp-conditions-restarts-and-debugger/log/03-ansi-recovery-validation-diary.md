---
Title: ANSI recovery validation diary
Ticket: CTK-CL-013
Status: active
Topics:
    - frontend
    - testing
DocType: log
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://ttmp/2026/12/15/CTK-CL-013--common-lisp-conditions-restarts-and-debugger/reference/01-reviewed-ansi-condition-cases-and-differential-evidence.md
      Note: Outcome and reproduction instructions
    - Path: repo://ttmp/2026/12/15/CTK-CL-013--common-lisp-conditions-restarts-and-debugger/scripts/03-ansi-recovery.mjs
      Note: Differential runner
    - Path: repo://ttmp/2026/12/15/CTK-CL-013--common-lisp-conditions-restarts-and-debugger/sources/ansi-negative.txt
      Note: Setup failures and first runtime discrepancy
ExternalSources: []
Summary: Work log for the 866-case source review, reference setup, VM differential and warning failure.
LastUpdated: 2026-12-15T10:20:22.785845321-05:00
WhatFor: Trace the experiments and rejected assumptions behind the ANSI recovery gate.
WhenToUse: Before changing the reviewed scope, debugger driver or helper.
---

# ANSI recovery validation diary

## Step 1 — Make source review separate from execution

The existing 800-case replay deliberately excludes the conditions chapter and SIGNALS-ERROR. The new ticket needs independently reviewed originals, an upstream oracle and evidence that an unrelated execution failure cannot masquerade as the required condition.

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

**Assistant interpretation** Own the original-source differential investigation of CL-013 in coordination with the runtime and language teams.

**Inferred user intent** Require meaningful failure and recovery behavior with reproducible evidence, transparent exclusions and no weakened comparison.

### What I did

- Created this log and a reference report with `docmgr doc add --ticket CTK-CL-013`. Read the uploaded guide at 5b92a52 and reviewed the coverage registry, CL-004 source verification, CL-006 registration table and CL-011 comparison harness.
- Checked the local Gate archive against its pinned SHA-256. The digest is `751860c5cc616b4868b94fd8288cbb168347e061cff747504355d03fe36635c9`.
- Read the real helper in `auxiliary/ansi-aux.lsp`. Extracted reusable registration and observer functions from the existing CL-011 script, preserving the reviewed selection and assertions for its direct invocation. Prepared a Gate registration request with an empty list of approved test bodies.

### Why

The direct source check verifies that the registered form is present in the pinned file. It does not establish that running the form is safe, finite or meaningful. An empty approved set permits a first review without executing any test expression.

### What worked

The existing Gate scripts and CTK-CL-004 loader already handle archive verification, source matching and SBCL's comparison of returned values with the upstream expectation. The import guard follows `tools/gate/agent.ts`.

### What didn't work

`tar -xOf /tmp/_third_party/archives/ansi*.tar.gz --wildcards '*/cons/car.lsp'` reported `tar: */cons/car.lsp: Not found in archive`. I used the authoritative registry path for each selected case instead. An earlier search in the Gate work cache did not find the archive. The actual archived Gate invocation listed `/tmp/_third_party`.

### What I learned

The upstream macro checks TYPE-ERROR by asking whether the datum satisfies the stated expected type. For UNDEFINED-FUNCTION and UNBOUND-VARIABLE it checks the CELL-ERROR-NAME when requested. A printed message alone cannot establish either requirement.

### What was tricky to build

An alternative of copying the prior harness would duplicate the archive pin, wire format and authorization check. I kept those functions together and changed the entry point only to allow use by a second registration consumer.

### What warrants a second pair of eyes

Review the chosen test bodies and compare helper scope with the actual upstream macro. In particular, do not infer successful behavior from a broad ERROR handler catching UNDEFINED-FUNCTION.

### What should be done in the future

Audit the registered sources and their exact helper dependencies. Test the reference, the VM comparison and deliberately incorrect helper inputs through Gate.

### Code review instructions

Start at `registry(args).read(approved)` in CTK-CL-011 and trace its handoff to `02-register.lisp`. Only an explicitly approved name may reach the upstream observation function.

### Technical details

The starting domain is the disjoint union of 3,450 registry names from `sources/baseline.txt`. The first pass reads original, pending forms only. The ordinary 800-identity assertion remains independent.

Registration trial after linking 74-inventory and 87-ansi-recovery in tmux:

```sh
npm run -s gate -- test --here --base c94d12a --no-supersede --suites cl/ansi-recovery
```

The initial request on tree c0934484167e8bb3 failed during preparation. The job emitted `Error [ERR_MODULE_NOT_FOUND]: Cannot find module '/home/manuel/code/wesen/go-go-golems/compiler-toolkit/apps/common-lisp/src/world/types.ts' imported from /home/manuel/code/wesen/go-go-golems/compiler-toolkit/apps/common-lisp/src/world/world.ts`. Once that file appeared in the shared worktree, the same request on a7db29e3a5491308 passed on x64 in five seconds. Both links were removed after each run. See `sources/ansi-catalog{,2}.txt`. The captured catalog contains 2,572 pending originals, of which 300 are in the conditions chapter, 2,296 mention SIGNALS-ERROR, and 24 satisfy both criteria. This result is solely a registration check.

## Step 2 — Qualify the pinned reference and close the list of authorized test bodies

The manifest lists 866 original identities. SBCL has produced exactly the upstream expected packets for all 866. Four cases forced an explicit decision about debugger entry. A list index test exposed a concrete dependency on SBCL safety policy.

### Prompt Context

**User prompt (verbatim)** Same continuing request as step 1.

**Assistant interpretation** Include verified condition definitions, control and debugger behavior, direct call failures, typed list failures and named cells with a reproducible oracle.

**Inferred user intent** Treat a reference implementation's setup as part of the evidence.

### What I did

- Committed the registration and reusable wire functions in f732a49. The first `git diff --cached --check` identified `new blank line at EOF` in this diary. Removed it before committing.
- Read the registered bodies by operation and argument shape, combining duplicate literal argument patterns across selectors, strings and wrong arities. Reviewed the condition cases separately, including callbacks, finite recursions, error handler exits and the original slot definitions. Excluded code requiring file or process effects, additional harness functions, or unsupported domain operations.
- Recorded names in `scripts/03-ansi-reviewed.tsv`. Each identity belongs to exactly one group. Of 258 condition chapter entries, 24 also invoke SIGNALS-ERROR. Another 608 use the macro outside the chapter. Across both groups the requested types are 477 PROGRAM-ERROR, 150 TYPE-ERROR, three named UNDEFINED-FUNCTION and two CONTROL-ERROR. The remaining 234 exercise condition behavior directly.
- Extended the existing registry reader to return named sources from the pinned archive and to run a scoped reference driver. Recorded exact returned packets in `sources/ansi-reference.tsv` from the successful Gate job b00864-j2. The token `[]` denotes zero values.

### Why

A block that catches any error would report success for a missing function, a wrong condition family or a malformed helper. Executing the real upstream definitions first makes that risk testable.

### What worked

All three trials used `npm run -s gate -- test --here --base c94d12a --no-supersede --suites cl/ansi-recovery` in tmux with the two local links from step 1. Tree 118364005f75a71a passed x64 in ten seconds. The reference split the four explicit debugger entries into a separate child with ignored stdin, the suite timeout and a dynamic binding of `sb-ext:*invoke-debugger-hook*` to NIL. All other tests retained the batch hook. The individual test forms were unchanged.

### What didn't work

- Tree 73fc5e90495e10a2, job 151d51-j2, ended with `Unhandled SIMPLE-ERROR` while observing INVOKE-DEBUGGER.1. The backtrace entered SB-EXT:*INVOKE-DEBUGGER-HOOK* before the dynamically bound CL hook.
- Tree e9ee0c95f00a194d, job 82d348-j2, isolated the remaining 862 and aborted on `SBCL mismatch ELT.14`. The registered packet was (T), but evaluating the invalid ELT under the default batch policy yielded (NIL NIL) from SIGNALS-ERROR.
- See `sources/ansi-reference{,2,3}.txt` for request results. The final driver declares `(optimize (safety 3))` before loading CTK-CL-004, matching the upstream helper's default safety request even on its EVAL branch.

### What I learned

A reference can fail the upstream suite for reasons outside the language comparison. Testing the driver first made this distinguishable from VM errors.

### What was tricky to build

Keep the second SBCL process isolated without introducing a second scanner. Both children use the same 004 registration code. Each emits empty observations outside its own authorized set. The merge checks identity order and empty observations.

### What warrants a second pair of eyes

Check the four-name hook set, declared safety and reviewed source list before admitting additional names.

### What should be done in the future

Apply typed VM handlers, verify negative controls and compare the whole packet for every name.

### Code review instructions

Inspect `scripts/03-ansi-reference.lisp`, the two `read` calls and the manifest. The declaration-only source texts are returned separately from executable test bodies.

### Technical details

The SHA-256 of the reviewed TSV is `f177cf4aa05defde2f3853a100d78a1386511448e1313d6b698db2405b849dd1`. This is a review boundary for input authorization. Generated compiler output is evaluated solely by behavior.

## Step 3 — Run every authorized expression and diagnose a real warning disagreement

The combined recovery and previous evaluation suites now agree with SBCL on 866 and 800 distinct originals respectively. The first completed recovery comparison identified one semantic failure. The original warning test remains in the required manifest.

### Prompt Context

**User prompt (verbatim)** Same continuing request as step 1.

**Assistant interpretation** Use the pinned suite as a differential test of the runtime. Include enough negative evidence to distinguish a missing test fixture from incorrect language behavior.

**Inferred user intent** Require every reviewed name and preserve stage-specific diagnostics.

### What I did

- Committed the oracle in d8082b2. Added a VM-only implementation of the observed SIGNALS-ERROR calls with exact type dispatch, an additional TYPEP check, datum versus expected-type validation, named-cell validation, non-escaped printing and the upstream normal-return convention.
- Loaded the upstream EQ and boolean helpers as Lisp when used. Replayed the actual condition slot declarations and reports with reviewed prerequisites in each fresh Session. Preserved the original test text throughout.
- Added six independent helper controls, closed sessions, and recorded actual VM packets in the execution and recovery scripts.
- Requested correction of WARN.14 in the shared runtime. Its source supplies a SIMPLE-WARNING object and extra initialization arguments. The coordinator changed the condition constructor's handling of existing instances.

### Why

The upstream test expects TYPE-ERROR. Returning from WARN ordinarily, signaling another error, or returning a value of the wrong cardinality are different failures. Comparing an ordered packet preserves these distinctions.

### What worked

The combined request ran in tmux after linking 74-inventory, 79-vm-oracle and 87-ansi-recovery.

```sh
npm run -s gate -- test --here --base c94d12a --no-supersede --suites cl/ansi-recovery,cl/vm-oracle
```

Tree 15d9405c5f107f26 passed both x64 jobs in 14 seconds. Job aef92c-j2 compared the previous 800 originals and aef92c-j3 compared all 866 recovery originals plus six helper controls. Links were removed immediately afterward. Extracted the emitted data with `sh scripts/04-extract-ansi.sh <011 job log> <013 job log>` from this ticket. There are 800 and 866 data rows respectively. The time is a Gate wall duration and says nothing about comparative compiler speed.

### What didn't work

Both earlier VM requests ran `npm run -s gate -- test --here --base c94d12a --no-supersede --suites cl/ansi-recovery`.

- Tree 0e4fdc8c8b793073 reached `AssertionError [ERR_ASSERTION]: Missing fixture 26c`. The first parser assumed blank lines between top-level definitions. The source places 26b, 26c and 26 on consecutive lines. Also saw `define-condition-17:0: unbound function CONDITION-17-REPORT`. Restored the original definition order and split at unindented top-level lines in the pinned fixture file.
- Tree 91732cddfd615130 completed 865 of 866 comparisons successfully. WARN.14 returned `["NIL","NIL"]` in place of `["T"]`. The helper returned its normal-completion marker followed by the actual NIL result. The final run passed the same identity after the runtime fix.

### What I learned

The direct path from the upstream helper to the source-level error exposed a concrete bug that would be invisible in an arity-only test. Setup order mattered independently. A named report function must be available when its defining form is evaluated.

### What was tricky to build

The fixture extractor is local to the pinned source formatting. A general Lisp text parser here would duplicate reader work. The approved subset uses explicit fixture identities and loads only selected declarations. Changing the archive requires a fresh review.

### What warrants a second pair of eyes

Verify that the 632 helper-based cases use exactly the supported invocation shape. Check packet order and the two separate SBCL processes. Review the common helper's distinction between a mismatched class and a normal return.

### What should be done in the future

Preserve the 866-identity floor when expanding to newly reviewed originals. Add separate observations of invalid arguments and domain types where the upstream required predicate does not pin their exact identity.

### Code review instructions

Start with `sources/ansi-negative.txt`, `scripts/03-ansi-helper.lisp` and `scripts/03-ansi-recovery.mjs`. Then inspect WARN.14, CONDITION-17-REPORT.1, CONDITION-26-SLOTS.1 and INVOKE-DEBUGGER.1 in `sources/ansi-vm-cl013.tsv`.

### Technical details

The helper handles the finite, non-inline EVAL forms in this manifest. It does not implement the entire upstream macro. The shell extractor only copies output from completed jobs, with no test execution. The evidence and coverage limits are in the accompanying reference report.

### Review and handoff

Committed the VM replay and paired evidence in 6fd0973. The [reference report](../reference/01-reviewed-ansi-condition-cases-and-differential-evidence.md) documents exact denominators, the chapter breakdown, the helper controls and the scope of each negative observation. Verified repo-relative file links, related the source files with `docmgr doc relate`, and ran `docmgr doctor --ticket CTK-CL-013`. It reported `All checks passed`. Sent the coordinator both job paths, verdict, packets and limitations. Ticket state and publication remain with the coordinator.
