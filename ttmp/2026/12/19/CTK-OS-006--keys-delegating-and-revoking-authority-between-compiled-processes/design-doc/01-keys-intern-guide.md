---
Title: Keys intern guide
Ticket: CTK-OS-006
Status: active
Topics:
    - frontend
    - backend
    - testing
DocType: design-doc
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: "Deliver a delegated read handle to an isolated receiver, freeze it, and compare both orders of revocation and use."
LastUpdated: 2026-12-19T22:08:04.342218826-05:00
WhatFor: ""
WhenToUse: ""
---

# Keys and the lifetime of a delegated read

A process receives the integer 1, suspends, moves to another execution engine and asks to read a document. In the interval its sender withdraws permission. Which part of the system can decide whether the read is still allowed? If all the evidence travels with the process, its restored copy will see exactly what it saw before suspension. Keys gives a small kernel the job of answering that question using its current state.

## Start with one object and two processes

A capability is an object reference carrying permission to perform particular operations. A process uses an integer called a handle to name an entry in its private capability table. The number alone grants no access outside the table in which the kernel looks it up. A program can compute arbitrary numbers. It cannot choose the table that serves its request.

Here WebAssembly supplies a separately instantiated machine for each guest. A guest calls a named import when it needs the host. Courier compiles that call into a stop and returns a request object to the driver.

Build two small WebAssembly functions. A sender initially has access to a document and a delivery endpoint. A receiver initially has access only to its receive endpoint. The document holds the integer 42. Use a single word so the experiment isolates authority from file formats. The sender asks the kernel to transmit a read capability. At delivery the kernel installs a new entry for the receiver and returns its local index. A subsequent call uses that index.

```text
sender instance               kernel                    receiver
  slot D -> grant P  ----.    document = 42
  slot S -> send     ----+--> mailbox
                         |       |
                         |    derive R from P
                         |       +---------------> local slot H
                         |                         suspend
  withdraw P ------------+--> P.live = false       resume
                              check R.parent <---- read(H)
                              deny
```

Follow the line from R back to P. Revocation changes the state of the parent. The receiver can retain H indefinitely, yet the operation still needs a live ancestor. Rights attenuation means that R permits a subset of P's methods. It is possible to preserve read while removing write. Removing a right on the receiver's screen would leave the underlying grant unchanged.

## Map the pieces to the repository

Read chapter 10 in `os/textbook/chapters/10-capabilities.md` and the handle checks in `os/textbook/lib/os5.js`. That teaching kernel runs its own machine. Our receivers execute compiled code using Courier. Keep the teaching code as a worked explanation and use the existing production of logical frames.

| Source | Question to answer while reading |
| --- | --- |
| `os/pulse/os/kernel.ts` | How do grant, valid, revoke and send represent a parent and recheck a queued operation? |
| `os/courier/examples/programs.ts` | How does assemble translate a WAT module with imports into Mid? |
| `packages/continuations/src/plan.ts` | How are the import signature and the values needed after a call discovered? |
| `os/courier/src/process.ts` | Where do start, reply, freeze and thaw change the state of a running computation? |
| `os/keys/src/index.ts` (new) | Which process-local table and endpoint does each guest import use? |

Expose the existing broker through the Pulse package's `./kernel` export. Give Keys a private npm workspace and depend on that export and Courier. Sharing a parent grant requires a common broker accounting owner. Keep the two guest tables and WebAssembly instances distinct even when the broker charges both to the same owner. An accounting owner and a process have different roles.

## Build the boundary first

A broker endpoint is a collection of named methods. Each has an input predicate and an implementation. The broker queues a cloned payload, checks the grant, and records dispatch and reply. Register the document's read and write methods, then issue an initial grant. Keep the grant object inside trusted host code. Copying it into an ordinary message loses its object identity. Send a kernel-mediated reference instead.

```ts
const k = new Kernel();
const owner = k.owner('pair');
// Register document.read and document.write first.
const parent = k.grant(owner, 'sender', 'document', ['read', 'write']);
const child = k.grant(owner, 'receiver', 'document', ['read'], parent);
await k.send(child, 'read', null);
k.revoke(parent);
console.log(k.valid(child));
```

This is a host-side sketch. A probe using a read endpoint returned 42 and then false. The compiled guests should receive only handle numbers. The host decides which guest made a request by keeping the table next to the process it runs. No payload field selects a different caller.

## Connect the two compiled computations

Use one outstanding transfer and a fixed receiving endpoint for this experiment. Stop the receiver at its pending read. At this instant the local index is part of a typed request and the continuation describes what to do with its result. Transfer the image to a fresh engine. The receiver retains the same kernel identity throughout.

```text
on sender request give(channel, source):
    check channel permits sending to this receiver
    resolve source in sender table
    derive read permission under that grant
    deliver the reference to the receiver's mailbox

on receiver request take(channel):
    check receive permission
    install the queued grant in receiver table
    reply with receiver-local index

on receiver request read(index):
    freeze; reconstruct process from image
    optionally revoke parent
    resolve index using receiver table
    submit read through broker
    resume with result only when authorized
```

The simplest alternative is to capture the document value at delivery. That implements a copy and irrevocably discloses 42. Another alternative is a global integer lookup. A caller could then use numbers allocated to a different process. The process-local table and parent chain let us test both distinctions separately.

## Run and interpret the experiment

Use Node 24 and the repository's npm workspaces. Run `npm ci` once at the root, then the proposed `npm run demo -w os/keys`. Implement the driver so the two orders use fresh owners, grants and guests. Inspect broker events as well as guest results.

- With permission intact, observe the value 42 at the receiving computation. With the parent revoked before dispatch, verify that document code did not run.
- Try write with the delegated read entry. A denied write and unchanged document distinguish authority from a UI restriction.
- Give the receiver an integer that belongs only to the sender. Check that the receiving table cannot resolve it. Also try revoking a request immediately after queueing.
- Verify the resumed request has the same argument as before freeze. The difference between runs should be the authority decision.

The prototype assumes trusted kernel code, cooperative numeric guests and one in-memory broker. Moving here replaces the execution instance under one broker. A remote receiver would need a way to retain the relationship to the authority owner. A completed read cannot be withdrawn. The experiment establishes the last point at which the kernel can prevent this read.

## Later

- Distributed revocation needs a rule for unreachable owners.
- Persistence needs a stable identity for a grant after restart.
- A compiler analysis could identify guest paths that require a particular initial right.
