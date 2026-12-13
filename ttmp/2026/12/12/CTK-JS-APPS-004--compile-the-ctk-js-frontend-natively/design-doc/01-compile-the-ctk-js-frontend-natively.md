---
Title: Compile the CTK JS frontend natively
Ticket: CTK-JS-APPS-004
Status: active
Topics:
    - testing
    - tooling
DocType: design-doc
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: Native CTK JS frontend.
LastUpdated: 2026-12-12T23:26:04.847650476-05:00
WhatFor: Application coverage on the native JS runtime.
WhenToUse: Replaying the native workloads.
---

# Native CTK JS frontend

## Workload and acceptance

Compile the actual bundled source frontend to native code. Have it compile the Mustache bundle and verify bytecode with the host compiler. Try the frontend bundle itself as an input once the smaller application works.

## Initial approach

Use the emitted frontend from APPS-002. Six native class factories currently fail. Extend class handling for getters, inheritance and super as required by the compiler. Test fresh identities, constructor returns and receiver binding. Account for typed views, weak keys and builtins as observed. Replacing the class definitions by hand would no longer test the original code.

The previous observations are in CTK-JS-APPS-002, `sources/blockers.json`. Reuse the pinned inputs and compilation APIs. Record native results separately from any host diagnostics.

## Implementation and verification

Use the APPS-002 emitted bundle and the APPS-001 Mustache source. From the repository root, set `P`, `A` and `S` to the scripts directories for 001, 002 and 004.

```sh
batch bash "$P/00-run.sh" "../../$(basename "$(dirname "$S")")/scripts/01-native.mjs" "$P" "$A"
```

`scripts/01-native.mjs` verifies both source digests and links the unmodified frontend with a caller of publish. The executable receives both source texts. It prints the refusal count and every ordered function key. The Node-hosted reference independently runs compileSource on those texts. A key contains a function name, the first 12 hexadecimal digits of the SHA-256 of its instruction bytes, and a rank when needed. The test compares the complete key stream. Constant pools and other metadata are outside this comparison.

| Input | Functions | Refusals | Ordered keys |
| --- | ---: | ---: | --- |
| Mustache | 47 | 0 | match |
| APPS-002 CTK frontend | 671 | 0 | match |

The executable includes 672 compiled functions with its publish driver. This establishes native execution through parsing, analysis, assembly, verification and bytecode identity. The outer compiler that builds the native executable still runs in Node. The inputs come from the earlier study so that frontend edits do not move the reference workload.

### Runtime changes

- `src/front/classes.ts` records eligibility for the public method protocol. The six failing factories use public accessors or inheritance. `runtime/classes.rtq` implements the constructor protocol, including binding the original receiver for named super calls and preserving the original new target.
- `runtime/collections.rtq` reuses the identity hash, bucket chains and tombstone accounting of Map. Both weak collections use triples. The set leaves the value undefined. The supported keys are objects and functions. The cache in source.ts holds AST objects, and the TypeScript workload also constructs weak sets.
- `runtime/gc.rtq` defers reachable ephemeron tables while evacuating the ordinary graph. For each independently live key it forwards the key and evacuates the associated value. A value can make another key reachable, so scanning resumes until no objects were added. At that point the collector clears dead entries and unlinks the tables. The unused forwarding slot holds the list, which avoids allocating during collection. A strong Map would retain the entire AST as long as the cache lives.
- The forced-collection test exercises cross-table reachability, rehash and deletion. It checks retained values and heap consistency. Reclamation still merits a dedicated test of the table after collection.

## Later

- Extend class support to computed and private members, field initializers and arbitrary super references.
- Add symbol keys when the runtime can distinguish registered and unregistered symbols.
- Broaden the Test262 fetch beyond test/language for the weak collection and typed storage cases. Keep the current language baseline separate.
