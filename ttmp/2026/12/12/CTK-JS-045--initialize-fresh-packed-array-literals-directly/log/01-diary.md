---
Title: Diary
Ticket: CTK-JS-045
Status: active
Topics:
    - tooling
    - testing
DocType: log
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: Decisions, measurements, validation and publication history for CTK-JS-045.
LastUpdated: 2026-12-12T20:24:50.941536629-05:00
WhatFor: ""
WhenToUse: ""
---

# Diary

## Step 1 — Establish the scope and prove the prefix

I started the three-ticket series at 61e0f96 on branch `ctk-js-045/ssr-construction`. The first optimization changes how a fresh literal is initialized. The captured IR in CTK-JS-044 already identifies every relevant definition by its original array value.

### Prompt Context

**User prompt (verbatim)** “ok, create all 3 tickets with design doc, and ten implement them, commit at appropriate intervals and keep a detailed diary as you work (using the diary format from the skill)  .”

**Follow-ups (verbatim)** “you can use subagents if you want”

“after each ticket,  write a detailed project report for the obsidian vault as a deep dive technical analysis blog post using a textbook writing style (no analogies, see skill).
 Commit and push the bsidian vault when done (go-go-parc vault).”

**Assistant interpretation** Design all three before implementing. Keep isolated compiler commits, verify changes cumulatively and publish a technical article per implementation.

**Inferred user intent** Reduce the measured SSR costs while keeping the compiler frontend composable and documenting reproducible decisions.

### What I did

Created 045, 046 and 047 with docmgr. Verified that the other branch containing 045 refers to CTK-045, a different ticket. Assigned the loop and construction work to separate agents with disjoint editing boundaries. Read the prior replay, source lowering, helper and GC layout. Checked the vault and its dated report convention.

### Why

Changing all keyed stores would affect assignments, holes and prototype lookup. The literal problem has a narrow proof using the original array and indices.

### What worked

The captured b111 block has all three writes and one unrelated named read. The runtime already initializes every packed tagged slot with undefined.

### What didn't work

`ls -d docs/*guide* packages/toolkit/docs/*guide*` reported `zsh:1: no matches found: docs/*guide*`. Used packages/toolkit/docs. `ls -ld node_modules apps/js/node_modules` found only the root workspace dependencies and reported `ls: cannot access 'apps/js/node_modules': No such file or directory`. The repository links dependencies from its root.

### What I learned

The allocation must precede the first named read. Moving it or its initialization past the read would complicate resumption for no measured benefit.

### What was tricky to build

A property read may invoke JavaScript. The plan allows it only with an unrelated receiver and maintains the ordinary evaluation path.

### What warrants a second pair of eyes

Check exact SSA identity and that no placeholder is omitted in a holey allocation.

### What should be done in the future

Run the focused test on the parent, implement the lowering, then compare one 200-render capture against 044.

### Code review instructions

Read design-doc/01 and apps/js/src/whole.ts near the literal helper and define_own_keyed.

### Technical details

The measured input is the 044 bundle with two training renders and 200 evaluation renders. Keep all large generated artifacts in ignored ticket work directories.
