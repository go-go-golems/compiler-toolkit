---
Title: Implementation diary
Ticket: CTK-CL-RET1
Status: active
Topics:
    - frontend
    - testing
DocType: log
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: "Reviewing the reader through execution"
LastUpdated: 2026-12-14T23:20:28.208094329-05:00
WhatFor: "Reviewing the reader through execution"
WhenToUse: "Read before planning or changing this subsystem."
---

# Implementation diary

Records the design, evidence and implementation decisions for CTK-CL-RET1.

## Step 1 — Select an allocation decision from a real caller

The initial execution replay now matches all 435 historical inputs, and 331 of 365 additional ones. A separate review can examine costs and ownership without attributing a new semantic feature to an optimization.

### Prompt Context

> ok, create an umbrella docmgr ticket that keeps track of the overall roadmap (and allows us to adjust it down the line), and then create the tickets you have here (or at least enough to be reasonably certain they are the right ones), and Create  a detailed analysis / design / implementation guide that is for a new intern, explaining all the parts of the system needed to understand what it is, with prose paragraphs and bullet point sand pseudocode and diagrams and api references and file references. It should be very clear and technical. Store in the ticket and the nupload to remarkable.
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

**Interpretation.** Review the runtime and compiler with an experiment and change code when evidence supports a simpler contract.

### What I did

Read core.ts, analyze.ts, bytecode.ts and machine.ts as a single contract. Compared `test/session.test.ts` with the 011 SBCL script and wrote the reviewed guide.

### Why

Every local function currently uses a cell. A nonrecursive FLET name cannot be reassigned and is already available by the time its body is evaluated.

### What worked

`remarquee upload bundle ttmp/2026/12/14/CTK-CL-RET1--review-lisp-runtime-and-compiler-boundaries/design-doc/01-reviewing-the-reader-through-execution.md --name "CTK-CL-RET1 Reviewing the live compiler and runtime" --remote-dir "/ai/2026/12/14/Compiler-Toolkit/Common-Lisp" --toc-depth 2 --non-interactive` returned OK. The first review now has its own guide, acceptance criteria and measurements to run.

### What didn't work

The phase has not yet measured an allocation reduction. The preceding sparse capture result cannot establish one.

### What I learned

The compiler distinguishes recursive function installation with RESERVE. The VM can use facts from that decision instead of inferring identity from the type of a value.

### What was tricky to build

A local function that escapes through another closure must stay reachable even with direct storage.

### What warrants a second pair of eyes

Compare the emitted representation for FLET and mutual LABELS. Check roots during left-to-right argument evaluation.

### What should be done in the future

Record counters before and after the proposed refactor and replay the oracle.

### Code review instructions

Start with the guide and 011/sources/vm-fixed-set.json.

### Technical details

A live graph inspects compilation only. Installing functions remains a runtime operation.

## Step 2 — Drive allocation from the lowering decision and check every former success

The ordinary and forced-collection runs gave identical changes in all eight workloads. Three stopped allocating a function cell. Five retained their original costs.

### Prompt Context

Continuing the original request in Step 1.

### What I did

- Added gate/78-storage.ts and scripts/01-storage.mjs. Ran `npm run -s gate -- link ttmp/2026/12/14/CTK-CL-RET1--review-lisp-runtime-and-compiler-boundaries/gate && npm run -s gate -- test --here --base 6c90fb0 --no-supersede --suites cl/storage; npm run -s gate -- unlink` at the baseline and again for the revised version.
- `7f6ca5a` moves the storage decision into the emitter and checks RESERVE against the resulting metadata.
- Replayed `npm run -s gate -- link ttmp/2026/12/13/CTK-COVERAGE-001--measure-language-coverage-against-pinned-upstream-suites/gate && npm run -s gate -- link ttmp/2026/12/14/CTK-CL-011--common-lisp-execution-and-interactive-evaluation/gate && npm run -s gate -- test --here --base 6c90fb0 --no-supersede --suites cl/vm-oracle,test/apps/common-lisp,typecheck/apps/common-lisp; npm run -s gate -- unlink 79-vm-oracle.local.ts; npm run -s gate -- unlink 74-inventory.local.ts`. Also removed the unrelated `76-test262.local.ts` link created by the coverage directory via `npm run -s gate -- unlink 76-test262.local.ts`.

### Why

Only recursive installation and shared assignment need a second location. A captured function can be copied as a value when initialized before its first use.

### What worked

Before and after Gate trees a87ebbca600acc46 and a50c60ff61bb12b4. Direct, captured and escaped FLET each saved one object. The escaped case moved 9 words instead of 11. The 800-expression guard passed with all 766 matches. `npm run -s gate -- checkpoint --base 6c90fb0 --no-supersede --suites test/apps/common-lisp,typecheck/apps/common-lisp,test/packages/toolkit,typecheck/packages/toolkit` passed as r6840, 215 application cases per mode on both hosts, 87 toolkit tests per mode and both type checks on x64.

### What didn't work

The experiment found no reduction in recursive declarations, shared mutation, transfer through cleanup or the persisted factory. No tests failed during the refactor.

### What I learned

Indirection belongs in the backend plan. A stage graph can show this choice directly without asking a runtime object what it contains. Collection and invocation behavior remain separate.

### What was tricky to build

A recursive local closure can be built before its name is filled. Reserving a slot and copying a closure word are different operations.

### What warrants a second pair of eyes

The verifier checks storage against allocation and mutation declarations. It is a consistency check on generated code, not a validator for foreign files.

### What should be done in the future

Address metadata retention under large-scale macro expansion. Retain the current conservative representation for all LABELS groups until evidence warrants a finer analysis.

### Code review instructions

Compare sources/before.txt and after.txt. Read the malformed metadata tests and escaping FLET test.

### Technical details

The collector policies are the ordinary growth policy and stress-before-each-allocation. All rows include explicit collection. No wall-clock inference is drawn from the word counts.
