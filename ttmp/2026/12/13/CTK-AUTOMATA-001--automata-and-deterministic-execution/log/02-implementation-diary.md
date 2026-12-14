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

## Step 3 — Verify labels, epsilon closure and equivalence

Added application documentation, fixture comparisons and minimum-state checks to the workspace tests.

### Prompt Context

See Step 1 for the user request.

**Assistant interpretation** Implement Automata and deterministic execution and record reproducible evidence.

**Inferred user intent** Evaluate the toolkit on actual compiler architectures.

### What I did

Ran `npm run -s gate -- test --base 532e962 --suites test/apps/automata,typecheck/apps/automata` and its `--here` form while the x64 queue waited for memory.

### Why

A finite set of words alone cannot demonstrate minimization correctness.

### What worked

Local Gate r1 on 9bd5b6f32148fe5f passed five tests in each mode and typechecking. Remote r5580 listed five items.

### What didn’t work

`npm run -s gate -- plan test --base 532e962` initially reported `error: unable to create temporary file: Read-only file system` while preparing the Git tree. The authorized retry succeeded.

### What I learned

New workspace registration selects unrelated typechecks. The parent handles the wider run.

### What was tricky to build

A swapped column and a changed alphabet order test distinct properties.

### What warrants a second pair of eyes

Review the deliberately swapped transition labels.

### What should be done in the future

Include the integrated checkpoint in the parent comparison.

### Code review instructions

See apps/automata/test/automata.test.ts and commit 8754772.

### Technical details

Base commit `532e962`. CTK-AUTOMATA-001 on `ctk-repro/automata`.

## Step 4 — Verify both architectures and compare stage counts

Recorded the shared Gate result for 8754772 and 9808c04 in the integration worktree.

### Prompt Context

See Step 1 for the user request.

**Assistant interpretation** Implement Automata and deterministic execution and record reproducible evidence.

**Inferred user intent** Evaluate the toolkit on actual compiler architectures.

### What I did

Inspected `npm run -s gate -- test --base 532e962 --suites test/apps/automata,typecheck/apps/automata` and the parent replay.

### Why

Run the same fixture comparisons with checks off and on on each host.

### What worked

r5580 passed all five items. Both uu and bling reported 5 tests in each mode. The x64 typecheck passed.

### What didn’t work

No new application failures.

### What I learned

Reordering the alphabet reruns determinization, minimization and recognizer construction. The 12-state NFA remains cached.

### What was tricky to build

The time spent waiting for a host belongs to the scheduler, so I separated it from execution in the parent query.

### What warrants a second pair of eyes

Review the alphabet permutation in distinguish and the empty witness case.

### What should be done in the future

Retain this example as a control when extending the input language.

### Code review instructions

Read apps/automata/README.md, scripts/02-reference.rkt and sources/gate-r5580.txt. Compare the parent replay at 47d9de7.

### Technical details

Base commit `532e962`. CTK-AUTOMATA-001 integrated from `ctk-repro/automata`.

## Step 5 — Compile priority lexers

> don't skimp on proper implementations either, btw, we don't want to just do toy studies.

> could eac example benefit from more testing, how many shortcuts did you take / what do you know needs to still be addressed?

I added a second client of the automata compiler.

### Prompt Context

See Step 1 for the user request.

**Assistant interpretation** Implement Automata and deterministic execution and record reproducible evidence.

**Inferred user intent** Evaluate the toolkit on actual compiler architectures.

### What I did

Ran `npm run -s gate -- test --base 532e962 --suites test/apps/automata,typecheck/apps/automata --here`.

### Why

States accepting different rules must remain distinct.

### What worked

The JS pattern probe returned true and false. Gate r1 on 7e1ad9f7cdfa9081 passed nine tests per mode and typechecking with 100,564 source comparisons and 256 suffix states.

### What didn’t work

No new failure.

### What I learned

Check quotient transitions and outputs jointly.

### What was tricky to build

Resume at the last acceptance after failed lookahead.

### What warrants a second pair of eyes

Review priority for a keyword inside an identifier.

### What should be done in the future

Stress failed lookahead before claiming linear scanning.

### Code review instructions

Read src/lexer.ts and test/lexer.test.ts.

### Technical details

Base commit `532e962`. CTK-AUTOMATA-001 on `ctk-repro/automata`.
