---
Title: 'apps/js writes its stages for trace-repl: ign, tjs and mid per function, keyed by V8''s bytecode, joined to V8''s TurboFan in one capture'
Ticket: CTK-JS-TRACE-REPL
Status: active
Topics:
    - compiler
    - javascript
DocType: index
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: "apps/js writes its compiler stages keyed by V8's bytecode (ctk-stages/1) for trace-repl's ctk join (TRACE-002 phase 4)."
LastUpdated: 2026-12-09T15:49:45.474389192-05:00
WhatFor: ""
WhenToUse: ""
---

# apps/js writes its stages for trace-repl: ign, tjs and mid per function, keyed by V8's bytecode, joined to V8's TurboFan in one capture

## Overview

apps/js writes, for one program, every function after each step of its whole-program compiler (ign, tjs, mid and
each of mid's passes), each op at the bytecode instruction it came from, under the function key trace-repl gives V8's
records of the same program (`ctk-stages/1`, `npm run js -- stages`). trace-repl (TRACE-002, phase 4) joins it with
V8's feedback and TurboFan's phases: for each instruction, what V8 saw and made, next to what we made.

- design-doc/01: the format, the shared key, sites through origins.
- log/01-diary.md: the diary.
- scripts/01-make-mandel-fixture.ts: makes apps/js/test/fixtures/trace-repl/mandel-900.listing.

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
