---
Title: Roadmap diary
Ticket: CTK-LOGIC-002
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
Summary: "How the roadmap was made, what was measured, and what failed."
LastUpdated: 2026-12-23T23:55:00-05:00
WhatFor: "Resuming or reviewing the roadmap"
WhenToUse: "Before changing the plan"
---

# Roadmap diary

## Step 1: From the guide to a parent ticket

**User prompts (verbatim)**

> how would you split this into phases?

> ok, create a roadmap ticket that acts as a parent for all these, and write things out in detail and import the implementation guide as well. I'm asking for all the experiments the writer did so you have something to go on.

### What I did

- Created CTK-LOGIC-002 and imported the guide unchanged as `sources/01-logic-engines-on-mid-implementation-guide.md` (sha256 `bbd9cbed6a60ec1615c021125368ba00da056a65ff36230fc2f1a55478bd7e50`, equal to the file in Downloads).
- Wrote the roadmap, the 17 work packages and the experiments page.
- Compared the guide with CTK-LOGIC-001 and the sources. `apps/datalog` and `apps/prolog` have not changed since the commit that the guide links to.
- Ran both apps' tests on `4664768`, Node 24.18.0: Datalog 28 of 28 and Prolog 16 of 16, with checks off and on. The type checks pass.
- Measured D1 through the public `strategy` interface, without changing the app: `scripts/01-delta-first.mjs`, output in `sources/02-delta-first.txt`.

### What I found

- P9's brief leaves out P6, whose store its steps use. P5 in practice needs P4. The roadmap has both.
- CTK-LOGIC-001 and the guide differ on Datalog's storage, on generating the clause interpreter, on larger numbers and on where tables live. The roadmap says which one applies, or leaves the decision open.
- The two unused names that P1 has to remove are still in `packages/backend/src/rv32`.

### What didn't work

- The first Prolog test run failed: `Error: Cannot find module '@go-go-golems/ctk-logic-textbook/engines'`. `node_modules` was older than the workspace `logic/textbook`. I added that one link by hand (`node_modules/@go-go-golems/ctk-logic-textbook`), as `npm install` would, and the tests passed.
- I started CTK-LOGIC-001's RV32 script, which failed on the same missing module. I did not repeat it, because AGENTS.md reserves the emulator for explicit requests. P1's results are therefore the author's claim only.

### Not done

- None of the author's other experiments was reproduced. They have not arrived.
- No child ticket was created. Their ids are reserved in the roadmap.
- Nothing was committed.

### What warrants a second pair of eyes

- The collector before `catch/3` (P7 before P4). It delays error handling to have the stress test early.
- The open decisions at the end of the roadmap.

## Step 2: The trials arrive, and phase 1 starts

The guide's author sent a zip with the trial code. I checked that it is what it says, reran it, and set up two lanes for phase 1. Nothing in the reruns contradicts the guide.

### Prompt Context

**User prompt (verbatim, without the pasted note)**

> Ok look at @~/Downloads/logic-engine-trials.zip and here's a note as well: […]
>
> Then, create the first couple of tickets and for each Create  a detailed analysis / design / implementation guide that is for a new intern, explaining all the parts of the system needed to understand what it is, with prose paragraphs and bullet point sand pseudocode and diagrams and api references and file references. It should be very clear and technical. Store in the ticket and the nupload to remarkable.
>
> Then, implement them, in subagents if appropriate, commit at appropriate intervals and keep a detailed diary as you work (using the diary format from the skill)
>
> After each milestone,  write a detailed project report for the obsidian vault as a deep dive technical analysis blog post using a textbook writing style (no analogies, see skill).
>  Commit and push the bsidian vault when done (go-go-parc vault).
>
> Create and fill out new tickets as you progress and check them off in the parent ticket.

The note said that the patches apply to `main`, that three of the apps' tests fail on purpose, and which packages have no trial.

### What I did

- Applied the eleven patches to `7bb25562` in a detached worktree and compared it with the zipped tree: no difference.
- Stored patches, README and checksums in `sources/trials`, and wrote `scripts/02-run-trials.sh`, which holds the command I had first typed by hand.
- Ran 20 trial scripts and recorded the results in [the experiments page](../reference/02-experiments.md).
- Created CTK-DATALOG-002 and CTK-PROLOG-001 with a brief each, on branches of their own from `ctk/logic-002`.

### What I learned

- The trial raises the errors of `call/N` with `throw`, which the roadmap plans for phase 2 (P4). The design of CTK-PROLOG-001 has to say what an error is before `catch/3` exists.
- Two tickets of one phase share a pull request. The roadmap said one each; the user prefers fewer pull requests and one final check for work that is merged together.

### What warrants a second pair of eyes

- P3, P4 and P6 were compared on 200 programs here, not on the guide's 4,000.

## Step 3: The design of CTK-DATALOG-002 is reviewed

The Datalog lane delivered its guide with a prototype and measurements. I read all of it, approved it with one correction, and uploaded it to reMarkable (`/ai/2026/12/24/CTK-DATALOG-002`).

### What I learned

- Four statements of the parent guide or of my work packages were wrong or incomplete: how a full relation grows, the use of `lo` and `start`, a separate `evaluate`, and a test that compares only rows. The work packages are corrected. The imported guide stays as it was.
- Comparing rows cannot find a view that is too large. Three of six mistakes planted in the prototype passed that test, and counting matches found all six.

### What the design missed

- `apps/sqlite` and `apps/hm` compile through `apps/datalog` with its default strategy. I found them with `grep -rln "ctk-datalog"`. SQLite evaluates each program from the start, where the new default can cost more. The build has to measure it, and that app may have to choose the old strategy.

### Consequence for the final check

- The change reaches `apps/sqlite` and `apps/hm`, so the checkpoint of phase 1 includes their suites.

## Step 4: The design of CTK-PROLOG-001 is reviewed, and two agents build it

The Prolog lane delivered its guide with a prototype of P3. I read all of it, approved it, and uploaded it to reMarkable (`/ai/2026/12/24/CTK-PROLOG-001`). Then I committed its shared starting patch and gave the two parts to two agents in worktrees of their own.

### What I did

- Applied `sources/03-shared-start.patch`: type check clean, 19 of 19 tests with checks off and on. Committed as `f3a8abb` on `ctk/prolog-001`.
- Created `ctk/prolog-001-reader` for part A (P1, P2). Part B (P3) stays on `ctk/prolog-001`.
- Decided the three open questions: no reset of the trail at the bottom choice point, since P7 shortens the trail; an early `SourceError` for a goal that cannot be one; goals in line are listed in `prolog.library`.
- Corrected P1, P2 and P3 in the work packages.

### What I learned

- The trial's `call/N` has seven defects that its README does not list. My reruns could not show them: its random programs never contain such goals.
- The design itself had one error of the same kind. It expanded `once(G)` although a variable inside `G` can hold a cut. More than 2,000 random programs passed before one showed it. How often a generator produces a case matters more than the number of programs.

### What warrants a second pair of eyes

- qsort on Wasm was slower in all three laptop runs of the prototype (1, 7 and 11 percent). It has to be measured on uu before the pull request.

## Step 5: Part A of CTK-PROLOG-001 (P1, P2) is built and reviewed

The agent for the reader, the writer, the RV32 engine and `prolog.open` finished on `ctk/prolog-001-reader` (`ca775f4` to `2a51dd9`). I read the interface, the reader and the change to the native engine, and tried them with inputs of my own.

### What I did

- Read `src/prolog.ts`, `src/reader.ts`, `src/rv32.ts`, `bin/prolog.mjs`, the changes in `src/engines.ts` and `packages/backend`, and the list of expected failures in `test/conform.test.ts`.
- Ran three programs, eight texts with mistakes and sixteen terms through `prolog.open` and `writeq`. Every mistake was reported with a place that fits it. Fifteen terms read back as the same text. The sixteenth, `a= \+b`, is refused, because `\+` has priority 900 and `=` allows 699.
- Read a view of the engine's memory that was taken before `redo()`. On Wasm and in machine code it shows the later answer.

### What I learned

- The agent reports 52 tests in each mode: 51 pass, none fails, one is marked `todo` until part B is merged. I did not repeat the full run. The merged branch gets one.
- 90 of 210 conformance rows pass before part B, and 114 are expected after it, not 110.

### What warrants a second pair of eyes

- The native engine now copies a page of memory when it is read for the first time. `solutions` reads each answer before it goes on, so this is safe there. The comment promises the memory "at this moment", which is wrong for a view that is kept. It is corrected in the merge.

### What should be done in the future

- Fourteen rows of the conformance table need floats, and no package of the roadmap has them. This is a decision for the end of phase 3.
