---
Title: Implementation diary
Ticket: CTK-CL-007
Status: active
Topics:
    - frontend
    - testing
DocType: log
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: "Object identity and definition lookup in a live Lisp world"
LastUpdated: 2026-12-14T23:20:25.42416879-05:00
WhatFor: "Object identity and definition lookup in a live Lisp world"
WhenToUse: "Read before planning or changing this subsystem."
---

# Implementation diary

Records the design, evidence and implementation decisions for CTK-CL-007.

## Step 1 — Establish symbol identity

A world persists from one evaluation to the next. I separated global symbol identity from the per-module numbering in Atoms.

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

**Interpretation.** Provide the persistent runtime identity needed by the reader and VM. The intended outcome is a testable package and definition model.

### What I did

Inspected apps/common-lisp/src/atoms.ts and index.ts. Queried the reference namespace with `sbcl --noinform --disable-debugger --script ttmp/2026/12/14/CTK-CL-007--persistent-common-lisp-world-and-definition-cells/scripts/01-names.lisp`.

### Why

Reader identity depends on accessible standard names, including names whose implementations will arrive later.

### What worked

SBCL 2.2.9.debian yielded 978 external names, recorded as data in sources/names.txt.

### What didn't work

No extraction failures observed. Exported names do not prove that the associated functions work.

### What I learned

A compiler must distinguish accessible, present and external symbols. A spelling alone cannot distinguish imports or shadowing.

### What was tricky to build

Word ownership spans the symbol table and a separately collected object heap. Distinct runtime namespaces need disjoint IDs.

### What warrants a second pair of eyes

Check uninterned names and package conflict behavior independently of the reader.

### What should be done in the future

Build a package graph, versioned cells and root provider, then stress captured definitions under collection.

### Code review instructions

Review scripts/01-names.lisp and the compiler's existing per-module atoms.

### Technical details

Use a single bootstrap name inventory. Defer prebinding functions until executable code exists.

## Step 2 — Link the package graph and make definition roots precise

The two concrete consumers of an ordered view were package lookup and existing toolkit definitions. I exposed the existing class and checked it in both distribution and source form.

### Prompt Context

Continuing the request in Step 1.

### What I did

- Reviewed and delivered `907548f` with `remarquee upload bundle ttmp/2026/12/14/CTK-CL-007--persistent-common-lisp-world-and-definition-cells/design-doc/01-object-identity-and-definition-lookup-in-a-live-lisp-world.md --name "CTK-CL-007 Persistent Common Lisp world" --remote-dir "/ai/2026/12/14/Compiler-Toolkit/Common-Lisp" --toc-depth 2 --non-interactive`. The cloud returned `OK: uploaded CTK-CL-007 Persistent Common Lisp world.pdf`.
- `2f91345` exports Collection with a type and runtime test. `a6eb992` implements symbol identity, definitions and host roots. Added CTK for private reader markers by agreement with the reader owner.

### Why

A bound global is a GC root. Scanning a set of currently bound cells also avoids walking all 978 names on each allocation. Self-valued symbols are immediate.

### What worked

- `npm run -s gate -- link ttmp/2026/12/13/CTK-API-001--composable-compiler-api/gate && CTK_THIRD_PARTY=/tmp/ctk-api-quickjs.ueeU113n npm run -s gate -- test --here --base 6c90fb0 --no-supersede --suites test/packages/toolkit,typecheck/packages/toolkit,definitions/dist,definitions/quickjs; npm run -s gate -- unlink` passed 87 tests per mode, types, dist and QuickJS.
- `npm run -s gate -- test --here --base 6c90fb0 --no-supersede --suites test/apps/common-lisp,typecheck/apps/common-lisp` passed 123 per mode plus types in a shared snapshot. See sources/cl007-*.txt.

### What didn't work

A probe for `packages/toolkit/src/tk.ts` returned `No such file or directory`. Public exports are in index.ts. The toolkit constructor was type-only at that boundary. No test failures in these requests.

### What I learned

The package graph requires a reverse use edge. An export can introduce a conflict after use succeeds. Two incoming paths to the same symbol do not conflict.

### What was tricky to build

Removing a shadow can expose two inherited names. A shadowing import replaces the present entry directly without exposing the intermediate ambiguity.

### What warrants a second pair of eyes

Review home package changes, names with multiple paths and root transfer during a redefinition.

### What should be done in the future

Qualify again after integration and publish the project article. Trace uninterned symbols when expansion starts producing large numbers.

### Code review instructions

Start in apps/common-lisp/test/world.test.ts, then review world.ts and packages/toolkit/src/collection.ts.

### Technical details

Local Gate used the existing CTK-API-001 definition suites and a previously built qjs-run. The temporary link was removed.
