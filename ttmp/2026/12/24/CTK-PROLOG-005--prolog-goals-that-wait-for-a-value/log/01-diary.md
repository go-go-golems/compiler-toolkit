---
Title: Diary
Ticket: CTK-PROLOG-005
Status: active
Topics:
    - prolog
    - compiler
DocType: log
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://apps/prolog/src/wait.ts
      Note: Variables with goals
    - Path: repo://apps/prolog/src/compile.ts
      Note: The test behind heads and goals in line
ExternalSources: []
Summary: 'How goals that wait for a value were designed, built and tested.'
LastUpdated: 2026-12-24T16:00:00-05:00
WhatFor: To see what was tried, what failed, and why the code is as it is.
WhenToUse: Before continuing this ticket or reviewing it.
---

# Diary

## Step 1: The design

I read the brief, the source of `apps/prolog/src`, chapter 11 of the textbook with `lib/11.js`, Section 16 of the guide, the design guide of the tables, and the branches of the two tickets that are built at the same time. Then I wrote the design guide. Two proposals of the guide do not hold, and the design does something else for both.

### Prompt Context

**User prompt (verbatim, from the coordinator of CTK-LOGIC-002):**

> You own ticket CTK-PROLOG-005: goals that wait for a value (`freeze/2`, `dif/2`, `when/2`, `frozen/2`) for the Prolog compiler in `apps/prolog`. That means its design guide, code, tests, diary, commits and vault report. […] Order: read, write the design guide in `design-doc/`, commit it, tell me in one short message (SendMessage to "main") that it is there, and start to build at once without waiting for my review. I review while you build and send you what I find.
>
> The user is away and wants the work to go on without questions, with no more tests than needed while building. If something in the brief proves wrong or impossible, decide, write down why, and say so in your report.

The rest of the prompt names the worktree, the branches of the other two agents, and `sources/01-brief.md`, which has the task in full.

**Assistant interpretation:** Design, build and test the four predicates, such that programs without them pay nothing.
**Inferred user intent:** Package P8 of the roadmap, ready to be combined with clauses that change and with tables.

### What I did
- Went through every file of `apps/prolog/src` for places that ask for a variable or give one a value. The list is Section 4.3 of the guide.
- Wrote `design-doc/01-goals-that-wait-design-and-implementation-guide.md`.

### Why
- **The cell.** The guide of CTK-LOGIC-002 lets `deref` return the word `p << 2 | 15`. A copy of this word in an argument or a structure would still say "no value" after p has got one, because constants are not followed. So the word stands only in its own cell, and `deref` returns a plain reference to it, as in the textbook.
- **The trail.** The brief expects an old content on the trail for an added goal, as one more root for the collector. Goals are only ever added, and the new content leads to the old one. So one word is enough, and there is no new root.
- **The detour.** The brief asks whether the rest of a clause can always be written as a term. It cannot: `'$push'(T, S)`, `$or12` and barriers have no meaning for `$goal`. The place is treated as a call instead, with an environment and a function that goes on.

### What worked
- Nothing has been run in this step.

### What didn't work
- No failures. Nothing was built.

### What I learned
- The first draft of `when/2` let `?=(X, Y)` wait for the first equation, like `dif/2`. That is wrong: `?=(f(A, B), f(1, 2))` is decided by B = 3 alone. It waits for all variables of both terms now.

### What was tricky to build
- N/A: design only.

### What warrants a second pair of eyes
- Section 8, the table of trail entries: an entry `p | 1` that stays has to mark the whole record.
- Section 5.1: that one step back can be read from the present content depends on goals only being added.

### What should be done in the future
- Programs that change attributes (`put_attr/3`) need an entry of two words. Section 12.

### Code review instructions
- Read Sections 3, 5, 7 and 8 of the guide.

### Technical details
- Branch `ctk/prolog-005`, from `9c2cbaf`.
