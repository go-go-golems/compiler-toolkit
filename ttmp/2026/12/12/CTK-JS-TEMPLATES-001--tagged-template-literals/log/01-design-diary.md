---
Title: Design diary
Ticket: CTK-JS-TEMPLATES-001
Status: active
Topics:
    - js
DocType: log
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: "Call template tags with stable frozen string arrays, raw text and the original substitution values."
LastUpdated: 2026-12-12T19:39:26.536326892-05:00
WhatFor: "Plan tagged template literals for CTK browser applications."
WhenToUse: "Before implementing or reviewing CTK-JS-TEMPLATES-001."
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

**Assistant interpretation** — Plan tagged template literals alongside the other UI language features.

**Inferred user intent** — Make the next step easy to find from the roadmap and leave compiler implementation for a later change.

**Commit (code)** — No compiler code changed.

### What I did

- Read `apps/js/src/front/generate.ts`, `apps/js/src/bytecodes.ts`, `apps/js/src/verify.ts`, `apps/js/src/program.ts`, `apps/js/src/translate.ts`, `apps/js/src/runtime.ts` and checked the current browser entry.
- Captured a standalone example in `scripts/01-host.mjs` and linked the proposed design from the ticket.

### Why

Call template tags with stable frozen string arrays, raw text and the original substitution values. The probe gives a concrete observation to preserve when implementing this part of the language.

### What worked

Node v24.18.0 printed the following output.

```text
true true false true true true 2
true \unicode
```

### What didn't work

Using `node --conditions=ctk-source --input-type=module` with `compileSource` from `@go-go-golems/ctk-js/browser` on the #86 code produced the expected unsupported input. `tag\`row\`` gave `a tagged template (at 0)`.

### What I learned

One site reused its object, another site with identical text did not. Both arrays were frozen. An invalid escape preserved raw text and yielded an undefined cooked value.

### What was tricky to build

A valid template may carry a missing cooked segment and a nonempty raw value. The program wire needs to carry that distinction.

### What warrants a second pair of eyes

Check the review example against the bytecode representation and verify that the host owns mutable state separately for each running application.

### What should be done in the future

Start with the first open item in [tasks.md](../tasks.md). The standalone example measures Node behavior only.

### Code review instructions

Read the [design](../design-doc/01-preserve-template-identity-and-tag-receivers.md) and compare the worked example with the paths listed in the ticket metadata.

### Technical details

From this ticket directory run `node scripts/01-host.mjs`. It imports no compiler code or outside services.
