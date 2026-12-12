---
Title: Diary
Ticket: CTK-JS-031
Status: active
Topics:
    - tooling
    - testing
DocType: log
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: ""
LastUpdated: 2026-12-12T13:35:11.125234869-05:00
WhatFor: ""
WhenToUse: ""
---

# Diary

## Step 1 — Make the producer explicit at the end of TJS

I isolated one selection decision in the JavaScript application. The operation keeps a tagged receiver and the effect of a runtime call. The probe verified that replacing the operation preserves the consumer's input, the source site and the old operation in the origin chain.

### Prompt Context

**User prompt** See [the original request in CTK-JS-030, step 1](../../CTK-JS-030--domain-specific-ir-for-react-ssr/log/01-diary.md). The additional request was

> make sure to tell the agents to also note where the whole mid / ctk frmaework could be improved for such approaches, since this is all a big work in progress / work of exploration. I feel mid might have grown a bit too much, when we can probably have a lot of success with these more "ad-hoc / just-in-project" kind of optimization passes and IR definitions that capture rich semantics and thus  make validation and optimization all that much easier

**Assistant interpretation** Implement the TJS variant and distinguish runtime semantics from compiler selection. Document friction in framework use.

**Inferred user intent** Decide whether a project-local semantic operation can keep the shared compiler smaller and make a specific property easier to inspect.

### What I did

I reviewed CTK-JS-030, followed for_in_keys through whole.ts, and checked Value.replaceWith in packages/toolkit/src/ir.ts. An in-memory Node probe first replaced a call with another call through a named pass. I wrote the design before defining ssr_enumerate and selectTjsEnumeration. The coordinator owns the compileWhole entry point, native helper and benchmark.

### Why

At this stage TJS already knows the builtin name and the tagged representation. The helper's fallback is compiled separately. The rewrite cannot redirect its own fallback call.

### What worked

The local probe ran with
```sh
node --conditions=ctk-source ttmp/2026/12/12/CTK-JS-031--domain-specific-tjs-operations/scripts/01-selection.mjs
```

One replacement appeared, with a tagged result and call effects. The original ForInLength operation took its input from the replacement. A second selection returned zero. The new operation's origin was the original call, its location was props@4, and its history named ssr-tjs-enumeration.

### What didn't work

The first probe printed the graph and extra arguments via `console.log(String(f), op.history(), op.loc)`. Node treated the operand `%o` as a format marker and displayed history in the parameter list. Printing the graph separately resolved it. A file lookup `rg -n 'declare.*rep|\.define\(' packages/toolkit/src/fragment.ts` reported `No such file or directory (os error 2)`. Fragment.define lives in packages/toolkit/src/ir.ts.

### What I learned

Fragment.define supplies runtime builder operations. Its type parameter defaults to an empty operation map, so the whole-program fragment and a default tk.pass visitor cannot statically enforce this operation's representation. A local check reads the actual receiver's rep. Runtime shape and TypeScript inference are independent.

### What was tricky to build

The replacement builder sets its origin automatically. It needs an explicit source location for clients that read loc directly. In this experiment a single call produces a single successor, so copying that location is sound. This rule would need more thought for a fused operation.

### What warrants a second pair of eyes

Confirm the runtime shortcut rechecks prototype contributions and leaves ForInNext intact. Verify that the lowering helper receives the result's call effects before root preservation and that the selector only runs when requested.

### What should be done in the future

Compare the one-operation rewrite with the ordinary call target change. Demand an actual consumer of the extra semantics before broadening the TJS vocabulary. The source of typed builder methods and one-to-one origin handling deserve separate consideration.

### Code review instructions

Start in design-doc/01 and apps/js/src/ssr-tjs.ts. Compare the new declaration with runtime_call in apps/js/src/tjs.ts. Run the narrow probe above. Inspect compileWhole and runtime/keys.rtq in the combined implementation.

### Technical details

Only one tagged operand is selected. All program versions are eligible. The selector returns a static count, which excludes the number of dynamic executions and the frequency of fast-path eligibility. No heavy build or suite was run separately for this probe.

## Step 2 — Integrate and publish

The tjs policy is available through WholeOptions.ssrEnumeration. Its six-render checksum matches Node. The detailed report records the limits of this representation and identifies which obligations can remain project-local.

### Prompt Context
See CTK-JS-030 Step 1 and CTK-JS-034 Step 1 for the request and framework follow-up. The deliverable is an independently reviewable experiment.

### Evidence and commits
Implementation 1dbbc84, shared integration ae17ef1. `batch bash "$D/scripts/02-compare.sh"` with the tjs selector counted 432,446,269 instructions. D denotes ticket 034. Its sources directory records all sites and costs. The shared native fixture passed for all policies and the default. Published `Projects/2026/12/12/PROJECT REPORT - CTK-JS-031 - Representing guarded enumeration in typed JavaScript.md` to go-go-parc main in 1b23f8e.

### Noteworthy decisions or failures
The coordinator kept the compiler branch local and verified vault publication on origin/main. Integration diagnostics are recorded in CTK-JS-032 Step 3, CTK-JS-033 Step 3 and CTK-JS-034 Step 2.

### Remaining requirements and next action
Comparison complete. The assessment in CTK-JS-030 study 04 is the stopping point.
