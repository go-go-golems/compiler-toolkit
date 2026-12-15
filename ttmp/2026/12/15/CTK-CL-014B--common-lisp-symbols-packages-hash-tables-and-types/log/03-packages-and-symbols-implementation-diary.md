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
    - Path: repo://apps/common-lisp/src/world/package-macros.ts
      Note: Phase-aware declaration and iteration macros
    - Path: repo://apps/common-lisp/src/world/packages.ts
      Note: Package procedures and registration
    - Path: repo://apps/common-lisp/src/world/world.ts
      Note: Package graph, symbol owners and record lifetime
    - Path: repo://ttmp/2026/12/15/CTK-CL-014B--common-lisp-symbols-packages-hash-tables-and-types/scripts/10-packages.mjs
      Note: SBCL packet comparison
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
