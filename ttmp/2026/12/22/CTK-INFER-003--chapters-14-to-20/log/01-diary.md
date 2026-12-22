---
Title: Diary
Ticket: CTK-INFER-003
Status: active
Topics:
    - js
    - testing
DocType: log
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: ""
LastUpdated: 2026-12-22T08:00:00-05:00
WhatFor: ""
WhenToUse: ""
---

# Diary

Written by hand in docmgr's layout, as in CTK-INFER-001 and 002 (docmgr cannot be installed here).

## Step 1: The engine as blocks and calls, and Chapter 14

Part IV works on an engine that has been chosen already. Until now that engine existed only as closures over a WebAssembly memory. I
gave it a form in which nothing has a place yet: a list of kernels, a list of calls, a list of blocks. The memory plan of Chapter 14,
the file of Chapter 15 and the streams of Chapter 16 all work on that form.

The numbers were better than expected. The tuned engine used 948 KB for one picture of 4 KB, because Winograd's method fills large
workspaces. At most 176 KB are needed at once, and a small search over the order of placement reaches that bound.

### Prompt Context
**User prompt (verbatim):** "14-20"
**Assistant interpretation:** Write Chapters 14 to 20 in the same working style as before: draft each, put each online, one student
review at the end, one revision, interactive pictures and playgrounds, a detailed diary, commits at intervals.
**Inferred user intent:** The complete book.
**Commit (code):** the commit that contains this entry

### What I did
- `lib/engine7.js` and `lib/choose.js`: what a step calls is separate from where its buffers lie (`callsOf`, `stepsOf`).
- `lib/program.js` (`programOf`, `runner`), `lib/final.js` (the engine of Chapter 11 by the names of its winners, without tuning),
  `lib/memory.js`, `lib/order.js`, `measure/memory.js`, chapter, figures, two sketches, `play/memory.js`, `checks/14-memory.js`.
- `measure/train-text.py`: a transformer with 114,176 weights, trained on the prose of Chapters 0 to 12. It predicts 64 percent of
  the next characters of Chapter 13. Chapters 17 and 19 need it.

### Why
- Lifetimes per call and not per kernel. A recipe has up to five parts, and its workspaces are what fills the memory.

### What worked
- Largest first, then moving one block in the order: at the bound for our engine after 7 moves and for all of 400 random series.
- The test with NaN in all dead bytes. A shortcut that is forgotten on purpose passes the check for overlaps and fails this one.

### What didn't work
- `TypeError: WebAssembly.Memory(): Property 'initial' must be convertible to a valid number`: kernels with built-in constants
  (`literals`) still list them as parameters, so one block had no size. Their argument is now a plain 0.
- `measure/progress.js` ran for more than ten minutes and I stopped it. The gauge rejected nearly every sample: the clock of the
  machine was 11 to 20 percent below its best. The gauge now corrects for the clock and rejects only half speed.
- After that all times were 1.37 times shorter than those of Chapters 4 to 13. The host is faster today (peak rate 43 instead of 30
  GFLOP/s). `data/gauge.json` holds a factor `book: 1.37` which brings times to the speed of the earlier chapters; the preface says so.

### What I learned
- The engines of Chapters 9 to 13 kept 31 KB of original weights that no kernel reads. A list of blocks and calls shows it at once.

### What was tricky to build
- In place: whether a result may overwrite an input depends on the schedule, not only on the formula. A kernel that adds up in memory
  first sets its result to 0. `nest()` now returns `once`.

### What warrants a second pair of eyes
- `elementwise()` in `lib/memory.js`: index 0 in a dimension of extent 1 counts as the same index.

### What should be done in the future
- Count memory in the choice of Chapter 11 (a fast kernel with a large workspace against a slower one without).

### Code review instructions
- `node tools/book.js claims 14`; start with `lib/program.js`, then the regions of `lib/memory.js`.

### Technical details
- 27 calls, 49 blocks, 19 kernels with 14,011 bytes of WebAssembly, weights 104 KB as the kernels want them.
