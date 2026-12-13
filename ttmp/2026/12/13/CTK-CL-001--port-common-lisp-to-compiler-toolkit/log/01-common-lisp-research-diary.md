---
Title: Common Lisp research diary
Ticket: CTK-CL-001
Status: active
Topics:
    - backend
    - tooling
DocType: log
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: "How a Common Lisp implementation could use CTK, with an executable transfer experiment compared to SBCL."
LastUpdated: 2026-12-13T17:05:14.388734733-05:00
WhatFor: ""
WhenToUse: ""
---

# Common Lisp research diary

## Step 1. Establish a falsifiable language boundary

I chose a program that forces the compiler to account separately for the number of returned values, for the current binding of a special variable and for the destination of a pending transfer. This is a useful early decision because it affects the shape of every call and cleanup, even when a particular user program is arithmetic.

### Prompt Context

**User prompt (verbatim)**

> Do you think we can stasrt an agent to research how to port scheme to ctk, and how to port common lisp. Two in depth documnts, textbook authoring style, references, experiments, etc...

> create a ticket and store scripts and experiments and design / analysis docs in the tickets. commit at appropriate intervals and keep a detailed diary as you work (using the diary format from the skill)

**Interpretation and intent** — This ticket owns the Common Lisp study. The Scheme ticket is independent. The reader should be able to choose a first implementation and identify where differences between the two languages preclude a shared frontend. The coordinator owns commits.

### What I did

Created `CTK-CL-001` with `docmgr ticket create` and added this log and a design document. I inspected the toolkit guide, the current Mid construction and control APIs, the native host protocol, the ticket gate examples and the [Common Lisp HyperSpec entry on UNWIND-PROTECT](https://www.lispworks.com/documentation/HyperSpec/Body/s_unwind.htm). Searched current ticket documents for Common Lisp and SBCL. The initial study began on `a4ece2a` with a concurrent JS refactor in progress.

### Why

A direct port of an existing Lisp implementation would confound compiler reuse with that implementation's native object model. A source fixture consumed by a real Common Lisp and lowered independently through Mid isolates the language obligations.

### What worked

`docmgr status --summary-only` identified the existing repository ticket root. `sbcl --version` returned `SBCL 2.2.9.debian`. The Mid interface exposes typed block arguments and a fixed result vector. The native runner accepts multiple results in its spec host protocol.

### What didn't work

The local search `rg -il 'Common Lisp|\bSBCL\b' ttmp --glob '*.md'` found no previous dedicated Common Lisp design before this ticket was created. No failed compiler runs at this stage.

### What I learned

A special binding established in a protected form must be gone by the time its enclosing cleanup runs. An outer binding must remain until control leaves its extent. The value of a regular cleanup is discarded, but an exit taken by the cleanup can replace the saved result and destination. Those observations need to be tested independently of arithmetic.

### What was tricky to build

The first design question was how to read an actual fixture without adding an incomplete general reader. The restricted experiment can ask SBCL to read the trusted fixture and emit its syntax in a small, explicit interchange format. The production design must own source positions, reader state and symbol identity.

### What warrants a second pair of eyes

Check that the cleanup replacement targets an outer catch still active at that point. Reusing a tag whose destination was already crossed during unwinding can put the example outside defined language behavior.

### What should be done in the future

Run the shared fixture against SBCL and actual Mid execution. Record both positive agreement and negative controls for incorrect lowering. Then specify the larger frontend in terms of compiler-owned identities and explicit runtime state.

### Code review instructions

Follow `packages/mid/src/program.ts`, `packages/mid/src/control.ts`, `packages/run/src/native/host.c` and the ticket experiment in that order. The design will distinguish observed behavior from proposed implementation.

### Technical details

All executable checks use the ticket's own gate script and a local `--here` request. Only the ticket files belong to this investigation. The worktree's other local gate configurations and concurrent source edits are independent.

### Initial capability probe

I linked `gate/72-cl.ts` with `npm run -s gate -- link ttmp/2026/12/13/CTK-CL-001--port-common-lisp-to-compiler-toolkit/gate`, then used `npm run -s gate -- test --here --base a4ece2a --suites cl/transfer --no-supersede`. The test used SBCL with both initialization files disabled and CTK's Mid builder to return the two integers 6 and 7. The output was `SBCL (6 7), Mid and Wasm agree`. The single gate item passed on tree `4dfe3d5430cbe060`. The small probe is preserved as `scripts/00-probe.mjs`. The original gate used its temporary name `03-compare.mjs`, which will hold the full experiment. The saved log still names that path.
