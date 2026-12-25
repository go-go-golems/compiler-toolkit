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

## Step 6: CTK-DATALOG-002 (D1, D2) is reviewed, corrected in one place, merged and timed

The Datalog lane delivered both packages. I read the code, compared both databases with an evaluator of my own, found the cause of a slowdown that the agent had reported, and merged the branch into `ctk/logic-002` (`9094bde`).

### What I did

- `scripts/03-naive-check.mjs`: 1,901 random programs, 7,604 batches, 1,952 growths and 1,892 batches that threw, without a difference.
- `src/execute.ts` (`e1483fe`): `join` finds the rows of a delta by identity instead of a text key per candidate.
- Suites after the change, checks off and on: datalog 40 of 40, hm 33 of 33, sqlite 21 of 21.
- `gate/55-logic-timing.ts` and `scripts/04-timed.sh` replace the timed command of the gate for this ticket. Request r12113 ran on tree `5ace487a96b45e93`.

### What worked

Timed on uu's reserved processors at 3.8 GHz (`sources/timing/logic-datalog-1.md`):

| Measurement | Result |
| --- | --- |
| 30 single insertions, 1,000 nodes, 45 runs | median 3.95 ms, from 3.73 to 11.56 ms, 44 of 45 below 10 ms |
| First evaluation, two recursive goals, old and new order | 1,376 and 1,443 ms |
| First evaluation, same generation | 665 and 679 ms |
| First evaluation, one recursive goal | 460 and 461 ms |

So the condition of D2 is met by the median, and the new default order costs up to 5% in a first evaluation of these programs.

### What didn't work

- The first naive check failed with `Error: expected symbol, quoted string or bigint`: I had written integers as numbers.
- `npm run gate -- plan timing --label x` answers `gate: unknown argument --label`. `plan` takes no label, so I sent the request without a plan.

### What warrants a second pair of eyes

- One run of 45 took 11.56 ms. The script does not print the order of the runs, so I do not know whether it was the first one.

### What should be done in the future

- `gate/55-logic-timing.local.ts` is linked in this worktree. It has to be unlinked before the final request.

## Step 7: CTK-PROLOG-001 is reviewed, merged and timed

Part B and the merge of both Prolog parts came back finished. I read the compiler, the linker, the library and the goal functions, tried goals of my own, and merged the branch. Phase 1 is now one tree.

### What I did

- `scripts/05-iso-goals.mjs`: 58 goals on the interpreter, Wasm and native code. 54 have an outcome that follows from the standard, and all 54 agree. The other four are only printed, and I looked at them. Two with long loops do not run on the interpreter. (Corrected 2026-12-24: this entry first claimed all 58.)
- Merged `ctk/prolog-001` (`efb4b95`). One conflict, in the test counts of `.gate.d/10-suites-packages.ts`: both new counts are kept.
- On the merged tree: Prolog's type check and 82 of 82 with checks off, Datalog 40 of 40 in both modes, `npm run rv32` 11 of 11, `tools/gate` 292 of 292. Prolog with checks on ran in the lane before the merge, and runs again in the gate.

### What worked

- Request r12116 on uu: the seven programs take between 0.996 and 1.009 of the time before on Wasm, and between 0.988 and 1.036 natively. The slowdown of qsort that the prototype showed on the laptop is gone (1.002).

### What warrants a second pair of eyes

- Native `tak` is 3.6% slower in all three builds. The cause is not known.
- `packages/backend` lost two unused names. That is a change to shared code for the gate, so phase 1 gets the full `pr` verdict.

### What should be done in the future

- Phase 2: CTK-DATALOG-003 (D3, D4) and CTK-PROLOG-002 (P7, P4).

## Step 8: The reports are published, and pull request #141 is open

Both agents wrote their project reports for the vault. I read them against the code and the committed outputs, pinned their links to a commit, and published them. Phase 1 is pull request #141, a draft until the gate and GitHub Actions pass.

### What I did

- "What decides the cost of one new fact in a Datalog database" and "What a Prolog compiler needs when a goal can be a term", both in `Projects/2026/12/24` of go-go-parc.
- Corrected a sentence that was wrong in the README, in `plan.ts` and in work package D2: an update does not cost what it adds. It costs the matches that its new rows take part in, and an edge with hundreds of matches can add nothing.
- Corrected my own count in Step 7: 54 goals with a stated outcome, not 58.
- `npm run gate -- pr`, request r12118. Its verdict is recorded in the pull request.
- Opened the phase 2 tickets: CTK-DATALOG-003 on `ctk/datalog-003` and CTK-PROLOG-002 on `ctk/prolog-002`.

### What was tricky to build

- The reports link to files of this branch. The links name a commit, so they stay valid when the branch is merged or deleted.

### What should be done in the future

- Find out why native `tak` is 3.6% slower.

## Step 9: Phase 1 is ready to merge, and the design of CTK-DATALOG-003 is accepted

Pull request #141 has a passing `pr` verdict and a green GitHub run on the same commit, so it is ready for the user to merge. Phase 2 continues on `ctk/logic-phase-2`, which starts from it.

### What I did

- r12118 passed on tree d4579255d88fdb34, with six recommended items left out for lack of time. Two commits with documents followed, so I asked again for the final tree: r12294 passed after 26 minutes, with all recommended items.
- Reviewed the design of negation and best values. `scripts/06-naive-negation-best.mjs` compares both databases with a naive evaluator: 1,681 programs and 9,712 batches on the prototype, no difference (`sources/05-naive-negation-best.txt`, on `ctk/datalog-003`).

### What didn't work

- `p(min(C)) :- s(X, C).` stops `lower` in the prototype: `verify-ssa: insert p: 1 problem %21 (i32.add) in other6 uses %1, which does not dominate it`. It goes back to the agent as a test and a fix.
- My generator missed a planted mistake at first (`settle` without the comparison of values). It rarely negated the very row that another goal had read. After that change, seed 1 finds it.
- One of my commands contained `cat >> /dev/null` without input and waited forever. I first took it for an endless program.

### What should be done in the future

- Phase 2 gets one pull request for both tickets, after #141 is merged.

## Step 10: The design of CTK-PROLOG-002 is accepted, and `main` has a defect that is older than phase 1

The guide for garbage collection and catchable errors is reviewed, and the agent builds it. While designing the collector it found that the heap can be overrun without a test. I reproduced this on `main` as it was before phase 1, so pull request #141 stays as it is and names the defect.

### What I did

- `scripts/08-heap-overrun-by-returns.mjs` (`sources/07-heap-overrun-by-returns.txt`): with the default sizes, a recursion of 800,000 levels whose clauses write `g/21` after their recursive call answers `no`. The right answer is `yes`, or an error for full memory. Same outcome before and after phase 1.
- `scripts/07-iso-errors-and-long-runs.mjs` (`sources/06-iso-errors-and-long-runs.txt`): 66 goals from the standard and 12 long programs whose results are computed in JavaScript, on the prototype, Wasm and native. No difference.
- Decided the four questions of the guide (Section 22 there).
- `compare` in `apps/prolog/test/random.ts` left programs out without a word, also when the engine ended with `out of bounds`. I ran phase 1's comparison again in a copy that counts the reasons: 1,472 of 1,500 (Wasm, seed 7) and 149 of 150 (native, seed 11) without goals as terms, 1,499 of 1,500 with them (Wasm, seed 82). Every program that was left out was one that the reference does not finish. None ended with `out of bounds`, so the results of phase 1 stand.

### What didn't work

- In the first run 17 of my goals "differed". The app shows an uncaught `error(E, _)` as `E`, as it does since phase 1, and my expectations had the whole term. One difference was real: `rem` does not exist yet.
- The interpreter did not finish the long programs in 200 seconds. The script leaves them out there.

### What should be done in the future

- Proposal for a ticket of its own, to be decided by the user: the backends save registers at the entry of a function even if only a cold block needs them. On RV32 this makes `primes` 17% slower with the prototype.
- `rem` belongs to P5.

## Step 11: CTK-DATALOG-003 is reviewed: correct, but slower for programs without the new features

Negation and best values are built. I reviewed the code, compared it with two evaluators of my own and timed it on uu. The results are right. The database got 6 to 19% slower for programs that use none of the new features, so the ticket goes back to its agent before the report is written.

### What I did

- Read the change (`1587ecc` to `60d417e`) and merged it into `ctk/logic-phase-2`.
- `scripts/06-naive-negation-best.mjs`, seeds 91 to 93: 1,864 programs, 10,822 batches, no difference.
- Wrote `scripts/09-long-lines.mjs`: distances in graphs that keep improving for up to 391 rounds, against Bellman-Ford. Seeds 2 and 3: 4,008 batches, no difference (`sources/08-negation-best-finished.txt`).
- Added the ticket's measurements to `scripts/04-timed.sh` and ran them on uu (r12373, `sources/timing/logic-d3d4-1.md`).

### What didn't work

- The design had a mistake that I had agreed to. It said that a value improved in place may keep its first origin. Linear memory then refused some programs that do end. The agent found it. My script 06 could not: its programs have four nodes, and the check for endless programs starts at round 64.
- Script 09 finds it: without the fix, 163 of 917 batches are wrong.

### What I learned

- A comparison says nothing about code that its programs never reach. For each limit in the code (64 rounds here), one generator has to go past it.
- Timing the old programs again is worth the minute it takes. No test shows that a row's key is computed twice.

### What warrants a second pair of eyes

- The likely cause, `Relation.add`, is read from the code and not measured yet.

## Step 12: CTK-DATALOG-003 is finished, and CTK-DATALOG-004 begins

The slowdown is fixed, the report on negation and best values is in the vault, and the Datalog lane goes on with D5. That ticket belongs to phase 3, so it has a branch of its own on top of phase 2.

### What I did

- Reviewed the fix (`4bdf5a3`). A new row built 4 text keys before the ticket and 7 after it; now it builds 1 and passes it on. On uu the three programs without the new features take 1,302, 526 and 313 ms. Before the ticket they took 1,436, 692 and 459 ms (default strategy; `sources/18-without-the-new-features.txt` of CTK-DATALOG-003).
- The 4.19 ms for 30 insertions in linear memory were noise: six more runs, both versions in turns, gave 3.93 to 4.09 ms.
- Checked the report against the stored outputs, corrected two sentences, and published it (vault commit `d194dd8`). Uploaded the finished guide to the reMarkable.
- Merged `ctk/datalog-003` into `ctk/logic-phase-2` and pushed it, because the report links to its files.
- Created CTK-DATALOG-004 (D5) on `ctk/datalog-004` with a brief.

### What should be done in the future

- The phase 2 pull request waits for CTK-PROLOG-002, and for #141.

## Step 13: Phase 1 is on `main`

The user asked for the merge of #141. It is merge commit `55c61fb`, and its files are those of `86832aa`, the commit that r12294 and GitHub's CI passed. Phase 2 now waits only for CTK-PROLOG-002.

### What I did

- Merged #141 with a merge commit, because the published reports link to its commits. Merged `main` back into `ctk/logic-phase-2`.
- Deleted three leftover copies of `apps/datalog` from the worktree `logic-datalog`, and stopped two old headless Chrome processes that held two of the laptop's four slots. The user allowed both. The copies were commit `a1f730d` with one planted mistake.

## Step 14: Three lanes, and the big testing at the end

The user, 2026-12-24: "alright, please make sure we don't tst any more than needed, and instead plow ahead, we can do big testing at the end." Phases 2 and 3 now share one pull request and one round of big testing.

### What I did

- Told both agents to stop repeated campaigns. A ticket ends with one `npm test`, one minute of random programs and one timing request.
- Guides are still written first, but building starts as soon as a guide is committed. I review while the work goes on.
- CTK-PROLOG-002 is being finished. Its agent goes on with P6 afterwards.
- Created CTK-PROLOG-003 for P5 and P6, on `ctk/prolog-003-builtins`. A third agent builds P5 now, on top of `4609b34`.
- Changed rule 3 of the roadmap and the tasks accordingly.

### What warrants a second pair of eyes

- P5 starts from a branch that is not reviewed yet. If the review of CTK-PROLOG-002 changes the interfaces for memory, P5 has to follow.

The user, later the same day: "ok, continue all the way to phase 4, i'm taking of." I read this as the decision for phase 4, D6, D7, P9 and P8. It is not a permission to merge: the pull request of phases 2 and 3 waits for the user, and phase 4 is built on top of its branch. Floats and the backend ticket stay open.

## Step 15: The review of CTK-PROLOG-002 finds lost answers, and each phase gets a report

I read the collector, the side area and the compiler's changes at `4609b34`. One defect: an error that is caught inside `findall/3` throws away the answers so far. The user asked for a report in the vault after each phase, with past phases filled in.

### What I did

- `scripts/10-catch-in-findall.mjs`: `findall(X, catch((X = 1 ; X = 2 ; throw(oops)), oops, X = 3), L)` gives `[3]` and not `[1,2,3]`. 48 of 54 runs are wrong (three engines, with and without a collection at every call). Reported to the agent with the cause and a way to fix it.
- Started the report on phase 1 as a whole. A report for each phase is in the tasks now.

### What didn't work

- My 66 goals of step 10 did not find this. They have a `catch/3` in a `findall/3`, but each one gives a single answer in front of the error, and that answer fails. The random programs did not find it either.

### What I learned

- Two features that share one area of memory need a test in which each is inside the other, with several answers on both sides.

## Step 16: The design of CTK-DATALOG-004 is accepted

Removals by height get their heights from the order of the rows in the tables, so a program that never removes anything stores nothing. I agreed to the design and decided its open question.

### What I did

- Read the guide (`6fe6c25`) and went through its proof and its table of views. Uploaded it to the reMarkable.
- The limit after which a repair gives up is 0.6 and not 0.4. The work package asked for at most 1.5 times a restart in the worst case, and now says about twice.

### Why

- A repair that may cost as much as a restart is never more than twice as expensive as the better choice. With 0.6 the random graphs of the guide take 10.4 s, with 0.4 they take 15.7 s.

## Step 17: CTK-DATALOG-004 is accepted, and phase 1 has its report

Removals by height are built (`2bea4a2`), reviewed and merged. The report on phase 1 as a whole is written. Its author read all sources again and found statements of mine that were wrong.

### What I did

- Read `repair.ts` and the changes to the evaluator, the database and the plans. No finding.
- Ran my own evaluators against the finished code. The output is in `sources/10-removals-finished.txt`.
  - `scripts/06`, seed 131: 346 programs, 2,007 batches, 755 removals. `scripts/09`, seed 31: 503 programs, 1,946 batches. No difference.
  - `scripts/11` is new: graphs with 30 to 60 nodes, up to 60 batches each, against breadth-first search and Dijkstra. Seeds 1 and 2: 307 databases, 18,312 batches, 33,077 repairs, 20,923 that gave up. No wrong row and no wrong list of changes.
- Read both articles, looked at their figures, and published them.
- Left the slow case for later: a batch that removes half of the facts takes 231 ms instead of 27.8. The attempt costs at most about one computation of the old version, and `{ repair: 0 }` avoids it. CTK-DATALOG-005 has to answer the same question for linear memory, so it gets both.

### What didn't work

- `scripts/11` failed three times before it checked anything: `compiler.get('program')`, `insert` and `rows()` are the right names, and I had guessed others.

### Corrections

- **Step 9 says that r12118 passed. That is wrong.** All required items were fine, but the server's verdict was FAIL, because six recommended items did not run in time. r12294, on the final tree, is the PASS that counted for the merge.
- The README of `apps/prolog` said that AArch64 code is not run. The gate runs all 82 tests on AArch64. Corrected.
- Two review comments on #141 were open when I merged it, and I had not looked for any. One is a real defect: the reader turns `'a""b'` into `a"b`. CTK-PROLOG-003 fixes it. The other one is not a defect.

### What I learned

- Before a pull request is called ready, its review comments have to be read, not only its checks.

## Step 18: CTK-PROLOG-002 is accepted, and phase 4 begins

Phase 2 is built: CTK-PROLOG-002 is merged into `ctk/logic-phase-2` (`8bd2c17`). Three agents go on with P5, P6 and D6, and a fourth writes the report on phase 2.

### What I did

- Read the correction of `findall/3` (`8e57483`). Each running `findall/3` has a header now, and `catch/3` notes which one it runs in. It is better than my proposal: the chain of continuations no longer contains a `findall/3` whose answers are being fetched.
- Reran `scripts/07` (66 goals, 7 long runs, 5 with a collection at every call, on Wasm and x86-64) and `scripts/10`: no differences.
- Merged. Three conflicts: the test counts (83 and 101), the README of `apps/prolog`, and the tasks.
- Published the report on CTK-PROLOG-002, and uploaded its guide and the design of the built-in predicates.
- Accepted the design of the built-in predicates (`2d0052e`) with one more step: `bagof/3`, `setof/3`, and the usual predicates on lists, which a program can define itself. No package had them.
- Created CTK-DATALOG-005 with its brief (`3a58896`), and the brief for part B of CTK-PROLOG-003 (`c36d120`).

### What I did not run

- The app tests on the merged tree. The two halves of the merge share no file under `apps/` except the README, so each half has its own run. The big round at the end covers the merge.
- Any check on AArch64 or in CI for the code of phases 2 and 3.

### What should be done later

- The proposals at the end of `tasks.md` are for the user.

## Step 19: The design for clauses that change is accepted

The store of P6 keeps a stack of the calls that can still read a clause (`e79aeb4`). A removed clause goes when the oldest of them is gone. I agreed to it without changes.

### What I did

- Went through the places where a clause could be given back too early: `retract/1` on the last clause, `$open` with entries above it, the record that is noted one step ahead, and the test that recognizes a lost choice point. All hold. I asked for two of the reasons as invariants with planted mistakes.
- Uploaded the guide.

### What I decided

- Each run has its own database, as the design says. A Prolog prompt that keeps its clauses between two queries is a proposal for later.
- The hash table for a known first argument belongs to P9, which needs one for its tables.

## Step 20: Phase 2 has its report

The report on phase 2 as a whole is published in the vault: "How long a note about memory stays true". Its author checked the numbers against the sources again.

### What it corrects

- The random programs of CTK-PROLOG-002: 2,082 of 2,100 were compared, and not 2,087. The guide and the diary of that ticket have the wrong sum.
- Planted mistakes in the finished Prolog code: the recorded run covers 20 of 34. The full run is part of the big round.
- The slowdown of the JavaScript database before its correction was 6, 13 and 16% (medians of three runs). I had written 6 to 19%, from one run.

### What I learned

- For each word in memory, a design should say what it states, when that becomes false, and who reads it. I ask for this in the reviews of phase 4.

## Step 21: The design for removals in linear memory is accepted

D6 (CTK-DATALOG-005, `b70f6ee`) keeps the old version readable during a repair: a row that goes out gets a number that is dead for all later views and alive for the version before. Giving up then needs no undoing. I accepted it with one open point.

### What I found

- The number for "came back unchanged" (`end + 2`) can also be written by a better value in a batch that loses nothing. It can also become false, if a still better value is found later in the batch. I asked that `settle` decides from the state at the end of the group, and for a test of each case.
- One sentence about negated goals was the wrong way round. The JavaScript code has it right.
- A failed batch leaves words behind, but the next batch moves to a fresh instance (`#clean` in `linear.ts`), so nobody reads them as current.

### The rule for large batches

`246a1f5` counts work as soon as it is certain to come. The same repairs give up as before, only sooner. Removing all edges of a random graph costs 3 to 4 times a restart instead of 14 to 16 (laptop, the ticket's own measurement). The timing on uu comes at the end of the ticket.

## Step 22: Built-in predicates are accepted, removals in linear memory are checked

P5 (`81c91c8`) is merged into `ctk/logic-phase-2` as `c2f26b7`. D6 (`7abf0a6`) stays on its branch until D7 is there. The design for `count` and `sum` (`133c179`) is accepted. All results are in `sources/11-builtins-and-linear-removals.txt`.

### What I did

- Read the code of both packages completely.
- Wrote `scripts/12-builtins-beside-javascript.mjs`: 18 kinds of questions whose answers are computed in JavaScript (order, sorting, texts, `bagof/3`, lists, arithmetic). 900 questions on four ways to run (this said 1,020 until step 28; `sources/11` has 180 + 300 + 420), no difference.
- Ran scripts 07 and 10 on the new code: no difference.
- Gave `scripts/11-larger-graphs-with-removals.mjs` the option `linear`. On the committed code: 418 batches with 828 repairs, 29 relations that grew in the middle, 360 old snapshots, nothing wrong. This is a small number, because each database compiles a module for seconds on the busy laptop. The big round runs it longer.

### What I found

- **`X = f(X), Y = f(Y), X = Y` never ends.** The comment in `walk.ts` promises an error for full memory. That holds only for a cycle that is not in the last argument. It was so before the ticket, and the standard leaves it open. The comment, the guide and the README get corrected.
- **The app's tests take about 50 CPU minutes.** Each question compiles a program of its own, and one that makes names and calls terms has the whole library. The agent changes the helpers so that one program answers many questions.
- The second test in `$unify` is not needed. It goes out, with the argument in the comment.
- A listing in the report on the built-in predicates was from the design and not from the code. Corrected before publishing.

### What was tricky

- Two of my runs got no slot in `batch` within their time limit and left empty files. An empty file is no result. I ran them again.

## Step 23: The code for `count` and `sum` is accepted

D7 is committed as `81e9e7e` on `ctk/datalog-005`. I read the whole change in both databases and compared it with sums that plain loops compute. No finding. The agent's own final round is still running, so the task stays open until it reports. D6 is finished (`24dfcc2`) and ticked.

### What I did

- Read the change against the guide. Two questions could not be settled by reading alone:
  - Is the tally of a batch applied twice if the loop in `evaluate` goes round again? No: a relation with a sum cannot be recursive, and the loop ends after the first pass.
  - What does a fact do that belongs to a relation with a sum? It is refused (`derived predicate cannot be an input`), as beside `min`.
- Wrote `scripts/13-sums-beside-javascript.mjs`: a join, two rules for one relation, a count of paths, a sum over best values, a negated goal, and sums without a key. In each run one batch per database fails in the middle, and the version before it has to be there afterwards.
- 973 batches on three databases, 23,352 comparisons of rows and `changes`, 36 batches that failed: nothing wrong (`sources/12-sums-beside-javascript.txt`).

### What I learned

- The agent's first "final" run of planted mistakes was invalid, and looked like a success: `batch` had held it back until the files in the worktree belonged to part B, so the app failed without any mistake. The runner now takes the app from a commit and first runs it without a mistake. The other runners for planted mistakes need the same before the big round.

## Step 24: CTK-DATALOG-005 is finished, and the code for clauses that change is accepted

D6 and D7 are done at `845da9e` on `ctk/datalog-005`, with two published reports (`bfe4c43` and the commit after it in the vault) and both guides as built on the reMarkable. That is the Datalog half of phase 4. I read the code of P6 up to `71e88b6` and have no finding. Its agent now merges part A into it. The ticket for tables, CTK-PROLOG-004, begins in the worktree `logic-datalog`.

### What I did

- Checked the agent's claims about CTK-DATALOG-005: `src/` is the same as at my review (`81e9e7e`), the numbers in the report agree with `sources/11-uu-sums.md`, and all links lead to files of that commit. The gate expects 107 tests, and no full run has confirmed that number yet. The big round of phase 4 will.
- Read `store.ts` and the changes to the linker, the library and the compiler against the guide of part B.
- Wrote `scripts/14-changing-clauses-beside-a-model.mjs`: random goals that change clauses while other calls read them, beside a model of about sixty lines. On `71e88b6`: 208 goals on Wasm and as native code, 400 with a collection at every call, no difference (`sources/13-changing-clauses-beside-a-model.txt`).

### What didn't work

- The first version of script 14 ran without a difference, and was no good. I planted "a removed clause is gone at once for calls that read", and 88 goals did not show it. `$next` looks one clause ahead, so only a removal of a clause further down makes a difference, and the random goals hardly ever did that. With goals that change the predicate they are reading, all four planted mistakes show within three rounds.
- I had planted the second mistake as code that did not pass the verifier. It counted as a difference, and it would have looked like a success.
- A run with the engines `wasm-stress` and `stress` did two rounds in 80 seconds. The interpreter with a collection at every call takes most of it. Run them separately.

### What I learned

- A check is only worth something after it has found a mistake. That holds for the coordinator's scripts as much as for the tests of the apps. The scripts 07 and 10 to 13 have not had this trial. The big round begins with it.

## Step 25: The checks are checked, part A of CTK-PROLOG-003 is merged, tables and waiting goals begin

The built-in predicates are finished, with a published report and a guide as built on the reMarkable. Phase 4 runs in two worktrees: tables (CTK-PROLOG-004, `logic-datalog`) and goals that wait (CTK-PROLOG-005, `logic-reader`). The agent for clauses that change merges the last changes of part A, and after that the big round can begin.

### What I did

- Reviewed the design guide for tables (`a26e130`). One mistake would have lost answers: the evaluation of a table asked once whether the table leads its group, and completed it later. A goal that is put back in between can ask for an older table, and then the group belongs to that one. The program with `a/1` and `b/1` in Section 8.1 of the guide shows it. I ran it on the textbook's machine (`Tabling.record`), which joins the groups at this point. Corrected in `913fca8`, and a test by name.
- Reviewed the merge of part A into part B (`6aa9280`). No finding.
- Wrote `scripts/15-do-the-checks-notice.py`. It plants mistakes in a copy of the app and runs my own scripts 07 and 10 to 13 on it (`sources/14-do-the-checks-notice.md`).
- Merged the follow-up of part A (`e0b6945`) and `main` with the pull request 139 (`13b595b`). Type checks of the toolkit, `apps/prolog` and `apps/datalog` pass on the merged tree. No test has run on it yet.

### What didn't work

- Script 11 did not see 4 of the 8 mistakes that were planted at first. Its graphs had 30 nodes and more, and there nearly every row has several reasons to stay, so a wrong step was made good by another one. Half of the graphs have 6 to 17 nodes now, and there are joins in which two relations lose rows in the same batch.
- Script 12 did not see that a name made at run time was made twice, because it compared texts. It compares with `==/2` now.
- One mistake was refused by the verifier, and the script counted that as noticed. That proves nothing, so it has a line of its own now. Five were not planted at the first attempt, because the text of the code had changed since.

### What the scripts still do not see

- 07: an entry of the trail that is dropped without a reset, HB that is not corrected, a term that stays marked as thrown. The random programs of the app with a collection at every call see them (CTK-PROLOG-002, `scripts/15-planted-in-the-app.ts`). So the big round needs those for a long time, and not only the scripts here.
- 07 and 12: a sum that needs more than 32 bits. The app's own arithmetic test is the one for that.
- 11: ranks that are not copied when a relation grows. The random batches of the app see it (CTK-DATALOG-005, `scripts/04-mistakes.py`).

### What to know for the big round

- `npm test` of `apps/prolog` takes 6 CPU minutes instead of 60. For that it runs 150 random programs in both modes together, where it was 540 in each. `npm run fuzz` makes up for it in the big round. None of the 150 runs as machine code any more, so the gate would compare no random program on AArch64. A few native ones come back after the merge of part B (`random.test.ts`, `random-goals.test.ts`, and the counts in `.gate.d`).
- The pull request 143 (regions in the toolkit) is open and changes shared passes. It is not part of this work. If it reaches `main` before the big round, the round includes it.

## Step 26: The design for goals that wait is accepted

`c618a45` on `ctk/prolog-005`. It departs from the guide of this ticket in three places, and I agree with all of them: `deref` returns a plain reference and only the variable's own cell has the new form, a goal that is added needs no old content on the trail, and the rest of a clause is a function that goes on, as behind a call, and not a term.

### What I checked

- The collector's early reset against both new kinds of entries, and a record of which only the value is still needed.
- What a goal in line leaves behind when it fails or throws after it has bound something.
- The chain of environments when the clause has one of its own already.

### What the guides do not say: the packages meet

- **`retract/1` and goals that wait.** For the last clause that fits, `retract/1` opens no reader, because nothing could run between reading the clause and removing it. A woken goal can. If it removes the same clause, the block is given back and used again, and `retract/1` removes another clause by its address. Settled in CTK-PROLOG-005 when it merges the clauses.
- **Tables and goals that wait.** The clauses of a table run with the caller's variables. A goal on one of them would reject rows inside of the evaluation, and the table would be complete without them. The evaluation needs a copy of the question. Both agents know it. To be settled when the two branches are combined, with a test: `freeze(X, X > 1), path(a, X)`, and then `path(a, Y)`.

### What I learned

- Each package was right alone. Both problems come from an assumption that was true when the code was written: that no goal runs between two steps of the library. Whoever adds a place where goals can run has to look for all code that relies on this.

## Step 27: Phase 3 is in one branch, and the big round begins

CTK-PROLOG-003 part B is finished (`82fd20c`) and merged as `1267400`. With it, all code of phases 2 and 3 is in `ctk/logic-phase-2`. The report "Which calls can still read a clause that has been removed" is in the vault (`bc6ffd8`), and guide 02 as built is on the reMarkable.

### What I did

- Asked in the review of `6aa9280` whether anything of one question stays for the next one, now that one program answers many of them. The agent found that something did: the tests put the number of the next free row back, and `start` uses it to find the entries it has to clear. Only the tests were wrong.
- Put random programs as machine code back into `npm test` of apps/prolog (`2f7cc4f`): ten without and ten with goals that are terms. The gate expects 130 and 122 tests now.
- Wrote `scripts/16-long-random.ts` and `gate/56-long-random.ts`: 358 comparisons with fixed seeds, each about a minute, as a suite that runs only by name, on both machines. One of each kind on the laptop first, all without a difference.
- Submitted `r12472`: `long/logic`, the tests of both apps and of the textbook, on x86-64 and AArch64.
- Began to read the tables (CTK-PROLOG-004) at `9d94516`, and wrote `scripts/17-tables-beside-a-fixpoint.mjs`.

### What I found in the tables

- **A rest of a goal loses its barrier as a row of a table.** The mark for a barrier is number 0 of the kind of cell that also stands for numbered variables, and the function that brings a row to the heap looks only at the kind. A cut in the rest then sets the newest choice point to a wrong address, and the program does not end. Reported to the agent with a program.
- **The design has settled one of the two clashes with goals that wait**: a table is evaluated on its own copy of the question.

### What didn't work

- The first version of script 17 had two mistakes of mine: `catch/3` around a table without rows fails, and a placeholder fact that the model did not know. Both looked like defects of the engine until I read the program.


## Step 28: The big round has passed, and both halves of phase 4 are built

All long random runs of phases 2 and 3 ended without a difference: 358 on x86-64 and 84 as machine code on AArch64. The report on phase 3 is in the vault. Tables (CTK-PROLOG-004) and goals that wait (CTK-PROLOG-005) are finished, each on its branch, and `ctk/logic-phase-4` has all of phase 4. Together they are wrong in a way that neither was alone, which is a ticket of its own, CTK-PROLOG-006.

### Prompt Context

**User prompt (verbatim):** "tell the agents to not over test, no need to run full test suites, only what they care about"

**Assistant interpretation:** Agents run single tests by name for what they change. The full suites run once, on the combined code. My own planted-mistake runs for the big round end here, too.

### What I did

- Told both agents, who stopped their full runs, and stopped my own run of CTK-PROLOG-003 `scripts/34-planted-mistakes.ts` on the merged tree. It had 14 of 25 rows by then. Not repeated on the merged tree: the planted mistakes of CTK-PROLOG-002, CTK-DATALOG-003 and CTK-DATALOG-004.
- bling gave the suite only 2 of its 10 cores for over half an hour. I cancelled `r12472` when all of x86-64 had passed (460 items) and made a suite for AArch64 of the 84 items that are machine code, because everything else gets the same input as on x86-64. `r12485`: 84 of 84 in 5 minutes on 8 cores. I did not find out why the first request stayed at 2.
- Published "What must be certain before something is taken away" (phase 3), "When a question that asks itself has all its answers" (CTK-PROLOG-004) and "How a compiled clause stops for a goal that it does not contain" (CTK-PROLOG-005), and uploaded both guides as built.
- Checked the correction of the cut in a table row (`7e65759`) with my program: the same output on both engines, with and without a collection at every call.
- Submitted `r12487`, the final check of phases 2 and 3, as a narrowed checkpoint: no file in `packages/` changes, so AGENTS.md asks for the suites that the change reaches (apps/datalog, apps/prolog, apps/sqlite, apps/hm, tools/gate, logic/textbook) on both machines instead of `pr`.

### Corrections of sources

The author of the phase 3 report found these: step 22 said 1,020 questions, and the output has 900; the guide of CTK-DATALOG-004 had only the prototype's number for the chain that is cut (3.7), and the finished code has 3.35. In step 25, the list of what the scripts do not see lacks two of the eight mistakes: "copied twice" for script 07, and negated goals in front of the pivot for script 11, which script 13 sees. The README of apps/prolog and the head of `store.ts` say that a removed clause is given back "as soon as" no call can read it. It waits until `$settle` runs next. That is corrected on `ctk/logic-phase-4`, so that the tree under test does not change.

### What didn't work

- `sed 's/\bWAIT\b/BAR/g'` over all sources, to give the kind of cell one name in both halves, also renamed the layout `WAIT` of a waiting goal in `tables.ts`. The type check found it.
- The merge of the two halves passes the type check, and my script called 14 of 14 small programs with both features wrong. (Corrected in step 29: 12 of 15.) Both had a goal `'$wait'/2` and a function `$waiting` with different meanings.

## Step 29: Tables and goals that wait in one program, and the check of phase 4

The two Prolog halves of phase 4 now work together (CTK-PROLOG-006). The work has a guide, a diary and tests of its own; this step has what concerns the whole roadmap. From here on this diary goes on in `ctk/logic-phase-4`, because a push to `ctk/logic-phase-2` begins GitHub's test job again, which takes about two hours.

### What I did

- Opened [#144](https://github.com/go-go-golems/compiler-toolkit/pull/144) for phases 2 and 3 as a draft. Its narrowed checkpoint is `r12500`: PASS, 153 items on both machines.
- Wrote the guide of CTK-PROLOG-006, then the code. `scripts/17-tables-beside-a-fixpoint.mjs` has a new mode, `WAITS=1`, in which tests and goals of the same random rules wait. Four seeds, 1,050 questions, no difference after the correction that it led to.
- Extended `scripts/16-long-random.ts` by what phase 4 brought: sums and counts, tables, goals that wait. `list phase4` has these in full and two items of each older comparison (`long/logic-4`, 168 items, and `long/logic-4-arm64`, 40).
- Added a test with tables and goals that wait to the RV32 tests.

### What didn't work

- `r12487`, the first checkpoint of phases 2 and 3, failed in `test/tools/gate`: `the plans differ from fixtures/plans.json in 1 places: family test/apps/prolog minutes: - 3`. I had raised the time of the suite and not updated the recorded plans (`npm run -w tools/gate plans:update`).
- `r12503`, the first checkpoint of phase 4, failed in apps/sqlite: `src/lower.ts(73,19): error TS2339: Property 'best' does not exist on type 'Predicate'`. CTK-DATALOG-005 had renamed the property to `aggregate`. This was more than a type error: `notPositive` accepted `min`, `max`, `sum` and `count`. The rules then failed later, in lowering, with a message that helps nobody: `has takes * args and the attrs {on}; got undefined after the args`. Neither branch had run the type check of apps/sqlite. (Its test of the refusal would have failed, too.)
- A program with a table and `atom_codes/2` did not compile since CTK-PROLOG-004. Details are in the diary of CTK-PROLOG-006, step 3.

### What I learned

- Each of these three was a mistake between two parts that were both tested. What found them: a type check of a third app, random programs with both features, and one program that uses nearly every predicate.
- The number of failing programs in step 28 was wrong, because I had not run the corrected script on the merge. Now I have: 12 of 15 questions fail, and three were right from the beginning.
- A renamed property is dangerous where a reader asks whether it is there. `if (best)` is false for ever, and without types nobody would have noticed.

## Step 30: The long random round of phase 4 fails, and is right to

`r12521`, the narrowed checkpoint of phase 4, passed with 177 items. `r12524`, the long random runs, did not: 11 of 168 items on x86-64 failed, and 40 of 40 passed on AArch64. There were two mistakes in the engines and two in the tests. The details are in the diaries of CTK-DATALOG-005 (step 7) and CTK-PROLOG-004 (step 9).

| Items | Cause | Where |
|---|---|---|
| `datalog/updated/best/1`, `/2` | a repair subtracts a lost match twice if two relations of a group have rows with the same number. No wrong row; the limit of a repair becomes too low | engine |
| `prolog/goals/wasm-normal/1`, `wasm-few/1`, `/2` | `shift/1` does not compile with `collect: false` | engine |
| `datalog/linear/sums/4`, `/6`, `/7`, `all/2`, `/10` | a sum with a new match and the same value is read again. The comparison did not allow for it | test |
| `prolog/tables/wasm-normal/2` | a random program catches `incomplete_table`, so its answers depend on the order | test |

### What I did

- Two scripts that make a failing Datalog program small. They stay in my scratch folder: `test/heights.ts` and `test/updates.ts` do the comparison, and the rest is a loop that leaves out rules and facts as long as the difference stays.
- Corrected all four in `9c4372f`, with fixed tests for the two mistakes in the engines. Then ran the eleven items again with their seeds: all pass.
- Phases 2 and 3 are not affected. Neither of the two passages exists on `ctk/logic-phase-2`.

### What I learned

- Two mistakes in 208 items, and none in the 177 items of the checkpoint. The first one needed 394 and 842 random programs with the seeds that found it.
- The round had to end before I could say that phase 4 is finished. The draft of the report already said it.

### What was not run again

I submitted the whole round a second time (`r12529`) and cancelled it after 40 of 208 items. The user: "only run the whole suite when necessary really." It was not necessary: the eleven items that failed pass with their seeds, and the other 197 had passed. The corrections change one condition in `follow` and one label in `shift/1`. So no long round has run on `9c4372f` as a whole.

### How phase 4 ends

- `r12532`, the narrowed checkpoint on `9c4372f`: PASS, 177 items on both machines. Only documents changed after it.
- [#146](https://github.com/go-go-golems/compiler-toolkit/pull/146) is a draft on top of #144. Its last commits have `[skip ci]`: GitHub's test job takes about two hours, and has to run after `main` is merged into the branch, which is after #144.
- The report "What a finished part takes for granted about the others" is in the vault, with a section on the long random round.

## Step 31: Everything is merged, and the reports say so

Phases 2 to 4 are in `main` (#144, #146), and so is #143 of another session. The ten tickets of the two engines are closed. The vault has a report on #139 and #143, which had none, and the reports on phases 2, 3 and 4 no longer say that the work is not in `main`.

### Prompt Context

**User prompts (verbatim):** "ok, everythiing is merged, rebase and whatever. Anything after this?", then "we're good. anything you haven't written up in a vault report yet?", then "ok, write the report, update the ones that should.", then "you don't need to wait on GH"

### What I did

- Moved the worktrees to `8641b84`. The type checks of the toolkit, `apps/datalog`, `apps/prolog`, `apps/sqlite` and `apps/hm` pass there, and three tests by name.
- New report in the vault: "What an operation needs besides its arguments" (CTK-HDL-001 and CTK-REGIONS-001). Its script runs the toolkit before and after both reviews and is stored beside it.
- The report on the built-in predicates has a Section 9.5 on `bagof/3` and `'$v'/1`, with the output of the old and the new code.
- Status of the reports on phases 2, 3 and 4.

### What was not done

- GitHub's test job on `main` at `8641b84` was still running. I stopped waiting for it, as the user said. It is the first full run of #143 and #146 together.
- The planted mistakes of CTK-PROLOG-002, CTK-DATALOG-003 and CTK-DATALOG-004 were not repeated on the merged code (step 28 says so). The report on phase 2 names this now.
