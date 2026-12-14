---
Title: Text representation and compiled operations
Ticket: CTK-CL-006
Status: active
Topics:
    - testing
    - backend
DocType: design-doc
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://apps/common-lisp/src/text-forms.ts
      Note: Resolved operations and source evaluation order
    - Path: repo://apps/common-lisp/src/text.ts
      Note: Mid lowering and character comparisons
    - Path: repo://apps/common-lisp/test/text.test.ts
      Note: Reader, representation and page boundary checks
ExternalSources: []
Summary: Compile text values and quantify the change against reviewed ANSI sources.
LastUpdated: 2026-12-13T23:12:05.532649565-05:00
WhatFor: Extend the source compiler with strings and characters.
WhenToUse: Reviewing CTK-CL-006.
---

# Text representation and compiled operations

## Input and observations

Extend CTK-CL-005's trusted, closed source programs with string literals, character syntax, construction, indexing, assignment into fresh strings, predicates, case conversion and ordering. Literal text, indexing and code conversions use Unicode scalar values. Case conversion, word boundaries, classification and case-insensitive comparison target the ASCII repertoire in this iteration. Observe characters and strings as distinct tagged host objects, even in multiple values and nested lists. Operands must have the types and bounds required by each operation. Text allocations must fit the program's 32-bit linear memory and the existing stack bound applies to recursive calls. The execution lifetime remains one run.

## Decisions

- Extend the existing scanner to read quoted strings, escaped characters, newlines and the character dispatch prefix before interpreting delimiters. A per-line regular expression alone would treat a semicolon inside a literal as a comment.
- Keep every value in an i64 word. Use remaining odd tags for a scalar character and an aligned string address. A host table of opaque text would require imports in every backend. Storing a count followed by tagged character slots in linear memory permits direct indexing and native execution. Reuse the literal image for text and pairs. Generalize this frontend's single allocation frontier to multiple pages. Keep the separate Scheme frontend's generated Unicode tables outside this patch because the applications have different tags and there is no public shared case-data export.
- Use MidControl for comparisons and transformations. Resolve keyword arguments after saving operands left to right. For ordered string predicates, return the actual differing index in the first string, including the selected start offset. A boolean alone would discard a specified result. Preserve EQ identity, EQUAL contents and EQUALP case-insensitive comparison separately. Retain TREE-EQUAL's default EQL leaf test.
- Extend the existing registry oracle only for explicitly reviewed original expressions. Record character codes and string contents without tokenizing their printed spelling. Keep specialized test helpers separate, preserve the prior approval list and leave historical ledgers unchanged. A syntax-only count cannot show whether the results agree with SBCL.

## Properties and evidence

| Property | First useful check |
| --- | --- |
| Reader escapes, named and delimiter characters, distinct symbols and text | Source tests through the workspace gate |
| Literal and dynamic strings, content versus identity, indexing, case and comparison | Compiled Mid results from the same suite |
| Allocation, mutation, control flow and returned scalar projections | One combined example through Mid, WebAssembly and the native host |
| Existing expressions retained, new names independently reviewed, all 21,829 names classified | Linked cl/coverage gate and transition analysis |
| Cross-host correctness | Unlinked narrowed checkpoint on x86-64 and AArch64 |

The prior ledger contains 348 blocked originals with only string-family hints, including 62 from the character chapter and 88 from strings. These guide operation choices. Compare names after compilation to determine the actual change.

## Later

- Shared Unicode case data would require coordinating the public toolkit and Scheme representation.
- General adjustable arrays, fill pointers and displaced strings need an array model.
- Streams, arbitrary user reader macros and general keyword processing remain separate frontend features.
