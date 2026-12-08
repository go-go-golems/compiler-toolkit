---
Title: 'Wasm exception handling: tags, try_table, throw, throw_ref and exnref in the decoder, the interpreter and the native backends'
Ticket: CTK-032
Status: active
Topics:
    - backend
    - testing
DocType: index
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: "WebAssembly exception handling (final form) in apps/wasm's decoder and validator, the interpreter and the x86-64 and AArch64 backends. Implemented in per-implementer tickets CTK-032-<LETTER>."
LastUpdated: 2026-12-07T22:39:00.81819943-05:00
WhatFor: ""
WhenToUse: ""
---

# Wasm exception handling: tags, try_table, throw, throw_ref and exnref in the decoder, the interpreter and the native backends

## Overview

WebAssembly exception handling as finally standardized: the tag section, `try_table` with its four catch clauses,
`throw`, `throw_ref` and `exnref`, in the decoder and validator, the interpreter, and the x86-64 and AArch64 native
backends. RV32 is out of scope. Each implementer works in its own ticket, `CTK-032-<LETTER>`.

## Key Links

- `design-doc/01-brief.md`: the task, its scope, what success means, and how to test it (the gate).
- `design-doc/02-landscape-what-exists-for-exception-handling-today.md`: facts, with paths, about the code today and
  what clang emits.
