---
Title: Continuum project report
Ticket: CTK-OS-007
Status: complete
Topics:
    - frontend
    - backend
    - testing
DocType: reference
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: "Restarting a compiled computation halfway through an addition"
LastUpdated: 2026-12-19T22:48:41.728814-05:00
WhatFor: ""
WhenToUse: ""
---

# Restarting a compiled computation halfway through an addition

After a fresh Node process starts, it opens a database containing a program, a suspended request and two mailbox records. The request number is 2. Message A has been consumed. Message B is waiting. The new process has never seen A's value in a running machine. It supplies the value of B, and the guest returns 12.

Where was the first operand? The application never wrote an account balance to a file. To answer the question we need to understand the difference between a value that an application chooses to persist and one that the compiler discovers is still needed.

> [!summary]
> Continuum stores a portable Courier continuation and the consumption of its input in one SQLite transaction. A host exited after both writes and before commit. Reopening the file exposed the earlier continuation and the unconsumed input. Retrying the delivery produced 12, and resending the same input identifier produced no new work.

## Choose the smallest observable computation

Here is the complete guest. WebAssembly is a stack language. A call producing a value leaves it on the operand stack. A later instruction can use it even if the source program never names it.

```wat
(module
  (import "mail" "next" (func $next (result i32)))
  (func (export "sum") (result i32)
    call $next
    call $next
    i32.add))
```

At the first call, neither operand is available. On receipt of 7, execution continues to the second call. The next instruction is an addition whose left operand is already known. An implementation that retained the instruction position and discarded the operand would need some way to recover 7. Asking the mailbox for the first input again would consume the wrong message.

Courier translates this program into the toolkit's intermediate representation. The continuation planner identifies a suspension point at each import and determines the values used by code following the call. At the second call the first result is live, meaning that a later instruction will read it before it is replaced. The lowered resume entry accepts saved values and the new reply as arguments. A fresh execution instance can therefore perform the addition without preserving the original machine's stack addresses.

The program has a useful diagnostic property. If we deliver only B, the result cannot be 12. If we lose B entirely, the program remains suspended. If we accept duplicate B as fresh work after completion, we see it in the pending queue. Inspecting the queue and the guest together exposes more mistakes than asserting the result alone.

## One durable relation between two kinds of state

The database contains one row describing the guest. A constraint allows either a waiting image or a terminal integer. Zero is a valid terminal result. A truth test on the result would incorrectly treat zero as absence, so the constraint tests SQL nullness explicitly.

A second table holds the inbox. Each row has a sequence number, a unique message name, a signed input and an optional consumption number. Sequence numbers answer which message is next. Consumption numbers answer which guest request used the message. An input identifier answers whether the sender has already submitted this logical message. These three functions remain different even when the example happens to consume messages in the same order they arrived.

| Position | Guest | A | B |
| --- | --- | --- | --- |
| Both posts accepted | waiting at 1 | pending | pending |
| First delivery committed | waiting at 2 | consumed by 1 | pending |
| Second delivery committed | result 12 | consumed by 1 | consumed by 2 |

A unique consumption number forbids assigning the same guest request to two inbox rows. The program text remains available after restart. Thaw checks the saved image against a freshly lowered version of the program whose identity it carries. An ordinary restart does not need to reproduce the machine code generated on an earlier host.

## Where to put the transaction

A mailbox is often presented as a queue with a take operation. Consider a destructive take followed by an application update. If the host dies between those two operations, the application is still waiting for a message the queue has discarded. Reversing the order leaves another ambiguous interval. The application could already include the payment while the queue still offers it.

Continuum uses the following sequence under a single write transaction. Only database state is durable. The WebAssembly instance is disposable.

```mermaid
flowchart TD
  B[BEGIN IMMEDIATE] --> Q[Select image and oldest pending message]
  Q --> T[Thaw fresh instance]
  T --> R[Reply with amount]
  R --> U[Save next image or result]
  U --> M[Mark consumed by request n]
  M --> C[COMMIT]
  M --> X[Injected process exit]
  X --> A[Reopen previous committed state]
```

The write reservation precedes the reads. If two hosts tried to advance the same file, each would need that reservation before identifying its input. The current design holds the transaction during compilation and execution. This is inexpensive to reason about and can impose substantial contention on longer-running programs. A design that computes outside the transaction would need a condition proving that the input and guest version it observed are still current when it publishes the result.

## Interrupt a real host

Run `npm run demo -w os/continuum` on a linked Node 24 checkout. The driver launches a fresh Node process per command. It creates a disposable database and removes that directory on completion. The following observations come from the runs with A equal to 7 and B equal to 5.

```text
start          waiting 1   image 174 B   pending []
post A, B      waiting 1   image 174 B   pending [A,B]
step           waiting 2   image 176 B   pending [B]
crash          marker written inside transaction
inspect        waiting 2   image 176 B   pending [B]
step           result 12   image   0 B   pending []
post B again   result 12   image   0 B   pending []
```

The 2-byte increase is a measurement of Courier's serialized representation for this program and input. It does not imply that an i32 generally requires two bytes. The representation includes textual numbers and site metadata. The guest's final state contains no suspended image because the entry returned.

The fault injection callback runs after the two updates. It writes the marker `uncommitted` synchronously to a diagnostic pipe and exits the process before commit. The parent checks both the marker and the exit status. A startup error can produce a failing status too. The marker distinguishes the intended interruption. A separate in-process test throws at the same point and exercises explicit rollback.

## What exactly was delivered once?

The addition can execute in a temporary guest more than once. One execution dies in the interrupted transaction. The durable transition consuming B occurs once. The row for B remains present as a receipt, so retrying the same name and amount is inert. A different amount under the same name is diagnosed as a conflicting submission.

This guarantee concerns the program state, queue and result inside the database. A remote payment processor would have its own commit point. A request sent there from inside advance could outlive a rolled-back local transaction. The next experiment would need an external participant that recognizes operation identities or a protocol for reconciling an uncertain outcome.

For a program that waits indefinitely, there is also a storage question. If old receipt rows are discarded, a very late sender can submit a name the database no longer recognizes. A retention rule needs evidence about what senders can still retry. Measuring database growth without specifying that rule leaves the correctness question unresolved.

## Reading the implementation

The experiment is in `compiler-toolkit` on `ctk-os/research`. Inspect revision `b3d301db42` with `git show b3d301db42`. Paths below start at `/home/manuel/code/wesen/go-go-golems/compiler-toolkit-wt/ctk-os-research`. The intern guide and experiment record are in `ttmp/2026/12/19/CTK-OS-007--continuum-restarting-a-compiled-process-at-a-pending-message`.

- `os/continuum/src/index.ts` — The complete guest and transactional Mailbox implementation.
- `os/continuum/src/cli.ts` — The fault point and one-command process.
- `os/continuum/src/demo.ts` — The fresh-host restart experiment, assertions and cleanup.
- `os/continuum/test/mail.test.ts` — Rollback, duplicate IDs and zero as a result.
- `os/courier/src/process.ts` — How a waiting computation becomes data and resumes.
