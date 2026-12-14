---
Title: Scheme conformance diary
Ticket: CTK-SCHEME-005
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

## Step 2. Deliver the intern guide

Commit 055999e established the scope and measured examples. The guide follows a closure from source to a decoded word and describes the transition to complete event capture.

### Prompt Context

Continue the request for a detailed guide and reMarkable delivery before implementation.

### What I did

Wrote eight chapters with source locations, diagrams, API examples, event analysis, design alternatives and gate instructions. Reviewed the reading sequence, clarified lookup versus comparison failures and added workspace setup.

### Why

An intern needs to connect each failed test to the relevant compiler phase.

### What worked

`docmgr doctor --ticket CTK-SCHEME-005` passed after metadata correction. `remarquee upload bundle /tmp/ctk-sicp/ttmp/2026/12/13/CTK-SCHEME-005--implement-r7rs-small-scheme-through-the-complete-chibi-suite/design-doc/01-from-the-chibi-baseline-to-full-scheme-execution.md --name "CTK-SCHEME-005 Implementing Scheme with Chibi" --remote-dir /ai/2026/12/13/CTK-SCHEME-005 --toc-depth 2 --non-interactive` reported `OK: uploaded CTK-SCHEME-005 Implementing Scheme with Chibi.pdf -> /ai/2026/12/13/CTK-SCHEME-005`.

### What didn't work

The initial doctor command warned `Unknown vocabulary value for Topics` for frontend. Used the repository's tooling and testing topics. `tmux list-panes -t ctk-chibi-upload -F '#{pane_current_command}'` returned `can't find window: ctk-chibi-upload` after the upload had exited successfully.

### What I learned

The guide distinguishes 220 macro-blocked checks from the rest of the 378 I/O assertions.

### What was tricky to build

The diagram and pseudocode must keep runtime observations separate from return values.

### What warrants a second pair of eyes

The proposed control and object representations require experiments. The delivery receipt covers cloud upload only.

### What should be done in the future

Install the demonstrated derived procedures in the real library.

### Code review instructions

Read design-doc/01 and sources/upload.txt. Probe evidence is in sources/trace.jsonl.

### Technical details

The documentation captures the audited 3963806 baseline before compiler changes.

## Step 3. Extend the base library and stop at the shortest list

Guide commit 9ad7667 preceded the first implementation. This stage works entirely through derived procedures in library.ts.

### Prompt Context

“Then, implement, commit at appropriate intervals and keep a detailed diary as you work (using the diary format from the skill)”

### What I did

Added variadic equality for symbols and Booleans, make-list and list-set!, optional predicates for member and assoc and termination across all lists supplied to map and for-each.

### Why

These operations already have the primitives they need. A check for an empty element in the remaining cursor list runs before taking any further heads.

### What worked

`npm run -s gate -- test --here --base 3963806 --suites scheme/chibi` yielded 276 matches, 8 failures, 953 rejected and 3 unverified. `npm run -s gate -- test --here --base 3963806 --suites test/apps/scheme,typecheck/apps/scheme` passed 50 tests per mode and typecheck.

### What didn't work

The initial traps at 1180 and 1695 were caused by fixed arity and looking only at the first cursor. The prior `unbound identifier make-list` at 1754 now reaches `unbound identifier vector-for-each`.

### What I learned

Exactly 13 more assertions passed with no lost matches. The memberships and association operations return the original tail or pair.

### What was tricky to build

Avoid applying map recursively to its own one-list helper. Keep the single-list path and check additional cursors before projecting them.

### What warrants a second pair of eyes

Check comparator argument order and termination with the finite list last.

### What should be done in the future

Address the macro and arithmetic failures next.

### Code review instructions

Inspect data.test.ts and the 14 changed TSV rows. See sources/lists.txt and lists-tests.txt.

### Technical details

Survey job 474617-j2 and test job 6fc8af-j2. No test corpus or expected values changed.
