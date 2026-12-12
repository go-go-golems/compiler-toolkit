---
Title: Diary
Ticket: CTK-047
Status: active
Topics:
    - tooling
    - testing
DocType: log
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: ""
LastUpdated: 2026-12-12T15:31:50.92080198-05:00
WhatFor: ""
WhenToUse: ""
---

# Diary

## Step 1 — Define the first experiment

I scoped this follow-up to a design. The user requested execution of CTK-046 only. Implementation and evaluation remain open.

### Prompt Context

**User prompts (verbatim)**

> wich underlying IR (mid?)
>
> Would this benefit other frontends / uses of mid as well? What's your take on the current state of mid, has it grown too complex and too "god-class" where every change in a frontend / backend / other IR somehow also changes mid, thus adding cross concern complexity?

> ok, can you write a vault report about all this investigating about mid and compiler toolkit as a whole, first?

> actually, do 046 first, and then write the vault report, since that's basically the same. Create tickets, and if you have already all the information to write a design document, then do so, but if you think it would benefit to do some of the analysis and other work before, then do that.
>
> commit at appropriate intervals and keep a detailed diary as you work (using the diary format from the skill)
>
> Then do 046, writing a detailed document and analysis in the ticket, and when done also write a full vault report about it, then tell me what would be next, reasonably concisely.

> and then stop

**Assistant interpretation** I scoped this follow-up to a design. The user requested execution of CTK-046 only. Implementation and evaluation remain open.

**Inferred user intent** Identify evidence for changing CTK's boundaries before investing in shared abstractions.

### What I did

I checked branch and ticket availability and created the ticket, task, design and log with docmgr. I started from `packages/mid/src/ir.ts`.

### Why

Compare local projection and private Mid composition at a real consumer boundary.

### What worked

The existing source and CTK-JS-030 and 035 studies identify a concrete operation to examine.

### What didn't work

No ticket creation failures. No implementation attempted.

### What I learned

CTK-JS-032 required fixing how selectors obtain their source definition.

### What was tricky to build

Keeping the transformation local requires a precise boundary for what the surrounding compiler has already proved.

### What warrants a second pair of eyes

Definition ownership and extension semantics.

### What should be done in the future

Revisit the proposed experiment after CTK-046.

### Code review instructions

Read design-doc/01 and `packages/mid/src/ir.ts`.

### Technical details

No gate, timing or production edits.

### Audit follow-up

The original design is in `9f6f1d5`. After recording the two-revision measurements in `c79c941`, I updated the index and design with CTK-046's findings. Revisit when another transformation needs temporary operations inside an ordinary Mid program. The implementation task is still open. The initial docmgr doctor check passed.

## Step 2 — Identify consumers of local definitions

I followed the private enumeration operation through the selector, serializer and module factory.

### Prompt Context

See Step 1 for the verbatim request. I interpreted this step as part of the dependency audit and publication, with follow-up implementation deferred.

### What I did

I followed the private enumeration operation through the selector, serializer and module factory.

### Why

The earlier audit supplied a candidate. I checked the actual code at d1ac52e before implementing it.

### What worked

The existing interfaces expose the needed values without a compatibility layer.

### What didn't work

No implementation commands failed in this step.

### What I learned

writeMid serializes arbitrary names but readMid constructs ordinary Mid. A temporary operation can leave a document its reader cannot consume.

### What was tricky to build

Separate the compiler's structural guarantees from the language and runtime obligations.

### What warrants a second pair of eyes

Enforce ordinary operation coverage where a private definition is handed off. Exercise isolated definitions, roots, locations and native output.

### What should be done in the future

Enforce ordinary operation coverage where a private definition is handed off. Exercise isolated definitions, roots, locations and native output.

### Code review instructions

Start at design-doc/01 and its evidence from CTK-046.

### Technical details

**User prompt (verbatim)**

> Ok, implement all tickets, make sure to write a vault report when each is done, and commit at appropriate intervals and keep a detailed diary as you work (using the diary format from the skill)
>
> And then run benchmarks and give me benchmark results (compared to node)

> remember, no backwards compatibility needed, you can refactor and do all the things you want for a high quality result.

**Assistant interpretation** Implement the four open designs following CTK-046 on the existing combined branch, publish each result and measure React SSR versus Node.

**Inferred user intent** Use concrete compiler changes to evaluate the architecture and the remaining runtime gap.

## Step 3 — Validate the two standard consumers and keep the projector bound to its module

The precedents are private enumeration in JS-032 and the local graph in JS-033. I found a second consumer of the standard instruction set besides target legalization. Serialization writes the operation's name but its reader reconstructs only ordinary Mid.

### Prompt Context

See Step 1 for the verbatim request. I interpreted this step as part of the dependency audit and publication, with follow-up implementation deferred.

### What I did

Added requireStandardMid to the existing Mid verifier module. Legalization and serialization use it before translating a function. Refactored createEnumerationModule to keep the projector bound to the typed module, then checked the result before later passes. Added a failing-before-projection/working-after-projection test and an application root and origin check.

### Why

Do not infer equivalence from a TypeScript cast. A project can own a definition that supports additional operations while sending a standard instruction subset to shared clients.

### What worked

`batch bash "$J/scripts/02-test.sh" packages/mid/test/create-mid.test.ts packages/mid/test/serial.test.ts packages/backend/test/local-mid.test.ts` passed five tests including x64 and AArch64 selection. The same driver on apps/js/test/private-mid.test.ts passed. Both `batch node_modules/.bin/tsc -p packages/mid/tsconfig.json` and `batch node_modules/.bin/tsc -p apps/js/tsconfig.json` exited 0. This resolves the JS-040 type errors.

### What didn't work

`rg -n 'private|createMid' packages/mid/README.md` reported `No such file or directory`. I used packages/mid/src/ir.ts and the tests. No failed boundary tests.

### What I learned

A valid private definition can have unused extra names. Check instructions actually present. Standard programs return immediately. A private instruction left in the function fails both boundaries, and a projected one round-trips and returns 42.

### What was tricky to build

The private builder is wider than RuntimeModule expects. One type assertion remains at construction. The projector captures the actual definition so that callers cannot pair a newly built program with another definition.

### What warrants a second pair of eyes

This check supports append-only definitions. It cannot detect changing the semantics of an existing operation with the same name.

### What should be done in the future

Publish the result and avoid a general plugin layer. Test further targets only when their own consumer changes.

### Code review instructions

Read create-mid.test.ts, then private-mid.test.ts. Inspect the two call sites in legalize.ts and serial.ts. The existing selector retains source identity.

### Technical details

See Step 2 for the implementation request and the refactoring guidance.

## Step 4 — Explain private operation lifetime to a new consumer

The implementation checkpoint is `bd5f61c` and the corresponding vault report is `3876039`. I completed design-doc/02 using the evidence in this ticket.

### Prompt Context

See Step 1 for the verbatim request. I interpreted this step as part of the dependency audit and publication, with follow-up implementation deferred.

### What I did

The writer and target legalization both use standard Mid. The application keeps sole ownership of project operations. Documented the tested round trip, C and JS consumer boundaries and explicit limitations of the name check.

### Why

Each design needs its own measurable or behavioral outcome. Only a measured active path should be credited with reducing renderer time.

### What worked

Mid and JS type checks passed. The five focused shared tests and the single JS projection test are recorded in Step 3. The complete article body was compared with the vault copy. The task and ticket were closed and the doctor check passed.

### What didn't work

No failures during the documentation and closure step.

### What I learned

The writer and target legalization both use standard Mid. The application keeps sole ownership of project operations. Documented the tested round trip, C and JS consumer boundaries and explicit limitations of the name check.

### What was tricky to build

The two timing requests share the common compiler code. They cannot attribute an individual speed change to this ticket.

### What warrants a second pair of eyes

Review the domain limitations at the end of design-doc/02 before reusing this transformation.

### What should be done in the future

No more changes are required for this ticket. The comparison is filed in CTK-JS-040.

### Code review instructions

Review `bd5f61c` with `Projects/2026/12/12/PROJECT REPORT - CTK-047 - Closing a private Mid definition before shared consumption.md` in go-go-parc.

### Technical details

See Step 2 for the implementation request and the refactoring guidance.
