---
Title: Diary
Ticket: CTK-DATALOG-005
Status: active
Topics:
    - backend
    - testing
DocType: log
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: 'Removals in linear memory, then count and sum: experiments, decisions, failures.'
LastUpdated: 2026-12-24T10:40:00-05:00
WhatFor: 'Checking how a decision was reached'
WhenToUse: 'When a number or decision in the guides is in doubt'
---

# Diary

Steps are in the order of the work. Paths begin at the root of the repository. `T` is `ttmp/2026/12/24/CTK-DATALOG-005--datalog-removals-in-linear-memory-count-and-sum`. Scripts run as `node --conditions=ctk-source $T/scripts/<name>`, heavy ones through `batch` or on uu.

## Step 1: When to give up a repair of a large batch

The brief leaves one question from the last ticket open. A batch that removes most of the facts took 8 to 18 times as long as starting again. It wants one rule for both databases, without a constant from one kind of program. I looked at the time inside such a batch before I compared rules.

### Prompt Context
**User prompt (verbatim, from the coordinator's brief for the first ticket):** "create the first couple of tickets and for each Create  a detailed analysis / design / implementation guide that is for a new intern, explaining all the parts of the system needed to understand what it is, with prose paragraphs and bullet point sand pseudocode and diagrams and api references and file references. It should be very clear and technical."
**Coordinator's message (verbatim, in part):** "Batches that remove most of the facts stay as they are for now. The attempt costs at most about one computation of the old version, and the option avoids it. The new ticket has to answer the same question for linear memory, so the brief asks for one rule for both databases, with a candidate. […] Begin with the design guide for part A. Commit it, send me one line, and go on building without waiting. Part B follows directly after part A."
**Assistant interpretation:** Two packages in one ticket. For each: a guide, committed before the code, then the code without a pause.
**Inferred user intent:** The faster database can do what the other one can, and a removal never costs much more than it has to.

### What I did
- A copy of the app with clocks around the parts of a repair (not kept), run with the limit switched off.
- `01-rules.py` makes copies of the app with one rule each, `01-when-to-give-up.ts` compares them → `sources/02-…` to `05-…`.
- The chosen rule in `apps/datalog/src/repair.ts`.

### What worked
- With all 600 edges removed, following the lost facts takes 201 ms of 759 and puts 68,384 rows in doubt, and searching for them takes 344 ms. The old rule began to count those searches when they happened, so it read 141,335 lost matches first. Counted at once, the same batch takes 3 to 4 instead of 14 to 16 times a restart.
- The new rule stops exactly the repairs that the old one stops, because it only counts earlier what will happen in any case. The number of repairs that gave up is the same in all ten programs of `sources/05`.

### What didn't work
- The candidate of the brief, projecting from the share of the lost facts that is done, shows no gain over that. With all edges removed it was 5.42 / 5.07, but these runs are too noisy to call it worse.
- The same projection over the heights gave up 19 of 25 repairs instead of 7 with five edges per batch and two recursive goals. The batches took 8,444 instead of 5,841 ms.
- My first loop that waited for the results asked for nine lines with `pairs`. There are eight, so it would never have ended. Stopped.

### What I learned
- The consequences of lost facts overlap. The first facts find most of the rows in doubt, so a projection from them is too high.

### What was tricky to build
- N/A

### What warrants a second pair of eyes
- Times on the laptop vary by up to a third between equal runs. The table for §10 comes from uu at the end of part A.

### What should be done in the future
- N/A

### Code review instructions
- `git diff` of `apps/datalog/src/repair.ts`: `spent` grows in `doubt`, at `gone.push`, and for each row that is read.

### Technical details
- `python3 $T/scripts/01-rules.py 047842b`, then `01-when-to-give-up.ts single now certain`.

## Step 2: The guide for part A

### Prompt Context
See step 1.

### What I did
- `design-doc/01-…`: how the module takes rows out, before any of it is built.

### What worked
- Two words per row are enough for everything that a repair has to remember: when a row dies, and which old row a new one repeats. The first idea had one word for both, and a failed batch could then destroy what `changes` of the version before it needs.

### What didn't work
- N/A

### What I learned
- With links from new rows to old ones, later groups need not know whether a group was repaired or started again. In the first sketch, a group that starts again forced all groups behind it to do the same.

### What was tricky to build
- A row that went out and came back stands behind `start` but is not new. A goal in front of an `insert` pivot has to read it, although it reads nothing else from there.

### What warrants a second pair of eyes
- §6: the first row that goes out uses up a row number, so that "out" has a word of its own.
- §7: the four views.

### What should be done in the future
- N/A

### Code review instructions
- §6 to §9 of the guide.

### Technical details
- N/A

### Review by the coordinator
**Message (verbatim, in part):** "`fate = end + 2`, "came back unchanged", can be written by something else, and can become false. […] let them decide from the state at the end of the group instead: the slot leads to the newest row with these columns, that row is valid now, its link leads to r, and both have the same best value."
- The first version of §6 used up two row numbers, `end + 1` for "out" and `end + 2` for "came back". I had meant `settle` to be the only writer of the second. That would still have been wrong: in a repair where no row goes out, no number is used up, and the second better value of the batch writes the same word.
- Now `settle` searches for each lost row. One number is enough, and nobody reads a meaning from it but the order. §6 has a table of all words, §8 five corrections.

## Step 3: The module with repairs

### Prompt Context
**User prompt (verbatim, through the coordinator, in part):** "the design for removals in linear memory is accepted, and so is the rule "certain" (246a1f5). Go on building."

### What I did
- `src/mid.ts`: links instead of heirs; one function `join` for all kinds of plans, which gets the views, the tests of negated goals and what to do with a match; with `repairs` the functions `remove`, `out`, `doubt`, `lost`/`denied`, `allowed`, `check`, `support`, `repair`, `settle`, and a heap.
- `src/linear.ts`: removals before insertions, the second module at the first removal, `report.groups`, growth and failed batches with it.
- `test/heights.ts` reads heights and match numbers from linear memory. `test/updates.ts` runs a database in linear memory beside every second random program, with six different limits, both modules and both engines.
- `test/removals.test.ts`: ten tests by name.
- `Insertions` is gone. Both databases take a `Batch`.

### Why
- Before, linear memory could only gain facts.

### What worked
- The old tests of linear memory passed with links after one change, a test that named the old field.
- On uu, one edge less in the graph with 1,000 nodes takes 0.66 ms in generated code, and 99.5 ms with `repair: 0` (`sources/06`).

### What didn't work
- `verify-ssa: repair 0: other14 has no terminator`. The label for "a row of another relation" was made although the group has only one.
- `limits` in `test/heights.ts` found `gave up at 48, and its limit is 49.8`. The module rounded the limit down. It rounds up now.
- The first `npm test` failed at `gave > 800` in `incremental.test.ts`, 92 of 93 passed. The threshold was right. In `maintain`, a `break` for a sum that is too large for linear memory ended the whole program, so the JavaScript database lost its remaining batches, too. With the `break` corrected, the same seed gives up 998 repairs.
- Five of my first expectations in `removals.test.ts` were wrong, among them the order of facts: linear memory reads the newest edge first, so `path(a,b)` was not the lowest row.
- My first run of `04-mistakes.py` was useless, and so was a part of the second. The script copied the source again for each mistake, and I went on editing. It takes one copy at the start now.
- The run that was to be the final one was invalid, too, and looked like a success: the first six mistakes were all `noticed: it does not end`. No earlier run had a single one of these, so I looked. Three things were wrong.
  - `batch` had held the script back for 3.5 minutes, and by then I had begun with part B. The copy "at the start" was a mixture: `mid.ts` of part A beside `resolve.ts` and eight other files of part B. This app fails without any mistake.
  - The script took a run over its fixed limit of 200 s for a noticed mistake.
  - It stopped only `node --test`, not its children. Six of them went on in an endless loop and slowed everything else down. Stopped by their process ids after a look at their working directories.
  - The runner is `scripts/mistakes.py` now. It takes the app from a commit with `git archive`, runs it once without a mistake and ends if that fails, sets the limit to four times that time, and stops the whole process group.
- With that runner, two mistakes were not noticed that earlier runs had noticed: `kept: rows that came back are new` and `a new match: negated goals in front of the pivot are only tested now`. Each had been found by one of 224 random programs. The corrected `break` in `maintain` changed which programs the seed gives, and that one was gone. The first of them loses rows: a new row does not meet an old one that has come back in the same batch. Both have a test by name now (7abf0a6).

### What I learned
- Four mistakes were not noticed at first by about 220 random programs and the directed tests. Two of them broke the heap: the random programs never have more than a few rows in it. One left rows of a repair that had given up visible to the next round. The last one made a repair where an insertion was enough. Only `mode` shows that, and only for a negated input, because `settle` corrects the mark of a derived relation. My first test for it used a derived one and did not notice it either. Each has a test now.
- Three others changed nothing, because the code that they broke was not needed. It is gone:
  - The hash table may be used for best values that still improve. A match that it leaves out uses a value that has been replaced already.
  - `settle` need not test the link of the row that it finds. A lost row was the newest with its columns, so a valid one that is there now can only be a copy.
  - The host need not sort the removals of a batch before its insertions.

- A mistake that one random program finds is not covered. The next change of the generator can lose it.
- `npm test` (93 passed, 0 failed, with checks off and on) and the random programs did run on part A's code. `npm test` ended at 10:13:02 and the random programs were loaded at 10:13:05. My first change for part B was at 10:16, and no app code differs between 90b84d9 and 47dee53.

### What was tricky to build
- `matches` after a repair that gives up while it puts rows back. The rows that are back already lie behind the old `hi`. If a restart only moves `base`, the first round reads them as new rows.

### What warrants a second pair of eyes
- `there`, `again` and the views `kept`, `fresh`, `before` in `mid.ts`: each reads the version before the batch from words that the batch writes.
- `out`: the first row of a relation that goes out uses up a row number.

### What should be done in the future
- The first part of a repair costs about twice as much for each unit as the whole. So a repair that gives up costs 3 to 5 times a restart in graphs where that takes less than 5 ms.

### Code review instructions
- Begin with the comment at the top of `src/mid.ts`, then §6 to §8 of the guide.
- `node --conditions=ctk-source --test apps/datalog/test/removals.test.ts`

### Technical details
- `scripts/02-weights.ts` (weights), `03-modules.ts` (sizes and speed of the modules), `04-mistakes.py` (planted mistakes), `05-removals.ts` (removals, table of §10), `06-on-uu.sh` with `gate/58-datalog-005.ts` (the `timing` request r12454).

## Step 4: The guide for part B

The guide `design-doc/02-…` answers four questions: what is counted, where a sum may stand, how an update finds the difference, and what linear memory has to keep for it.

### Prompt Context
**User prompt (verbatim, through the coordinator, in part):** "Part B follows directly after part A."

### What I did
- Read how Soufflé and Datomic count, and §15.6 to §15.11 of the logic textbook of this repository.
- Decided: a sum is over all matches of all rules for a key. An update adds what the new matches give and subtracts what the lost ones gave.

### Why
- Part A already finds each lost and each new match exactly once, to count work. For a sum the same enumeration is the result.

### What I learned
- The number of matches has to be kept beside the sum. A sum of 0 is a row, and a key without a match is none.

### What was tricky to build
- In the module without repairs, a relation that starts again can have copies of old rows among its new ones. A sum must not add them. So it starts again if such a relation has changed at all.

### What didn't work, what warrants a second pair of eyes, what should be done in the future
- N/A

### Code review instructions
- §2 and §4 of the guide first. §2 says what `count` means when two rows give the same value.

## Step 5: count and sum in both databases

### Prompt Context
**User prompt (verbatim, through the coordinator, in part):** "Go on building. […] Testing stays as in the brief: directed tests while building, then one `npm test`, a minute of random programs and one timing request."

### What I did
- `Predicate.best` is `Predicate.aggregate` now: `min`, `max` or `sum`. `count(Y)` becomes a sum of 1.
- `src/execute.ts`: `Tally` collects what the matches of a batch add to each key. `src/repair.ts` gives it the lost ones.
- `src/mid.ts`: `tally` and `finish`, 64 bits for the number of matches and for the sum on the way. `settle` in the module without repairs counts rows that are really new.
- `test/sums.test.ts`: eight tests by name. The naive search in `test/heights.ts` adds up every match again and compares the sum and the number of matches of each key. Random programs have two relations with sums. The textbook computes the same programs.

### Why
- One mechanism for both words, because rules of one relation can mix them, for example `sum(0)` to give every node a row.

### What worked
- After one mistake in the generator, all four databases agreed on the first program by name, and then on 151 random ones with 596 batches (seeds 41 to 44).

### What didn't work
- `TkError: block other9 already ends with jump: b.at(another block) first`. The row number was computed before the label where it is used.
- The textbook evaluator says `the rules for u disagree about its last column: count and sum`. It does not mix them in one relation. In the random programs, only `v` mixes them, and the text for the textbook has `sum(1)` instead of `count`.
- `compare` found `20 matches, not 13`. It expects that linear memory needs no more matches than the database, apart from known cases. A sum in the module without repairs is a new one: it starts again although the relation that it reads has only gained rows. `compare` now looks at exactly that condition, and `sums again` counts it.

### What I learned
- The view that skips copies of old rows cost only time before. With sums, a mistake in it makes a wrong result.

### What was tricky to build
- A key can lose its last match and gain another in one batch. So a row is only judged when all matches are known (`finish`), and not when its number reaches 0.

### What warrants a second pair of eyes
- The condition in `update` under which a sum starts again in the module without repairs.
- `tally`: three cases for the row that the hash table finds (from before this computation, from this batch, visible).

### What should be done in the future
- N/A

### Code review instructions
- `Tally` in `src/execute.ts`, then `tally` and `finish` in `src/mid.ts`.
- `node --conditions=ctk-source --test apps/datalog/test/sums.test.ts`

## Step 6: The review of the guide, and the final round of part B

### Prompt Context
**User prompt (verbatim, through the coordinator, in part):** "the design for `count` and `sum` (133c179) is accepted, go on building. […] README: one example for the reading that surprises people. A join multiplies […] Add `number` and `total` to the table of words in the first guide, or repeat the table in the second one. […] A test by name for a sum over best values […] in a batch in which one value improves and another one gets worse, in both databases."

### What I did
- The README has the example with roads and tags: two roads to places with three tags give 6, and 2 with a relation of the pairs in between. The language has no `_`, so the rule names the variable `T`.
- Both tables of words have `number` and `total`.
- `test/sums.test.ts`: x gets better (9 to 2) and y worse (2 to 4) in one batch. The next batch turns both around, and the sum stays 7.
- One `timing` request, r12467 (`sources/11-uu-sums.md`), for four programs without sums before and after, and six with sums.

### What worked
- `npm test` at 81e9e7e: 105 passed, 0 failed, with checks off and with checks on. Two tests came later (107 now), and each of them was extended once. I ran `sums.test.ts` or the changed test after each change, not all of `npm test` again. `src/` has not changed since 81e9e7e.
- Random programs: 1,318 batches with removals in linear memory, 431 of them with sums, without a difference (`sources/13-…`).
- No program without sums is slower. The largest difference is one of two runs of `two goals, memory, plain`, 39.8 against 33.1 ms. The other pair is 30.8 against 30.7 ms.

### What didn't work
- `gate: wait: unknown option --out (wait takes --json FILE, --as-configured)`. The results of a detached request are in `~/ctk-uu/results` on uu. I fetched them with `scp`.
- 27 planted mistakes (`sources/12-…`) were all noticed, six of them only by random programs. After part A that was not good enough for me. Five of the six give wrong rows or wrong numbers of matches. Two were not covered although I had written a test for just that case: a sum in the module without repairs. The test had a removal in its batch, so the database had already switched to the module with repairs.
- The first new test for `the link of a key that comes back leads to a row of this batch` did not notice it either. The mistake only shows in `changes`, for a key whose sum stays the same while the database gives up. The test has such a key now, and I checked it once by hand with the mistake in place.

### What I learned
- A test for the plain module must not remove a fact. `report.groups` says which module is in use, and the test asserts it now.

### What was tricky to build
- N/A

### What warrants a second pair of eyes
- The one mistake that is still found by random programs only is `settle counts no row that is the same as before`. It makes later groups start again for nothing, and no row is wrong.

### What should be done in the future
- N/A

### Code review instructions
- `test/sums.test.ts`, then the table in §4 of the second guide.

### Technical details
- The coordinator has compared this code with loops of its own, 23,352 comparisons in 973 batches: `scripts/13-sums-beside-javascript.mjs` in CTK-LOGIC-002 on `ctk/logic-phase-2`. No finding.

## Step 7: The long random round finds a match that is lost twice

The coordinator wrote this step. The long random runs of the whole of phase 4 (`r12524`, 208 items) found one mistake in this ticket's code and one case that a test did not allow for. No row was wrong in either.

### What I did

- Made the failing programs small. This one is left of `datalog/updated/best/1` (seed 2600001, program 842), without best values:

  ```text
  q(Z,2) :- e(X,Z).    s(Z) :- q(Z,I).    s(Y) :- s(Z), p(Y,X).    p(X,X) :- up(X,Y,J), s(Y).
  e(d,d). up(a,c,2). up(c,d,4).      then: remove up(a,c,2)
  s,p remembers 3 matches of 4
  ```

- Corrected `follow` in `src/mid.ts`. A goal behind the pivot reads the live rows, and the lost row `p` itself. It compared only the number of the row, so in a group with two relations it also read a dead row of the *other* relation that had this number. The match of both was then subtracted twice.
- Added a test with this program and the one of `best/2` to `test/removals.test.ts`. Each fails alone on the old code.
- `compare` in `test/updates.ts` allows a fourth reason for more matches. If a sum gets a new match and keeps its value (`sum(0)`), linear memory has a new row for it. If the relation has gained another row, too, the readers go through both. The database reads only the row that is really new. The rows are the same. A sum over this one starts from zero in this case ("The plain module" in the second guide, under "6. In linear memory"); I tried it with `sum` and `count`.

### What was wrong because of it

The number of remembered matches of a group. It has one use: the limit from which a repair gives up is a share of the cost of computing the group again, and this cost is estimated from it. So a repair could give up too early.

### Why no test had seen it

`test/heights.ts` compares the number with an independent search after each batch, and this comparison found it. But the tests run some dozens of programs, and the first case came at program 394 of one seed and program 842 of the other.

### What failed

- My first version of the second test program had other rules than the small program, so that it was easier to read. It gave 10 matches with the old code and with the new one. It showed nothing, and I replaced it.

### Technical details

- Commit `9c4372f`. All seven failed Datalog items pass with their seeds: `datalog/updated/best/1` and `/2`, `datalog/linear/sums/4`, `/6`, `/7`, `datalog/linear/all/2` and `/10`.
