---
Title: Implementation diary
Ticket: CTK-CL-014B
Status: active
Topics:
    - frontend
    - testing
DocType: log
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: "Support package creation and changes from Lisp, a coherent type algebra, hash tables and remaining symbol operations."
LastUpdated: 2026-12-15T10:04:25.595457508-05:00
WhatFor: "Support package creation and changes from Lisp, a coherent type algebra, hash tables and remaining symbol operations."
WhenToUse: "Read before planning or changing this subsystem."
---

# Implementation diary

## Step 1 — Check the implementation boundaries before changing the runtime

The starting commit is `df8f90a`. I reviewed the guide against the live code, exercised its language assumptions using SBCL through Gate and uploaded the revised guide. No runtime code changed in this step.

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

- Inspected the package entry graph, symbol registration, dynamic binding scope, file phases, nominal record classification, type specification consumers, equality operations and the compiled unit loader.
- Added `gate/63-identity.ts` and `scripts/01-reference.mjs`. Captured the bootstrap observations in `sources/identity-reference.txt` and the Gate receipt in `sources/b14-probe.txt`.
- Revised the guide and related seven concrete files. `docmgr doctor --ticket CTK-CL-014B --stale-after 30` passed. Uploaded the pre-implementation revision to the requested folder.

### Why

The opening program distinguishes the current dynamic package from the package of a compiled literal. That distinction must work after file relocation and after an ordinary call. Hash presence and subtype certainty also require two returned values.

### What worked

All twelve reference packets matched the predicted results on tree `e494cab220e7528b`. The combined case returned `(NIL T T NIL)` followed by `(NIL T T T)`. The array key matched after its inactive contents and storage representation changed between key constructions.

### What didn't work

The first file search `rg -n 'TYPEP|TYPE-OF|COERCE|SYMBOL-NAME|GET-PROPERTIES|PACKAGE-ERROR-PACKAGE|REMPROP|WITH-PACKAGE-ITERATOR|WITH-HASH-TABLE-ITERATOR' apps/common-lisp/src/world/{*.ts}` produced `zsh:1: no matches found: apps/common-lisp/src/world/{*.ts}`. Repeated it from the directory with `rg -g '*.ts'`. The first guide still assumed pre-RET3 symbol lifetime. Replaced it with the traced ownership model and removed the obsolete plan to extract equality again.

### What I learned

Type membership is used by construction and handler selection. A DEFTYPE or SATISFIES callback may therefore cause allocation in a path that used to compute membership without allocating. File binding values also need tracing when a reader or loader runs outside Machine.drive.

### What was tricky to build

The default host Readtable exists even on bare worlds whose tests expect zero heap allocations. A Lisp readtable word should only be introduced as the execution environment is installed or a handle is requested.

### What warrants a second pair of eyes

Check the previously assumed nonallocating calls of Types.matches. Verify projections, uninterned names and pending words survive a forced collection between two top-level forms.

### What should be done in the future

Integrate the independent package, table and type changes. Measure resizing on the same standard symbol keys and account for every new archive observation.

### Code review instructions

Read the activation section at the end of the guide first. Review the ordered packets against the actual expressions in `scripts/01-reference.mjs`. Consult the web references in the guide for type certainty and stable hashing.

### Technical details

```sh
npm run -s gate -- link ttmp/2026/12/15/CTK-CL-014B--common-lisp-symbols-packages-hash-tables-and-types/gate/63-identity.ts && CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base df8f90a --no-supersede --suites cl/identity; npm run -s gate -- unlink 63-identity.local.ts
remarquee upload bundle ttmp/2026/12/15/CTK-CL-014B--common-lisp-symbols-packages-hash-tables-and-types/design-doc/01-implementing-package-identity-hashing-and-type-relations.md --name "CTK-CL-014B Symbol identity, tables and types - revised implementation guide" --remote-dir "/ai/2026/12/15/Compiler-Toolkit/Common-Lisp" --latex-header-file ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/03-wrapping.tex --toc-depth 2 --non-interactive
```

OK: uploaded CTK-CL-014B Symbol identity, tables and types - revised implementation guide.pdf -> /ai/2026/12/15/Compiler-Toolkit/Common-Lisp

## Step 2 — Trace file bindings and join package, hash and type services

I connected the readtable and package handles to the reader and file entry points, installed the new runtime services and checked relocation. The variable holding a copied readtable survives repeated collection between two forms. Its binding ends at file return.

### Prompt Context

Continuing the request in Step 1.

### What I did

- In `3db3fbe` I added tracked readtable handles, copy semantics, current table access at read time and tracing of host-installed bindings outside the VM driver.
- In `872bfd3` I connected the scoped type service and the DEFTYPE destructuring entry point from `f019cc9` to the active execution. `130c722` added the decision procedure.
- Integrated the `d01684d` package graph and `157a8e8` hash tables in `80b7e38`. The package iterator and hash iterator share `Syntax.iterator`. DEFCONSTANT uses the existing phased execution machinery. CONSTANTP recognizes self-evaluating objects, constant cells and quoted forms. SPECIAL-OPERATOR-P checks language identity.

### Why

Callbacks must use the active bindings. A plain World is also used in host tests before a Machine is installed. Introducing a table on its heap for every reader would make that lifetime unnecessarily expensive. One grammar for two iterators eliminates repeated capture and MACROLET code.

### What worked

The first Gate request covered 42 tests. The next reached 44 with the two compiler-symbol cases. The corrected integration reached 45 of 45 and typechecking. All 15 reference packets matched after interactive initialization and fresh-world loading on local tree `be71e60e96a24ffa`. See `sources/identity-actual.jsonl`.

### What didn't work

The third binding request on `b2b0896f64ba1618` had `44` passes and one failure. The exact error was `Error: unknown CL name CTK:REQUIRE-PACKAGE` at `apps/common-lisp/test/primitives.test.ts:37:29`. The first package installer exposed private helpers in the bare function table. The package author restricted their registration to the running machine. The fourth binding request passed.

### What I learned

The heap's root provider must see the current contents of a binding entry. SETQ can replace the original handle. A fresh object in the current binding becomes vulnerable before the next bytecode dispatch if only its initial object was retained.

### What was tricky to build

A bound cell in the type service is an executable dependency. Running a SATISFIES predicate can allocate or leave by transfer. `Machine.drive` installs the active type context and restores the previous context in finally. A nested call therefore sees the right machine without retaining a closed session.

### What warrants a second pair of eyes

Review READTABLE-CASE mode assignment and collector retirement of host associations. Double-check that all phase-sensitive definitions register in the fresh loader. LOAD-TIME-VALUE is classified by the language as a special operator and its actual file initialization semantics are still scheduled for CL-014D.

### What should be done in the future

Replay the complete cumulative suite after the pending string classification changes. Keep symbols tested by package visibility distinct from functions verified by execution.

### Code review instructions

Start at `test/file-bindings.test.ts`. Follow `Session.fileScope` into `Machine.withBinding` and compare `World.readtable` with `Reader.table`. Review the two consumers of `Syntax.iterator` and the top-level constant expansion in `compiler-symbols.ts`.

### Technical details

The first four binding requests used the same command. After the additional SBCL probe, the last request combined both suites.

```sh
npm run -s gate -- link ttmp/2026/12/15/CTK-CL-014B--common-lisp-symbols-packages-hash-tables-and-types/gate/67-integration.ts && CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base df8f90a --no-supersede --suites cl/identity-integration,typecheck/apps/common-lisp; npm run -s gate -- unlink 67-integration.local.ts
npm run -s gate -- link ttmp/2026/12/15/CTK-CL-014B--common-lisp-symbols-packages-hash-tables-and-types/gate/63-identity.ts && CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base df8f90a --no-supersede --suites cl/identity; npm run -s gate -- unlink 63-identity.local.ts
npm run -s gate -- link ttmp/2026/12/15/CTK-CL-014B--common-lisp-symbols-packages-hash-tables-and-types/gate/63-identity.ts && npm run -s gate -- link ttmp/2026/12/15/CTK-CL-014B--common-lisp-symbols-packages-hash-tables-and-types/gate/67-integration.ts && CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base df8f90a --no-supersede --suites cl/identity,cl/identity-integration,typecheck/apps/common-lisp; npm run -s gate -- unlink 67-integration.local.ts; npm run -s gate -- unlink 63-identity.local.ts
```

Tree `2d2017886f51599a` confirmed SBCL's answers for the three added probes. Only the printed representation of the single-float threshold differs between hosts. The runner checks its floating format and compares its exact value.
