---
Title: 'apps/js: compiled code at V8''s speed - a design for training-run profiles, unboxed doubles and specialized property access'
Ticket: CTK-JS-012
Status: active
Topics:
    - compiler
    - javascript
    - performance
DocType: index
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: ""
LastUpdated: 2026-12-09T15:47:53.350385464-05:00
WhatFor: ""
WhenToUse: ""
---

# apps/js: compiled code at V8's speed - a design for training-run profiles, unboxed doubles and specialized property access

## Overview

The design (`design-doc/01-…md`) for compiled JavaScript at V8's speed: ahead-of-time compilation guided by a
training-run profile (recommended; decision D1 for the user), the profile and its format, guarded regions in tjs with
bailouts into a generic region of the same function (int32, float64, calls and inlining, map-specialized access,
HeapNumber escape analysis), the toolkit work it implies, the tickets S0 to S8 with their expected effects on
CTK-JS-008's kernels, and an open section for the trace-repl V8 evidence. Status: design written, awaiting the user's
review and decisions D1 to D6 (§10 of the design).

## Key Links

- **Related Files**: See frontmatter RelatedFiles field
- **External Sources**: See frontmatter ExternalSources field

## Status

Current status: **active**

## Topics

- compiler
- javascript
- performance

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

On uu, CTK-JS-008's benchmark puts our native code at 1.24× Sparkplug's run time and 4.7× full node's (geometric means
over 12 kernels). Integer and call code is near Sparkplug; double arithmetic and allocation are far behind (mandel 42×
full node: every intermediate double is a heap number; TurboFan inlines and unboxes it). Every generic op is a call into
the runtime, and there are no inline caches. The user, 2026-12-09: "start design for speed work. (but we will add more
to it once we have our trace-repl tool working on v8 data)".

## Scope (design only: no code in this ticket)

- The strategic decision, written as such: ahead-of-time compilation with a profile from a training run, not a JIT;
  what that gains (no warm-up, Wasm-only and JIT-less hosts, offline optimization time) and gives up (re-specializing
  after the program changes behaviour), with the alternatives and why not.
- The profile: what a training run records at each feedback slot (operand types, maps seen, call targets, element kinds),
  its format, how it is keyed (function + bytecode offset / feedback slot, the keys ign shares with V8), how tjs reads it.
- Speculation in tjs over the existing IR: guarded int32 / float64 / object-shape versions with bailouts to the generic
  version (CTK-JS-002's two-version scheme generalized), unboxed float64 values in mid, inlining of small functions,
  property access specialized on a map (the first inline-cache equivalent, CTK-JS-007's start), escape analysis for
  heap numbers that never leave a function.
- What mid and the backends need (the toolkit work it implies, which benefits every front end), and the order of
  tickets, each with what it should move on the benchmark set and how that is measured (CTK-JS-008's protocol).
- A section reserved for V8 evidence: what the trace-repl V8 domain (TRACE-002, a colleague's) will show per kernel
  (TurboFan's phases, IC states, deopts) and which decisions in this design it should confirm or change. Marked open.

## Done when

- The design document is complete, reviewed by the user, and the follow-up implementation tickets are listed with their
  order and their expected effect on the benchmark set.

## Links

- CTK-JS-002's architecture doc (the baseline, two versions per function, bailouts), CTK-JS-008's results
  (`ttmp/2026/12/09/CTK-JS-008--…/sources/`), CTK-JS-004's design (maps, elements), CTK-JS-005's (the collector:
  unboxed values and roots), trace-repl's TRACE-002 guide (branch trace-002/v8-design in ~/code/wesen/go-go-golems/trace-repl).
