---
Title: Diary
Ticket: CTK-PROLOG-004
Status: active
Topics:
    - prolog
    - compiler
DocType: log
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: "reset/3, shift/1 and tables of answers in apps/prolog: design, building, failures and measurements."
LastUpdated: 2026-12-24T11:17:26.978011781-05:00
WhatFor: Evidence for the design guide and the report.
WhenToUse: To see how a decision was reached, or to repeat a measurement.
---

# Diary

Commands in this diary run in the worktree `logic-datalog` (branch `ctk/prolog-004`) unless another place is named.

## Step 1: The design

I read what the brief names and wrote the design guide. No code has changed. The guide decides where the tables live (blocks of the store of CTK-PROLOG-003), how a question is found (its variables get numbers, then hash, comparison and copy are those of a term without variables), what a cut, `catch/3` and `findall/3` mean in the rest of a goal that runs later, and when tables that ask each other are complete.

### Prompt Context
**User prompt (verbatim, from the coordinating agent):** "You own ticket CTK-PROLOG-004: tables of answers (tabling) for the Prolog compiler in `apps/prolog`. That means its design guide, code, tests, diary, commits and vault report." The brief is `sources/01-brief.md`. Further: "Order: read, write the design guide in `design-doc/`, commit it, tell me in one short message (SendMessage to \"main\") that it is there, and start to build at once without waiting for my review. I review while you build and send you what I find." And: "The user is away and wants the work to go on without questions, with no more tests than needed while building. If something in the brief proves wrong or impossible, decide, write down why, and say so in your report."

**Assistant interpretation:** One guide, then small commits: `reset/3` and `shift/1`, one table, groups. Tests that answer many questions with one compiled program. One larger round of checks at the end.

**Inferred user intent:** Prolog programs that ask the same question again end, and give each answer once, without a cost for other programs.

**Commit (code):** none

### What I did
- Read the guides of CTK-PROLOG-001 to 003, `apps/prolog/src`, `src/store.ts` on the branch `ctk/prolog-003-clauses`, and Chapter 16 of the textbook with `lib/16.js`.
- Listed for every library clause which words of its environment are addresses: `'$findall'/4` (its list), `'$catch'/4` (two choice points), and the barriers in `'$goal'/2`, `'$once'/1`, `'$ite'/4`.

### What I learned
- A frame needs more than the collector's record. `alive` in `compile.ts` names only words that have a value already. A later chunk stores into other words of the same environment, so a copy needs the full size.
- `'$goal'((X, Y), B)` keeps a barrier although most goals have no cut. For tables an idle barrier must not look like a cut that is still to come.
- A frame of `catch/3` cannot be copied: its two words are addresses of choice points. What has to be kept is the catcher and the recovery, and they stand in the choice point.

### What was tricky to build
- **A table that is made and not yet open.** My first draft made the table in one goal and opened it in the next. Between two goals of different predicates stands a heap test, which can throw. Then a table would exist that nobody evaluates, and every later goal would wait for it for ever. Now both are one step, after everything that can fail.
- **Which tables an error ends.** The choice point at the beginning of an evaluation says that only as long as the evaluation runs. A table whose clauses are done, but whose group is not complete, has an old address there, and comparing it with the catcher would give up tables that are needed. So there is a list of the evaluations that still run, and a table leaves it when its clauses are done.

### What warrants a second pair of eyes
- Section 9.2 of the guide, which tables go after an error, and Section 8.2, why the agenda of one leader never hides an entry of its own group.

### Code review instructions
- Sections 4, 6 and 8 of the guide.

## Step 2: The review found a leader that stops leading

The coordinator reviewed the guide while I began to build. One mistake would have given wrong answers: `'$close'/2` asked only once whether its table leads, and completed it at the end in any case. A goal that is put back can ask for an older table, which unites the groups. Then the table would be complete with rows missing. The guide has both cases now, the program of the review as a test named `leader`, and an invariant.

### Prompt Context
**User prompt (verbatim excerpt, from the coordinating agent):** "The mistake: a table can stop leading while it hands out rows. Section 6.3 asks `'$leads'(T)` once, and then `'$close'/2` ends with `'$complete'(T)`. But a goal that is put back by `'$hand'/5` can ask for a table older than T. That unites the groups, and T does not lead any more. As written, T is completed with the rows that it has."

**Assistant interpretation:** Correct the guide in the next commit, build it that way, and make the program a test.

**Inferred user intent:** No table is ever complete without all of its rows.

**Commit (code):** with this entry

### What I did
- `'$close'/2` ends in `'$leads'`, `'$complete'`, `'$rows'`, or in `'$join'`, `'$wait'`. `$pick` and `$more` ask whether the table leads.
- The kind `1111` has ranges for its uses, because CTK-PROLOG-005 wants one, too. While I wrote them down I found a clash of my own: the number #0 and the constant CUT were the same word. The numbers begin one step higher now.
- A full store calls `$settle` and tries once more, as `$insert` does.
- The comparison of the generated code with the commit in front is a script, not a test.

### What I learned
- "Is the leader" is a property with an end, like the other words in Section 5.2, but it stood in no table there. I had written for each stored word when it becomes false, and not for a fact that is computed from several of them.

### What warrants a second pair of eyes
- An error in the moment when a table has stopped leading and is still handing out rows (Section 9.2): it stays on `running` until `'$join'`, so it is given up.

### Code review instructions
- Sections 4.4, 6.3, 8.1 and 9.2 of the guide.
