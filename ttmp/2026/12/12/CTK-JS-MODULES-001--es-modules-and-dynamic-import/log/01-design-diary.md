---
Title: Design diary
Ticket: CTK-JS-MODULES-001
Status: active
Topics:
    - js
DocType: log
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: "Compile a closed set of source files and link live JavaScript bindings in a single runtime."
LastUpdated: 2026-12-12T19:39:22.853815232-05:00
WhatFor: "Plan ES modules and dynamic import for CTK browser applications."
WhenToUse: "Before implementing or reviewing CTK-JS-MODULES-001."
---

# Design diary

## Step 1. Ground the design in the browser frontend

I checked the existing refusal path and ran a small native JavaScript example to separate syntax support from the runtime behavior the feature needs. This is planning work for the source compiler and host interpreter.

### Prompt Context

**User prompt (verbatim)**

```text
ok, can you write like, a README about th eproject, and a ROADMAP.md which has the toplevel big picture vision and explanation and plan, so that we don't have to flesh out tickets in detail just yet, but do however keep a roadmap ahead.

You can however create tickets for the    async / await                                   Critical
  ──────────────────────────────────────────────  ──────────────────────
   ES modules, import / export, dynamic imports    Critical
  ──────────────────────────────────────────────  ──────────────────────
   Classes, inheritance, super, private fields     High
  ──────────────────────────────────────────────  ──────────────────────
   Generators and yield                            Medium
  ──────────────────────────────────────────────  ──────────────────────
   Async iterators and for await                   Medium
  ──────────────────────────────────────────────  ──────────────────────
   Tagged template literals                        Medium


---

So, README -> ROADMAP -> Tickets + design docs (more or less detailed based on how much you know) for the JS support.
```

**Assistant interpretation** — Plan ES modules and dynamic import alongside the other UI language features.

**Inferred user intent** — Make the next step easy to find from the roadmap and leave compiler implementation for a later change.

**Commit (code)** — No compiler code changed.

### What I did

- Read `apps/js/src/front/generate.ts`, `apps/js/src/front/scopes.ts`, `apps/js/src/program.ts`, `apps/js/src/runtime.ts` and checked the current browser entry.
- Captured a standalone example in `scripts/01-host.mjs` and linked the proposed design from the ticket.

### Why

Compile a closed set of source files and link live JavaScript bindings in a single runtime. The probe gives a concrete observation to preserve when implementing this part of the language.

### What worked

Node v24.18.0 printed the following output.

```text
0 1 1 true
```

### What didn't work

Using `node --conditions=ctk-source --input-type=module` with `compileSource` from `@go-go-golems/ctk-js/browser` on the #86 code produced the expected unsupported input. `import x from 'lib'` gave `'import' and 'export' may appear only with 'sourceType: module' (1:0)`. `import('lib')` gave `import() (at 0)`.

### What I learned

A statically imported counter and a dynamically imported namespace observe the same write. Repeated imports return one namespace.

### What was tricky to build

Imported bindings must stay live across static and dynamic imports. The host experiment uses data URLs only to supply a small in-memory graph to Node.

### What warrants a second pair of eyes

Check the review example against the bytecode representation and verify that the host owns mutable state separately for each running application.

### What should be done in the future

Start with the first open item in [tasks.md](../tasks.md). The standalone example measures Node behavior only.

### Code review instructions

Read the [design](../design-doc/01-link-and-evaluate-javascript-modules-in-a-browser-package.md) and compare the worked example with the paths listed in the ticket metadata.

### Technical details

From this ticket directory run `node scripts/01-host.mjs`. It imports no compiler code or outside services.
