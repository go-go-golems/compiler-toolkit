---
Title: Composable compilers and Elixir
Ticket: CTK-ROADMAP-001
Status: complete
Topics:
    - tooling
    - js
DocType: index
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: Separate language decisions from reusable compiler mechanisms and verify the boundaries with JS, Typed and Elixir.
LastUpdated: 2026-12-13T22:55:53.691343655-05:00
WhatFor: Separate language decisions from reusable compiler mechanisms and verify the boundaries with JS, Typed and Elixir.
WhenToUse: Start with the latest integration evidence, then follow the ten workstreams into the designs and implementation diaries.
---

# Composable compilers and Elixir

[Roadmap](ROADMAP.md) · [Tasks](tasks.md) · [Diary](log/01-roadmap-diary.md) · [Changelog](changelog.md)

Separate language decisions from reusable compiler mechanisms and verify the boundaries with JS, Typed and Elixir.

## Integration results

The ten workstreams are merged. Read the [integration summary](ROADMAP.md#latest-integration-at-05f5e6a), [code review](sources/integration-review.md) and [parent design](design-doc/01-component-boundaries-and-migration-decisions.md). The [x64 JavaScript rerun](sources/js-r5572.txt) completed 220 of 220 items. The [native transfer follow-up](../CTK-RUN-001--reduce-native-tail-transfer-overhead-while-preserving-roots-and-bounded-stack/index.md) records a measured cost in Scheme, Elixir and Wasm's shared runtime. The timing evidence comes from Scheme only.
