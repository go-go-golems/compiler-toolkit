---
Title: Diary
Ticket: CTK-JS-APPS-008
Status: active
Topics:
    - testing
    - tooling
DocType: log
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: ""
LastUpdated: 2026-12-13T09:52:58.711259786-05:00
WhatFor: ""
WhenToUse: ""
---

# Diary


## Step 1 — Establish the target and publish the guide

Starting at 32c6d43, I traced the boundary of APPS-007 and the first x64 operations beyond it. The new ticket covers whole-program assembly in the native compiler.

### Prompt Context

**User prompt (verbatim)**

<pre>
ok, continue. new ticket + design document as usual, Create  a detailed analysis / design / implementation guide that is for a new intern, explaining all the parts of the system needed to understand what it is, with prose paragraphs and bullet point sand pseudocode and diagrams and api references and file references. It should be very clear and technical. Store in the ticket and the nupload to remarkable.


Then implement, commit at appropriate intervals and keep a detailed diary as you work (using the diary format from the skill)

and when done  write a detailed project report for the obsidian vault as a deep dive technical analysis blog post using a textbook writing style (no analogies, see skill).
 Commit and push the bsidian vault when done (go-go-parc vault).
</pre>

**Interpretation**  Extend the native compiler through the x64 backend. Keep the system assembler and linker, verify execution and publish a separate technical article.

### What I did

Created the ticket, tasks and documents using docmgr. Read the previous receipt, its native Mid artifact and the backend. Wrote an intern guide tracing both programs through allocation, assembly and linking.

### Why

The earlier integer-only assembly experiment omitted the top-level caller. The whole-program path tests a backend working on hundreds of functions and an image.

### What worked

The Node JSON probe over APPS-007 scripts/work/program.mid counted 5,530 i64 constants including 39 outside both short immediate ranges. `docmgr doctor --ticket CTK-JS-APPS-008` passed. `remarquee upload bundle ttmp/2026/12/13/CTK-JS-APPS-008--bootstrap-native-whole-program-x64-assembly/design-doc/01-from-javascript-source-to-native-whole-program-assembly.md --name "CTK-JS-APPS-008 - Native Whole Program Assembly" --remote-dir /ai/2026/12/13/CTK-JS-APPS-008 --toc-depth 2 --non-interactive` returned `OK: uploaded CTK-JS-APPS-008 - Native Whole Program Assembly.pdf -> /ai/2026/12/13/CTK-JS-APPS-008`.

### What didn't work

The path helper ran `echo $T/design-doc/01-*.md` before document creation. zsh reported `no matches found` for the uncreated guide. The subsequent docmgr commands created it normally.

### What I learned

The emitter computes fixed signed and unsigned limits with BigInt powers. The existing exact word operations can compare literals directly.

### What was tricky to build

Distinguishing the outer compiler build from the actual target compile determines which output to link and which process to measure.

### What warrants a second pair of eyes

The selected body set is training-specific. The receipt must separate omitted functions from selected failures.

### What should be done in the future

Run the integrated compiler, then inspect failures before making any additional runtime change.

### Code review instructions

Start at design-doc/01 and compare sources/input.json with x64/emit.ts emitImm. $S denotes this ticket’s scripts directory, $B denotes APPS-007/scripts, $W is $S/work.

### Technical details

I normalized each i64.const attribute with BigInt.asIntN(64, value) and counted x < −2147483648 or x >= 4294967296. These are IR counts. The upload confirms cloud delivery only.
