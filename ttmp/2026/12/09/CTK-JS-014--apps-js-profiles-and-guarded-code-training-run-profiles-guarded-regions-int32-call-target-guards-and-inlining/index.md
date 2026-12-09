---
Title: 'apps/js: profiles and guarded code - training-run profiles, guarded regions, int32, call-target guards and inlining'
Ticket: CTK-JS-014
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
LastUpdated: 2026-12-09T17:27:15.557091157-05:00
WhatFor: ""
WhenToUse: ""
---

# apps/js: profiles and guarded code - training-run profiles, guarded regions, int32, call-target guards and inlining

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

CTK-JS-012's design (merged into this branch: `ttmp/2026/12/09/CTK-JS-012--…/design-doc/01-…md`, §10.1 for the
decisions) splits the speed work into three tickets. This is the second: everything that needs a profile. The user,
2026-12-09: "group 3 and 1" (CTK-JS-013) and "Decisions: you chose what's best" (§10.1).

## Scope

- S1: profiles recorded by the ign interpreter (D2), the `ctk-js-profile/1` format and its keys (§4), a training step
  in the benchmark (a training size, never the timed size; a self-trained build reported only as an upper bound).
- S2: guarded regions with a cold generic region in the same function (D3), int32 speculation from the profile.
- S4: call-target guards, direct entries, profile-weighted inlining.
- S7: failed-guard counts fed back into the next profile.
- The parts of S3/S5 (float64, HeapNumbers) that need a profile; CTK-JS-013 does the rest.
- **Order:** S1 first (it touches the interpreter, the format and the benchmark, not tjs's speculation). The guarded
  regions start once CTK-JS-013 (PR #54) has merged, since both change tjs, mid and the generic builtins.
- Tests per `tools/gate/docs/playbook-feature-tests.md` (on PR #54's branch until it merges).

## Done when

- The benchmark set measured before and after (CTK-JS-008's protocol), with each kernel's change explained from its
  compiled code, including a training-size sensitivity check (series' int32 overflow at k+1 = 46341).
- Every corpus program and kernel prints node's output on every engine, under the collector's stress mode too, and
  with a deliberately wrong profile (every guard failing) as well.
- The narrowed checkpoint passes; GitHub Actions is green. One PR, carrying CTK-JS-012's design with it.
