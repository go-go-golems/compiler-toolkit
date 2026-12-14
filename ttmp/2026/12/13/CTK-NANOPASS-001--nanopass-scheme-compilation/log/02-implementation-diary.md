---
Title: Implementation diary
Ticket: CTK-NANOPASS-001
Status: active
Topics:
    - tooling
    - testing
DocType: log
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: ""
LastUpdated: 2026-12-13T21:01:45.830172196-05:00
WhatFor: ""
WhenToUse: ""
---

# Implementation diary

## Step 1 — Confirm the existing Scheme boundary

I isolated the experiment at `532e962` and reviewed the production pipeline against the design. The research question is whether independently checked grammar restrictions preserve all of the existing compiler’s observations, including those in programs that reify continuations.

### Prompt Context

**User prompt (verbatim)**

> then implement all 6 (in parallel i guess? in worktrees or so?), telling them to ccommit at appropriate intervals and keep a detailed diary as you work (using the diary format from the skill) and when finished,  write a detailed project report for the obsidian vault as a deep dive technical analysis blog post using a textbook writing style (no analogies, see skill).
>  Commit and push the bsidian vault when done (go-go-parc vault).

**Assistant interpretation** This branch implements CTK-NANOPASS-001. The parent integrates the other studies and publishes the combined report.

**Inferred user intent** Validate the toolkit on the full compiler, with auditable intermediate representations and measured evidence.

### What I did

- Created `ctk-repro/nanopass` at `/tmp/ctk-repro-nanopass` with `git worktree add -b ctk-repro/nanopass /tmp/ctk-repro-nanopass 532e962`.
- Reviewed expansion, continuation transformation, lowering, the Chibi harness and the Gate policy.
- Created this diary using `docmgr doc add --ticket CTK-NANOPASS-001 --doc-type log --title 'Implementation diary'`.

### Why

Core already tracks declarations by object identity. Typed checks on this representation can enforce smaller languages without reparsing source or modifying the shared Mid backend.

### What worked

`npm install --offline --no-audit --no-fund` installed 32 packages after escalation. A public `node --conditions=ctk-source` probe with a constant graph input and a dependent stage returned 2 from input 1.

### What didn't work

The first `npm install --offline --no-audit --no-fund` failed with `Error: spawnSync /tmp/ctk-repro-nanopass/node_modules/esbuild/bin/esbuild EPERM` in the sandbox. Retrying the same command with the permission necessary for the install script succeeded.

### What I learned

`continuations.ts` computes the procedure captures of transformed expressions. Its roots have fixed addresses. A procedure verifier must recognize these references even without corresponding closure slots.

### What was tricky to build

The lowered Core form of a nonrecursive initializer group can encode both parallel and sequential source binding. Resolution gives each binding its own identity. The validator can follow the lowerer's established sequential visibility after checking each right hand side.

### What warrants a second pair of eyes

Inspect temporaries created for mutable reads and the handling of roots inside procedures.

### What should be done in the future

Implement the checked stages, compare both paths with the whole-file Chibi fixture and record structural metrics.

### Code review instructions

Read `src/core.ts` and `src/lower.ts` in the Scheme workspace beside the guide’s restrictions L0 through L3.

### Technical details

This branch starts at the parent design commit. All Gate plans and requests use `--base 532e962`. No validation verdict was requested during setup.

## Step 2 — Check each grammar and preserve operand evaluation

The new graph exposes the production Core and three restricted languages. A small structural probe now shows exactly where expressions and bindings grow. The host entry point and Mid lowerer are common to both routes.

### Prompt Context

See Step 1. The goal here is an inspectable implementation in the existing Scheme workspace.

### What I did

- Added a postorder traversal, scope and grammar verifiers, three transformations and a toolkit stage graph in `apps/scheme/src/nanopass/`.
- Factored the original execution path into `emit` and exposed `experiment` and `compileNanopass`.
- Used `node --conditions=ctk-source --input-type=module` with `experiment('(import (scheme base)) (let ((x 40)) ((lambda (y) (+ x y)) 2))')` and read the four stage results.

### Why

An input binding already has a unique object, owner and storage mode. Fresh temporaries reuse that structure and cannot be captured because they are introduced within a single expression. The copied binding array keeps earlier cached stages stable.

### What worked

The closure example retained 58 procedures at each stage. The verifier visited 1,824 expressions at L0 and L1, 1,912 at L2 and 3,408 at L3. Binding totals were 289, 289, 333 and 1,327 respectively.

### What didn't work

No error in the structural probe. This checkpoint has no Gate verdict yet.

### What I learned

Even this small example brings in enough library code that the number of administrative bindings is substantial. Mid operation counts must be recorded separately from Core size.

### What was tricky to build

The guide sketched nested singleton lets. I used one nonrecursive group in operand order. The existing lowerer evaluates the group sequentially and each initializer's introduced binding is fresh, so this preserves the same reads while avoiding added nesting proportional to call arity. Each synthetic binding and read has its own source location.

### What warrants a second pair of eyes

`verify` follows scope and inspects closure sites as well as bodies. A binding referenced by the correct numeric ID but the wrong object must fail.

### What should be done in the future

Add checks for illegal intermediate forms, mutable operator and argument reads, recursive groups and full Chibi behavior.

### Code review instructions

Start at `src/nanopass/pipeline.ts`. Follow `freeze` in `passes.ts` through the nonrecursive group emission in `src/lower.ts`.

### Technical details

L2 leaves atomic predicates unchanged. L3 names all operators and operands once, including an atomic cell read, so later writes cannot move ahead of earlier reads. The existing call fields `spread` and `small` survive reconstruction.
