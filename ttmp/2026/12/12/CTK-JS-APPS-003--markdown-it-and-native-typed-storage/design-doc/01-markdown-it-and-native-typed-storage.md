---
Title: Markdown-it and native typed storage
Ticket: CTK-JS-APPS-003
Status: active
Topics:
    - testing
    - tooling
DocType: design-doc
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: Native Markdown-it and typed storage.
LastUpdated: 2026-12-12T23:26:02.712726688-05:00
WhatFor: Application coverage on the native JS runtime.
WhenToUse: Replaying the native workloads.
---

# Native Markdown-it and typed storage

## Workload and acceptance

The APPS-001 Markdown-it document must render the same HTML as Node. The entities dependency constructs two Uint16Array lookup tables from code units. The frontend hash implementation also needs Uint8Array, Uint32Array and DataView.

## Initial approach

Use one backing store with byte offsets and fixed bounds in the JS runtime. Share storage across subarrays and DataView. Preserve unsigned conversions, endianness and collection safety. A JavaScript array substitute would have different wrapping and aliasing. Verify with a small native program and the document.

The previous observations are in CTK-JS-APPS-002, `sources/blockers.json`. Reuse the pinned inputs and compilation APIs. Record native results separately from any host diagnostics.

## Result

Run `batch bash "$S/01-replay.sh" markdown` after preparing APPS-001. The runner checks the source SHA-256, runs the host and compares the entire native stdout with the original Node rendering. See `sources/markdown.source.json`. All 297 functions translated and compiled. Both executions matched.

A buffer owns a GC-managed ByteArray. A view holds the buffer, a byte offset and byte length. Unsigned integer views add a width and share the indexed property dispatch in `runtime/elements.rtq`. The GC visits both references through `runtime/base.rtq`. Bounds precede multiplication. The maximum byte count uses the existing fast element limit to keep tagged lengths and signed offsets representable. The exposed subset covers unsigned 8, 16 and 32 bit elements from ordinary array-like inputs or fixed buffers, set, fill, slice, subarray and DataView unsigned 32-bit operations. The runtime image lives in `src/builtins.ts`.

The first replay stopped after typed construction. Both URI caches in the bundle request hexadecimal conversion. `runtime/builtins.rtq` previously aborted for every radix other than ten. Repeated division now handles safe integers in bases 2 through 36. A binary magnitude needs at most 53 digits and one optional sign. The unchanged render passed with that change.

## Later

- Complete integer-indexed exotic property descriptors, arbitrary iterables and species constructors when those inputs arise.
- Generalize nondecimal formatting to fractions and larger finite numbers when conversion needs rounding.
