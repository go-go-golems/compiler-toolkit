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

## Step 4 — Select bodies and diagnose compiler heap pressure

`b6b7508` supplies the mapping cursor and tagged templates. The user also asked about memory during the build.

### Prompt Context

See Step 1.

### What I did

Added selection at translation with preserved declaration metadata. Indexed the shared function descriptions and constructor property estimates once per module. Added the build and comparison drivers, and a small regression for unplanned entry.

### Why

The checked catalogue exercises only 1,655 functions. Leaving out metadata could still change observable function.length and name. A stopping stub makes a bad call set visible even inside a catch block.

### What worked

`batch bash "$P/00-run.sh" "../../$(basename $(dirname "$S"))/scripts/02-native.mjs" "$P"` reached compileWhole with 1,206 MiB RSS, after 987 MiB at the end of the frontend. `/usr/bin/time -f '%M' true` returned a numeric KiB result. The import probe found compileToSo and tk.instrument. A minimal instrumented stage printed `0 probe`.

### What didn't work

The same first build exited 134 after about five minutes with `FATAL ERROR: Ineffective mark-compacts near heap limit Allocation failed - JavaScript heap out of memory`. Its final mark-compact left 8,116.3 MiB live. The outer Node process was running the compiler. `ps -C node -o pid,etime,rss,pcpu,stat --sort=-rss` returned no rows in the session. Used `batch --list` instead. A glob search for `packages/mid/src/*root*` failed with `zsh:1: no matches found: packages/mid/src/*root*`. The file is opt/gcroots.ts. The first diary append failed with `SyntaxError: Invalid or unexpected token` in the wrapper and was requoted.

### What I learned

The measured body set reduces frontend work. The compiler must still lower the large initialization function and assemble a runtime with all referenced closure descriptors.

### What was tricky to build

The ordinary multi-engine driver caches an optimized copy and clones the IR again for native compilation. This workload consumes Mid exactly once. The retry uses the existing in-place compileToSo, disables inline caches and backend optimization, and uses the batch budget with room for nonheap memory.

### What warrants a second pair of eyes

Keep build process RSS distinct from running the resulting program. The original failure occurred before the backend made either copy.

### What should be done in the future

Validate real output, then measure only fresh executions.

### Code review instructions

Inspect `scripts/02-build.sh`, `scripts/02-native.mjs`, `scripts/03-memory.sh`, translate.ts, layout.ts and whole.ts.

### Technical details

Additional requests, verbatim

> what's the memory profile comparison between us and v8, when compiling ourselves? or in general, how much more efficient is v8 and why?

> ok do typescript then

## Step 5 — Separate async method installation from entry

Selection reached 1,653 compiled functions and two outstanding factories before the backend.

### Prompt Context

See Step 1.

### What I did

Inspected the two original class expressions at lines 199403 and 202247 with Acorn parseExpressionAt. Allowed public async method declarations to install the same nonconstructible method closures. Kept body entry subject to the normal refusal or closed-workload stub.

### Why

TypeScript installs four async plugin methods when creating these classes. No plugin method executes in catalogue transpilation.

### What worked

`batch bash "$A/07-test.sh" --test-name-pattern selected` verified that an omitted declaration retains its name and arity and a call stops even inside a try block. Verified the cached Node reports v22.23.5.

### What didn't work

`batch bash "$S/02-build.sh"` first reached 5,881 MiB RSS after lowering, then exited 1 on `f2998@10 LdaConstant [1]: class_builder is not compiled yet` and `f3091@10 LdaConstant [1]: class_builder is not compiled yet`. Preserved `sources/async-methods.json`. A shell check for a core file reported `zsh:1: no matches found: core*`.

### What I learned

The first rejection census alone cannot show whether the unsupported feature is used at method definition or invocation.

### What was tricky to build

Keep general async method execution out of the declaration change. Calling a selected unsupported body must remain a refusal.

### What warrants a second pair of eyes

Check name and length of installed method descriptors. The source language frontend continues to generate the async body for the host.

### What should be done in the future

Finish the native build and measure execution RSS with a fresh host for each engine.

### Code review instructions

Inspect publicMethods in front/classes.ts and compare with the two saved receipts.

### Technical details

The original host census is archived. Replaying 01-entered now checks its function IDs and writes fresh diagnostics under scripts/work.

## Step 6 — Verify TypeScript and account for the high resident memory

The selected compilation path landed in `b924a8a`. All 1,655 selected bodies now compile and run the real application.

### Prompt Context

See Step 1.

### What I did

Ran `batch bash "$S/02-build.sh"` and collected the process high-water mark and complete native output. Measured resident memory in fresh processes. Checked the generated AllocateContext prologue with objdump, confirmed the debug symbols with gdb, then ran `batch bash "$S/04-heap.sh"` for the globals at collection boundaries and the allocation counts.

### Why

The native process used 3.27 times the RSS of Node. Distinguish heap growth from binary size, live bytes and compiler working space.

### What worked

The build peaked at 10,977,076 KiB, emitted 1,655 functions with zero rejections and matched all 150 output bytes. Node used 101,756 KiB. Native used 332,416 KiB. The generated library contained 7,975,864 bytes. GDB confirmed nine collections and 11,623,036 slots across 2,747 contexts.

### What didn't work

`batch bash "$S/03-memory.sh"` measured Node and then returned 2 with `usage: .../ctkc-wasi [--dir DIR] [--env NAME=VALUE]... [--profile-out FILE ADDR BYTES] MODULE.so ARGV0 [ARG...]`. I had passed an extra --. Removed it, ran `batch /usr/bin/time -o "$W/native.kib" -f %M "$W/ctkc-wasi" "$W/typescript.so" typescript > "$W/native.txt"`, and compared the output with cmp. In the exploratory symbol listing `nm "$W/typescript.so" | grep ... | head -9` closed the pipe early with `grep: write error: Broken pipe`. `sed -n '547,579p' apps/js/src/front/scope.ts` found no file. The module is scopes.ts.

### What I learned

When the compiler sees slots = -1 for a block or catch, it uses one more than the largest slot in any function. The largest allocation here was 5,144 slots. Every captured block sees the enormous size even though the source frontend has already assigned individual slots.

### What was tricky to build

Nine copying collections grow the active and reserved spaces. The runtime abandons smaller spaces after growth. Resident memory includes pages touched there even after the live graph moves.

### What warrants a second pair of eyes

The measured 88.7 MiB of requested context payload is cumulative across allocations. It cannot be subtracted from RSS to predict savings.

### What should be done in the future

Preserve the exact block count through translation and repeat the same native comparison once.

### Code review instructions

See before-native.json, before-memory.tsv and before-heap.txt. Review the emitted code and collector against 04-heap.gdb.

### Technical details

The GDB probe found the ctkw_instance globals and write_profile symbol. The x86-64 generated AllocateContext copies rsi to rbx before using it as the length. Each heap line reports collection count, allocation top, active base and end, then other base and end.

## Step 7 — Carry exact lexical environment sizes to native allocation

The pre-fix evidence landed in `f44a291`. The native memory comparison exposed a compiler allocation error.

### Prompt Context

See Step 1.

### What I did

Used Scope.slots from `apps/js/src/front/scopes.ts` for source scope constants. Pass the number of bindings after the two header slots to ctx_new for block and catch contexts. Leave the existing conservative maximum for imported scopes without counts.

### Why

The frontend already completes slot allocation before emitting bytecode. Context size is an exact property of each source scope, so no speculative guard or new analysis is necessary.

### What worked

After the change `batch bash "$A/07-test.sh" --test-name-pattern contexts` passed with forced collection and `batch npm run check -w apps/js` passed.

### What didn't work

Before changing the compiler `batch bash "$A/07-test.sh" --test-name-pattern contexts` reported `actual: [ [ 'block', -1 ], [ 'catch', -1 ] ]` and `expected: [ [ 'block', 2 ], [ 'catch', 1 ] ]`.

### What I learned

The source compiler and listing importer used the same sentinel, even though only the latter lacks the sizes.

### What was tricky to build

Scope.slots includes two reserved slots. ctx_new takes only the payload count. The native lowering adds two back. The catch instruction uses the second operand to index its scope constant.

### What warrants a second pair of eyes

Ensure V8 listings retain the conservative bound when no slot count is present. This change applies to all source programs.

### What should be done in the future

Rebuild the same closed workload with identical function IDs. Compare GC events, slot count and fresh process high-water marks.

### Code review instructions

Read scopes.ts allocate, generate.ts scopeConstant, translate.ts scopeSlots and whole.ts ctx_new. The regression captures two block bindings and a catch binding through escaped closures.

### Technical details

No change to the collection policy or object representation. The source constants have one additional field.

## Step 8 — Compare the fixed executable with the pinned Node release

The final compiler change landed in `c3f72d4`. The same source and call set produced the expected output and used considerably less memory.

### Prompt Context

See Step 1.

### What I did

Repeated `batch bash "$S/02-build.sh"`, `batch bash "$S/03-memory.sh"` and `batch bash "$S/04-heap.sh"` in sequence. Recorded the six receipts and the reproduction details in design-doc/01.

### Why

Determine whether the extra native memory actually came from the lost scope counts.

### What worked

The JS and empty diagnostic list matched Node byte for byte. The native high-water mark fell from 332,416 to 45,184 KiB. The fresh Node process used 101,756 KiB. The debugger observed 19,801 requested slots and four collections. The build process itself peaked at 10,599,068 KiB.

### What didn't work

No additional failures. The native compiler remains expensive to run and closed over the measured call set.

### What I learned

The largest individual context was still 5,144 slots. Keeping all 2,747 contexts at the size required by each scope avoided five collections. The comparison changed from 3.27 times Node RSS to 44.4 percent of Node RSS.

### What was tricky to build

The GDB run is separate from the resident memory experiment. The end-of-run occupied region can contain unreachable objects, so it cannot measure a precise live set.

### What warrants a second pair of eyes

The 10.11 GiB build peak remains a separate cost and deserves attention before scaling the approach to larger inputs.

### What should be done in the future

Investigate retained IR memory if work continues on the build. Use another application only with its own output reference.

### Code review instructions

Compare the paired JSON and TSV files, then the heap snapshots. The archive uses the same source digest in both builds.

### Technical details

This diary records the implementation and evidence checkpoints. Only focused tests and application runs were used. No full gate or wall-clock timing request was submitted.
