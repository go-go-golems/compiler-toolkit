---
Title: JVM implementation diary
Ticket: CTK-JVM-002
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
LastUpdated: 2026-12-13T17:25:16.09909134-05:00
WhatFor: ""
WhenToUse: ""
---

# JVM implementation diary

## Step 1. Select the first implementation profile

The coordinator closed the research ticket in `24c0891`. Starting at `bbaa365` I created CTK-JVM-002 for the two JVM workspace implementations. The coordinator owns the root lockfile, gate registration and commits.

### Prompt Context

**User prompts, verbatim**

> also another one to add a JVM frontend _and_ a JVM backend.

> which tickets can we start ? all three? we only wrote design docs, right?

The coordinator proposed assigning one implementation ticket to each agent. The user replied as follows.

> ok

The standing instruction is quoted here.

> create a ticket and store scripts and experiments and design / analysis docs in the tickets. commit at appropriate intervals and keep a detailed diary as you work (using the diary format from the skill)

### What I did

Created the docmgr ticket, design, log and four tasks. Prepared `packages/jvm` and `apps/jvm` manifests with standard source-based type checks, clean ES2022 checks and both toolkit test modes. Revisited the gate guide and playbook and reviewed `MidControl`, `SsaBuilder`, `ProgramBuilder`, Wasm locals and the existing backend package.

### Why

The target must accept an independent Mid program. The importer must also be useful without any Java runtime on the compiler host. The two clients share a class-file encoding contract. The JDK is needed only for the independent conformance test.

### What worked

The existing `packages/*` and `apps/*` workspace globs cover both packages. The previous study verified the local OpenJDK 21 tools on the actual fixture and identified both the SSA and class-file boundaries.

### What didn't work

A first search `rg 'b.call|call\\(' packages/mid/test/program.test.ts packages/mid/src/ir.ts` included a nonexistent test file and printed `rg: packages/mid/test/program.test.ts: No such file or directory (os error 2)`. Searching `packages/mid/test` instead found several existing uses of direct Mid calls.

### What I learned

`MidControl` can register externally named labels with an attached `SsaBuilder`. Open labels allow a loop header to be bound before its backedge exists. An explicit entry prologue is needed when bytecode can jump to PC 0.

### What was tricky to build

The research emitter assumed one argument, one word per edge and pure expression trees. The new target needs stable storage for arbitrary cross-block uses, including the incoming arguments of a loop carried in a different order.

### What warrants a second pair of eyes

The JDK differential must remain separate from ordinary workspace tests. The coordinator will launch the requests and communicate the actual receipts.

### What should be done in the future

Build the bounded class codec, then the target and importer. Exercise both independently and together.

### Code review instructions

Start at the two package manifests and the [design](../design-doc/01-compile-java-21-integer-methods-through-mid-and-back.md). Check the initial profile against the previous ticket's measured limitations.

### Technical details

The workspaces are `@go-go-golems/ctk-jvm` and `@go-go-golems/ctk-jvm-frontend`. Both use `ctk-source` and direct public Mid and toolkit imports.
