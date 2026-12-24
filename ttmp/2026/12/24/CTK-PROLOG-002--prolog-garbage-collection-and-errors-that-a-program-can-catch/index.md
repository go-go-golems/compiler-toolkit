---
Title: Prolog garbage collection and errors that a program can catch
Ticket: CTK-PROLOG-002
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
Summary: "Garbage collection for compiled Prolog (P7), then catch/3, findall/3 and errors of arithmetic as terms (P4), on every engine."
LastUpdated: 2026-12-24T02:29:53.37683651-05:00
WhatFor: "To find the documents, scripts and outputs of this ticket."
WhenToUse: "Before work on the memory or the errors of apps/prolog."
---

# Prolog garbage collection and errors that a program can catch

## Overview

A compiled Prolog program in `apps/prolog` gets memory back only when it goes back to an earlier choice, and an error ends it. This ticket adds a garbage collector (package P7), and then `catch/3`, `findall/3` and errors of arithmetic as terms (package P4). The parent ticket is CTK-LOGIC-002, the ticket before this one CTK-PROLOG-001.

**Status:** step 1 is done: the design guide, a prototype of the whole design, and measurements. It waits for the review. No code in `apps/` has changed.

## Documents

- [Design and implementation guide](design-doc/01-prolog-garbage-collection-and-catchable-errors-design-and-implementation-guide.md)
- [Diary](log/01-diary.md)
- [Tasks](tasks.md), [Changelog](changelog.md)

## Sources

| File | What it is |
|---|---|
| [01-brief.md](sources/01-brief.md) | The coordinator's brief |
| [01-prototype.patch](sources/01-prototype.patch) | The prototype of the whole design, against `0fcee33` |
| [02-frames-aside.patch](sources/02-frames-aside.patch) | On top of it: values of cold calls in memory, and the collection of an entry in its own function. Measured and left out |
| [02-native-tak.txt](sources/02-native-tak.txt) | `tak` in machine code before and after CTK-PROLOG-001 |
| [03-trial-defects.txt](sources/03-trial-defects.txt) | 18 programs on the trial |
| [04-example.txt](sources/04-example.txt) | Memory of the examples |
| [05-returns.txt](sources/05-returns.txt) | The heap at returns, before and after |
| [06-first.txt](sources/06-first.txt) | The option `first` |
| [07-limits-wasm.txt](sources/07-limits-wasm.txt) | 25 programs at the limits, WebAssembly |
| [08-limits-native.txt](sources/08-limits-native.txt) | The same as machine code |
| [09-depth.txt](sources/09-depth.txt) | Depth of terms for the functions that call themselves |
| [10-size.txt](sources/10-size.txt) | Bytes of the seven programs |
| [11-rv32.txt](sources/11-rv32.txt) | RV32: random programs and cycles |
| [12-random.txt](sources/12-random.txt) | Random programs against the reference |
| [13-planted-mistakes.txt](sources/13-planted-mistakes.txt) | Which tests noticed which mistake in the prototype |
| [14-cost-native.txt](sources/14-cost-native.txt) | The prototype: cycles of the seven programs as machine code, for the design and for the patch |
| [15-cost-wasm.txt](sources/15-cost-wasm.txt) | The prototype: instructions of the seven programs as WebAssembly |
| [16-cost.txt](sources/16-cost.txt) | The finished code: size, instructions and RV32 cycles of five versions |
| [17-planted-in-the-app.txt](sources/17-planted-in-the-app.txt) | Which of the app's tests notice which mistake |
| [prolog-002-speed.md](sources/prolog-002-speed.md) | Times on uu, before and now (r12444) |
| [18-iso-errors-and-long-runs.txt](sources/18-iso-errors-and-long-runs.txt) | The coordinator's check of the finished code |
| [19-report-values.txt](sources/19-report-values.txt) | The side area when an error is caught inside of a `findall/3`, now and before 8e57483 |
| [versions](sources/versions) | The app before the ticket (`0fcee33`) and with the collector alone (`4a5192a`), for `16-before-and-after.ts` |

## Scripts

Most scripts run in the ticket's folder and measure the checkout: `node --conditions=ctk-source --stack-size=4000 scripts/08-example.ts`. `scripts/00-prototype.sh DIR` makes a copy of the repository with the prototype, for `05`, `07`, `13` and `14`, which were written for it and run there in the folder `p7`. With `BASE=HEAD PATCH=none` it copies the finished code, for `15`.

| Script | Question |
|---|---|
| `01-native-tak.ts` | Why is `tak` in machine code slower since CTK-PROLOG-001? (runs in the ticket's folder) |
| `02-trial-defects.ts` | What does the trial do wrong? (needs the checkout with the trials) |
| `03-size.ts [goals]` | How many bytes do the collector, the errors and the table of live words add? |
| `04-limits.ts ENGINE` | What happens with large and deep terms, and when memory is full? |
| `05-cost.ts native\|wasm` | Are the seven benchmark programs slower? |
| `06-random.ts MODE SEED COUNT ENGINE` | Do random programs agree with the reference, with a collection at every call? |
| `07-planted-mistakes.ts COUNT` | Do the tests notice when a part of the collector is missing? |
| `08-example.ts` | The memory of the guide's examples |
| `09-depth.ts` | How deep may a term be for the functions that call themselves? |
| `10-rv32.ts` | Does the app work as RISC-V code, and how many cycles does it need? (only by hand) |
| `11-returns.ts` | What happens when many clauses write terms without a call between them? |
| `12-first.ts` | How many cells before the first collection? |
| `13-reference-endless-list.ts [textbook]` | `findall/3` of the reference runs forever on a list that contains itself |
| `14-cost-wasm.ts [PROGRAM,…]` | How many more instructions does V8 execute? |
| `15-planted-in-the-app.ts [COUNT] [PART/PARTS] [NAME]` | Do the app's own tests notice when a part is missing or wrong? |
| `16-before-and-after.ts size\|native\|wasm\|rv32\|time` | What do the seven programs pay for the collector, and what for the errors? |
| `17-errors-inside-findall.mjs WORKTREE` | Does an error keep the answers of the `findall/3` around it? (the coordinator's) |
| `18-report-values.ts` | What does the side area hold when the goal of a `catch/3` throws? (for the project report) |

`gate/75-speed.ts` runs `16-before-and-after.ts time` on uu; the commands are in its first lines.
