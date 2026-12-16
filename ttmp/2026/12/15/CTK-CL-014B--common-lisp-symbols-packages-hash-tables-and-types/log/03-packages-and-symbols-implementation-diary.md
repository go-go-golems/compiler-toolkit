---
Title: Packages and symbols implementation diary
Ticket: CTK-CL-014B
Status: active
Topics:
    - frontend
    - testing
DocType: log
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://apps/common-lisp/src/world/keywords.ts
      Note: Avoid interning during option parsing
    - Path: repo://apps/common-lisp/src/world/package-macros.ts
      Note: Phase-aware declaration and iteration macros
    - Path: repo://apps/common-lisp/src/world/packages.ts
      Note: Package procedures and registration
    - Path: repo://apps/common-lisp/src/world/sequences.ts
      Note: Resolve only existing option names
    - Path: repo://apps/common-lisp/src/world/world.ts
      Note: Package graph, symbol owners and record lifetime
    - Path: repo://apps/common-lisp/test/packages.test.ts
      Note: Graph model, reachability and keyword traversal regressions
    - Path: repo://ttmp/2026/12/15/CTK-CL-014B--common-lisp-symbols-packages-hash-tables-and-types/scripts/10-packages.mjs
      Note: SBCL packet comparison
    - Path: repo://ttmp/2026/12/15/CTK-CL-014B--common-lisp-symbols-packages-hash-tables-and-types/sources/10-comparison.txt
      Note: Final result packets and regression names
ExternalSources: []
Summary: ""
LastUpdated: 2026-12-15T13:11:39.657842293-05:00
WhatFor: ""
WhenToUse: ""
---

# Packages and symbols implementation diary

## Step 1 — Attach package objects to one live namespace

A package is a mutable namespace that Lisp programs can hold as a value. Its canonical name and nicknames index an identity shared between the host, reader and VM. Distinguishing a symbol's home, the packages in which it is present, and the packages in which it is inherited is essential to its lifetime.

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

**Assistant interpretation** Implement the package and symbol portion of the revised CL-014B guide. Own the namespace, dynamic read and print operations, VM surface, comparison probes and targeted tests. The coordinating agent handles integration, the chapter corpus, checkpoint, upload and vault report.

**Inferred user intent** The same Lisp program should retain its identities when run interactively or compiled once and loaded into a new world.

### What I did

- Read the activation guide and followed the existing cell, package graph, heap attachment and macro expansion paths. Coordinated dynamic bindings and the shared iterator expansion with the VM and hash table authors.
- Compared ten independent result packets from SBCL before adding the VM path to the same Gate suite. The cases exercise nicknames, shadowing, inheritance, imports, renaming, deletion, iteration, fresh symbols, function bindings and shallow property-list copies.
- Added lazy package records, reverse use edges, batch checks before import, use and export, and tracing of retained deleted packages. Extended the existing symbol definition cells for documentation.
- Used the active lookup function for dynamic package selection in reader and printer. A reader feature expression selects keyword syntax locally, leaving the caller's package binding alone.

### Why

A separate Lisp-only symbol map would require synchronizing intern, import, delete, read and print with host compilation. Reusing the existing package and cell identities gives the graph one owner. Allocating a Lisp record only when a package becomes a first-class value preserves allocation-free creation of bare worlds.

### What worked

In tmux, `npm run -s gate -- test --here --base df8f90a --no-supersede --suites cl/packages` passed on tree `174b74cb53ae8439` (SBCL probe job `e42420-j2`). The exact packets are in [10-reference.json](../sources/10-reference.json). After VM registration, adding `,typecheck/apps/common-lisp` passed on tree `9e75c4bf29cc187e` (jobs `7482e3-j2` and `7482e3-j3`). Interactive and fresh compile/load both matched all ten packets. See [10-early.txt](../sources/10-early.txt).

### What didn't work

- An early inspection with `../../test/*symbol*.ts` returned `zsh:1: no matches found: ../../test/*symbol*.ts`. I inspected `../../test/world.test.ts` instead.
- Concurrent Gate typecheck job `c8b815-j2` reported `src/world/world.ts(297,9): error TS2722: Cannot invoke an object which is possibly 'undefined'.` An explicit return from the throwing branch lets TypeScript narrow the remaining callback.
- The coordinator's integration test at `primitives.test.ts:33` reported `Error: unknown CL name CTK:REQUIRE-PACKAGE`. Bare primitive registration enumerates public CL names. I restricted the internal helpers to a machine and preserved the bare public surface.

### What I learned

A successful lookup of NIL has a non-NIL second result. That status is the way to distinguish NIL inherited from CL from a missing symbol. In the deletion probe the package retains identity while its name and the home of the imported uninterned symbol become NIL.

### What was tricky to build

Export can introduce a conflict in another package after use relationships exist. Reverse edges make every affected package available for preflight. Deletion must remove both directions before releasing symbol owners. A deleted package can still be live through an ordinary variable.

### What warrants a second pair of eyes

The dynamic lookup during nested callbacks and the effect of continuing from a conflict deserve explicit regression cases. The first ten packets do not establish error behavior or collection safety.

### What should be done in the future

Exercise continuable conflicts, compilation failures and forced collection. Coordinate remaining ANSI failures by identity with the parent.

### Code review instructions

Read [world.ts](../../../../../../apps/common-lisp/src/world/world.ts) from `LispPackage.accessible` through `unintern`, then `World.packageWord` and the reader and printer lookup changes. Review the independent SBCL probe in [10-packages.mjs](../scripts/10-packages.mjs).

### Technical details

The configuration is linked with `npm run -s gate -- link ttmp/2026/12/15/CTK-CL-014B--common-lisp-symbols-packages-hash-tables-and-types/gate/64-packages.ts` and removed with `npm run -s gate -- unlink 64-packages.local.ts` at each run. The comparison is local, x64, and single mode. It supplements the coordinator's full Gate requests. No laptop timing was taken.

## Step 2 — Test every ordering of visibility changes, then inspect the observer

**Commit** `d01684d` records the first working graph, VM procedures, macros, syntax lookup and reference probes. This step adds regression tests, compares the graph to a small visibility model, and fixes an observable side effect in the argument parser.

### Prompt Context

**User prompt (verbatim)** See Step 1.

**Assistant interpretation** The package implementation needs proof beyond the first examples, including events the ordinary compiler rarely emits and conflicts that cross several package boundaries.

**Inferred user intent** Exercise realistic workflows against the shared compiler. Trace discrepancies to their actual cause even when that means repairing another part of the runtime.

### What I did

- Added [packages.test.ts](../../../../../../apps/common-lisp/test/packages.test.ts) to the normal app tests and the focused Gate script. Checked a deleted handle through collection, retained imports and a second package reusing the spelling. Used stress collection for uninterned definitions, property lists and continuable conflicts.
- Checked interactive persistence, restoration after failed compilation and failed load, runtime printer lookup, feature expressions and escaped names. Loaded a separate compiler's units containing a reexport and a shadowing import into a fresh world.
- Created a single-name model with two source packages and one consumer. There are four operations, use and export per source. Permuting all four gives 24 orders. Shared versus distinct identity and local shadow versus no shadow give 96 traces. Each prefix checks both lookup and enumeration, or the predicted conflict.
- Routed duplicate nicknames, missing import names and conflicting imports through the existing condition system. Checked correctable operations against [MAKE-PACKAGE](https://www.lispworks.com/documentation/HyperSpec/Body/f_mk_pkg.htm), [DEFPACKAGE](https://www.lispworks.com/documentation/HyperSpec/Body/m_defpkg.htm) and [IMPORT](https://www.lispworks.com/documentation/HyperSpec/Body/f_import.htm). The tests exercise both nonlocal exits and CONTINUE. Tightened [GENSYM](https://www.lispworks.com/documentation/HyperSpec/Body/f_gensym.htm) operand and counter checks to report a typed datum through Lisp.
- Separated the private enumeration control tag from the public symbol status. Traversal uses a quoted CL macro name. WITH-PACKAGE-ITERATOR uses the shared local macro helper and returns the required keyword status.
- Compared raw and sorted traversals of KEYWORD. Checked that sorting, duplicate removal and counting did not intern any additional names while parsing options.

### Why

The graph can change in either order. A late export can conflict just as an early export followed by a new use can. Checking only the final visible symbols would miss conflicts raised too early and partially published names. Similarly, the set of keywords is itself observable. Comparing reported cardinalities alone can conceal mutations introduced during observation.

### What worked

The focused command was `npm run -s gate -- test --here --base df8f90a --no-supersede --suites cl/packages,typecheck/apps/common-lisp`, run through tmux with Step 1's link commands. Each tree passed at its own coverage level.

| Tree | Job | Added evidence |
| --- | --- | --- |
| `39b5e96167b0c18b` | `1a818a-j3` | Eight package tests, ten SBCL packets in each VM scenario |
| `03a3261fbb526314` | `c22d7b-j3` | Eleven tests including additional continuable errors and gensym type evidence |
| `b7c2d5f301dce433` | `49d1a8-j3` | Twelve tests including all 96 model traces |
| `ff996351b27c6cfd` | `50517f-j3` | Thirteen tests including direct iteration without sorting |

### What didn't work

- The coordinator's initial chapter replay `d7eb39-j2` reported `unknown heap handle` for GENSYM.ERROR.8 and .12 and `expected a nonnegative gensym counter` for .10 and .11. I checked the kind and sign before extraction. In `891592-j2` all 1,112 reviewed symbol cases matched.
- That latter job matched 290 of 303 package cases. Twelve involved missing helpers or language features under development by the coordinator. DO-EXTERNAL-SYMBOLS.5 expected `["T"]` and got `["NIL"]`. Direct iteration passed, so I reproduced the helper's sorting operation and compared the full package before and after each pass.
- `npm run -s gate -- test --here --base df8f90a --no-supersede --suites cl/packages` on tree `f1d3071c154c85f6`, job `334eab-j2`, failed with `AssertionError [ERR_ASSERTION]: Expected values to be strictly deep-equal:` and `+   'ALLOW-OTHER-KEYS'`. The same command on `474b91b0d93568c7`, job `b164fd-j2`, after the first fix and extension to duplicate removal, failed with the same assertion and `+   'FROM-END'`.
- Shell inspection once reported `zsh:1: no matches found: apps/common-lisp/src/world/macro*.ts`, and `rg: lists.ts: No such file or directory (os error 2)`. I used the actual modules `expand.ts` and `list.ts`. Truncated listings piped through `head` occasionally reported `cut: write error: Broken pipe` or `ls: write error: Broken pipe` after the requested lines.

### What I learned

The helper defines both traversal functions before calling either. Moving private tags out of KEYWORD removes one source of mutation but does not explain this failure. SORT invoked ordinary keyword parsing after the first traversal. Resolving its optional ALLOW-OTHER-KEYS marker by interning changed the package before the second traversal. The sequence helper repeated this for every permitted option, even absent ones.

### What was tricky to build

Recovering a late export must leave a shadow in the package that would inherit the name. Recovering a conflicting import keeps the requested symbol. Both cases are handled by the same graph operation after the handler has selected CONTINUE. The holder of the old symbol may survive after its home entry vanishes, and liveness must follow that path.

### What warrants a second pair of eyes

The model uses one disputed spelling and two source packages. Its 96 traces cover all orderings of those four events only. The broader tests cover nicknames, multiple names and deletion separately. General symbol enumeration snapshots eligible identities, so the snapshot costs space proportional to the number of entries visited.

### What should be done in the future

The roadmap's later LOOP work can recover excluded iterator helper tests. Full generic DOCUMENTATION on classes and methods needs the CLOS layer. This ticket covers package and symbol cells.

### Code review instructions

Start with the last two tests for visibility and sorted iteration. Follow `LispPackage.checkIncoming`, `parseKeywords` and the sequence `options` helper. Then inspect the focused script's ten forms for the boundaries of the independent SBCL evidence.

### Technical details

The new lookup uses the world's canonical KEYWORD package. An accepted keyword that has never been interned cannot appear as the identical key in a supplied argument list. The regression also passes explicit FROM-END and ALLOW-OTHER-KEYS to establish that looking up existing symbols preserves ordinary argument semantics.

The corrected comparison on tree `31613572533da1aa` passed typecheck (`536405-j2`) and all thirteen package tests plus the two ten-packet comparisons (`536405-j3`). The sorted traversal, duplicate removal, counting and explicit-keyword assertions are all active in this run. See [10-visible.txt](../sources/10-visible.txt).

## Step 3 — Exercise logical strings and dynamic print syntax

**Commit** `8b227c0` includes the visibility model, the package recovery tests and fixes for the two keyword mutations. The final checks add interactions with the adjacent array and syntax work in the shared tree.

### Prompt Context

**User prompt (verbatim)** See Step 1.

**Assistant interpretation** Confirm that the shared string and reader interfaces preserve package semantics as definitions in adjacent runtime modules evolve.

**Inferred user intent** A package operation should accept a valid Lisp string even when its storage has no ordinary character buffer. Round-trip tests must cover a context that would change unescaped names.

### What I did

- Added read-after-print checks in upcase, downcase, preserve and invert mode. The test uses an external name, an internal name containing a vertical bar, the standard LIST symbol, a keyword and a renamed package whose name contains a space.
- Added a dynamic readtable test using PRIN1-TO-STRING, and checks for NIL-element strings, displaced arrays, MAKE-SYMBOL, INTERN, FIND-SYMBOL, MAKE-PACKAGE and FIND-PACKAGE.
- Included the test file explicitly in the Gate fingerprint and saved the result packets and pass counts. Removed timestamps and durations from the copied job output.

### Why

Reading back the same spelling is insufficient when two packages contain identically named symbols. Comparing the word checks identity. A displaced array presents a shorter logical name than its backing string, so comparing against the intended package also tests selection of the string abstraction.

### What worked

The Step 2 focused command passed on tree `a945ce5880f4145e` at HEAD `8b227c0` with working changes. Typecheck is job `f4a12f-j2`. The suite in `f4a12f-j3` passed 15 tests and matched all ten SBCL packets in both execution paths. See [10-logical.txt](../sources/10-logical.txt) and [10-comparison.txt](../sources/10-comparison.txt).

### What didn't work

No new failures in this run. The two negative controls on sorted iteration are recorded in Step 2.

### What I learned

Correctly escaping a package prefix is just as important as escaping its symbol. In the downcase and invert cases a standard uppercase name also needs quoting to retain its identity.

### What was tricky to build

The same printer instance serves successive contexts. Both readtable and package selection must happen when printing the token, after entering the dynamic scope.

### What warrants a second pair of eyes

This validates four case modes with standard escapes. An arbitrary custom readtable may redefine punctuation, and general round trips under those definitions require a matching printer customization.

### What should be done in the future

Consult the coordinating diary for the final ANSI chapter counts, both check modes and remote checkpoint. Those results have a different denominator from the ten manual SBCL observations.

### Code review instructions

Read the last two tests in `apps/common-lisp/test/packages.test.ts`, followed by `Printer.symbol`, `Reader.atom` and `array-text.ts`. The tests bind, rename and mutate the same objects across calls.

### Technical details

The diagnostic comparison file retains the JSON packets and test names from the Gate log. It omits the job preamble and timing fields. Gate verification uses the checked-in expectations and live SBCL reference every time.
