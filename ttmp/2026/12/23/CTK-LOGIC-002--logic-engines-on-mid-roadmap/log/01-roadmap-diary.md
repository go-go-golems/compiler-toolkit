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
