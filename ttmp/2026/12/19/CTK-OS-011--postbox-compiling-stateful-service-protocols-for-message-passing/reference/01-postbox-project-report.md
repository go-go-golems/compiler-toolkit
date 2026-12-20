---
Title: Postbox project report
Ticket: CTK-OS-011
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
Summary: "Compiling a file service into two communicating state machines"
LastUpdated: 2026-12-19T22:48:41.728814-05:00
WhatFor: ""
WhenToUse: ""
---

# Compiling a file service into two communicating state machines

A file client can send a perfectly encoded request that the server must refuse. A read after closing the file is one example. A read through a revoked capability is another. Keeping those two cases separate makes it possible to explain the behavior of the system at three levels. Which messages have a well-defined representation? Which operation can occur at this point in the conversation? Which participant has permission to deliver a message?

Postbox is an experiment in deriving the first two answers from a program. The third answer belongs to the running operating system. To see where the decisions happen, start with the entire input to the compiler.

```text
service File {
    read(length: U32) -> Bytes
    write(data: Bytes) -> U32
    seek(offset: U64) -> Unit
    close() -> Closed
}
```

The source defines the names and order of operations, the arguments the client must supply and the result the server must return. An empty result carries information through its type. The result of seek leaves the session open. The result of close terminates it. Both replies occupy four bytes. Understanding why they have different effects requires examining the declaration that both peers compiled.

> [!summary]
> The File declaration generated four operations and two participants. A complete conversation took 62 bytes. Dropping a reply after the handler returned left the client stopped and the server open. The distinction determines whether a write can safely be repeated.

## One declaration and two participants

`compile(source)` consumes a single service. Its scanner recognizes identifiers, punctuation and the arrow and keeps source offsets for diagnostics. Every operation acquires a tag in source order starting with one. The parser collects ordered parameter names and payload types, checks for duplicate names and records the next state implied by the result type. The File table contains the following information.

| Tag | Operation | Input | Result | Next state |
| --- | --- | --- | --- | --- |
| 1 | read | length as U32 | Bytes | Open |
| 2 | write | data as Bytes | U32 | Open |
| 3 | seek | offset as U64 | Unit | Open |
| 4 | close | empty | Closed | Closed |

The compiler binds one client method to each row. The generated server selects a row by request tag and calls the corresponding handler. Both sides use the same implementation of encoding and decoding. Specialization here means binding the ordered field descriptions and handler selection to executable functions. The program needs neither source evaluation nor an additional code generation backend. The declaration is typed at the protocol boundary. A dynamically named JavaScript method still accepts host values that the generated encoder must check at runtime.

A static operation sequence can be checked before either participant exists. For example, `file.check(['write', 'seek', 'read', 'close'])` yields Closed. Extending that sequence by one read reports the first call after close. For interactive clients, the next operation depends on the user's actions. Each endpoint therefore keeps its own state and applies the same transition rule to actual messages.

## Account for every byte

Each transport invocation supplies a complete array. The first four bytes encode an unsigned operation tag in little-endian order. Subsequent fields occur in declaration order. A U32 occupies four bytes. A U64 occupies eight bytes and uses a JavaScript bigint at the boundary. A Bytes field consists of a U32 byte count followed by that many bytes.

Consider the request to read three bytes and its answer containing the string “cat” encoded as UTF-8.

```text
                    method tag   argument
client to server    01 00 00 00  03 00 00 00
                    method tag   byte count   data
server to client    01 00 00 00  03 00 00 00  63 61 74
```

The request has eight bytes and the reply eleven. In both cases the second word is three. The request uses three as a limit selected by the caller. The reply uses three to describe the extent of a field in this frame. A decoder cannot infer the role of the word from its representation alone. It needs the operation and direction.

A decoder tracks its current byte offset. Before consuming a field it compares the requested width with the remaining frame length. For a byte sequence this happens twice, first for the length itself and then for its contents. An experiment sent a length of 4294967295 with no following data. The handler was never entered. A trailing byte after an empty payload also prevented dispatch. The server can check these facts before handing any value to the application.

Two other representation details affect correctness. A transport may provide a small view into a larger buffer, so the reader uses both the view offset and length. It copies byte fields before giving them to handlers. In the focused experiment the handler overwrote its first byte and the original transport buffer retained 42. The U64 experiment passed 9007199254740993 through seek. Converting this value to a JavaScript number would already lose a unit of precision before the server could decide whether its file supports the requested position.

## When the client cannot know what happened

A session permits one outstanding operation. A client validates and encodes its arguments, enters Waiting and invokes the transport. The server checks its own state, consumes the complete request and enters Waiting before invoking application code. A validated response permits the client to take the next transition. Receipt of an unrelated tag cannot complete the suspended call.

```text
client                       transport                 server
Open                                                     Open
Waiting ---- write(…) --------------------------------> Waiting
                                                        handler runs
                                                        Open
        <------- reply lost X ------------------------ reply
Stopped                                                 Open
```

The lost-reply experiment used a transport that first awaited the server and then raised an error. The write handler ran once. A second client call failed locally in Stopped. The server was already Open. This outcome explains why a client alone cannot implement reliable recovery by retrying every failed operation. A retry after this particular failure would perform the write twice. A durable message identity and a recorded result would change the recovery question. The Continuum experiment explores the related case in which the state and input can be committed together.

## Putting the service behind a grant

The executable example registers one broker method called `exchange`. Its argument is a framed byte array subject to the workstation wire budget. The trusted host creates a grant restricted to that method and installs it in a Keys table. The generated client receives a function that calls through the resulting local handle. No field in the byte format names a grant.

Run `npm run -s demo -w os/postbox`. The observed sizes include every tag and length prefix.

| Call | Request bytes | Reply bytes | Effect |
| --- | ---: | ---: | --- |
| write | 11 | 8 | Store three bytes and return the count |
| seek | 12 | 4 | Return to position zero |
| read | 8 | 11 | Retrieve the three bytes |
| close | 4 | 4 | Terminate both sessions |

The entire conversation used 62 bytes of protocol data, excluding transport overhead. The next read produced a local Closed error and the read count remained one. Then the host revoked the grant and sent a complete close frame directly through the old handle. The broker reported an authority denial. That experiment bypassed the client state check so that we could observe the independent broker decision.

`file.describe()` returns a copy of the method table. `file.diagram()` renders the allowed edges. `client[inspect]()` returns the current state and recent transitions without launching a request. Inspection uses a symbol so an author can still declare an operation named inspect. Pairing the observed trace with the broker's own events lets a reader distinguish a local refusal from an operation that reached the kernel.

The design depends on an identical ordered schema at each end. Reordering methods independently can change the meaning of a tag. A versioned interface needs an agreement step. Concurrent operations would additionally need request identities and an ordering rule for close. The current one-request protocol makes both assumptions explicit and keeps the demonstrated failure understandable.

## Reading the implementation

The experiment is in `compiler-toolkit` on `ctk-os/research`. Inspect revision `e0463dfea0` with `git show e0463dfea0`. Paths below start at `/home/manuel/code/wesen/go-go-golems/compiler-toolkit-wt/ctk-os-research`. The intern guide and experiment record are in `ttmp/2026/12/19/CTK-OS-011--postbox-compiling-stateful-service-protocols-for-message-passing`.

- `os/postbox/src/declaration.ts` — Scanner, ordered fields and terminal transitions.
- `os/postbox/src/wire.ts` — Encoding, bounds checks, view offsets and field copies.
- `os/postbox/src/index.ts` — Static checks, client and server generation, session state and inspection.
- `os/postbox/src/demo.ts` — The generated participants connected by a Keys handle.
- `os/postbox/test/postbox.test.ts` — Precision, interrupted delivery, malicious lengths and simultaneous calls.
