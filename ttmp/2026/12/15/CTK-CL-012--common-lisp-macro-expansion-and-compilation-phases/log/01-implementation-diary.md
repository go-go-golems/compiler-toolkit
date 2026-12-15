---
Title: Implementation diary
Ticket: CTK-CL-012
Status: active
Topics:
    - frontend
    - testing
DocType: log
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: "Compile Lisp expanders in the live machine, resolve lexical macros and generalized places, and load in-memory units into a fresh world."
LastUpdated: 2026-12-15T06:32:55.817901556-05:00
WhatFor: "Compile Lisp expanders in the live machine, resolve lexical macros and generalized places, and load in-memory units into a fresh world."
WhenToUse: "Read before planning or changing this subsystem."
---

# Implementation diary



## Step 1 — Reproduce the milestone before changing expansion

Starting at `8345863` I reproduced the last execution ledger and classified the missing behavior directly from the pinned sources. The design is now ready for implementation.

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

- Ran `docmgr status --summary-only` and created CTK-CL-012, its implementation guide and this log.
- Replayed `npm run -s gate -- link ttmp/2026/12/13/CTK-COVERAGE-001--measure-language-coverage-against-pinned-upstream-suites/gate && npm run -s gate -- link ttmp/2026/12/14/CTK-CL-011--common-lisp-execution-and-interactive-evaluation/gate && npm run -s gate -- unlink 76-test262.local.ts && npm run -s gate -- test --here --base 6c90fb0 --no-supersede --suites cl/vm-oracle; npm run -s gate -- unlink 79-vm-oracle.local.ts; npm run -s gate -- unlink 74-inventory.local.ts` through Gate.
- Reviewed ANSI top-level processing, macro and destructuring lambda lists, compiler macros, backquote and GET-SETF-EXPANSION. Recorded the sources beside the decisions.

### Why

Expansion, phases and generalized places intersect lexical scope. A disjoint rewrite traversal would have to rediscover scope and quote boundaries already known to the resolver.

### What worked

Gate tree 5f10559c85ae019b matched all prior 766 of 800 cases, with zero disagreements. `remarquee upload bundle ttmp/2026/12/15/CTK-CL-012--common-lisp-macro-expansion-and-compilation-phases/design-doc/01-compiling-common-lisp-macros-and-top-level-forms-in-a-live-environment.md --name "CTK-CL-012 Macro expansion and compilation phases" --remote-dir "/ai/2026/12/15/Compiler-Toolkit/Common-Lisp" --latex-header-file ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/03-wrapping.tex --toc-depth 2 --non-interactive` returned OK.

### What didn't work

The baseline still refused 24 compilations and lacked ten operations. The exact names are in sources/baseline.txt. No new regression was observed.

### What I learned

A MAPCAR callback can exit a block in the caller. This needs a controlled nested driver sharing dynamic state.

### What was tricky to build

The session must call user code during compilation without duplicating either the definitions or the VM. Keep the boundary at the current frame depth.

### What warrants a second pair of eyes

Audit order of place evaluation, local masking, and identity of uninterned literal names in a fresh world.

### What should be done in the future

Implement the reviewed protocols, then qualify with original and new workloads.

### Code review instructions

Start with design-doc/01-*.md and the baseline evidence.

### Technical details

The integrated branch already contains the previous milestone. Use 8345863 to isolate new work for subsequent checks. The baseline uses 6c90fb0 so the planner sees the existing application.

## Step 2 — Call Lisp from a live host operation

The design and delivery are recorded in `ecb51dd`. I added the invocation boundary used by both library callbacks and macro functions, and exercised it first on list traversal.

### Prompt Context

Continuing the request in Step 1.

### What I did

- Introduced rooted syntax constructors, generated occurrences and canonical SETF names. Kept dynamic lookup and transfer handling in Machine.
- Reused the primitive arity registration for mapping, function and variable operations. Added COPY-TREE and NCONC and made MAKUNBOUND honor dynamic bindings.
- Ran `npm run -s gate -- test --here --base 8345863 --no-supersede --suites test/apps/common-lisp,typecheck/apps/common-lisp` in tmux. See [Gate transcript](../sources/cl012-calls.txt).

### Why

An ordinary VM frame can call a synchronous host primitive, which in turn calls a Lisp closure. The VM must stop at exactly the suspended caller on return and leave the host callback if a transfer targets an earlier frame.

### What worked

Gate tree `028f14aa236274a1` passed all 35 items with 233 tests in each mode and a passing typecheck. This probe confirmed that the nested driver can transfer two heap results through both cleanup scopes. It also proved that a stale exit fails without breaking the next submission.

### What didn't work

No failure in this run. The baseline ledger still needs a replay after expansion is integrated.

### What I learned

The existing pending-control record already roots suspended results. The new code only transports the pending transfer out of the current host invocation.

### What was tricky to build

The dynamic environment can contain a binding with no value after MAKUNBOUND. A nullish fallback to the outer value would read the wrong binding.

### What warrants a second pair of eyes

Review Machine.drive and its floor test on both success and error. Check when a returned value becomes visible to the collector.

### What should be done in the future

Use this path to run expansion functions and ordinary EVAL.

### Code review instructions

Read callbacks.test.ts first, then machine.ts, world.ts and syntax.ts. The callback workflow uses the existing primitive registration.

### Technical details

The callback receives the same function object, locator and dynamic state as a Lisp caller. Normal bytecode recursion continues to use the explicit frame stack.
