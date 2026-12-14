---
Title: Implementation diary
Ticket: CTK-AUTOMATA-001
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
LastUpdated: 2026-12-13T21:02:36.605709683-05:00
WhatFor: ""
WhenToUse: ""
---

# Implementation diary

## Step 1 — Pin an independent machine

I isolated the automata compiler and checked how to produce independent answers.

### Prompt Context

> then implement all 6 (in parallel i guess? in worktrees or so?), telling them to ccommit at appropriate intervals and keep a detailed diary as you work (using the diary format from the skill) and when finished,  write a detailed project report for the obsidian vault as a deep dive technical analysis blog post using a textbook writing style (no analogies, see skill).
>  Commit and push the bsidian vault when done (go-go-parc vault).

**Assistant interpretation** Implement Automata and deterministic execution and record reproducible evidence.

**Inferred user intent** Evaluate the toolkit on actual compiler architectures.

### What I did

Cloned jeapostrophe/automata and used `racket -S /tmp/ctk-rkt-collects` with `machine-accepts?` on a sequence.

### Why

Comparing successive stages alone can miss shared construction bugs.

### What worked

`raco pkg catalog-show automata-lib` resolved 6abe851b83b18fcdcb8f2b19ab87cdabc90c71ce and the literal query returned #t.

### What didn’t work

No probe failed.

### What I learned

Expose the library as the automata collection.

### What was tricky to build

An isolated collection link avoids system installation.

### What warrants a second pair of eyes

Check empty-word acceptance.

### What should be done in the future

Generate fixtures and implement the compiler.

### Code review instructions

Read the guide and inspect the table.

### Technical details

Base commit `532e962`. CTK-AUTOMATA-001 on `ctk-repro/automata`.

## Step 2 — Build executable transition tables

I implemented Thompson construction, reachable subsets, partition refinement, an executable table and breadth-first witness search.

### Prompt Context

See Step 1 for the user request.

**Assistant interpretation** Implement Automata and deterministic execution and record reproducible evidence.

**Inferred user intent** Evaluate the toolkit on actual compiler architectures.

### What I did

Ran `npm install --offline --ignore-scripts --no-audit --no-fund` and generated apps/automata/test/reference.json from scripts/02-reference.rkt using the pinned Racket collection.

### Why

An explicit alphabet keeps labels available even when the toolkit sees only successors.

### What worked

`node --conditions=ctk-source apps/automata/src/example.ts` produced 12 NFA states, four reachable subsets and three quotient states. The witness was null and aab was accepted.

### What didn’t work

No program errors.

### What I learned

Closure over an expanding set terminates because each state is inserted once.

### What was tricky to build

The empty witness and no witness are different results. Column indices can differ on the right machine.

### What warrants a second pair of eyes

Review the order-independent column mapping and retention of original paths.

### What should be done in the future

Wire the fixture, pairwise distinguishability tests and Gate suites.

### Code review instructions

Inspect src/regex.ts and table.ts, then compare the suffix trace to the guide.

### Technical details

Base commit `532e962`. CTK-AUTOMATA-001 on `ctk-repro/automata`.
