---
Title: Implementation diary
Ticket: CTK-OS-011
Status: complete
Topics:
    - frontend
    - backend
    - testing
DocType: log
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: "Compile the File service into typed request and reply codecs, client and server state machines, and an inspectable trace."
LastUpdated: 2026-12-19T22:48:41.728814-05:00
WhatFor: ""
WhenToUse: ""
---

# Implementation diary

## Step 1: Identify the executable question

I started CTK-OS-011 from Glass revision `48f4aa6` on an isolated worktree. Compile the File service into typed request and reply codecs, client and server state machines, and an inspectable trace. The guide precedes code so another contributor can reconstruct the experiment.

### Prompt Context

**User prompt (verbatim)**

> /goal Ok, create all of them, Create  a detailed analysis / design / implementation guide that is for a new intern, explaining all the parts of the system needed to understand what it is, with prose paragraphs and bullet point sand pseudocode and diagrams and api references and file references. It should be very clear and technical. Store in the ticket and the nupload to remarkable.
>
>
> GThen implement them, cocommit at appropriate intervals and keep a detailed diary as you work (using the diary format from the skill)
>
> When a ticket is done,  write a detailed project report for the obsidian vault as a deep dive technical analysis blog post using a textbook writing style (no analogies, see skill).
>  Commit and push the bsidian vault when done (go-go-parc vault).

**Assistant interpretation** Compile the File service into typed request and reply codecs, client and server state machines, and an inspectable trace.

**Inferred user intent** Make the research claim reproducible and teach its implementation to a new contributor.

### What I did

Read `os/textbook/lib/os4.js` and the corresponding section of the working copy of os/IDEAS.md. Created the guide, diary and three tasks through docmgr.

### Why

Use the existing toolkit and focus the experiment on one observable distinction. The textbook already models tagged stateful contracts. The new language needs to generate paired participants.

### What worked

DataView.setBigUint64 and getBigUint64 preserved 9007199254740993n in little-endian order.

### What didn't work

No failures in this investigation.

### What I learned

The textbook already models tagged stateful contracts. The new language needs to generate paired participants.

### What was tricky to build

The scope must make this observable. Review the call, reply and state transition as one ordered exchange.

### What warrants a second pair of eyes

Review the call, reply and state transition as one ordered exchange.

### What should be done in the future

Write the design, deliver it and implement the trace in the ticket.

### Code review instructions

Begin with [the guide](../design-doc/01-postbox-intern-guide.md) and compare its source references with the linked workspace.

### Technical details

Initial workspace command `npm install --offline --ignore-scripts --no-audit --no-fund` linked 119 packages. The user prefers scoped research experiments over unrelated checkpoints.

Guide revision `6418619`. `remarquee upload bundle ttmp/2026/12/19/CTK-OS-011--postbox-compiling-stateful-service-protocols-for-message-passing/design-doc/01-postbox-intern-guide.md --name "CTK-OS-011 Postbox Intern Guide" --remote-dir /ai/2026/12/19/CTK-OS-011 --toc-depth 2 --non-interactive` returned `OK: uploaded CTK-OS-011 Postbox Intern Guide.pdf -> /ai/2026/12/19/CTK-OS-011`. This confirms cloud delivery.

## Step 2: Implement and observe Postbox

I compiled a service declaration into a method table shared by the two endpoints, then ran the generated participants over the existing kernel. The client sees the authority to exchange frames through one local handle.

The experiment distinguishes a syntactically valid request, a legal sequence of calls, a well-formed reply and a grant that remains live.

### Prompt Context

**User prompt** See Step 1.

**Assistant interpretation** Compile the File service into typed request and reply codecs, client and server state machines, and an inspectable trace.

**Inferred user intent** Make the research claim reproducible and teach its implementation to a new contributor.

### What I did

Implemented parsing, field codecs, static sequence checking, single-request session transitions, descriptors, a diagram, bounded traces and the File example. Wrote negative cases for the two peers.

### Why

The teaching book supplies the protocol idea, while the existing broker already checks grants and dispatches endpoints. Postbox adds a standalone declaration compiler and paired executable endpoints.

### What worked

`npm run -s demo -w os/postbox` printed “cat” and four request/reply sizes. `cd os/postbox && node --conditions=ctk-source test/postbox.test.ts` passed 6 of 6. The offset 9007199254740993n survived the generated exchange.

### What didn't work

No implementation failures in this step.

### What I learned

A caller can stop while a server remains Open after a lost response. One invocation occurred and no automatic retry followed. Closing and revoking are distinct observations.

### What was tricky to build

The client must enter Waiting before calling a possibly synchronous transport. The server validates complete consumption before doing any work. A view into a Node Buffer needs an explicit copy to separate handler storage.

### What warrants a second pair of eyes

Review the four truncation and framing cases in `test/postbox.test.ts` and the interval between checking a call and changing the state in `src/index.ts`.

### What should be done in the future

Define schema negotiation if peers are compiled independently. Multiplexed calls and capability-bearing payloads need contracts beyond this value protocol.

### Code review instructions

Read `src/file.ts`, `src/declaration.ts`, `src/wire.ts` and `src/index.ts` in order. Compare `src/demo.ts` with `sources/exchange.txt`.

### Technical details

Wire sizes in request/reply order were 11/8 for write, 12/4 for seek, 8/11 for read and 4/4 for close. Invalid frames did not enter a handler. A passive snapshot uses a symbol to preserve author-chosen method names.

## Step 3: Verify the result and publish the project report

The report accounts for 62 bytes across the four calls and responses. It traces two independently maintained states through a deliberate loss of a write reply.

I checked the article body against the ticket copy before publication. The vault now contains the report with its own project metadata.

### Prompt Context

**User prompt** See Step 1.

**Assistant interpretation** Compile the File service into typed request and reply codecs, client and server state machines, and an inspectable trace.

**Inferred user intent** Make the research claim reproducible and teach its implementation to a new contributor.

**Commit (code)** `e0463dfea0`, go-go-parc `b350d7b11f`

### What I did

Recorded [the report](../reference/01-postbox-project-report.md) in this ticket and published `Projects/2026/12/19/PROJECT REPORT - CTK-OS-011 - Compiling a file service into two communicating state machines.md` in go-go-parc. Related the source files in the ticket index. Recorded the scoped gate result. The additional workspace registrations and regenerated plan fixture are in `adaba73`.

### Why

Accounting for every field makes the relation between types, frames and state transitions inspectable.

### What worked

Six checks in both modes on each host passed, including the simultaneous calls and lost-reply case. The generated File program exercised the existing grant broker.

### What didn't work

No publication failure. The vault had unrelated untracked research files. Only the six article paths were staged and committed.

### What I learned

A complete operation trace and an authorization trace answer different questions. The generated protocol has no authority to route a request by itself.

### What was tricky to build

The project report needs a stable source revision while the workspace is still being assembled. I used the implementation commit `e0463dfea0` as the source reference and checked each named file on disk.

### What warrants a second pair of eyes

Check that speculative parsing never invokes the handler and that the client becomes Waiting before calling the transport.

### What should be done in the future

A future wire revision should define how peers agree on their method tags before exchanging requests.

### Code review instructions

Read `git show e0463dfea0` alongside [the guide](../design-doc/01-postbox-intern-guide.md) and the report. See the [scheduled checks](../sources/gate.txt) for this workspace.

### Technical details

`npm run -s gate -- test --base 48f4aa6 --suites test/os/keys,typecheck/os/keys,test/os/continuum,typecheck/os/continuum,test/os/garden,typecheck/os/garden,test/os/postbox,typecheck/os/postbox,os/pulse --detach` submitted r12040. `npm run -s gate -- wait r12040` reported PASS with 22 items on tree 9a609b5646987c59. This was a focused test event. `git push origin main` in go-go-parc succeeded and `git ls-remote origin refs/heads/main` returned `b350d7b11f1cb463d8ca398293951764d6f1454e`.
