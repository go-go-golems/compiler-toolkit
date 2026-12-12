---
Title: Diary
Ticket: CTK-JS-033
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
LastUpdated: 2026-12-12T13:35:22.225710389-05:00
WhatFor: ""
WhenToUse: ""
---

# Diary

## Step 1 — Design a separate region before adding compiler code

I read the common protocol and the sections of the toolkit manual on operations, passes and rules. The experiment has one input and one output. That small domain makes it possible to verify the exact shape of the code returned to the parent function.

### Prompt Context

**User prompt** See [CTK-JS-030 Step 1](../../CTK-JS-030--domain-specific-ir-for-react-ssr/log/01-diary.md). Additional request follows verbatim.

> make sure to tell the agents to also note where the whole mid / ctk frmaework could be improved for such approaches, since this is all a big work in progress / work of exploration. I feel mid might have grown a bit too much, when we can probably have a lot of success with these more "ad-hoc / just-in-project" kind of optimization passes and IR definitions that capture rich semantics and thus  make validation and optimization all that much easier

**Assistant interpretation** Implement a project-local representation for one enumeration boundary and track the cost of leaving and re-entering TJS.

**Inferred user intent** Find the smallest abstraction that makes the correct semantics easy to express and check.

### What I did

Read the CTK-JS-030 guide, TJS runtime call definition, IR mutation API and CTK rule examples. Drafted the design before writing the selector. Probed a two-operation language in a small Node process.

### Why

The shared IR already contains call effects and a return. A new global operation registry would introduce unrelated design decisions.

### What worked

The command `node --conditions=ctk-source --input-type=module` with the proposed unary rule and `tk.std.verifySSA` printed `[ '%2 = guarded_own_keys %receiver', 'ret %2' ] true`. The final Boolean compared the selected input with the parameter by object identity.

### What didn't work

`ls apps/js/AGENTS*` printed `zsh:1: no matches found: apps/js/AGENTS*`. `rg -n 'terminator\b|values\(' packages/toolkit/src/{ir,blocks}.ts` reported `rg: packages/toolkit/src/blocks.ts: No such file or directory (os error 2)`. I used the root instructions and the Block definition in ir.ts.

### What I learned

A single rule can replace an effectful producer and preserve the return edge. The rule author remains responsible for the effect semantics.

### What was tricky to build

The receiver must be a parameter of the local function. A reference to the enclosing instruction belongs in origin metadata only.

### What warrants a second pair of eyes

Check that the projection rejects extra operations even when they have no live result.

### What should be done in the future

Implement the selector and run a narrow graph probe. The coordinator runs native measurements.

### Code review instructions

Start with the diagram in design-doc/01 and trace the boundary through the parent TJS runtime call.

### Technical details

No full build or suite in this step. The approved native protocol is shared across the four experiments.

## Step 2 — Lower a checked local rewrite into the existing call

The selector now creates a fresh one-parameter SSR function for each eligible TJS site. A local rule chooses guarded enumeration. The projection checks exactly the operation and return it knows how to insert. The parent operation stays at its location.

### Prompt Context

**User prompt** See Step 1 and the linked CTK-JS-030 prompt.

**Assistant interpretation** Validate the region in its own terms and document which framework features could remain project-local.

**Inferred user intent** Compare the cost and explanatory value of a specialized graph against retargeting the call directly.

### What I did

Added `apps/js/src/ssr-ir.ts` and `scripts/01-region.mjs`. Ran the focused graph probe and a control probing a structurally valid duplicate call. The coordinator owns the shared integration and benchmark.

### Why

The existing runtime already implements the guard and the ordinary fallback. The local graph must preserve the identity of the receiver and the number of calls to that helper.

### What worked

`TK_CHECKS=1 node --conditions=ctk-source "$T/scripts/01-region.mjs"` printed `sample@17 %1 = runtime_call SSREnumerate %receiver %2 = runtime_call ForInLength %1`. The script checked one mutation, unchanged operands and location, and zero new matches on the second application. A control in `TK_CHECKS=1 node --conditions=ctk-source --input-type=module` applied verifySSA to two calls on one input and printed `valid SSA [ '%1 = keys %x', '%2 = keys %x', 'ret %2' ]`.

### What didn't work

No selector failure observed. The duplicate-call control is deliberately valid SSA. It demonstrates why the domain needs a further constraint.

### What I learned

No Mid operation, backend instruction or serializer change is required by this design. There is real extra compiler work for region construction, verification and projection. A projected attribute preserves the older source site but the temporary local rule is absent from the persistent TJS graph.

### What was tricky to build

The return must directly use the only guarded call in the function. Merely scanning for a guarded call would allow extra effects to be omitted. The structural check counts a call and a return and tests their identity relationship.

### What warrants a second pair of eyes

A new operation in this local language must also update the projection proof. The runtime guard must handle inherited names even when a hidden own property suppresses a name.

### What should be done in the future

Measure the shared executable and compare it with the other representations. Evaluate a second operation before generalizing the local projection.

### Code review instructions

Inspect `apps/js/src/ssr-ir.ts:7–36` beside the two-instruction diagram. The selected builtin is defined under `SSREnumerate` in `apps/js/runtime/keys.rtq`.

### Technical details

The rule does not interpret JavaScript objects in the host. The graph is ephemeral. Runtime evidence is collected in the common comparison.

## Step 3 — Correct the static import boundary

The graph probe used an operation that exists at runtime but is omitted from TJS's static operation names. The coordinator reported a type error in the first build. I narrowed the workaround to the existing application convention for reading TJS values.

### Prompt Context

**User prompt** See Step 1.

**Assistant interpretation** Identify practical framework issues, including type information lost at boundaries between graphs.

**Inferred user intent** Keep local transformations easy to implement and verify without broadening the shared IR.

### What I did

Changed the TJS traversal to `f.values() as AnyValue[]`, retained explicit checks for kind, builtin and arity, and kept the local IR builder typed. Added the failure to the implementation findings and report.

### Why

The callback form of `fragment.define` cannot infer operations registered at runtime. The typed fragment API permits an explicit declaration. Changing the TJS definition would affect the other experiments, so this implementation follows existing application usage.

### What worked

`TK_CHECKS=1 node --conditions=ctk-source "$T/scripts/01-region.mjs"` again reported the original site `sample@17` and the unchanged consumer. The coordinator runs the shared type check.

### What didn't work

The coordinator's `npm run check -w apps/js` reported `src/ssr-ir.ts(22,9): TS2367`. TypeScript considered the static operation names and `runtime_call` disjoint.

### What I learned

The dynamic TJS fragment and the explicitly declared local operations offer different static guarantees even when created by the same toolkit.

### What was tricky to build

The fix must be confined to the parent import loop. Widening the local graph would hide mistakes in the typed operation builder.

### What warrants a second pair of eyes

Review that only the TJS iteration uses AnyValue. The matcher continues to require the expected builtin and one argument.

### What should be done in the future

Consider an explicit type declaration for the whole-program fragment if other local passes encounter this limitation.

### Code review instructions

Compare `packages/toolkit/src/ir.ts:145–152` with `apps/js/src/tjs.ts` at the definition of `whole`.

### Technical details

This is a type-only adjustment. It adds no runtime conversion.

## Step 4 — Prepare the separate report

I drafted a standalone technical article for the coordinator to complete with the shared measurements and publish. It distinguishes the instruction-selection decision from the runtime proof and includes the type-check failure and control experiment.

### Prompt Context

See Step 1. The requested report should help a new reader assess project-local optimization passes.

### Evidence and commits

The focused probe and report are ready for coordinator review. The report draft stays in ignored work storage. The publication copy is destined for go-go-parc.

### Noteworthy decisions or failures

`docmgr doctor --ticket CTK-JS-033 --stale-after 30` found `scripts/work/report.md frontmatter delimiters '---' not found`. The unpublished body has no frontmatter. Renamed that draft to `scripts/work/report.txt` and repeated the command. All checks passed.

### Remaining requirements and next action

The coordinator owns the common execution evidence, commits and publication receipt.

## Step 5 — Integrate and publish

The separate policy is available through WholeOptions.ssrEnumeration. Its six-render checksum matches Node. The detailed report records the limits of this representation and identifies which obligations can remain project-local.

### Prompt Context
See CTK-JS-030 Step 1 and CTK-JS-034 Step 1 for the request and framework follow-up. The deliverable is an independently reviewable experiment.

### Evidence and commits
Implementation c4aa12c, shared integration ae17ef1. `batch bash "$D/scripts/02-compare.sh"` with the separate selector counted 432,446,283 instructions. D denotes ticket 034. Its sources directory records all sites and costs. The shared native fixture passed for all policies and the default. Published `Projects/2026/12/12/PROJECT REPORT - CTK-JS-033 - Verifying a separate React SSR region.md` to go-go-parc main in cde67ca.

### Noteworthy decisions or failures
The coordinator kept the compiler branch local and verified vault publication on origin/main. Integration diagnostics are recorded in CTK-JS-032 Step 3, CTK-JS-033 Step 3 and CTK-JS-034 Step 2.

### Remaining requirements and next action
Comparison complete. The assessment in CTK-JS-030 study 04 is the stopping point.
