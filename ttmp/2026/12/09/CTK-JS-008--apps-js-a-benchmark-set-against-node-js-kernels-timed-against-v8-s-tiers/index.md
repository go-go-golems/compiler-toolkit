---
Title: 'apps/js: a benchmark set against node — JS kernels timed against V8''s tiers'
Ticket: CTK-JS-008
Status: active
Topics:
    - compiler
    - javascript
    - benchmarks
DocType: index
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: "JavaScript kernels compiled whole by apps/js, timed against node 22.23.5 at each of V8's tiers (jitless, Sparkplug, TurboFan), in their own workspace, tools/bench-js (on tools/bench's results format and runner pieces), on uu (x86-64) and bling (AArch64)."
LastUpdated: 2026-12-09T00:43:29.559188866-05:00
WhatFor: ""
WhenToUse: ""
---

# apps/js: a benchmark set against node — JS kernels timed against V8's tiers

## Overview

The user asked "can we measure performance between node and our compiled version ?" and accepted the coordinator's
plan: a set of JavaScript kernels, each printing a checksum, timed in `tools/bench-js` (first a `js` workload kind of tools/bench; moved, design-doc/01 §11) on node
22.23.5's tiers (`--jitless`, `--max-opt=1`, full), on our whole-program compiler (native and Wasm) and on the ign
interpreter as the floor.

**Scope:** the kernels that compile whole today (numbers, strings, closures, exceptions; no arrays or objects until
CTK-JS-004, no `Math` until CTK-JS-006); the builds; what is timed (wall time and the run time inside the process);
the JS workloads (tools/bench-js since §11) with tests, its README and a gate suite of their checksums; one timed run on uu and
one on bling; the results in the diary and the benchmark dashboard.

**Done when:** design-doc/01 §9: every build prints node's output at check n (gated on x64 and arm64); a 5-round
timed run on uu and one on bling, tabled in the diary with medians and ratios to `node --max-opt=1` and full node; the
dashboard has the numbers.

**Design:** [design-doc/01](design-doc/01-a-benchmark-set-against-node-js-kernels-v8-s-tiers-and-what-is-timed.md).
**Diary:** [log/01-diary.md](log/01-diary.md).

Timing is approved for this ticket (it is not for the feature tickets CTK-JS-001..007).

## Key Links

- **Related Files**: See frontmatter RelatedFiles field
- **External Sources**: See frontmatter ExternalSources field

## Status

Current status: **active**

## Topics

- compiler
- javascript
- benchmarks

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
