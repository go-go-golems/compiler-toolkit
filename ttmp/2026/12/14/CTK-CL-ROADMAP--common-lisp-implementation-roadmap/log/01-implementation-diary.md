---
Title: Implementation diary
Ticket: CTK-CL-ROADMAP
Status: active
Topics:
    - frontend
    - testing
DocType: log
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: "Engineering an interactive Common Lisp implementation"
LastUpdated: 2026-12-14T23:20:23.880774714-05:00
WhatFor: "Engineering an interactive Common Lisp implementation"
WhenToUse: "Read before planning or changing this subsystem."
---

# Implementation diary

Records the design, evidence and implementation decisions for CTK-CL-ROADMAP.

## Step 1 — Select work from the measured baseline

I checked the baseline and started a separate branch. The existing application has an executable closed-program path. A live compiler needs persistent identity and a runtime that survives individual calls.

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

**Interpretation.** Build the implementation in stages, publish each completed technical result and keep the roadmap revisable. The intended outcome is an industrial Common Lisp system and demonstrably useful shared compiler mechanisms.

### What I did

- `git switch -c ctk/common-lisp-world` at `6c90fb0`. Existing unrelated untracked files remain outside the work.
- Created the parent, CTK-CL-007 through 011, RET1 and RET2 with docmgr. Divided the design by data ownership.
- Recounted the CTK-CL-006 inventory using `python3 ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/01-priorities.py`.

### Why

The most useful next test retains a real closure across a definition change and collection. The existing arena resets before this can be observed.

### What worked

21,829 registered names, 408 original matches and 27 helper-assisted. The exact intersection of reader involvement and SIGNALS-ERROR is 700. Their union covers 9,530 registrations.

### What didn't work

No failed compiler test at this point. SBCL 2.2.9.debian is present. The keyword substring count of 2,901 also catches longer helper names, so the census splits the field into exact names.

### What I learned

Harness and reader support overlap. These data do not predict how many programs will pass after a reader change.

### What was tricky to build

Each later design needs facts from the previous phase. The first cohort can share a word contract now without deciding how native frames should work.

### What warrants a second pair of eyes

Check the lifetime of symbols, closures and transient read results separately from process lifetime.

### What should be done in the future

Record delivery and qualify the live workload before choosing further extractions.

### Code review instructions

Read the design guide, then the CTK-CL-006 inventory and apps/common-lisp/src/index.ts.

### Technical details

All compiler tickets share the source branch. Each commit uses a pathspec. Only the integration owner stages shared manifests.

## Step 2 — Deliver the first five guides and connect live registries

The reviewed roadmap and first four subsystem guides now have individual PDF copies. The next consumer can rely on the real shape of the compiler output.

### Prompt Context

Continuing the implementation and reporting request in Step 1.

### What I did

Read `core.ts`, `resolve.ts` and `analyze.ts`, and compared the three parallel contracts with `world.ts`. Exported the new entry points from the application.

### Why

Compile one occurrence at a time. A read effect can change which symbols are accessible to the next form.

### What worked

The following uploads returned OK in `/ai/2026/12/14/Compiler-Toolkit/Common-Lisp`.

- `remarquee upload bundle ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/design-doc/01-engineering-an-interactive-common-lisp-implementation.md --name "CTK-CL-ROADMAP Interactive Common Lisp implementation" --remote-dir "/ai/2026/12/14/Compiler-Toolkit/Common-Lisp" --toc-depth 2 --non-interactive`
- `remarquee upload bundle ttmp/2026/12/14/CTK-CL-007--persistent-common-lisp-world-and-definition-cells/design-doc/01-object-identity-and-definition-lookup-in-a-live-lisp-world.md --name "CTK-CL-007 Persistent Common Lisp world" --remote-dir "/ai/2026/12/14/Compiler-Toolkit/Common-Lisp" --toc-depth 2 --non-interactive`
- `remarquee upload bundle ttmp/2026/12/14/CTK-CL-008--precise-common-lisp-heap-and-collection/design-doc/01-precise-collection-and-stable-references-in-a-persistent-lisp-world.md --name "CTK-CL-008 Precise collection" --remote-dir "/ai/2026/12/14/Compiler-Toolkit/Common-Lisp" --toc-depth 2 --non-interactive`
- `remarquee upload bundle ttmp/2026/12/14/CTK-CL-009--common-lisp-reader-and-printer/design-doc/01-reading-and-printing-live-common-lisp-objects.md --name "CTK-CL-009 Reader and printer" --remote-dir "/ai/2026/12/14/Compiler-Toolkit/Common-Lisp" --toc-depth 2 --non-interactive`
- `remarquee upload bundle ttmp/2026/12/14/CTK-CL-010--common-lisp-semantic-compiler/design-doc/01-compiling-common-lisp-forms-to-lexical-identities-and-closure-plans.md --name "CTK-CL-010 Semantic compiler" --remote-dir "/ai/2026/12/14/Compiler-Toolkit/Common-Lisp" --toc-depth 2 --non-interactive`

### What didn't work

The 009 and 010 uploads emitted `remote tree has changed, refresh the file tree` during concurrent cloud operations. Both retried and returned OK. Serialize later uploads.

### What I learned

A Collection constructor was available internally, so we could expose it instead of implementing a local view. `2f91345` includes its public behavior and test.

### What was tricky to build

An integration snapshot can include work still changing in another ticket. Track its tree ID independently of the commit.

### What warrants a second pair of eyes

The uninterned symbol table and host-owned code metadata have separate lifetimes. Check both under repeated loading.

### What should be done in the future

Build a redefinition and unwinding workload and run a cross-host checkpoint.

### Code review instructions

Review the index, guides and Gate logs on each ticket.

### Technical details

Parents retain forward reservations until evidence warrants opening the next set.
