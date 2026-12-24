---
Title: Diary of part A
Ticket: CTK-PROLOG-003
Status: active
Topics:
    - frontend
    - backend
    - testing
DocType: log
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: "The built-in predicates of apps/prolog: design, building, failures and measurements."
LastUpdated: 2026-12-24T09:30:00-05:00
WhatFor: Evidence for the design guide and the report.
WhenToUse: To see how a decision was reached, or to repeat a measurement.
---

# Diary of part A

Commands in this diary run in the worktree `logic-reader`.

## Step 1: The design

I read what the brief names and wrote the design guide. No code has changed. The questions of the brief have answers in the guide: what is a clause and what a function (Section 3), names (4), recursion (5), room (6), order (7), output (8), arithmetic (9), and what stays out (11).

### Prompt Context
**User prompt (summary, from the coordinator's brief; the brief is `sources/01-brief-builtins.md`):** build package P5, the built-in predicates, on the branch `ctk/prolog-003-builtins`. First a design guide for a new intern, then the building, without waiting for a review. The user's rule: "please make sure we don't tst any more than needed, and instead plow ahead, we can do big testing at the end."

**Assistant interpretation:** One guide, then small commits in the order that makes most rows of the conformance table right. One round of tests at the end.

**Inferred user intent:** Ordinary Prolog programs run on the compiler.

**Commit (code):** none

### What I did
- Printed the 210 rows of `Prolog.TABLE` with their groups, and compared them with the list `LATER` in `test/conform.test.ts`: 132 are right, 55 belong to P5, 14 need floats, 9 need modules.
- Read `apps/prolog/src`, its tests, and the guides of CTK-PROLOG-001 and 002.

### What was tricky to build
- **Output.** An import would be the usual way, but the native engine is another process that answers one command at a time, and the emulator has no imports here. Every call is already a transfer with the whole state in memory, so a goal can end the run with a new result and be entered again. That needs one more export and nothing in the engines.
- **Names at run time break an argument of CTK-PROLOG-001.** Which predicates are compiled follows from the names in the program, "because nothing makes a new name". `atom_codes/2` does. The guide compiles everything for programs that both make names and call terms. The cost has to be measured.

### What warrants a second pair of eyes
- Section 5.2: the work stack shares the area of the trail. The test in front of each push is what keeps them apart.

### Code review instructions
- Start with Sections 3, 5 and 8 of the guide.
