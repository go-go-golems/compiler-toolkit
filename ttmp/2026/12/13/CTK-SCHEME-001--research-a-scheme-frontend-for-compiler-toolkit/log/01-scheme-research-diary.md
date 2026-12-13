---
Title: Scheme research diary
Ticket: CTK-SCHEME-001
Status: active
Topics:
    - backend
    - tooling
DocType: log
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: ""
LastUpdated: 2026-12-13T17:05:00.765103189-05:00
WhatFor: ""
WhenToUse: ""
---

# Scheme research diary

## Step 1. Study the control boundary and define the experiment

The most consequential question for the Scheme port is whether a tail transfer preserves the surrounding computation. The current toolkit has both typed block parameters and explicit tail operations. I set up an experiment to compare them on fresh Mid input.

### Prompt Context

**User prompt (verbatim)**

> Do you think we can stasrt an agent to research how to port scheme to ctk, and how to port common lisp. Two in depth documnts, textbook authoring style, references, experiments, etc...

**User follow-up (verbatim, relayed by the coordinating agent)**

> create a ticket and store scripts and experiments and design / analysis docs in the tickets. commit at appropriate intervals and keep a detailed diary as you work (using the diary format from the skill)

I own the Scheme study. The user needs architectural decisions supported by code and measurements, with sufficient material for subsequent implementation. The coordinator handles commits and publication. Starting revision `a4ece2a`.

### What I did

Created the ticket, design and diary with `docmgr ticket create` and `docmgr doc add`. Read the toolkit guide and design, gate guide chapters 1 and 8, and feature testing playbook. Located the Mid builder, Wasm translation, native call protocol and Elixir control model. Checked the R7RS small corrected report and identified the chapters governing proper tail recursion, syntax, lexical binding and control.

### Why

A tail recursive function that returns directly to the host can conceal a problem. The host may drive a chain of pending requests independently of a compiled caller. A nested call tests whether the caller receives the actual answer in time to do its own arithmetic.

### What worked

`command -v guile csi chezscheme scheme racket chibi-scheme gosh gambitc gsi` located /usr/bin/guile and /usr/bin/racket. The version probes reported Guile 3.0.9, Racket 8.10 CS and Node v24.18.0.

### What didn't work

`sed -n '1,65p' packages/run/src/index.ts` reported `sed: can't read packages/run/src/index.ts: No such file or directory`. The package exports in `packages/run/package.json` lead to `src/runtime.ts` and `src/run/native.ts`. `rg -n 'when.*rest|\.when' tools/gate/plan.ts` reported `rg: tools/gate/plan.ts: IO error for operation on tools/gate/plan.ts: No such file or directory (os error 2)`. The valid join modes are in `tools/gate/types.ts`.

### What I learned

`mid.program().finish()` produces a shell with empty Wasm bodies. The native entry selection in `packages/backend/src/x64/module.ts` consults those bodies for return-call instructions. The AArch64 module imports that function too.

### What was tricky to build

The direct tail op is effectful and the Wasm translator emits a typed dummy return behind it. Reproducing this convention with an ordinary Mid frontend tests both instruction selection and entry metadata.

### What warrants a second pair of eyes

Check the boundary between the C host loop and calls made by another compiled function. Shared implementation between two targets does not demonstrate both work.

### What should be done in the future

Exercise the candidate lowerings, measure outputs and graph shapes, and separate the conclusion for closed tail groups from the design for first-class control.

### Code review instructions

Read `packages/mid/src/program.ts`, `apps/wasm/src/translate.ts` around return_call, `packages/backend/src/x64/module.ts` around tailEntries and `packages/run/src/native/runtime.c` around ctkw_tail_invoke.

### Technical details

Use the local ticket gate, with explicitly declared ticket inputs and repeated checks modes. The trial covers a bounded integer subset and examines stack structure through the emitted Mid operations. No production change is part of this ticket.
