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
RelatedFiles: []
ExternalSources: []
Summary: ""
LastUpdated: 2026-12-15T10:20:22.785845321-05:00
WhatFor: ""
WhenToUse: ""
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
