---
Title: Prolog from text with call N on every engine
Ticket: CTK-PROLOG-001
Status: active
Topics:
    - frontend
    - backend
    - testing
DocType: index
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: "Prolog programs as text through prolog.open, goals as terms with call/N, and the RV32 emulator as an engine. Built: P1, P2 and P3 are merged on ctk/prolog-001."
LastUpdated: 2026-12-23T23:50:43.712783279-05:00
WhatFor: "Packages P1, P2 and P3 of the roadmap CTK-LOGIC-002, and the test tools."
WhenToUse: "Before working on apps/prolog."
---

# Prolog from text with call/N on every engine

## Overview

`apps/prolog` compiles Prolog clauses to Mid. This ticket gives it a reader and a writer (`prolog.open(text).query(goal)`), goals as terms (`call/1` to `call/8`, cuts in every position, `throw/1`), and the RV32 emulator as an engine. The parent ticket is CTK-LOGIC-002.

**Status:** both parts are built and merged on `ctk/prolog-001`. 114 of the 210 rows of the conformance table pass, and `test/conform.test.ts` lists the others by package. Merged into `ctk/logic-002`. The seven benchmark programs have the same speed as before within 1.2 percent, except tak in machine code, which is 3.6 percent slower for an unknown reason (guide, Section 11.3).

## Documents

- [Analysis, design and implementation guide](design-doc/01-prolog-from-text-analysis-design-and-implementation-guide.md)
- [Diary: design, part B and the merge](log/01-diary.md)
- [Diary: part A](log/02-diary-reader-and-rv32.md)
- [Tasks](tasks.md), [Changelog](changelog.md)

## Sources

| File | What it is |
|---|---|
| [01-brief.md](sources/01-brief.md) | The coordinator's brief |
| [02-prototype.patch](sources/02-prototype.patch) | The prototype of P3, against `7bb2556` |
| [03-shared-start.patch](sources/03-shared-start.patch) | The first commit for both parts, tested, against `7bb2556` |
| [04-check-in-prolog.patch](sources/04-check-in-prolog.patch) | From the prototype back to a check of goals in Prolog, for one measurement |
| [05-outputs.txt](sources/05-outputs.txt) | What the scripts printed |
| [07-report-values.txt](sources/07-report-values.txt), [08-what-a-generator-shows.txt](sources/08-what-a-generator-shows.txt), [09-costs-of-a-call.txt](sources/09-costs-of-a-call.txt) | Output of the scripts 15, 16 and 17 |
| [prolog-001-speed.md](sources/prolog-001-speed.md), [state](sources/prolog-001-speed.state.txt) | The seven programs before and after, on the timing machine uu |

## Scripts

`scripts/00-prototype.sh DIR` makes a copy of the repository with the prototype. The others run in that copy, in the folder `p3`: `node --stack-size=4000 --conditions=ctk-source p3/02-goals.ts`.

| Script | Question |
|---|---|
| `01-trial-gaps.ts` | Where does the trial differ from the textbook? (needs the checkout with the trials) |
| `02-goals.ts` | Does the prototype agree with the textbook on 69 chosen goals? |
| `03-random.ts SEED COUNT ENGINE` | And on random programs? |
| `04-table.ts GROUP...` | Which rows of the conformance table pass, and who runs them? |
| `05-library-cost.ts` | What does the library cost in size and build time? |
| `06-call-speed.ts` | What does a call through a term cost? |
| `07-seven-programs.ts` | Are the benchmark programs slower? |
| `08-long-loops.ts` | Do long loops run in small areas? |
| `09-rv32.ts` | What does the RV32 engine need, and how many cycles do programs take? |
| `10-walkthrough.ts` | The values of the guide's example |
| `11-definitions.ts` | What may a program define, and what does an engine do after an error? |
| `12-function-sizes.ts` | How large is each function of the library? |

These run in the repository itself, on the finished code, for example `node --conditions=ctk-source --stack-size=4000 scripts/13-before-and-after.ts size`:

| Script | Question |
|---|---|
| `13-before-and-after.ts size` or `speed` | The app at `7bb2556` (`sources/before/`) against the finished one: bytes, build time, microseconds |
| `14-same-code.ts` | Is the code of the seven programs the same as before? |
| `15-report-values.ts` | Every value of the project report's example: tokens, clauses, calls, memory, outcomes on four engines |
| `16-what-a-generator-shows.ts first\|today SEED COUNT` | How many random programs show the design mistake of diary Step 5? |
| `17-costs-of-a-call.ts` | What a call through a term costs, and how many steps of a loop fill the trail |

`gate/75-speed.ts` lets the gate run the first one on a timing CPU (diary, Step 12).
