---
Title: Diary
Ticket: CTK-040
Status: active
Topics:
    - compiler
    - javascript
    - typescript
DocType: log
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: ""
LastUpdated: 2026-12-08T20:47:09.777786715-05:00
WhatFor: ""
WhenToUse: ""
---

# Diary

<!-- Log entries in reverse chronological order (newest first) -->

## 2026-12-08 - Entry Title

<!-- Log entry content -->

## 2026-12-08 - Entry Title

<!-- Previous log entry -->

## Step 1: the brief, the evidence, and the design written before code

I read the shared architecture (design-doc/01), the tjs and rtq handoff documents, CTK-038's diary Steps 10–14 and its
packages design, and the code of apps/js (speculate, tjs, checks, lower, tier, native, runtime, src/rtq, runtime/*.rtq,
the harness and the tests). An inventory of the corpus (scripts/01-inventory.ts) gave the evidence the design starts
from. The design document (design-doc/02) is written and committed before any code; one decision of design-doc/01 (the
abort import) changed and is recorded there.

### Prompt Context
**User prompt (verbatim):** "can we compile ign tough?", then "exactly, lower ign into mid and then generate native
code / wasm", then for the tickets: "ok, create the tickets and their design docs, and then send off agents to build
them (and have them keep diaries and all)." And: "we don't care about timing for any of this work, only once
significantly bigger packages start working".
**Brief (summary, from the coordinator):** build CTK-040 alone in worktree js-040 on branch `ctk-040/baseline` (from
fdea7d4): design first (design-doc/02); the baseline on numbers (tagged values in tjs, generic ops lowered to rtq
builtins with cold slow paths, the speculate-nothing policy beside the int32 one, the calling convention, mixed
execution with the interpreter for numbers, booleans, undefined, null); engines mid's interpreter, Wasm, native x86-64
(AArch64 through the gate); tests against node and the ign interpreter, random-argument differential tests; done when
every function of every numbers-only corpus program compiles natively and to Wasm with node's output; report coverage
per policy before and after. Rules: AGENTS.md; no timing; gate `test --base fdea7d4` while working, `checkpoint` once at
the end; native engines only; own speculate/tjs/checks/lower/tier/native/src/rtq/runtime/*.rtq, a small separated change
in runtime.ts; diary; commit and push, no PR.
**Assistant interpretation:** A second speculation policy over tjs plus the runtime, module and boundary it needs.
**Inferred user intent:** The first step from "integer functions compile" to "ign compiles", with every layer CTK-041
to CTK-045 build on fixed now.

### What I did
- Baseline: `npm test` in apps/js on node 24.18.0: `ℹ tests 181 / ℹ pass 156 / ℹ fail 0 / ℹ skipped 25`, each mode.
- `scripts/01-inventory.ts`: the ign ops of each function of the 24 corpus programs, with the int32 ones marked.
- design-doc/02: problem, evidence (§2), principles, interfaces (tjs ops, `numberFunctions`, the builtins, the program
  module, three entries of the calling convention, aborts, the boundary, native mixed execution), invariants, tests,
  phases, done-when, the three new corpus programs, alternatives, open questions.
- design-doc/01 §3.4: a marked change note (abort through an exported global and a trap, not an import).

### Why
- **Two versions per function** (generic always, int32 in addition): a generic caller must be able to call any
  number-world callee with any number; one policy per function would leave int32-only callees unreachable.
- **Machine values at the boundary** (kind, f64 pairs, as rtq's probes): the native engine runs in another process and
  cannot have host values written into its heap; the same calls then serve all three engines.
- **Reset of the arena at every boundary entry**: in this ticket no heap value outlives a boundary call, so this is a
  sound memory manager until CTK-041 compiles whole programs.
- **Abort as global + trap**: the native host links imports only against spectest (apps/wasm/src/native/host.c).

### What worked
- The inventory: seven programs are numbers-only outside their top level (sum, fib, gcd, nested, overflow, bailouts,
  coverage), all already int32; number-world functions elsewhere are in bits, logic, longjumps, conversions.

### What didn't work
- `node --conditions=ctk-source ../../$T/scripts/01-inventory.ts` first failed with `Error [ERR_MODULE_NOT_FOUND]:
  Cannot find module '…/js-040/ttmp/apps/js/src/index.ts'`: the ticket directory is six levels below the root, not
  five. Fixed the relative paths.

### What I learned
- TestTypeOf arrives in ign as `ref_eq(typeof x, str literal)`; TestReferenceEqual as `ref_eq`; JumpIfToBoolean… as
  `to_boolean` then `br`, and `br` tests truthiness (toolkit frag.ts: `c ? 0 : 1`).
- Oddballs keep their ToNumber at the HeapNumber's value offset (heap.ts), so ToNumber of either is one load.
- The native backends write data segments and exported globals into the module descriptor (backend x64/module.ts,
  shared by a64); the host has a `get` command for globals.

### What warrants a second pair of eyes
- design-doc/02 §4.5: the direct entry carries `closure` and `receiver` now, unused in this ticket, so CTK-041 needs no
  signature change; the uniform entry is fixed in the document but not built here.

### What should be done in the future
- Phases 2–6 of design-doc/02 §7.

### Code review instructions
- design-doc/02 whole; design-doc/01 §3.4's note.
