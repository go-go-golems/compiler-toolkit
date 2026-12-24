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
Summary: "Prolog programs as text through prolog.open, goals as terms with call/N, and the RV32 emulator as an engine. Design finished, waiting for review."
LastUpdated: 2026-12-23T23:50:43.712783279-05:00
WhatFor: "Packages P1, P2 and P3 of the roadmap CTK-LOGIC-002, and the test tools."
WhenToUse: "Before working on apps/prolog."
---

# Prolog from text with call/N on every engine

## Overview

`apps/prolog` compiles Prolog clauses to Mid. This ticket gives it a reader and a writer (`prolog.open(text).query(goal)`), goals as terms (`call/1` to `call/8`, cuts in every position, `throw/1`), and the RV32 emulator as an engine. The parent ticket is CTK-LOGIC-002.

**Status:** the design is finished and waits for the review. Nothing in `apps/` has changed.

## Documents

- [Analysis, design and implementation guide](design-doc/01-prolog-from-text-analysis-design-and-implementation-guide.md)
- [Diary](log/01-diary.md)
- [Tasks](tasks.md), [Changelog](changelog.md)

## Sources

| File | What it is |
|---|---|
| [01-brief.md](sources/01-brief.md) | The coordinator's brief |
| [02-prototype.patch](sources/02-prototype.patch) | The prototype of P3, against `7bb2556` |
| [03-shared-start.patch](sources/03-shared-start.patch) | The first commit for both parts, tested, against `7bb2556` |
| [04-check-in-prolog.patch](sources/04-check-in-prolog.patch) | From the prototype back to a check of goals in Prolog, for one measurement |
| [05-outputs.txt](sources/05-outputs.txt) | What the scripts printed |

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
