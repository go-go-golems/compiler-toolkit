---
Title: 'apps/js: the library in compiled code - JSON, Map, Set, Symbol and iterators, the String and RegExp methods - and ladder rungs'
Ticket: CTK-JS-011
Status: active
Topics:
    - compiler
    - javascript
DocType: index
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: ""
LastUpdated: 2026-12-09T15:46:49.1485489-05:00
WhatFor: ""
WhenToUse: ""
---

# apps/js: the library in compiled code - JSON, Map, Set, Symbol and iterators, the String and RegExp methods - and ladder rungs

## Overview

<!-- Provide a brief overview of the ticket, its goals, and current status -->

## Key Links

- **Related Files**: See frontmatter RelatedFiles field
- **External Sources**: See frontmatter ExternalSources field

## Status

Current status: **active**

## Topics

- compiler
- javascript

## Tasks

See [tasks.md](./tasks.md) for the current task list.

## Changelog

See [changelog.md](./changelog.md) for recent changes and decisions.

## Structure

- design/ - Architecture and design documents
- reference/ - Prompt packs, API contracts, context summaries
- playbooks/ - Command sequences and test procedures
- scripts/ - Temporary code and tooling
- various/ - Working notes and research
- archive/ - Deprecated or reference-only artifacts

## Why

After CTK-JS-004 (#50), 3 of the 7 ladder packages run compiled. ms, semver, picomatch and acorn compile every function
but stop at run time with `undefined is not a function`; cookie needs `JSON`; React needs `Symbol`. CTK-JS-006 (#48)
built only the regular-expression engine; its design (`ttmp/2026/12/08/CTK-JS-006--…/design-doc/01-…md`) also covers the
library this ticket builds. The user, 2026-12-09: "start CTK-JS-011".

## Scope

- First, measure: which missing builtin or operation stops each of ms, semver, picomatch, acorn (and cookie, React)
  when compiled; order the work by how many rungs each unblocks.
- `JSON.parse`, `JSON.stringify` (with node's output byte for byte).
- `Symbol` (well-known symbols, `Symbol.iterator`), iterators and for-of, `Map`, `Set`.
- The `String` methods that take a regex (`replace` with strings and functions, `split`, `match`, `matchAll`, `search`)
  and the rest of `RegExp` (`lastIndex`, flags, global and sticky forms, `RegExp.prototype[Symbol.*]` as far as needed).
- Whatever else the measurement names, in rtq, under the collector (visitors for new classes, write barriers).

## Done when

- ms, cookie, semver and picomatch run compiled (mid, Wasm, native) with node's output, also under the collector's
  stress mode; acorn and React as far as they get, with what stops them named.
- Corpus programs for each new area, captured under node 22.23.5, on every engine; apps/js's tests in both modes.
- The narrowed checkpoint passes; GitHub Actions is green.

## Links

- Branch `ctk-js-011/library`, from `ctk-js-004/objects` (#50) at 0b821ab: merge it (and main) as they move.
- CTK-JS-006's design (the library part), CTK-JS-002's architecture doc, CTK-JS-004's design (objects, maps, elements).
