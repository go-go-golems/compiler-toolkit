---
Title: Indexed access diary
Ticket: CTK-JS-035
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
LastUpdated: 2026-12-12T13:55:01.194032507-05:00
WhatFor: ""
WhenToUse: ""
---

# Indexed access diary

## Step 1 — Determine which reads can use a position

I inspected the archived TJS graphs for the React functions before designing the rule. The key discovery was that a speculative read with a bailout cannot use the same miss path as an ordinary read. The earlier maps pass has already used the fact that the speculative read cannot execute arbitrary JavaScript on a miss.

### Prompt Context

**User prompts (verbatim)**

ok, create the tickets, their design docs, then work on them, write reports when done, and then when all done give me an overview here. commit at appropriate intervals and keep a detailed diary as you work (using the diary format from the skill) as usual (agents too)

and design doc writing / although they probably don't need to be all that written out in full detail, but still pretty good so we can retrace your analysis later on

explain the IR design and all that and stuff, a bit, for the intern

**Assistant interpretation** Build a small semantic IR for CTK-JS-035 and explain extraction, validation and projection with executable evidence. The coordinator owns the shared build and all git operations.

**Inferred user intent** Find out if a small local representation can express a relationship across several JavaScript operations safely and economically.

### What I did

- Examined CTK-JS-027's `scripts/work/{exports.createElement,pushStartGenericElement}/c/stages.json.gz` through Python's gzip and json readers. Selected a TJS stage from `d["stages"]` and printed the labels for `ForInNext`, `ToObject`, `JSGetKeyed` and `keyed_load`.
- Followed CTK-JS-030's profile and CTK-JS-033's local IR through `apps/js/src/whole.ts` and `apps/js/src/maps.ts`.
- Probed `tk.rules` in `node --conditions=ctk-source --input-type=module` using `read(o, key@next(o, i, list))`. It emitted the original next and one checked read with three arguments.

### Why

An unconditional local rewrite of an SSA key could introduce a user getter on a path the maps pass treated as having no effects. The simple direct-call alternative still needs the same restriction.

### What worked

The archived `exports.createElement` graph contains `%51 = runtime_call ForInNext %36, %10, %37` at 48 and `%66 = runtime_call JSGetKeyed %6, %51` at 107. Its `%36` is `ToObject %6`. The data relationship survives intervening calls. A different receiver consumes an enumerated key at 246, giving a useful negative example.

### What didn't work

In the archive inspection command `python3 -` the expression `glob.glob('ttmp/2026/12/12/CTK-JS-027*/scripts/work/'+name+'/c/stages.json.gz')[0]` raised `IndexError: list index out of range` for pushStartInstance. `ls -l ttmp/2026/12/12/CTK-JS-027*/scripts/work/pushStartInstance/c/` returned `zsh:1: no matches found`. I narrowed inspection to the two existing archives. Their graph excerpts answer the question about identity.

### What I learned

`pushStartGenericElement` has a `keyed_load` at 66 with `bail=1`. Its generic path receives the key through a block parameter. Neither site is eligible under the direct-source policy.

### What was tricky to build

`ToObject` preserves identity for an object, but boxes primitives. The property read must still receive the original JavaScript value. Primitive access routes to the generic implementation.

### What warrants a second pair of eyes

The assumption that replacing a non-bailing keyed load cannot violate earlier speculative facts. The key comes directly from `ForInNext` and has a tagged representation. The pass excludes loads with bailout state.

### What should be done in the future

If the generic block-parameter case dominates remaining work, study propagation of key and position as a pair. Do not guess a matching parameter from register numbers.

### Code review instructions

Inspect `apps/js/src/maps.ts:109–119` and `apps/js/src/whole.ts` in the keyed-load lowering before evaluating the matching rule. The main design records both graphs.

### Technical details

The previous capture is historical evidence. The new build will supply the actual site and call counts. The coordinator will record them in log/01.

## Step 2 — Implement the dependency slice and validate the live descriptor

Added an application-owned IR for the dependency between the name producer and the property read. I preserved the original position of the property effect and used the existing runtime on every failed guard.

### Prompt Context

**User prompt** See Step 1. **Assistant interpretation** Make the dependency executable and reviewable. **Inferred user intent** Learn both what the domain IR proves and where it must defer to the runtime.

### What I did

- Added `apps/js/src/ssr-indexed.ts` and `apps/js/runtime/ssr-indexed.rtq`. The parent integrates `selectIndexed` in `whole.ts` and records commits.
- Added a structural probe and `scripts/case.js` for the coordinator's common differential command.
- Ran `TK_CHECKS=1 node --conditions=ctk-source "$T/scripts/01-indexed.mjs"` and `node "$T/scripts/case.js"`.

### Why

A descriptor is a record of property metadata. A matching descriptor reveals a field location only after inspecting its kind. The runtime has an existing `LoadField` implementation which handles mutable numeric boxes and out-of-object storage.

### What worked

The probe selected two reads, declined a different receiver, returned zero on reapplication and preserved location `probe@107`. `node --conditions=ctk-source --input-type=module` importing `checkedRuntime` returned `can throw true` from `checkedRuntime().throws.has('SSRGetEnumerated')`. The source importer reported `refused: []` for the fixture. The emitted Ign for collect contained `%16 = for_in_next %7, %11, %8`, then `%21 = call %a1, %20, %a0, %16, slot=1`, then `%25 = get_keyed %a0, %16, slot=3`. Node printed the following oracle.

```text
a=1;b=2.5;c=x;
a=7;
a=8;
a=3; 1
7=4;z=5;
0=x;1=y;
```

### What didn't work

No further failure during the structural probes. The parent owns native builds and the shared type check.

### What I learned

The toolkit's repeated pattern variable and `key@next(...)` binding already express the two identity constraints in the local graph. A fresh local IR and dedicated semantic check suffice.

### What was tricky to build

The selected graph omits intervening effects. Projecting only the original read avoids re-executing the earlier next instruction or moving the read before an effect. The `runtime_call` builtin path retains the exception behavior inferred by the runtime checker.

### What warrants a second pair of eyes

Verify the precise effect classification of a load with `bail`. Check why the descriptor guard needs both the current name and data-field kind. The temporary graph must never introduce a second next operation into the enclosing function.

### What should be done in the future

Use benchmark coverage before extending the recognizer. A richer graph might help block-parameter pairing, but it would require evidence about every incoming edge.

### Code review instructions

Read `scripts/01-indexed.mjs` first. Then trace the receiver and key in `src/ssr-indexed.ts` and compare the helper against `runtime/objects.rtq:450–456` and `runtime/maps.rtq:167–179,219–252`.

### Technical details

All three local operations have a call effect. The TJS site is replaced using a builder with the source location restored. The timeout, heavy build serialization, CPU attribution and publication are handled by the coordinator.

## Step 3 — Prepare the article and hand off native measurement

The final design follows a real archived site through extraction, checking and reinsertion. The report includes the historical offset evidence, the current runtime guard, the reason speculative reads must retain their bailout, and the question of whether a project-local TJS accessor would suffice.

### Prompt Context

See Step 1. The coordinator asked for a complete technical article body and independent documentation of the experiment.

### Evidence and commits

`docmgr doctor --ticket CTK-JS-035 --stale-after 30` passed. The report draft lives in ignored `scripts/work/report.txt` until the coordinator inserts the common measurements and publishes it. The coordinator owns commits, including the records of this agent's changes.

### Noteworthy decisions or failures

An optional check for sibling build scripts using `sed -n '1,130p' ttmp/2026/12/12/CTK-JS-03{5,6,7,8,9}*/scripts/*build*` encountered `zsh:1: no matches found: ttmp/2026/12/12/CTK-JS-036*/scripts/*build*`. The shared build and differential scripts are in 035. Reading those directly confirmed that both paths select the same 033 enumeration implementation.

### Remaining requirements and next action

The coordinator adds native site and cost observations, records the commits and publication receipt, and compares the sibling experiments.
