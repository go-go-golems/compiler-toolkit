---
Title: Diary
Ticket: CTK-JS-APPS-005
Status: active
Topics:
    - testing
    - tooling
DocType: log
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: Native TypeScript transpilation.
LastUpdated: 2026-12-12T23:26:07.618460358-05:00
WhatFor: Application coverage on the native JS runtime.
WhenToUse: Replaying the native workloads.
---

# Diary

## Step 1 — Define the native workload

Run the pinned 5.9.3 JavaScript compiler on the APPS-001 typed catalogue. Compare all emitted bytes and diagnostic codes with the existing Node oracle. Exclude file IO and project checking.

### Prompt Context

**User requests, verbatim**

> Ok, so what ticket(s) would you make (just one if it's reasonably sized tasks) to address all these blockers so we can run markdownit, typescript, and ourselves natively?

> Ok, create 3 tickets and corresponding design doc (you don't ned to write them out in full, if you think you'll be able et amend them later with better information). Then implement and commit at appropriate intervals and keep a detailed diary as you work (using the diary format from the skill)

### What I did

Created the ticket and design from APPS-002 at `18641fb`.

### Why

Measure which of 21,748 functions execute. The host entered mapIterator once and visited 48 class definitions. Check native reachability and memory usage before lowering the whole compiler. Use existing runtime iteration and closure support. If compiling only exercised functions, keep the missing-code trap and disclose the restriction. A precomputed result or external compiler would bypass the workload.

### What worked

The APPS-002 host probes supplied executable inputs and reference values.

### What didn't work

The original native attempt is documented in APPS-002. The first failing stage is the starting point.

### What I learned

Separate the first native refusal from missing runtime APIs.

### What was tricky to build

Avoid carrying host facilities into the native execution as hidden dependencies.

### What warrants a second pair of eyes

Review coverage limits against the application input.

### What should be done in the future

Compile and execute the TypeScript workload natively and compare the output to Node.

### Code review instructions

Start with the design and follow the linked evidence.

### Technical details

Commands run from the repository root. `S` denotes this ticket's scripts, `A` the APPS-002 scripts, `P` the APPS-001 scripts. Use batch for heavy commands.

## Step 2 — Measure the actual compiler call set

The initial designs landed in `5def073`. Before building the 10 MB compiler I recorded which functions the fixed application enters.

### Prompt Context

See Step 1.

### What I did

Used HostRuntime.calls to select functions and checked the original catalogue output before the untyped lowering probe. Kept the observations in `sources/entered.json`.

### Why

The earlier full native attempt consumed several gigabytes before reaching functions already known to be unsupported.

### What worked

`batch bash "$P/00-run.sh" "../../$(basename $(dirname "$S"))/scripts/01-entered.mjs" "$P"` matched the oracle and identified 1,655 of 21,748 functions.

### What didn't work

The untyped pass rejected 18 entered functions. The full diagnostics in entered.json include `a resumable function`, `class_builder is not compiled yet` and `template_object is not compiled yet`.

### What I learned

All 16 complex factories ran, as did one generator. Two template sites occur in the same function.

### What was tricky to build

Counting declarations would overstate the generator surface. Recording actual calls also includes callbacks from builtins.

### What warrants a second pair of eyes

Ensure unentered functions retain their length and names, and any surprising call traps.

### What should be done in the future

Implement the reached operations and recheck complete output natively.

### Code review instructions

Inspect the names list and source hash in the receipt, then review the function filtering.

### Technical details

The profile is for the original fixed transpileModule input only. No host values or results are substituted at execution time.

## Step 3 — Lower the reached generator and tagged sites

The public class and weak key changes from `d970233` and `b336a1c` supply the other compiler dependencies.

### Prompt Context

See Step 1.

### What I did

Recognized the synchronous generator whose entire body maps each item with a parameter function. Added a lazy cursor with next, return, throw and iterator closing. Cached the frozen cooked and raw arrays in one image cell per template site. Installed the legacy trim names as aliases.

### Why

TypeScript initializes an inverse option map via a generator. Eagerly producing an array would run the callback too soon. Tagged calls must observe stable identity at a site and distinct objects at different sites.

### What worked

`node --conditions=ctk-source apps/js/src/cli.ts rtq check` and `batch npm run check -w apps/js` passed. `batch bash "$A/07-test.sh" --test-name-pattern mapping` passed after the missing import was fixed.

### What didn't work

The first batch approval for the mapping command timed out with `The automatic permission approval review did not finish before its deadline`. The permitted retry identified `ReferenceError: root is not defined` in whole.ts:1802. Imported root from rtq/heap.ts. `rg ... packages/toolkit/src/module.ts` found `No such file or directory`. The Module class is in ir.ts.

### What I learned

The template constant must retain its original site when code is cloned. JSGetTemplateObject publishes the arrays after freezing.

### What was tricky to build

Leave the host generator bytecode intact. Only a generator with two distinct identifier parameters, a const iteration variable, one nondelegated yield and the matching callback is eligible.

### What warrants a second pair of eyes

The cursor implements the exercised iteration protocol. It does not model the full generator prototype hierarchy.

### What should be done in the future

Compile the measured set and compare output.

### Code review instructions

Review mapsIterable, JSMapIterable and the template_site lowering together with the regression.

### Technical details

CTK uses a uniform entry for the generator so it can inspect new.target and always return a tagged object.
