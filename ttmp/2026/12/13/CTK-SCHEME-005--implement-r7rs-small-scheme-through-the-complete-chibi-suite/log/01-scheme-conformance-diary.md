---
Title: Scheme conformance diary
Ticket: CTK-SCHEME-005
Status: active
Topics:
    - frontend
    - testing
DocType: log
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: ""
LastUpdated: 2026-12-13T19:25:48.380266841-05:00
WhatFor: ""
WhenToUse: ""
---

# Scheme conformance diary


## Step 1. Set the execution target and trace the first candidate

CTK-SCHEME-004 measured the gaps. CTK-SCHEME-005 owns the implementation and teaching material. The branch begins this work at 3963806.

### Prompt Context

“ok, create a second ticket to basically implement scheme to pass all chibi tests”

“Create  a detailed analysis / design / implementation guide that is for a new intern, explaining all the parts of the system needed to understand what it is, with prose paragraphs and bullet point sand pseudocode and diagrams and api references and file references. It should be very clear and technical. Store in the ticket and the nupload to remarkable.”

“Then, implement, commit at appropriate intervals and keep a detailed diary as you work (using the diary format from the skill)”

### What I did

Created the ticket, related source files and added a gate-local trace script.

### Why

A first change should exercise ordinary compilation, host observation and a negative control.

### What worked

`npm run -s gate -- test --here --base 3963806 --suites scheme/guide` passed on x64 in job b3bab3-j2. The closure returned 168 as a tagged integer and decoded to 42. All five boolean=? events passed with a source definition.

### What didn't work

Before the experiment each call reported `unbound identifier boolean=?`. Changing the first oracle to false produced `expected #f, got #t` as intended.

### What I learned

The executable procedure fits the current variadic library. Its compiled results are independently checkable.

### What was tricky to build

The reference PDFs are restored in the main checkout and ignored by Git. Link their manifest and the publisher in the intern guide.

### What warrants a second pair of eyes

The isolated passes are not part of the permanent baseline yet.

### What should be done in the future

Finish the guide, upload, then implement and gate changes.

### Code review instructions

Review scripts/01-trace.mjs, gate/75-scheme-guide.ts and sources/trace.jsonl.

### Technical details

The local link was removed after the probe. No implementation change in this step.

`git diff --cached --check` reported `01-from-the-chibi-baseline-to-full-scheme-execution.md:28: new blank line at EOF.` Removed the trailing placeholder blank before committing the ticket.
