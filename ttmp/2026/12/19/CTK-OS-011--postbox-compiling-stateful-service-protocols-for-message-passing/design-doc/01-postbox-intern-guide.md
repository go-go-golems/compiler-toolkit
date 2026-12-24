---
Title: Postbox intern guide
Ticket: CTK-OS-011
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
Summary: "Compile the File service into typed request and reply codecs, client and server state machines, and an inspectable trace."
LastUpdated: 2026-12-19T22:10:12.641541649-05:00
WhatFor: ""
WhenToUse: ""
---

# Postbox and a protocol that can close

An open file accepts a read. A closed file should not. Both calls could contain the same correctly encoded integer length. This example separates two properties of communication. An endpoint is a place where a participant can send or receive a message. A codec converts values to bytes and parses bytes back into values. A schema states the shape of one message. A protocol also states when that message may occur. Postbox compiles one service declaration into the code and metadata needed to check both properties.

## Read a service declaration

Start with the example proposed in the repository's OS ideas. It has a name, a sequence of methods, parameter names and types, and one return type per method.

```text
service File {
    read(length: U32) -> Bytes
    write(data: Bytes) -> U32
    seek(offset: U64) -> Unit
    close() -> Closed
}
```

One session starts Open. Calling read moves the client to waiting for the corresponding reply. A successful byte reply permits another request. An empty Unit reply also permits another request. Closed is an empty reply that terminates the session. The language derives the terminal transition from the declared result type, so the compiler can derive an operation table and a diagram from the same declaration.

```text
                read / Bytes
              .--------------.
              |              |
new -------> Open -----------+
              | write / U32, seek / Unit also return to Open
              |
              +---- close / Closed ----> Closed
```

Each edge abbreviates a request followed by its validated reply. A synchronous in-memory execution may finish immediately. Keep the wait state visible in an asynchronous transport. A second concurrent request would otherwise need a separate correlation and ordering rule.

## Reuse the repository's existing ideas

Open `os/textbook/chapters/08-ipc.md` and `os/textbook/lib/os4.js`. The teaching kernel's contract assigns numeric tags to named messages and checks a state transition on delivery. `os/textbook/lib/os5.js` adds authority checks on handles. The teaching modules expect the book's machine and its special module loader. The new workspace needs a standalone textual frontend and executable client and server endpoints for current npm applications.

The broker's `Kernel.grant` and `Kernel.send` live in `os/pulse/os/kernel.ts`. A service capability can give access to one protocol endpoint. The protocol parser cannot grant authority merely because it parsed a method name. Use that distinction when composing a Postbox server with a Keys client. The first File protocol transmits values only. Use separate trusted grants for access to its endpoint.

## Define precisely what the compiler consumes

For the first implementation use ASCII identifier names, whitespace, parentheses, braces, commas, colons and the two-character arrow. Parse one service with named methods in source order. A parameter list can be empty or contain several named values. Accept U32, U64 and Bytes as payload types. Unit and Closed describe empty replies. Reject repeated method names and repeated parameters before creating either participant. A token cursor should report the expected token and source location when the declaration stops making sense.

A JavaScript object literal would eliminate the parser but also eliminate the small language that an editor or another frontend could author. Keep the parser close to the method table. The table should contain the assigned tag, method name, ordered parameter descriptors, result type and terminal transition. A help function and passive inspection should use that table.

## Describe the wire

Use a length-delimited transport in which each exchange carries exactly one byte array in each direction. Put a little-endian unsigned 32-bit tag at the front of each request and repeat it in the reply. Assign tags starting at one in declaration order, matching the book's convention. Both peers must compile the same ordered declaration.

| Type | Representation | Host value |
| --- | --- | --- |
| U32 | Four bytes, least significant first | exact nonnegative integer |
| U64 | Eight bytes, least significant first | bigint |
| Bytes | U32 length followed by the octets | Uint8Array |
| Unit or Closed | No payload | no value |

The read of length 3 begins with tag 1 and value 3. On the wire this is `01 00 00 00 03 00 00 00`. The reply for “cat” adds the bytes `63 61 74` after the length. A local DataView probe preserved 9007199254740993n, a useful offset because converting it to a JavaScript number loses precision. Test the codec separately from any limit on the size of a real file.

Check remaining input before consuming a field. Never allocate a buffer according to a declared length before verifying the actual frame contains the bytes. Reject extra data, unknown tags and mismatched reply tags at the decoding boundary. Copy byte fields that outlive the exchange. These checks belong to the receiver even with a correct sender implementation.

## Build paired participants

Implement `compile(source)` in `os/postbox/src/index.ts`. Have the result construct a server from method handlers and a client from an exchange function. Generate callable methods by binding each descriptor to the shared codec. No generated JavaScript source needs evaluation. The following sketch shows how to keep a transport independently replaceable.

```text
file = compile(declaration)
serve = file.server(handlers)
call = file.client(frame => serve(frame))
data = await call.read(3)
await call.close()
```

For a protected exchange, wrap the same server in a broker method, grant only that method and use `frame => broker.send(grant, 'exchange', frame)`. A server session belongs to a single client session. Two clients sharing the same server closure would also share its close transition. Keep mutable state with each participant. The compiled declaration can be shared freely.

```text
client call:
    require Open and encode valid arguments
    mark waiting before crossing the transport
    consume exactly one matching reply
    choose Open or Closed from its descriptor
server dispatch:
    require Open and validate the entire request
    run one matching handler
    encode its result and publish the next state
```

Once delivery is uncertain a stateful client cannot infer whether a remote operation happened. Stop that session rather than silently retrying writes. A static check over a known sequence of method names can identify a step following close before opening a session. Runtime checks remain necessary for interactive clients.

## Run the experiment

Run `npm run demo -w os/postbox`. Write “cat”, seek to zero, read three bytes and close. Inspect the generated methods, tags and wire sizes. Try reading again and count the handler invocations. A rejected operation should never enter the read handler. Send a truncated Bytes request directly to the server as a separate negative case. Then compare a valid exchange on the same declared protocol.

## Later

- Explicit state declarations can describe protocols with more than one active state.
- Capability-bearing parameters require a kernel-mediated transfer outside the byte codec.
- Multiplexing independent requests needs correlation and cancellation rules.
