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
