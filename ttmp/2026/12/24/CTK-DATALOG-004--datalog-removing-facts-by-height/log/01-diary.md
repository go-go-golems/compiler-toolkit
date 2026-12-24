---
Title: Diary
Ticket: CTK-DATALOG-004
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
Summary: 'The experiments behind the design of removing facts by height.'
LastUpdated: 2026-12-24T08:10:00-05:00
WhatFor: 'Checking how a decision was reached'
WhenToUse: 'When a number or decision in the guide is in doubt'
---

# Diary

Steps are in the order of the work. Paths begin at the root of the repository. `T` is `ttmp/2026/12/24/CTK-DATALOG-004--datalog-removing-facts-by-height`. Scripts run as `node --conditions=ctk-source $T/scripts/<name>`, heavy ones through `batch` or on uu.

## Step 1: The trial of D5, run and searched for defects

The parent's guide has an idea and a trial for this package. The brief calls the trial's results claims, so I ran its own script first, and then programs that it does not contain.

### Prompt Context
**User prompt (verbatim, from the coordinator's brief for the first ticket):** "create the first couple of tickets and for each Create  a detailed analysis / design / implementation guide that is for a new intern, explaining all the parts of the system needed to understand what it is, with prose paragraphs and bullet point sand pseudocode and diagrams and api references and file references. It should be very clear and technical." and "Create and fill out new tickets as you progress and check them off in the parent ticket."
**Coordinator's message (verbatim, in part):** "Your next ticket is CTK-DATALOG-004: D5, removing facts by height. Do step 1 (the design guide), then stop and report. […] Two of the questions matter most. Programs that never remove anything must not pay for the heights. And rows are now lost in three ways, which the trial did not know: a removed fact, a better value, and a new row in a negated relation."
**Assistant interpretation:** Design, prototype, measurements and guide. No file in `apps/` changes before the review.
**Inferred user intent:** A removal that costs what it changes, in all programs that the app accepts today, and a design whose claims are backed.

### What I did
- `batch node --conditions=ctk-source trials/datalog/removal.ts` in `logic-trials`.
- `01-trial.ts` → `sources/02-trial.txt`: random programs of our generator in the trial, the middle edge of a chain, and the work with three strategies.

### What worked
- The trial's own numbers came out again: 7,442 matches against 1,332,686, and 181 ms against 5,590 ms with 1,000 nodes.
- Rows, changes and row counts are right in 5,945 batches of our random programs.

### What didn't work
- The first run of `01-trial.ts` did not end. A program with best values improved without end, and the trial has no check for that. I stopped my process (`kill 1619278`). The script now asks our app first whether a version has a result.

### What I learned
- The trial has the right rows and the wrong costs. The middle edge of a chain takes 2.4 times as long as starting again with one recursive goal, and 12 times with two (1,019 ms and 85 ms). It searches again for each lost match, not for each row.
- `peakLiveRows` can be lower than `rows` there: 95 of 5,945 batches.
- With `source` or `indexed` a removal reads 577,154 rows instead of 12,401.

### What was tricky to build
- N/A

### What warrants a second pair of eyes
- N/A

### What should be done in the future
- N/A

### Code review instructions
- `sources/02-trial.txt` beside the script.

### Technical details
- The trial builds a text key for each candidate row of a search, to look up its height.

## Step 2: A prototype, and a check of every height

`scripts/prototype/` is a copy of `apps/datalog/src` with the design in it. `diff -r apps/datalog/src $T/scripts/prototype` shows it. The new file is `repair.ts`.

### Prompt Context
See step 1.

### What I did
- `match` in `execute.ts`: one search for all uses. `repair.ts`: heights read from the order of the tables, and `retract`, which decides about rows from the lowest to the highest.
- `02-random.ts`: random programs with `not` and best values, batches with removals and errors. It compares rows, changes and counts with a new database. A naive search through all combinations of rows checks two more things after each batch: each row has a match from lower rows, and the remembered number of matches is the real one.

### What worked
- 111,752 batches without a difference, in three variants of the heights (seeds 11 to 13, 1,200 programs for each kind).
- The naive check found every mistake below. The script prints the first three differences of a run, and they were about heights each time, not about rows.

### What didn't work
- Heights of rows that were gone stayed in the map: `11 heights for 10 rows`. They may only go when the batch has succeeded.
- After a failed batch the heights read from the tables were thrown away, although the undo list had just put rows back at the end of the tables: `height 1 of n s1:as1:bi1:2, its lowest match is 1`.
- A round that throws had already noted heights for rows that never reached a table: `6 heights for 4 rows`. A height is now written when its row enters the table.
- `height 2 of p i1:0, its lowest match is 3`. This one is not a mistake of the code. In `p(0) :- m(X,V0)`, with `m` in the same group, the rule ignores a value that can still improve. The row of `m` is replaced by a later one, and the row of `p` stays. Heights say nothing in such a group, so it has to start again.

### What I learned
- Equal rows do not show that the heights are right. A test has to look at the heights themselves.

### What was tricky to build
- A lost match belongs to the version before the batch. Its rows are the kept ones and the removed ones, not the new ones. To count each once, the goals in front of the pivot read the kept rows only.

### What warrants a second pair of eyes
- `follow` in `repair.ts`: which rows each goal reads.

### What should be done in the future
- N/A

### Code review instructions
- `node --conditions=ctk-source $T/scripts/02-random.ts 1 60`, a few seconds.

### Technical details
- One search per row is enough, because a row is looked at only when all lower rows are decided.

## Step 3: Measurements

### Prompt Context
See step 1.

### What I did
- `03-one-edge-less.ts`, `04-long-life.ts`, `05-without-removals.ts`, `06-fallback.ts`, `07-three-ways.ts`, and `08-on-uu.sh` with `gate/57-datalog-removals.ts` for uu.

### What didn't work
- The first removal in the graph with 1,000 nodes took 1.7 s, and I had expected 0.1 s for 663,000 heights. The search asks for `path(X,Y)` with both columns known, so `Relation.probe` built an index over all columns, with a text key for each row. The table itself is that index. `probe` now uses it.
- Three commands waited in `batch` until their time limits ended, with no output. All four slots were taken: two by headless Chromium processes that are ten days old, and two by the Prolog lane. I left them alone. Heavy scripts go to uu, or wait in the background with the time limit inside `batch`.
- I started `06-fallback.ts` without `batch`, because I took it for a short one. It ran for three minutes. I stopped it and sent it to uu.
