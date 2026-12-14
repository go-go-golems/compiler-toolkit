---
Title: Tracing Scheme roots and heap graphs
Ticket: CTK-SCHEME-007
Status: active
Topics:
    - tooling
    - testing
DocType: design-doc
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: ""
LastUpdated: 2026-12-13T23:13:31.39300582-05:00
WhatFor: ""
WhenToUse: ""
---

# Tracing Scheme roots and heap graphs

## Supported inputs and goals

Run closed CTK Scheme programs on Mid and freestanding programs on direct Wasm and native engines. Their live graphs, allocations between successive procedure entries, and root frames must fit the configured memory. A host observer can decode a value synchronously. It cannot keep a raw word past its callback or recursively start main. The work covers allocation in linear memory. Host input buffers and the host's own metadata live outside that memory.

Repeated calls allocating transient values should reuse space. A tail loop building a retained list must still grow when the list grows. Preserve the complete Chibi baseline, the SICP reference comparisons and proper tail control flow. Measure memory using the module's counters and linear-memory length.

## Root discipline

Use Mid's `keepGcRoots` in precise mode before verification. The simpler option of tracing only arguments misses the suspended caller of a non-tail call. Mid already computes liveness, assigns shadow slots, releases tail frames and repairs uses after a move. As in JS and Elixir, the application supplies its tag discipline and linear-memory layout. Scheme's i64 values crossing calls to Scheme procedures or a collecting poll are tagged. Tag mutable lexical cells too. Other i64 arithmetic temporaries occur inside noncollecting primitives. Pinned global cells for continuation conversion precede the shadow stack and share its contiguous scan.

Poll the loop header of each Scheme procedure. Polling in every allocator would have to expose partly assembled host reader graphs, raw string payload addresses and foreign argument temporaries. The entry poll allows direct host calls to complete with the original addresses. Every unbounded recursion including optimized self jumps encounters it. Straight-line bursts determine the additional memory needed between polls.

## Layout and collection

Keep the static spelling image and Unicode tables fixed. Place root storage after them. Start with one WebAssembly page for slots, with the limit set explicitly in globals. Give each allocation one word before its existing payload. Two 32-bit fields encode size and scan policy. Scan every word of pairs, cells and wrappers. Skip the first word of closures and vectors. Skip bytevectors, floating values and immutable text. The alternative of looking for tagged bits in untyped bytes can mistake a floating payload for an address.

Copy a reached object once into a contiguous temporary region immediately following the old heap. Install its eventual compacted address in the source header before scanning children. Visit the copies in allocation order until the scan catches their end. Write compacted pointers into all roots and fields, then copy the temporary region back. This extra copy permits growing the live heap without relocating a fixed second semispace. A bump cursor and forward scan avoid fragmentation and recursion. The maximum work area equals the occupied heap before a collection. Preserve aliases by keeping both high kind and low tag bits when replacing the address.

Reset the spelling chain to its static head and link just the copied spellings. Retaining the old chain permanently would keep all generated names. Key host ports by a scalar stored in the wrapper instead of its moving address. The existing host service boundary remains the only way to create a live port.

## Policy and validation

Start by allowing one page of allocations, then allow at least the live size before the next collection. This amortizes copying over new allocations. Expose a small explicit heap bound and stress collection for tests. Exhaustion traps when an allocation cannot fit or when the Mid frame reservation crosses its limit. One large uninterrupted allocation burst may exhaust a bounded heap even if some earlier values are unreachable.

1. Compile deterministic graphs with cycles, aliases, mutable captures, dynamic spellings, byte and word vectors, ports and continuations. Collect on repeated entries and observe identity and mutation.
2. Run a tail loop whose total allocation exceeds the explicit bound many times. Check measured reclaimed bytes, retained bytes and memory pages. Run the freestanding case twice per direct engine.
3. Plant and remove a tracing error. Gate the Scheme workspace in both modes, plus the SICP comparison and dual-host checkpoint.

## Later

- Incremental collection would address pause length and requires a mutation barrier.
- Host reentry and long-lived handles require a separate root protocol.
- Shared collector layout infrastructure would require a second application with Scheme's object model. The shared stack machinery already serves the three managed languages.
