---
Title: Continuum intern guide
Ticket: CTK-OS-007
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
Summary: "Recover a suspended guest and a committed mailbox in a new host process without replaying a payment twice."
LastUpdated: 2026-12-19T22:08:29.275067869-05:00
WhatFor: ""
WhenToUse: ""
---

# Continuum and a mailbox that survives the process

Consider an account program waiting for a payment. It has already processed 7. A payment of 5 is waiting in its mailbox. Stop the entire host and start it again. The result we seek is 12. Finding a saved balance of 7 on disk would establish that the application can store data. Continuing the instruction following the suspended receive establishes something stronger. The host can restore a pending computation whose local variables the application has never serialized.

## What must survive

A continuation describes the work left to do after a call returns. A logical frame records a call site and the values that remain live at that point. If the program computes `first + receive()`, then first must survive the second call. The return value of receive is absent until the host supplies it. This is an excellent place to stop a process, since no external result is half incorporated.

A durable mailbox is an ordered set of messages that a restarted host can read. Each deposit has a stable identifier chosen before submission. A sender who cannot tell whether its deposit committed must use the same identifier on retry. A transaction is the collection of database changes published as a single decision. The important design choice is which changes belong to that collection.

```text
durable version A                    durable version B
program + waiting image at n    ->   same program + next image or result
payment p still queued          ->   p consumed, receipt retained

          begin    thaw    reply    save    commit
             |                               |
             +--- crash here recovers A -----+
                              after commit observe B
```

For example, if payment A committed at request 1, the saved image for version A is already waiting at request 2. The mailbox sequence labels inputs, while a request number labels a suspension. Those counters belong to different objects.

The diagram represents visibility to other connections. The host executing the transaction can see its own writes earlier. An interruption after delivery to the temporary guest and before commit must leave a recoverable earlier decision. No outside bank transfer or terminal write participates in this model.

## Read the existing implementation

Begin at `os/textbook/chapters/20-persistence.md`. Then find `Process.freeze` and `Process.thaw` in `os/courier/src/process.ts`. Freeze returns bytes and closes the old execution instance. Thaw reconstructs a fresh instance at the same request. Its program argument comes from `planStops(text).lower()`. The stop planner in `packages/continuations/src/plan.ts` describes which typed values are needed. Courier's `image.ts` checks the identity and shape of those values.

Read `os/courier/src/store.ts` and `home.ts` together. Courier records service decisions and can replay answers from a saved image. Continuum has another input source, a sender posting to a mailbox independently of the guest. Keep Courier's image machinery. Add the database operations for enqueueing and consuming this input inside the new workspace. A second execution engine implementation would serve no purpose.

## Specify the small system

Work with one trusted local database, one logical program per database, and cooperative numeric WebAssembly guests whose suspension points request an integer payment. Use addition modulo the guest's i32 arithmetic. The example is an arithmetic process with signed integer input. It makes no claim about financial settlement. A finished process has a stored result. The service must keep enough information to distinguish a repeated submission from a new one even after consumption.

| Durable information | Reason it survives |
| --- | --- |
| Program text and entry | A fresh host must recompile the correct code. |
| Image or final value | The caller can distinguish pending and completed work. |
| Message ID, sequence, amount | Concurrent submissions need a stable identity and an order. |
| Consumption marker | A retry of the same input cannot create a second payment. |

Use SQLite's strict tables and a unique key on the message identity. Begin a write transaction before selecting a message or an image. Otherwise two consumers could both read the same state. Keep the database connection in the store object. Return copies or passive summaries to callers.

## Implement one step

In the proposed `os/continuum/src/index.ts` expose creation, enqueue, inspection, one delivery and close. Provide a CLI in `src/cli.ts` that performs one command and exits. Each invocation must be able to start with no resident runtime state. The database is the only input shared by those invocations.

```text
advance():
    begin immediate
    load program, image and oldest waiting message
    if no pending pair: finish without a delivery
    p = Process.thaw(lower(program), web, image)
    check p is waiting for the payment operation
    p.reply([message.amount])
    save p.freeze() or p.results
    mark this message consumed
    commit
    return an inspection of the committed state
```

Close live engines on every path. If guest execution traps, end the transaction without consuming the input. A separate durable event log plus periodic snapshots is a reasonable choice for large programs. Writing the next complete logical image on each delivery gives the smallest experiment with one obvious restart point. Observe how many bytes that costs.

## Perform a real restart

From the root, use `npm run demo -w os/continuum` after the workspace is linked. The runner should open a temporary database and use separate Node processes for commands. Reconstructing two objects inside one JavaScript heap is a weaker observation. An earlier in-memory SQLite probe recovered zero rows after rolling back an insert containing a byte array. That establishes the library operation only. The following experiment exercises the composition.

1. Start a guest with two receives. Submit A for 7 and B for 5. Deliver A. Inspect the pending request and its saved first operand.
2. End the delivering host after its database writes but before commit. A new host should find B pending and the second receive intact.
3. Deliver B in a new host and read 12. Submit B again and show that no additional delivery occurred.
4. Repeat without the interruption. Compare request numbers, consumed identities and result. Identical instruction addresses are immaterial.

The useful negative experiment is to ask which state would be visible if consumption committed first. A crash would remove 5 while retaining a waiting process. Committing the image first has the opposite problem. The transaction prevents both mixed states.

## Later

- Several interacting processes require a durable routing and scheduling decision.
- Code replacement needs a declared migration between frame layouts.
- Remote effects need their own identity and acknowledgment protocol.
