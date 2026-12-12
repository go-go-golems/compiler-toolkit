---
Title: Diary
Ticket: CTK-JS-029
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
LastUpdated: 2026-12-12T13:02:58.837930812-05:00
WhatFor: ""
WhenToUse: ""
---

# Diary

## Step 1 — Establish the comparison contract

I published the profiling report before starting the compiler change. The vault commit is 3d82f0f on go-go-parc main. The new ticket starts from dfee823 with native cost attribution available.

### Prompt Context

**User prompts (verbatim)**

> ok, first,  write a detailed project report for the obsidian vault as a deep dive technical analysis blog post using a textbook writing style (no analogies, see skill).
>  Commit and push the bsidian vault when done (go-go-parc vault) about the work on trace-repl / perf / etc...
>
> then continue, commit at appropriate intervals and keep a detailed diary as you work (using the diary format from the skill)
>
> when done,  write a detailed project report for the obsidian vault as a deep dive technical analysis blog post using a textbook writing style (no analogies, see skill).
>  Commit and push the bsidian vault when done (go-go-parc vault).

> (for CTK-Js-029, stop after that and its vault report, and show me benchmark numbers)

**Assistant interpretation** Complete only CTK-JS-029 and publish a second report on the result.

**Inferred user intent** Use the native measurements to improve strict comparisons, with an actual benchmark against Node.

### What I did

Published a new dated note after checking the saved trace, the profile and the vault's earlier CTK notes. Read image.ts, profile.ts, whole.ts, tjs.ts and strings.rtq. Designed the guard in design-doc/01.

### Why

A quick pointer comparison for arbitrary strings is incorrect. An early runtime branch already penalized some callers. Aim to remove the outer helper call where a canonical literal and a checked dynamic value permit it.

### What worked

The vault push advanced origin/main from 7cabb6e to 3d82f0f. Existing unrelated untracked research files stayed untouched. The type proof for the literal follows from Image.string and the empty string root.

### What didn't work

The vault check for AGENT* returned “no matches found”. Used the vault skill and the neighboring project reports. No publication error.

### What I learned

A profile's string bit does not distinguish a concatenation from a canonical literal. Failed assumptions can resume the existing generic comparison.

### What was tricky to build

A later operation may be reached through a branch that skipped the first test. Reuse needs dominance and value identity.

### What warrants a second pair of eyes

Check that a small integer is rejected before map access and that the bailout precedes comparison without repeating prior effects.

### What should be done in the future

Measure the current ticket and stop after its vault report.

### Code review instructions

Compare the design with CTK-JS-028 sources/switch.json and CTK-JS-027 sources/hotspots.tsv.

### Technical details

The existing timing baseline r4699 is 1,639.68 ms for CTK and 343.81 ms for Node. It precedes the opt-in profiling changes. No timing of a profiled Callgrind process is used.

The initial `batch node --conditions=ctk-source --stack-size=4000 --test apps/js/test/string-equality.test.ts` failed as expected at line 35 with “0 !== 1”. The compiler emits no internalized string check before this change. This is a code-shape failure, not a language semantics failure.

## Step 2 — Specialize literal comparisons in speculative code

I implemented the checked operand and identity comparison after the test checkpoint e4cba72. The native test now passes, including a path that never ran the first comparison and a dynamically assembled equal string.

### Prompt Context

**User prompt** See Step 1.

**Assistant interpretation** Share guards across eligible literal comparisons with the existing bailout protocol.

**Inferred user intent** Remove dispatch at the callers without slowing down every strict equality operation in the runtime.

### What I did

- Added check_internalized_string and string_identity to tjs. Marked both as neutral in maps.ts and safe in virtual.ts. Neither mutates a map or calls JavaScript.
- In whole.ts, require slowBails and strict_eq feedback containing only strings. Check either literal position. Store per-operand checked values with their ign blocks. Use the toolkit's dominator analysis lazily.
- In mid, reject small integers before dereferencing x. Accept either internalized string map, using one bailout state before the comparison. Return the original tagged operand. Lower identity to compareTagged.
- Checked the test also asserts the exact guarded value feeds all three comparisons.

### Why

A guard at the first use avoids executing the check on paths that never compare. Sharing the checked SSA result makes the dependency explicit to later passes. Numeric equality and the generic region stay unchanged.

### What worked

The original focused test passed with checks off. After the stronger assertion, `batch env TK_CHECKS=1 node --conditions=ctk-source --stack-size=4000 --test apps/js/test/string-equality.test.ts` passed one native test. The fixture includes a two-byte literal, the empty root, dynamic text, a small integer, null and a visit counter.

### What didn't work

`node_modules/.bin/tsc -p apps/js --pretty false` initially returned TS2367 at string-equality.test.ts lines 35 and 36, “This comparison appears to be unintentional” for the two new names. The inferred op-name union omits fragment definitions. Used the toolkit AnyValue type when inspecting the IR and reran the type-check without diagnostics. An exploratory glob for apps/js/test/*inline* reported “no matches found”. I searched all test sources instead.

### What I learned

The profile already represents the union of operand kinds at a slot. An exclusively string slot is sufficient to choose speculation. Only the runtime check permits pointer identity.

### What was tricky to build

The two failure branches represent one semantic guard. The first participates in forced bailout selection and the second reuses its state. Dominance is checked in the original function because the speculative blocks are still being constructed. Widened versions and the generic region cannot use these checks.

### What warrants a second pair of eyes

A call that mostly receives noncanonical strings may repeatedly take the generic path. The first comparison then governs the remainder of that invocation. Check real call counts before drawing a performance conclusion.

### What should be done in the future

Measure the requested React workload and record any residual comparison costs.

### Code review instructions

Start with stringSite and checkedString in apps/js/src/whole.ts and follow their two tjs operations to the mid lowering in the same file.

### Technical details

The compiler can compare against a canonical literal on either side because both operands have already been evaluated and strict equality performs no coercion.

## Step 3 — Check four callers and measure process time

The implementation at 7a4b46f reduced the median for 200 renders by 213.99 ms. The native profile also reproduced the expected sharing in the two original switch arms.

### Prompt Context

**User prompt** See Step 1.

**Assistant interpretation** Give actual measurements against Node and stop at this optimization.

**Inferred user intent** Distinguish eliminating helper calls from merely moving their work to the caller.

### What I did

- Used the previous timing request r4699 as baseline. Submitted one timing for React only, with three rounds each for native PGO and Node.
- Ran `batch bash "$K/scripts/01-capture.sh" "$R"` using trace-repl 25bde37 and the previous six-render archive copied to this ticket. Only the new compiler variant needed execution.
- Ran `bash "$K/scripts/04-query.sh"` and added a count of catch_branch to the query after renderElement remained unchanged. Queried the same archive again. The two whole-process Ir fields in sources/comparison.json come from the CTK variants' gzipped stderr. Stopped the server with Ctrl-C (130).

### Why

A whole-process measurement includes all costs of the guards, including bailout work and changes outside the selected functions. The trace explains what changed at each comparison. Both are needed to interpret the result.

### What worked

Request r4702 on uu passed both the build and timing job j4704. All checksums matched. Native PGO took 1,425.69 ms, down 13.05%, versus Node at 354.64 ms. The independent instruction count fell 12.73%. The query matched both offset keys with 9,942 executions each before and zero generic executions afterward. The second comparison reads the same %21 as the first. The four selected callers together dropped from 932,502 to 248,724 helper executions.

### What didn't work

With TMPDIR set to the absolute ticket scripts/work path, `batch env OUT="$(realpath "$K")/sources/timing" tools/bench-js/uu.sh js029-string-equality --workloads react-ssr --builds node,ours-pgo --rounds 3` exited 2 before submission. SSH reported “Bad local forwarding specification '/home/manuel/code/wesen/go-go-golems/compiler-toolkit-wt/js-023-v8-compare/ttmp/2026/12/12/CTK-JS-029--specialize-strict-string-equality/scripts/work/ctk-gated-773902-ed9541.sock:/home/manuel/ctk-uu/gated/gated.sock'”. Retrying the same command with the scheduler's default socket directory succeeded. Results stayed in the worktree.

### What I learned

renderElement has 55 catch_branch operations, and its 225,924 equality calls were unchanged. The existing speculation policy excludes handlers. The other three functions show a substantial reduction. The file size increased 2.02%.

### What was tricky to build

The new profile records only direct calls with bytecode origins. I filtered by target and caller. The original comparison came from the full caller graph in CTK-JS-027, except for the two independently joined sites in CTK-JS-028. The static guard count does not measure dynamic execution frequency.

### What warrants a second pair of eyes

Compare the raw time columns rather than estimating the gain from the ratios. The Node control increased between runs. A three-round measurement on this workload is not a general performance guarantee.

### What should be done in the future

Only the requested vault report remains for this ticket. No follow-on optimization.

### Code review instructions

Check design-doc/01 against the JSON and timing CSV. Query script 03 displays both machine copies from the previous run and the retained generic calls in the new run.

### Technical details

The operation counts came from the CTK specific stages capture, separate from the 200-render timing job. Source and profile are from the CTK-JS-023 pinned directory. No additional workload or full suite was run.

## Step 4 — Publish the measured result

The evidence in 2782f04 connects the comparison sites to the benchmark. The second article follows a single string value from the source through the guard to the machine calls and explains how to reproduce the comparisons.

### Prompt Context

**User prompt** See Step 1.

**Assistant interpretation** Publish both reports and stop after CTK-JS-029.

**Inferred user intent** Make the compiler reasoning and measured effect independently reviewable in the vault.

### What I did

Published the trace-repl report in go-go-parc at 3d82f0f before implementation and the string equality report at 0150cdd after measurement. Ran git diff --cached --check for the new note and git push origin HEAD:main in the vault.

### Why

The two articles separate the measurement method from the compiler change it motivated.

### What worked

The second push advanced main from ed6750b to 0150cdd. Vault status showed main aligned with origin/main. Unrelated untracked research files remained untouched.

### What didn't work

No publication failure.

### What I learned

The reduction in native time is 13.05%. The change in the ratio includes variation in Node's elapsed time.

### What was tricky to build

The two native builds have different addresses. The article compares calls at matching bytecode offsets and distinguishes retained calls from executed calls.

### What warrants a second pair of eyes

Review the distinction between six renders under Callgrind and 200 renders per timing process.

### What should be done in the future

Stop here as requested. Performance on predominantly noncanonical inputs remains unknown.

### Code review instructions

Read the CTK-JS-028 and CTK-JS-029 project reports under Projects/2026/12/12 in go-go-parc. Compare section 8 of the second report with r4699 and r4702.

### Technical details

The compiler commits remain local. Only the vault was pushed.
