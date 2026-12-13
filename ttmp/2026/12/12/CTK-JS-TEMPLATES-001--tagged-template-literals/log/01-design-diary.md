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

## Step 2. Preserve a tagged template through the browser package codec

Tagged templates now evaluate their tag through the regular call emitter and supply a frozen per-site array of segments. I also exercised the actual PatchOS JSON codec.

### Prompt Context

**User prompt (verbatim)**

```text
then work on all these:    CTK-JS-ASYNC-001         Critical
  ───────────────────────  ──────────
   CTK-JS-MODULES-001       Critical
  ───────────────────────  ──────────
   CTK-JS-CLASSES-001       High
  ───────────────────────  ──────────
   CTK-JS-GENERATORS-001    Medium
  ───────────────────────  ──────────
   CTK-JS-ASYNC-ITER-001    Medium
  ───────────────────────  ──────────
   CTK-JS-TEMPLATES-001     Medium


---

commit at appropriate intervals and keep a detailed diary as you work (using the diary format from the skill)
```

**Assistant interpretation** — Implement CTK-JS-TEMPLATES-001 in the compiler worktree, record the evidence and commit a reviewable change.

**Inferred user intent** — Let browser applications use ordinary JavaScript while keeping compiled code and execution inspectable.

**Commit (code)** — `beb816e`

### What I did

- Probed Acorn with an invalid cooked escape. It reported raw text and a null cooked value.
- Added a constant type, emission and verification of GetTemplateObject, and a template_object operation backed by a HostRuntime cache.
- Added tests for receiver identity, object substitutions, evaluation order, immutability, repeated closures and distinct sessions.
- Bundled the application codec with its CTK imports resolved to this worktree. Recorded the experiment in scripts/02-patchos-wire.mjs.

### Why

The existing call emitter already evaluates member expressions once and keeps their receiver. The assembler allocates a new entry for each non-scalar constant.

### What worked

All 15 language cases passed in both modes. `node --conditions=ctk-source ../../../<ticket>/scripts/02-patchos-wire.mjs /home/manuel/code/wesen/2026-12-13--pulse-ir/workbench/bytecode.ts` from apps/js/src produced true, the raw escape and 7. The serialized string had 1602 characters. Gate r4809 reported the x64 typecheck passed.

### What didn't work

`node --conditions=ctk-source --input-type=module` importing the original bytecode.ts directly failed with `Error [ERR_MODULE_NOT_FOUND]: Cannot find package '@go-go-golems/compiler-toolkit' imported from /home/manuel/code/wesen/2026-12-13--pulse-ir/compiler-toolkit/apps/js/src/ir.ts`. Its imports target the pinned submodule. The esbuild probe resolves those imports to this worktree without changing that checkout.

### What I learned

Acorn supplies null for the invalid cooked value. The runtime converts it to an actual undefined element only when constructing the frozen template.

### What was tricky to build

Sharing the array across closures requires the function identifier and offset. Using the string contents would incorrectly share two distinct literals.

### What warrants a second pair of eyes

Review the distinction between the frozen runtime array and the serialized record. Verify that raw is non-enumerable.

### What should be done in the future

Connect template formatting or highlighting in the consuming application only if a concrete library needs it.

### Code review instructions

Run `git show beb816e`. Start with the tag method getter in test/language.test.ts and follow its operands into the regular call emitter.

### Technical details

In the wire example the instruction is GetTemplateObject [1], [0] at byte 10 and source position 74. Its record has two raw and two cooked segments.

## Step 3. Verify the browser package and publish the project report

The combined browser test in `f382a88` compiled a three-file package, cloned it and ran the default browser bundle under a fresh VM. Its statically imported class inherits a synchronous generator. Its private field supplies an offset to an asynchronous sequence. The entry dynamically imports a formatting tag and collects `row 41, row 42`.

### Prompt Context

**User prompt (verbatim)**

```text
after each ticket,  write a detailed project report for the obsidian vault as a deep dive technical analysis blog post using a textbook writing style (no analogies, see skill).
 Commit and push the bsidian vault when done (go-go-parc vault).
```

**Assistant interpretation** — Publish a separate technical explanation with an executable example and evidence for this ticket.

**Inferred user intent** — Make the implementation reviewable independently of the conversation.

**Commit (code)** — `f382a88` for integration, `e0da4e1` for this project's vault article.

### What I did

- Wrote `Projects/2026/12/12/PROJECT REPORT - CTK-JS-TEMPLATES-001 Why a tagged template needs an identity in the compiler - A Technical Deep Dive.md` in go-go-parc. Cross-linked the series and checked the YAML, Markdown fences and targets.
- Confirmed that the vault diff contained just these reports. Pushed the reviewed head and verified `git ls-remote origin refs/heads/main` returned `d5e4441b89790490cf44740dfdb7e258d527d033`.

### Why

The combined case checks several interfaces at once. Isolated tests cannot establish that file identity, class lowering, resumption and call receivers survive the browser bundle.

### What worked

In apps/js, `node --conditions=ctk-source --test test/language.test.ts test/front.test.ts test/browser.test.ts` passed 22 cases. The same command with TK_CHECKS=1 passed all 22 again. The typecheck/apps/js item of the final checkpoint passed.

### What didn't work

No additional failure in the integrated example. The shared verification history is in CTK-JS-ASYNC-001.

### What I learned

The consumer can exercise the six features with the public browser entry and a structured clone. The runtime bindings remain session-local.

### What was tricky to build

The package crosses a realm boundary. File and site identifiers must survive cloning while callable objects are created in the destination runtime.

### What warrants a second pair of eyes

The x64 and ARM64 checkpoint is asynchronous. A passed typecheck alone leaves the remaining suites unverified.

### What should be done in the future

Check the eventual checkpoint verdict and integrate the package with the PatchOS worker and UI server.

### Code review instructions

Read the report and `apps/js/test/browser.test.ts`. The shared review note is in CTK-JS-ASYNC-001 reference/02.

### Technical details

Checkpoint r4813 runs against f382a88. A tmux client named ctk-js-checkpoint-r4813 waits for the remote verdict. This closes the implementation work separately from the integration gate.
