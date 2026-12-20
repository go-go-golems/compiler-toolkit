---
Title: Implementation diary
Ticket: CTK-OS-011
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
Summary: "Compile the File service into typed request and reply codecs, client and server state machines, and an inspectable trace."
LastUpdated: 2026-12-19T22:10:15.907369153-05:00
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
