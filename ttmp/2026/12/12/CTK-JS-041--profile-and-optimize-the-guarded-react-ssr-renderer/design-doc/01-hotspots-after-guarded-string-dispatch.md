---
Title: Hotspots after guarded string dispatch
Ticket: CTK-JS-041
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
LastUpdated: 2026-12-12T16:40:55.138247759-05:00
WhatFor: ""
WhenToUse: ""
---

# Hotspots after guarded string dispatch

The baseline uses the separate enumeration region together with indexed reads, dispatch, output append, character scanning and guarded strings. A profile of this combination answers which operations still execute after the earlier improvements.

## Which cost remains?

On the 200-render bundle at `d8466cc`, perf sampled 3,186 user-space instruction pointers. The five largest functions by sampled period were close together. Callgrind on the same shared object counted 11,331,583,623 instructions across the process.

| Function | Self cycles, sampled | Self instructions |
|---|---:|---:|
| renderElement direct body | 4.89% | 431,736,337 |
| SortedDictionaryEntries | 4.30% | 437,211,600 |
| retryNode direct body | 4.25% | 464,361,401 |
| GetProperty | 4.24% | 426,285,338 |
| flushSubtree direct body | 4.22% | 620,551,179 |

The order is only indicative. I chose enumeration because the individual costs correspond to one operation with an avoidable repeated computation. The caller edges in `sources/before.edges.tsv` show 613,200 entries to `SSREnumerate`. Its 1,226,400 calls to `OwnPropertyKeys` cost 1,216,685,400 inclusive instructions, 10.74% of the whole program. Below that call, the program sorted dictionaries 613,200 times, appended 1,093,809 individual elements and called the array allocator 2,452,812 times. These costs overlap. Six own-key queries originated elsewhere. The renderer is recursive, so summing all inclusive edges would also count some instructions at multiple recursion depths.

## Decision

A JavaScript `for…in` loop sees enumerable string keys from an object and its prototypes. A hidden own name shadows an inherited name. The existing operation handles a terminal parent by creating its full list of enumerable strings, testing for zero length and discarding the list. If the parent contributes nothing, it creates the receiver's list with the same general algorithm. The earlier profile in CTK-JS-035 left the parent versus receiver attribution open.

Use the existing per-prototype record to remember a successful empty check. Invalidate the fact at the shape change hook and check indexed storage independently. An incoming object with only descriptor-backed names and no indexed storage can take a snapshot by walking descriptors in order. Avoid allocating a symbol list or growing an initially empty array one key at a time. Verify the hypothesis by retaining separate calls for the parent check and receiver fallback, then observing which calls and sorts remain.

The simplest alternative would skip the symbol array on a strings-only query. That would retain both dictionary scans, insertion sorting and the cost of generic element appends. Caching the receiver's full key list would require additional storage and a publication contract for those lists. An epoch shared with inline caches could discard the empty-parent fact on every unrelated prototype mutation. The existing prototype record and shape change hook give this proof the same lifetime as the property information it depends on.
