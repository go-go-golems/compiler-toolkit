---
Title: 'A shared mid-level IR: front ends lower to SSA, one optimizer, Wasm and native code as targets'
Ticket: CTK-015
Status: active
Topics:
    - compilers
    - ir
    - architecture
DocType: index
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: ""
LastUpdated: 2026-12-06T16:38:31.57147859-05:00
WhatFor: ""
WhenToUse: ""
---

# A shared mid-level IR: front ends lower to SSA, one optimizer, Wasm and native code as targets

## Overview

The user, 2026-12-06: "ok can we introduce IRs (since they are so easy to create with compiler-toolkit) in ctk-c to
make all this work easier / more reusable? what would you do? Like I would like a lot of the work we do with ctk-c to
ultimately be reusable for other languages and compiler setups", then "ok, we should do it."

Today ctk-c goes from C's typed AST straight to Wasm trees (`wtree`). It optimizes on those trees, and it lowers every
function containing `goto` to a dispatch loop. apps/wasm has an SSA IR on blocks with parameters (`wasm`), and the
x86-64, RV32 and arm64 backends select from it; it can only be reached through a Wasm binary. apps/typed has its own
RV32 backend.

The plan is one shared mid-level IR:
- **Into it:** front ends lower to it (C first, then Typed, then new languages), and Wasm modules translate into it.
- **On it:** one optimizer.
- **Out of it:** a structurizer emits Wasm, and the backends select machine code directly.

`goto` becomes an ordinary edge, structuring happens once in the Wasm emitter, and C's facts (no signed overflow,
in-bounds, aliasing) survive into the optimizer.

Phases:
- **D:** a design document.
- **1:** extract apps/wasm's IR and passes into `packages/mid`.
- **2:** the structurizer and Wasm emitter.
- **3:** a C → mid lowering, behind a flag.
- **4:** the native path.
- **5:** retire the `wtree` path.
- **6:** Typed onto mid.

Implementation starts once the open branches have converged on main (PR #5, #9, then vec, arm64, realworld).

**Phase D is done:** the design document is
[design-doc/01-the-mid-ir-one-ssa-ir-between-front-ends-the-optimizer-wasm-and-native-backends.md](./design-doc/01-the-mid-ir-one-ssa-ir-between-front-ends-the-optimizer-wasm-and-native-backends.md)
(decisions, the running example, spikes, the six phases with their gates). The design agent's diary is
[log/01-diary-mid-level-ir-design.md](./log/01-diary-mid-level-ir-design.md); the spikes are scripts/01–04.

## Key Links

- **Related Files**: See frontmatter RelatedFiles field
- **External Sources**: See frontmatter ExternalSources field

## Status

Current status: **active**

## Topics

- compilers
- ir
- architecture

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

## Decisions from the user

- 2026-12-06, on design §13 question 2 (must ctk-c's output stay as good at every step?): "ctk-c doesn't have to be as
  good at every step, we care about end results, not correctness or performance at each step. you can even break
  correctness temporarily if it makes easier for you to refactor / cleanup / produce high quality simple composable
  code."

  Consequences for the plan:
  - No `--mid` flag keeping the `wtree` path alive beside the new one. ctk-c switches to mid when the C → mid lowering
    exists, and the tree path and its passes are deleted then (phase 5 folds into phase 3).
  - Phases and commits on the work branch may fail gates or run slower.
  - What lands on main passes the full gates and is timed against today's numbers.
