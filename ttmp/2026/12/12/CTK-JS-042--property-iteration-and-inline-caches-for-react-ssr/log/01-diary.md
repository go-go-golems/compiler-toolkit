---
Title: Diary
Ticket: CTK-JS-042
Status: active
Topics:
    - tooling
    - testing
DocType: log
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: "Investigation, commands, failures and review notes for CTK-JS-042."
LastUpdated: 2026-12-12T18:06:21.197463231-05:00
WhatFor: "Reproduce the pilot and resume the implementation."
WhenToUse: "Before resuming work on this ticket."
---

# Diary

## Step 1 — Locate the loads in both compilers

Starting from `3e47050`, I opened one umbrella ticket. I followed two React SSR property loops from the original listing to their machine calls and compared the corresponding V8 graphs. The primary reader is an intern who needs to decide which compiler layer owns each change.

### Prompt Context

**User prompts (verbatim)**

> Ok, create a docmgr ticket for all that, and Create  a detailed analysis / design / implementation guide that is for a new intern, explaining all the parts of the system needed to understand what it is, with prose paragraphs and bullet point sand pseudocode and diagrams and api references and file references. It should be very clear and technical. Store in the ticket and the nupload to remarkable.
>
> Remember, no backwards compatibility needed, and we go for a strong elegant consistent composable design.

> Once you start impementing, commit at appropriate intervals and keep a detailed diary as you work (using the diary format from the skill)

> you can do it all in one ticket tbh.

**Assistant interpretation** Keep the investigation, design, experiments and future implementation work together. Publish the guide to reMarkable. Use the detailed diary format and make local commits at coherent boundaries.

**Inferred user intent** Give a new contributor a measured starting point and a concrete, composable design that can replace the two previous experiments directly.

### What I did

Created the ticket and tasks with docmgr. Reused nativeCalls and siteOfValue for the guarded build. Examined JS-027's saved trace-repl output and two TurboFan graphs. Recorded value inputs before and after inlining.

### Why

JS-041 measured caller edges. A caller has multiple property sites and each site may emit multiple native instructions. A per-site join can test the .call hypothesis.

### What worked

`batch bash "$T/scripts/01-loads.sh"` passed against Node with output `51078 891038458`. Six renders executed 322,947,891 instructions. Named call loads reached LoadICMiss 35,216 times out of 48,325 calls attributed to that target. `python3 "$T/scripts/02-graphs.py"` showed both branches consuming a true constant at V8.TFInlining.

### What didn't work

The first helper invocation `eval(load("r"))` failed with `TypeError: eval(...) is not a function`. Recreated the local command wrapper. `cat "$K"/scripts/work/pushStartGenericElement/v/*json` failed with `no matches found`. The graph inputs are compressed under v/turbo. Sandboxed `batch true` reported `OSError: [Errno 30] Read-only file system: '/run/user/1000/batch.start'` and the corresponding batch.lead error. The approved external invocation worked. The first staged check, `git diff --cached --check -- "$T"`, reported `sources/graphs.txt:44: new blank line at EOF.` I moved the separator between the graphs and regenerated the excerpt.

### What I learned

Both hot loads target the function's call property. The existing root BuiltinFunctionMap is shared and dictionary backed. MarkPrototype declines a root. A separate restriction prevents a dictionary receiver from continuing to a prototype.

### What was tricky to build

The two sites each have two executed PCs. The old archive's CTK track predates this compiler. I matched only the V8 side by function key and bytecode offset and counted the current native image independently.

### What warrants a second pair of eyes

Check that the shape of hasOwnProperty is distinct from the layout of props. A successful guard on the former cannot establish property ownership on the latter.

### What should be done in the future

Try an isolated change using the existing holder handler before proposing a new inline-cache format. Make the fast and slow control paths explicit in the guide.

### Code review instructions

Read scripts/01-loads.ts and scripts/02-graphs.py beside sources/loads.json and sources/graphs.txt. Compare apps/js/src/rtq/heap.ts:129 to apps/js/runtime/ics.rtq:87–104,180–260.

### Technical details

`T` denotes this ticket directory. `K` denotes JS-027. The six-render build uses JS-041's pass set and JS-023's pinned training profile. The V8 graphs come from the 200-render input. Counts and site identities have different scopes.

## Step 2 — Isolate the cache policy from ownership folding

Checkpoint `6441dfd` retained the native attribution and V8 evidence. I then tested whether a narrow change to the cache alone removed the repeated misses.

The experiment lives entirely under this ticket. Its purpose is to estimate the component of the cost that is independent of iteration.

### Prompt Context

See Step 1 for the verbatim request. This step continues the same investigation and design.

### What I did

I copied the compiler into ignored ticket storage. I gave the interned hasOwnProperty function a private marked dictionary map and let the existing holder search start at its prototype after an own miss. I added a Node example with an observable getter and a comparison script.

### Why

An inherited property lookup also occurs outside the loop. Changing the IR first would make it hard to tell which work actually disappeared.

### What worked

`batch bash "$T/scripts/03-private-map.sh"` returned zero. The native output matched Node. `python3 "$T/scripts/05-compare.py"` showed 303,107,288 instructions versus 322,947,891 and one miss call per executed .call PC. `node "$T/scripts/04-observable.js"` exposed two getter reads and a different result after shadowing.

### What didn't work

While tidying the patch generator, `python3 - "$T/scripts/03-private-map.sh"` reported `ValueError: substring not found`. I replaced the fragile edit of the generator. My first summary `python3 - "$T/sources"` raised `FileNotFoundError: [Errno 2] No such file or directory: 'ttmp/2026/12/12/CTK-JS-042--property-iteration-and-inline-caches-for-react-ssr/sources/private-map.json'`. The completed job had written scripts/work/private/loads.json. I copied that result to sources/private-map.json and included the copy in the script.

### What I learned

The cache explains 35,205 avoided miss entries across seven sites. The new path still pays for the call and ownership test. Inclusive instructions avoided exceed net savings.

### What was tricky to build

I changed the generator while the isolated build was already running. I regenerated only the copied sources and `diff -qr "$T/scripts/work/check" "$T/scripts/work/private/copy"` produced no differences. The private runner imports all three JS modules from that copy.

### What warrants a second pair of eyes

Audit map uniqueness and invalidation on builtin mutation and prototype changes. The Node counterexample supplies an oracle. It is not a differential run of the pilot.

### What should be done in the future

Use the existing entry format for a production candidate and validate its guard dependencies before treating this optimization as implemented.

### Code review instructions

Read scripts/03-private-map.sh and sources/comparison.txt. Check the two dictionary restrictions separately at apps/js/runtime/ics.rtq:198–254.

### Technical details

Same six renders, pinned input and profile as Step 1. The output was `51078 891038458` on both runs. The one-shot instruction delta was 6.144%. No timing or gate request.

## Step 3 — Draft the implementation guide and review the proof obligations

Checkpoint `1335f57` saved both versions of the measurement, the observable example and the comparison. I drafted the guide as a walk through one expression, followed by the evidence and the work packages.

I reread sections 1 through 10 together. The opening needs to explain the two kinds of information that a cache and a local graph contribute. An intern encounters image, receiver, snapshot and descriptor before the text explains their role. The implementation also needs a concrete example of a slow call returning true without establishing the fast path's proof.

### Prompt Context

See Step 1 for the verbatim request. This step continues the same investigation and design.

### What I did

I compared the graph diagrams with sources/graphs.txt, inspected the two training slots and checked the proposed selector against the existing projection and effect code. I checked the length consumer, moving collector, field generalization and branch conventions.

### Why

The design needs an implementable example of what the compiler can preserve across a call. Merely showing a true value in TurboFan is insufficient to specify that transformation.

### What worked

The training JSON confirms that slot 7 has 1,142 observations and slot 4 has 1,116, all with m108 and holder Function.prototype. The two source expressions at lines 342 and 1346 use different names for the same underlying relationship. `isAttributeNameSafe` at lines 711–714 contains no loop.

### What didn't work

`rg -n 'm108|hasOwnProperty' "$Q"/sources/*txt` reported `zsh:1: no matches found: ttmp/2026/12/12/CTK-JS-041--profile-and-optimize-the-guarded-react-ssr-renderer/sources/*txt`. I queried the pinned CTK-JS-023 JSON directly. My first draft overstated what instructions establish about elapsed time and included end lines beyond the two small selectors.

### What I learned

The receiver map can remain identical when a field generalizes from Double to Tagged. The map cell validator explicitly declines dictionaries. The builtin IC and a stable props field require different proofs.

### What was tricky to build

The snapshot plan must preserve a tagged length and the original key sequence through both registers and all generic continuations. Merely retaining the current receiver cannot do this.

### What warrants a second pair of eyes

Check the relationship between guard sharing and the slow call's return, the unmeasured mutation cases, and the validity of dense map snapshots. These are separate obligations.

### What should be done in the future

Revise the introduction, pin the file ranges, distinguish the two feedback sources, specify the tagged length and add the concrete control-flow example before delivery.

### Code review instructions

Compare `runtime/keys.rtq:278–290`, `runtime/maps.rtq:286–340`, `runtime/ics.rtq:728–758` and `src/whole.ts:1314–1324` under apps/js.

### Technical details

The first draft has ten sections. Both six-render binaries used the same pinned training profile. The earlier elapsed-time measurement remains the only timed comparison in this ticket.

### Revision and validation

I revised the introduction and the definitions at first use, added the two bundle paths and training counts, and distinguished the tagged call operands from the compiler-only position. The example of a slow method deleting title and returning true now explains why the branch does not by itself prove ownership. The length and index examples show the tagged conversions, and the stable-layout section explains why the dictionary receiver cannot use a map cell.

`docmgr doctor --ticket CTK-JS-042 --stale-after 30` passed. A local check of the guide and ticket index resolved 18 links and checked 17 fenced examples and diagrams. The first `python3 - "$G" "$T"` excerpt check returned `AssertionError` on `assert js in (t/'scripts/04-observable.js').read_text()`. A line wrap was different. I verified that the token text matched after whitespace normalization, aligned the standalone program to the printed example and reran it. `node "$T/scripts/04-observable.js" | diff - "$T/sources/observable.txt"` and `python3 "$T/scripts/05-compare.py" | diff - "$T/sources/comparison.txt"` produced no differences. I checked the file ranges against the source tree. The installed `remarquee upload bundle --help` confirms the Markdown and table-of-contents workflow.

## Step 4 — Deliver the intern guide and leave the production backlog active

Commit `9ba495f` contains the reviewed guide. I sent that version to the requested destination and recorded the result.

The guide and investigation are complete. The compiler and runtime in the worktree are unchanged. The first open engineering task is a tested production version of the inherited-load change.

### Prompt Context

See Step 1 for the verbatim request. This step continues the same investigation and design.

### What I did

I uploaded only the design document as a PDF with a table of contents. I checked task `cw8w` in addition to the completed attribution task `uf2b`. I retained one active ticket for the production changes.

### Why

The tablet copy includes the numerical evidence and diagrams. The raw sources and scripts stay in the local ticket for reproducibility.

### What worked

`OK: uploaded CTK-JS-042 - Property iteration and inline caches.pdf -> /ai/2026/12/12/CTK-JS-042`

### What didn't work

No upload error. The receipt confirms cloud delivery. Device synchronization was not observed.

### What I learned

The measured result justifies testing the runtime change before folding ownership. Elapsed time with that change remains unknown.

### What was tricky to build

Keeping the same program sites across CTK and V8 required distinguishing training observations from dynamic counts and the six-render run from the earlier scheduled measurements.

### What warrants a second pair of eyes

Review the cache invalidation cases in section 6 and the dense snapshot assumptions in section 8 before changing production code.

### What should be done in the future

Start with task `onbb`. Keep the production IC change independent of the region migration. Continue the diary and commit the changes in coherent steps.

### Code review instructions

Read the guide at `9ba495f`, compare the native records with `scripts/05-compare.py`, then consult the remaining tasks in order. Use `git log --oneline -- "$T"` to locate the ticket commits.

### Technical details

`G` names the guide. The upload command was `remarquee upload bundle "$G" --name "CTK-JS-042 - Property iteration and inline caches" --remote-dir "/ai/2026/12/12/CTK-JS-042" --toc-depth 2 --non-interactive 2>&1` with temporary files in the ticket's ignored work directory.

## Step 5 — Install the private builtin map and check live mutation

I started from `cbb76e9`. I inspected TJS after speculation, exercised the first production change against mutations and started a direct six-render measurement using the existing native cost importer.

The map belongs to the interned builtin. The handler format and the generated IC hit path remain unchanged.

### Prompt Context

**User prompt (verbatim)**

> ok, implement the whole ticket, commit at appropriate intervals and keep a detailed diary as you work (using the diary format from the skill)

**Assistant interpretation** Complete all remaining work in this ticket, make local commits as the implementation progresses and report evidence and limitations.

**Inferred user intent** Replace the previous experiments with a maintainable, measured implementation and retain only justified optimizations.

### What I did

Added the unique marked map in installBuiltins, bound it through IMAGE_OBJECTS and let UpdateLoadIC follow the prototype on a proven dictionary miss. Audited DictionaryAdd, SetDictionaryDetails, property deletion and SetPrototypeOfObject. Added the cache case to the existing SSR test file.

### Why

The repeated .call lookup also occurs outside loops. A mark only on the holder would allow a stale hit after adding an own name on the receiver.

### What worked

`batch env TMPDIR="$(realpath "$T/scripts/work")" CTK_THIRD_PARTY="$(realpath "$O/scripts/pinned")" CTK_JS_NODE=/home/manuel/.cache/ctk-js/node-v22.23.5-linux-x64/bin/node node --conditions=ctk-source --stack-size=4000 --test --test-concurrency=1 --test-name-pattern 'inherited method cache' apps/js/test/ssr-enumeration.test.ts` passed after the change. The program matched Node through shadowing, getter replacement, deletion, inherited value replacement, sibling access and receiver prototype replacement.

### What didn't work

Before the change the same test failed at `ssr-enumeration.test.ts:117` with `AssertionError [ERR_ASSERTION]: requires a unique tracked receiver map`. This is a structural failure. The profile checks that actual misses disappear. A source listing piped to `cut` and `head` also printed `cut: write error: Broken pipe` when head closed its input.

### What I learned

`batch env … node --conditions=ctk-source --stack-size=4000 --max-old-space-size=8192 "$T/scripts/06-shapes.ts" "$O/scripts/pinned"` showed a terminal keyed load at pushStartGenericElement@66 and a returning JSGetKeyed at createElement@107. Both ownership sites retain call_js. The generic copies forward keys through block arguments.

### What was tricky to build

MarkPrototype refuses shared root maps. I retained that rule and the ordinary dictionary restriction everywhere except the unique tracked receiver. Method values are loaded from their current slot.

### What warrants a second pair of eyes

Review the map uniqueness invariant and the difference between replacing a value in place and changing the dictionary layout.

### What should be done in the future

Migrate the two selectors and all consumers of the loop snapshot together. The cost driver writes a separate artifact per revision.

### Code review instructions

Read apps/js/src/builtins.ts, runtime/ics.rtq and the last test in test/ssr-enumeration.test.ts. Compare sources/tjs.txt to the original captures.

### Technical details

`O` denotes JS-023. Heavy runs are serialized under batch. The Node probe `node -e "console.log(process.resourceUsage().maxRSS > 0)"` returned true. Peak RSS is for the Node compilation driver, excluding child processes.

The production run `batch bash "$T/scripts/07-iteration.sh" cache` matched Node and counted 303,107,294 instructions. The .call miss count was 11. Calls to CallFunction at @56 and @64 still cost 7,864,374 inclusive instructions. The keyed read at @66 paid 4,507,566 inclusive instructions in JSGetKeyed.

## Step 6 — Replace the separate graphs at one TJS selection point

After `c50428d` I replaced the four enumeration experiments and indexed read selector with a toolkit graph for each snapshot. Its data dependencies are independent of execution order. Projection checks every operand and anchor before making edits.

### Prompt Context

See Step 5 for the implementation request. This step continues CTK-JS-042.

### What I did

Introduced iteration.ts and the iteration experiment. Removed the old selectors, the unused JS runtime module injection parameter, and the retired private enumeration test. Added a graph case with multiple reads, locations and a different receiver. Updated the active measurement script.

### Why

All users of the snapshot need one representation decision. A checked read can still be selected for a key from a resumed list without recovering its producer.

### What worked

`node --conditions=ctk-source --test apps/js/test/map-effects.test.ts` passed. `batch bash "$T/scripts/07-iteration.sh" region` matched Node with 34 selected regions and 303,107,294 instructions. The cache-only count is identical. `batch env … node node_modules/typescript/bin/tsc -p apps/js --pretty false` passed after the typing fix.

### What didn't work

The first type check returned `iteration.ts(108,30): error TS2345: Argument of type '"runtime_call"' is not assignable to parameter of type 'OpNames<…'`. The static TJS type omits late runtime operations. I used the existing AnyValue traversal. An exploratory `rg -n 'fn\(.+[\047\x27"]\w+.., \[' apps/js/src/ssr*.ts` rejected the escape with `error: backreferences are not supported`. The direct lookup of the builder in ssr-props.ts was sufficient.

### What I learned

The old and new loop costs at the two sites agree. At @66 every read still reached JSGetKeyed. The new selector has preserved the prior behavior before changing this path.

### What was tricky to build

The original source program and its generic continuation use distinct SSA values. A parameter list may be supplied by an external producer. The checked hint is legal on that list because it revalidates the live key and receiver.

### What warrants a second pair of eyes

Check that no edit creates a returning getter on a terminal site. Replacing a graph node cannot move its TJS operation.

### What should be done in the future

Use the ordinary call and named-load identities to recognize the ownership invocation. Keep a small miss path at each affected site.

### Code review instructions

Read selectSnapshot and the map-effects test. Compare sources/cache.json and region.json.

### Technical details

The shared toolkit and Mid are unchanged. The physical temporary compiler object used in the pilot is not referenced by the compiler.

## Step 7 — Guard the ownership invocation

Starting at `dede324`, I added the method and invocation to the graph. The fast arm returns true only for both original builtin identities and a matching live data descriptor. The lookup stays where the JavaScript evaluated it.

### Prompt Context

See Step 5 for the implementation request. This step continues CTK-JS-042.

### What I did

Added the ownership rule, guarded_own_call and IterationField. Factored the checked position validation out of SSRGetEnumerated. Used the existing IcContext.functionOf to compare against interned functions.

### Why

Caching the lookup leaves the ordinary invocation and its argument shifting. It cannot itself establish ownership.

### What worked

The native test selected by `--test-name-pattern 'evaluated method'` matched Node for an alternate function, an observable method getter, a second-visit throw and an inherited property. `batch bash "$T/scripts/07-iteration.sh" ownership` reduced six renders by 4,866,694 instructions to 298,240,600. At @56 the fast guard ran 8,730 times and at @64 it ran 10,860 times.

### What didn't work

An exploratory `rg -n 'rtq|ssr-indexed' apps/js/src/rtq/compile.ts` reported `No such file or directory (os error 2)`. The existing runtime file already participates in compilation. No build-list edit was necessary.

### What I learned

The remaining 4,812 and 2,400 ordinary calls at these two sites match the generic copies forwarded through block arguments. This makes a terminal read hit at @66 particularly interesting.

### What was tricky to build

Adding the position to an ordinary call would change arguments.length. The slow arm receives exactly object and key. It runs the previously evaluated method and uses the enclosing exception handler.

### What warrants a second pair of eyes

Review the identity guards and descriptor check independently. Neither a constant spelling nor successful key presence on a prototype suffices.

### What should be done in the future

Pass positions to the data-only load through the terminal continuation and measure whether it avoids resuming the generic loop.

### Code review instructions

Read the invocation projection in iteration.ts, guarded_own_call in whole.ts and the method test. Compare region.json to ownership.json.

### Technical details

The helper returns details as a tagged small integer or the hole. No accessor executes during validation. The profile driver calls compileWhole, optimizeMid and nativeCalls once per build.

## Step 8 — Use the position on terminal keyed reads

The ownership commit was `3f63208`. I added a data-only read to the position rule and preserved the original bailout state on failure.

### Prompt Context

See Step 5 for the implementation request. This step continues CTK-JS-042.

### What I did

IterationLoadData checks the current descriptor and calls LoadField only for a matching data field. Its hole result resumes the generic operation at the same state. A returning read uses the same data helper and its usual JSGetKeyed fallback.

### Why

The earlier selector could optimize returning reads alone. At @66 a getter returning to optimized code would invalidate facts already reused by load elimination.

### What worked

`node --conditions=ctk-source --test apps/js/test/map-effects.test.ts` and the scoped apps/js type check passed. `batch bash "$T/scripts/07-iteration.sh" positions` matched Node at 289,469,858 instructions, down 8,770,742. All 13,542 dynamic @66 reads entered IterationLoadData. No @56 CallFunction edge remains in this run.

### What didn't work

No new compilation or execution failure. The extra layer on returning reads increased inclusive instructions at createElement@107 from 1,233,936 to 1,374,648. Its total remains below the cost of a generic read.

### What I learned

Avoiding the @66 exit lets @56 stay specialized on the next iteration. Costs of the two passes interact.

### What was tricky to build

The same graph read has different continuations. Projection consults keyedBailout and allowsReturningCall, and lowering passes the original state to bailIf. The test checks that exact value.

### What warrants a second pair of eyes

Inspect live storage at LoadField, especially a generalized number, and exception propagation after the generic resume.

### What should be done in the future

Change snapshot consumers together, then see which redundant checks can share a guard.

### Code review instructions

Review iteration_load in tjs.ts and whole.ts, the RTQ helper and map-effects.test.ts.

### Technical details

The one-shot comparison uses the same six-render source, profile and Node oracle. The instruction delta includes all indirect control flow effects.

## Step 9 — Use the original map as a dense snapshot

After `a5c4646` I migrated private enumeration lists and all their consumers together. A saved map serves as an ordered list only when every descriptor contributes one enumerable string.

### Prompt Context

See Step 5 for the implementation request. This step continues CTK-JS-042.

### What I did

Added a traversal of SSA uses including forwarded arguments, loops and implicit bailout edges. Escaping lists keep their original array. IterationNext reads a key from the saved map and checks live presence on a changed receiver. Filtered or inherited cases keep an array. Audited descriptor writers in maps.rtq and prototype changes in objectlib.rtq.

### Why

Keeping the original names prevents mutation from adding new visits. Map transitions copy or replace the descriptor sequence. In-place changes to field representation or mutability do not affect the saved names.

### What worked

`batch bash "$T/scripts/07-iteration.sh" snapshot` produced 277,719,188 instructions. AllocateJSArray calls dropped from 34,807 to 16,411 and the 32,814 next calls cost 1,771,956 inclusive instructions. The native test filtered by `profiled iterations` matched Node, including a deletion, insertion, field generalization and getter. The escape case in map-effects.test.ts and the scoped type check passed.

### What didn't work

The first scoped tsc run reported `iteration.ts(56,56): error TS7006: Parameter 'v' implicitly has an 'any' type` and the same at column 59 for i. I annotated the edge argument traversal. Training printed `first=tagged last=9  1` to the test output. I gave that recorder the quiet console used in profile.test.ts.

### What I learned

All 18,396 dynamic enumerations avoided a fresh array on this run. No extra GC metadata was necessary since a tagged map already has a collector layout.

### What was tricky to build

An optimized read can resume in a generic loop with its old snapshot still live. A bailout_state transports values outside ordinary control edges. The proof follows its named block and matching argument slots. An opaque OSR call causes a conservative rejection.

### What warrants a second pair of eyes

Review the traversal and check that no future map edit changes descriptor order or enumerable bits in place.

### What should be done in the future

Share the ownership guard with downstream reads only across proven safe intervals.

### Code review instructions

Inspect snapshotUsers in iteration.ts, IterationNext and OwnEnumerationKeys in keys.rtq, and the escaping-list and mutation tests.

### Technical details

A normal key array uses the original ForInNext. A dense map uses the same PresentKey on a changed receiver. Both lengths are tagged small integers.

## Step 10 — Share a descriptor proof across safe control flow

After `a5966c4` I separated the ownership proof from the JavaScript boolean. A successful checked descriptor can feed LoadField directly. The slow arm carries a hole even when the actual call returns true.

### Prompt Context

See Step 5 for the implementation request. This step continues CTK-JS-042.

### What I did

Added explicit proof operands and made the miss continuation part of iteration_load. Removed the two redundant RTQ read wrappers. The frontend uses maps.ts to check intervening effects and walks only single-predecessor paths, stopping at joins, implicit resumes and calls. Added sharing and clobber tests.

### Why

The ownership check already established the descriptor. A successful JavaScript call might have modified it. Separating the proof from the result is what makes reuse safe.

### What worked

`batch bash "$T/scripts/07-iteration.sh" shared` matched Node and counted 275,305,212 instructions. At @66 and @107, 13,542 and 10,824 calls respectively now go straight to LoadField. The updated map-effects tests and scoped tsc passed. The strengthened profile test passed on the hot fixture.

### What didn't work

The first `--test-name-pattern 'profiled iterations|evaluated method'` run failed at `ssr-enumeration.test.ts:198` on `assert.ok(p.tjs.fns.some(f => f.values().some(v => String(v.kind) === 'iteration_load' && v.attrs.bail)))`. A probe `batch env … node --conditions=ctk-source "$T/scripts/work/probe.ts"` found a keyed_load with no bail attribute. Training had only two key reads. I used HOT from narrow.ts to make training reach the existing speculation threshold. An optional sed edit of that scratch probe failed with ``sed: -e expression #1, char 57: unterminated `s' command`` when the shell interpreted a backtick. The source test had already been edited correctly and I reran it directly.

### What I learned

The previous check for a helper symbol could pass on a returning read alone. The new test inspects the actual TJS operation. The 2,413,976 instruction decrease includes both guard reuse and the change from wrappers to direct lowering.

### What was tricky to build

An unmodified snapshot cannot certify that a Double field has kept its representation over a store. The proof only crosses neutral operations and boolean or strict tests. The control-flow walker also stops at implicit resume targets, a conservative refinement after the measurement.

### What warrants a second pair of eyes

Inspect the miss case when a replacement method mutates the object and returns true. Confirm that the original arguments are still used.

### What should be done in the future

Specialize the layout check using the original dense snapshot and compare it against this build. Isolate the effect of sharing on the final lowering.

### Code review instructions

Read availableField, preservesFieldLayout and the proof and load arms in whole.ts. Inspect the false-positive test from Step 9 using the new TJS assertion.

### Technical details

The training profile at slot 11 of pushStartGenericElement records m190, m191, m192 and m193 with counts 538, 300, 300 and 4. createElement slot 11 is megamorphic. No single profiled map is representative at both sites.

## Step 11 — Specialize stable layouts with the saved map

The guarded read implementation from `d35f7ab` leaves one check at the ownership call. I used the original map captured during enumeration to specialize this check without picking one of the four observed maps. I retained the local checked path for changed layouts.

During final review the user also asked about published main. I fetched its remote-tracking reference and compared the branch without publishing anything.

### Prompt Context

See Step 5 for the implementation request.

**Additional user prompt (verbatim)**

> should we open a PR at some point, how far are we from published main by now?

**Assistant interpretation** Compare against the current remote branch and recommend a review strategy. Keep the working branch local.

### What I did

The stable rule binds the original list and position to the actual next operation. Dense snapshot formation now verifies that every descriptor is a string data field. IterationStableField compares the current map to the saved map and reloads the current details. On failure it returns to the existing descriptor check. I separated extraction from projection, clarified operand names, restored the ordinary RuntimeModule initializer and added a test for a replacement method that deletes the value and returns true.

### Why

The training profile is polymorphic at one target and megamorphic at the other. The runtime already holds an exact map for the current iteration. Using its identity avoids a predicted layout, an extra map cell and a second continuation.

### What worked

`batch bash "$T/scripts/07-iteration.sh" stable` produced 274,540,922 instructions with 28,014 IterationStableField calls and the Node output. `TK_CHECKS=1 node --conditions=ctk-source --test apps/js/test/map-effects.test.ts` passed. `batch env … node node_modules/typescript/bin/tsc -p apps/js --pretty false` passed. `batch env … node --conditions=ctk-source --stack-size=4000 --test --test-concurrency=1 apps/js/test/map-effects.test.ts apps/js/test/ssr-enumeration.test.ts` passed 13 tests with 0 failures in 44.84 seconds. The environment prefix is recorded in Step 5.

### What didn't work

No new failure in the layout rule or native tests. The stable helper required a slightly more expensive snapshot. SSREnumerate inclusive instructions rose from 4,201,828 to 4,300,270. Net process work still fell by 764,290 instructions.

### What I learned

`git fetch --no-tags origin main:refs/remotes/origin/main` succeeded. At `d35f7ab`, `git rev-list --left-right --count origin/main...HEAD` returned 0 and 64. The remote tip is `3d99208`, also the merge base, so every published commit is already included. Local main has a different history.

### What was tricky to build

The map can retain its identity while a Double field becomes Tagged. I deliberately reload descriptor details. The key may have been skipped if the receiver changed between next and the call, so an undefined key cannot use the direct proof.

### What warrants a second pair of eyes

Review the proof at the runtime boundary. Only an original, certified list tied to the same ForInNext supplies the sixth operand. A generic list takes the checked path.

### What should be done in the future

Finish the report and leave any PR creation or coordinator checks to a separately authorized step.

### Code review instructions

Read the stable rule in iteration.ts, OwnEnumerationKeys in keys.rtq and IterationStableField in ssr-indexed.rtq. Check the matching saved operand assertion in map-effects.test.ts.

### Technical details

The measured build preceded a naming and extraction cleanup, the equivalent class-field initializer for Mid and an extra test. The final scoped tests and type check include that cleanup. No further repeated profile was requested.

## Step 12 — Isolate guard reuse and record the combined result

Commit `4c5da8d` contains the stable layout change and final code review cleanup. I compared a private compiler copy with guard reuse disabled against the combined build and reconciled the measured rows with the committed evidence.

### Prompt Context

See Step 5 for the implementation request. This step continues CTK-JS-042.

### What I did

I added scripts/08-unshared.sh, retained the unshared native record and wrote design-doc/02. I updated the index and linked the historical guide to the production results. The report includes the review partition and the separation between default and optional behavior.

### Why

The first guard-sharing comparison also removed two helper wrappers. It could not distinguish the simplification of lowering from the benefit of a reused field proof.

### What worked

The directory probe `mktemp -d "$T/scripts/work/dir-probe.XXXXXX"` created a unique directory in the ticket. `batch bash "$T/scripts/08-unshared.sh"` matched Node at 276,513,764 instructions, 1,972,842 above the combined 274,540,922. The original build used 322,947,891. The isolated copy leaves all other optimizations intact. All 33 relative links across the index and both documents resolved.

### What didn't work

The first document check `python3 - "$T" "$R" "$L"` raised `AssertionError` on line 35 after the links passed. I had reused the report variable for the diary. The corrected `python3 - "$T" "$R"` verified all eight recorded rows, consecutive differences, total reduction, optional-path reduction and the isolated sharing result against the label-specific JSON files.

### What I learned

The combined reduction is 48,406,969 instructions, 14.99%. The production IC independently removed 19,840,597. The measured iteration policy removed an additional 28,566,372. Net process results account for the effect on generic resumptions and allocation. The measurements establish no new timing ratio.

### What was tricky to build

The profile driver includes the cost of its work in its own peak RSS. The native objects include call-site symbols. I kept both columns distinct from production renderer memory and ordinary binary size. The original profile and pilot scripts belong to their historical compiler revisions.

### What warrants a second pair of eyes

Check the default IC, optional migration and the 11 older shared-package paths independently. The focused test run is not a coordinator verdict. The branch remains local.

### What should be done in the future

Coordinate the PR split and the scheduled Node comparison when requested. No gate, timing request or push was made.

### Code review instructions

Read design-doc/02 alongside sources/stable.json and sources/unshared.json. For a fresh comparison run `batch bash "$T/scripts/07-iteration.sh" review`. For the history use `git log --oneline origin/main..HEAD`.

### Technical details

At the final code revision the non-ticket diff against published main was 45 paths, 1,962 additions and 249 deletions. One file disappeared from the review count when the unused JS runtime-module injection was fully removed. This final checkpoint changes only ticket records and reproducibility scripts.

After closing the ticket, `docmgr doctor --ticket CTK-JS-042 --stale-after 30` reported `Missing related file entry` for `repo://apps/js/src/ssr-indexed.ts`. I used `docmgr doc relate` to replace that metadata with the new iteration.ts path. The repeated doctor check passed. Historical line references in the original guide still refer to its stated revision.
