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

## Step 3: Measurements, and a simpler prototype

### Prompt Context
See step 1. During this step the coordinator passed on a new instruction of the user: "test no more than needed, move ahead, and do the big testing once at the end". So the comparison of variants ends here.

### What I did
- `03-…` to `07-…`, `10-share.ts`, and `08-on-uu.sh` with `gate/57-datalog-removals.ts`. On uu: `npm run gate -- timing --label d5-design-1 --out DIR`, then `d5-design-2` and `d5-design-3` → `sources/03-…`, `04-…`, `06-…`.
- `09-instructions.py`: instructions of the same work in the app and in the prototype.
- Commit 21afe66 has the prototype with all variants of heights. After it, only heights from the order of the tables and from the number of the round are left.
- `11-mistakes.py` plants 44 mistakes. `12-directed.ts` has the cases that random programs do not reach.

### What worked
- Programs without removals: no difference on uu, neither in time nor in memory. A batch that inserts takes 39.91 million instructions, and 39.99 in the app.
- The naive check found a mistake that I made while simplifying: `matches of s: 51, not 48`. The plan for a negated goal used the lost rows of that relation as the delta of all goals. All rows were right.

### What didn't work
- The first removal in the graph with 1,000 nodes took 1.7 s. The search asks for `path(X,Y)` with both columns known, and `Relation.probe` built an index over all columns for that. Now the table itself answers.
- One search for insertions and repairs, with a callback per match: +1.7 % instructions in `distances`, with a noise of 0.2 %. The app's `join` stays.
- The limit was only checked between two heights. Removing all edges took 11 times as long as starting again, although the limit was a tenth.
- `04-long-life.ts` did not end on uu. It asked for 6,400 different edges between 80 nodes, and there are 6,320. I cancelled my request (`npm run gate -- cancel r12425`).
- Three commands waited in `batch` until their time limits ended, because all four slots were taken. I also started `06-fallback.ts` without `batch`, and stopped it after three minutes.
- I used a folder `keep` in the scratchpad for copies of the prototype. The Prolog lane had a folder of that name already, with two files. None of them was overwritten (my files were created there, at 07:57:12), but one of theirs, `compile-before-bounds.ts`, got into my prototype and into commits 21afe66 and 6fe6c25. It is removed again. My copies now go into `datalog-004/`.
- Five planted mistakes were not noticed. Two need a failed insertion followed by a removal, and the generator had a removal in almost every batch. Two concern the limit, which nothing checked. The fifth only costs time: lower rows are searched for and found again. The generator and `12-directed.ts` cover the four now.

### What I learned
- The limit of 1.5 on the chain and the gain on random graphs exclude each other. With a share of 0.2 the chain costs 1.56 and 1.68 times a restart, and 25 batches in nine programs take 19.3 s. With 0.6 they take 10.4 s. The default is 0.4 until the coordinator has decided.

### What was tricky to build
- What a goal reads depends on four things: its group, its place before or after the pivot, the phase, and whether it is negated. The table in §6 of the guide is the result.

### What warrants a second pair of eyes
- The proof in §7 of the guide, and the default share.

### What should be done in the future
- N/A

### Code review instructions
- The guide first, then `scripts/prototype/repair.ts`.

### Technical details
- `sources/05-…` has the planted mistakes before the generator was changed.

## Step 4: Building it in the app

The coordinator accepted the design while I was building. The repair is now in `apps/datalog`, in the shape of the prototype, with two differences: the default limit, and what the estimate of a restart counts.

### Prompt Context
**User prompt (verbatim, from the coordinator):** "The design of CTK-DATALOG-004 is accepted. Use 0.6 as the default limit, and go on building. [...] Write the argument into §10, measure the chain at 0.6 in the timing request at the end, and report what it is. If it is clearly above 2.2, take 0.5. [...] §4 and §9 change what an *insertion* costs when a negated relation loses a row. Say it in the README, too. [...] `datalog.open(program, { repair })`: the option's text should say that it changes only the time and never a result."

**Assistant interpretation:** Move the prototype into the app, adapt the tests that expect a restart, write the directed tests, and test once at the end.

**Inferred user intent:** Progress, with the checks where the argument is subtle.

### What I did
- `src/components.ts`, `plan.ts`, `relation.ts`, `execute.ts`, `incremental.ts`, `index.ts`, and the new `src/repair.ts`.
- `test/repair.test.ts` (8 tests), `test/heights.ts` (naive check, limits), and `test/updates.ts` with shares ∞, 0.6 and 0.2 in turns.
- README, `examples/distances.ts`, 83 tests in `.gate.d/10-suites-packages.ts`.
- `node --conditions=ctk-source --test test/repair.test.ts test/incremental.test.ts test/best.test.ts test/negation.test.ts` after each change, on Node only.
- Commit 082bb91.

### Why
- The estimate of a restart now counts the rows of the relations that a group reads. In `three-ways`, the group `near` gave up in 12 of 16 batches with the prototype (`sources/06`), because it has few rows and reads a large relation.

### What worked
- Six of the eight new tests passed at the first try. The other two used a wrong name of a stage and a wrong order of goals in what they expected.

### What didn't work
- `programs.map(datalog.open)` in `test/incremental.test.ts` passes the index as the options: `error TS2345` in the type check, as the guide had said.
- The comparison with linear memory counts matches. A negated relation that loses rows is an insertion in the database and a restart in linear memory. So linear memory may have more matches in that case, and the test names it (`negated and lost`).

### What I learned
- The report of a repair that gave up has `out: 0`, because nothing was taken out. The cost of the searches alone is still enough to check in a test that it did not give up too early.

### What was tricky to build
- The random stream of the tests must not change with the options, or other seeds would be needed for the thresholds. The share is chosen from the number of the program.

### What warrants a second pair of eyes
- `Incremental.#retract` and the undo list in `src/incremental.ts`: what is taken back when a batch fails after a repair.

### What should be done in the future
- See step 5.

### Code review instructions
- `src/repair.ts` beside §6 of the guide, then the group loop in `src/incremental.ts`.
- `npm test -w apps/datalog`

### Technical details
- N/A

## Step 5: The final round

Everything passed, and the repair does what it was built for. The measurement also shows one kind of batch that is slower than before this ticket: a batch that removes a large part of all facts.

### Prompt Context
**User prompt (verbatim, from the coordinator):** "At the end one `npm test` of `apps/datalog` with checks off and on, one minute of random programs that include removals on both sides of the fallback, and a handful of planted mistakes where the argument is subtle (heights, the fallback, undo). **Speed:** one `timing` request at the end: removals before and after, and `datalog-first` to see that insertions do not pay."

### What I did
- `batch npm test -w apps/datalog`: 83 of 83, with checks off and on. `apps/sqlite/test/ir.test.ts`, which uses the database: 8 of 8.
- One minute of `maintain` in all four kinds, seeds 1000 to 1009: 2,336 programs, 9,180 batches, 20,567 repairs finished, 11,956 gave up, no difference.
- `scripts/13-mistakes-in-the-app.py`: 18 of 18 noticed → `sources/09-mistakes-in-the-app.txt`.
- `npm run gate -- timing --label d5-final-1 --out DIR -- without-removals fallback three-ways` → `sources/07-…`. `before` is the app at 8b3389e, copied to `scripts/before` for the measurement and deleted after it.
- `npm run gate -- timing --label d5-final-2 --out DIR -- datalog-first` → `sources/08-…`.

### Why
- The second request was needed because I had forgotten `datalog-first` in the first one.

### What worked
- Programs that never remove anything take the same time and memory before and after, in seven cases with three runs each.
- The chain at a share of 0.6: 1.70 times a restart with one recursive goal and 2.16 with two (first removal: 1.91 and 2.15). The condition for 0.5 was "clearly above 2.2", so 0.6 stays.

### What didn't work
- A ring of 80 nodes with two recursive goals takes 2.50 times a restart, more than any chain.
- Removing half of 600 edges takes 8.3 times a restart, and removing all of them 14.7 times (9.6 and 17.7 at the first removal). The limit is a share of what the *old* version cost, and the new version is much smaller. With a share of 0.4 it was 8.75 and 8.72. So the argument "never more than twice the better choice" needs a condition: the new version costs about as much as the old one. §10 and the README say so.

### What I learned
- The times of `datalog-first` are lower than in the parent's last run (1,263 against 1,376 ms with two recursive goals, 316 against 460 ms with one), with the same number of rows visited. It is another request with another option of Node, so this is no effect of the change. Only before and after within one request can be compared.

### What was tricky to build
- N/A

### What warrants a second pair of eyes
- Whether batches that remove most facts are common enough to matter.

### What should be done in the future
- If they are: start again at once when a batch removes a large share of the rows that a group reads. The share has to be measured first.

### Code review instructions
- `sources/07-…`, item `fallback`, beside §10 of the guide.

### Technical details
- N/A

## Step 6: The report for the vault

The article has one question as its main line: which rows lose their reason when a fact is removed, and how can the database find out without looking at all rows. It is a draft in the vault, and the coordinator reviews and commits it there.

### Prompt Context
**User prompt (verbatim, from the coordinator):** "Then the vault report, not committed there, and a brief report to me."

### What I did
- `scripts/14-example.ts` prints the rows, heights and reports of the examples from the app → `sources/10-example.txt`.
- `scripts/15-figures.py` draws three figures, with the times read from `sources/06` and `07`.
- `PROJECT REPORT - CTK-DATALOG-004 - Which rows lose their reason when a fact is removed.md` in `Projects/2026/12/24` of the vault, figures in `_assets/`. Not committed there.

### What worked
- Comparing the numbers of the guide with the files showed that §10 named the wrong source for the sums over the shares: they are in `sources/06`, not `04`. Corrected.

### What warrants a second pair of eyes
- The links of the article point to a commit of this branch. They work once the branch is pushed.
