---
Title: Native calling convention design and implementation diary
Ticket: CTK-CL-PERF-10
Status: active
Topics:
    - testing
    - tooling
DocType: log
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: Work log for native calls and checked suspension.
LastUpdated: 2026-12-16T15:14:04.863739764-05:00
WhatFor: Record experiments, implementation decisions and verification.
WhenToUse: Before resuming the calling convention work.
---

# Native calling convention design and implementation diary

## Step 1: Find the cost of a first service and select the ownership boundary

The branch `ctk/cl-perf-10` starts at `23216db`. I traced one recursive call through code selection, generated execution, publication into the machine, root discovery and nonlocal recovery. I reanalysed the completed PERF-07 campaign before choosing a mechanism.

### Prompt Context

**User prompt (verbatim)**

> ok, create the tickets, for each Create  a detailed analysis / design / implementation guide that is for a new intern, explaining all the parts of the system needed to understand what it is, with prose paragraphs and bullet point sand pseudocode and diagrams and api references and file references. It should be very clear and technical. Store in the ticket and the nupload to remarkable.
>
> Adjust when and if needed and update the design docs accordingly.
>
> Then work on them, in parallel if appropriate, and after each big milestone,  write a detailed project report for the obsidian vault as a deep dive technical analysis blog post using a textbook writing style (no analogies, see skill).
>  Commit and push the bsidian vault when done (go-go-parc vault).

**Assistant interpretation**

Create and deliver the PERF-10 design, then qualify an implementation against the common compiler and application evidence. Coordinate overlapping native work with PERF-09 and PERF-11.

**Inferred user intent**

Make ordinary calls between compiled programs less expensive while preserving Lisp identity, multiple values and the debugger's view.

### What I did

- Confirmed the worktree, branch and docmgr root. Created this ticket with topics testing and tooling, a guide, this diary and the work list.
- Read the kit's API guidance, the native stack plan, machine activation code, frame and window contracts, tests, and the previous leaf and stack evidence. The timing adapter calls PERF-04's existing receipt checker with PERF-07's workload and the original measured rows.
- Discussed design boundaries with the parent and concurrent workers. PERF-09 owns primitive lowering and argument projections. PERF-11 owns application selection. This work owns suspended state, admission and continuation transfer.

### Why

Copying more peer bodies into a root would address selected calls but would still rebuild every waiting caller at the first runtime request. A checked return entry can serve both ordinary leaf services and a separately linked program. The Run interface already serves a single synchronous entry over a bounded word window.

### What worked

The local `docmgr status --summary-only` probe identified the independent ticket tree. `npm install --offline --ignore-scripts --no-audit --no-fund` installed 40 packages, leaving only the new ticket in `git status --short`. The offline [paired table](../sources/01-depth.tsv) revalidates four orders of `r11047`. Relative to depth zero, the first read adds 4.69 microseconds per waiting caller at depth 16 and 4.23 at 64. The second read changes that slope by −0.03 and −0.05 microseconds. Neither observation is a measurement of the new implementation.

### What didn't work

`ls -ld node_modules` reported `ls: cannot access 'node_modules': No such file or directory` in this new worktree. The offline workspace installation above resolved this. No production tests were run in this design step.

### What I learned

`Machine.adopt` constructs every waiting frame, then allocates block identities. The next ordinary service follows the exact machine protocol. The words and tags needed for roots exist before that expansion in the generated records. The cost contrast includes real primitive execution and all work on the way back.

### What was tricky to build

The same executable can be reentered through a debugger and can be shared by several aliases. A pending caller must either own its storage exclusively or already be an ordinary frame. Merely caching a pointer to the last transfer would violate that property.

### What warrants a second pair of eyes

A compact caller keeps a packet prefix while a pending callee owns its inputs. Review roots at both an allocating service and the moment a successful result crosses the boundary. A declined service before execution differs from a completed service whose result no longer fits.

### What should be done in the future

Complete the intern guide, review the compact data flow and share it with the coordinator for delivery. Revisit the order after PERF-08 reports observed calls.

### Code review instructions

Read [the depth analysis](../scripts/01-depth.py) against [PERF-07's checked workload](../../CTK-CL-PERF-07--performance-retrospective-and-release-qualification/scripts/24-boundary.py). Review `packStack`, `publishStack`, `emitStack` and `Machine.adopt` in order.

### Technical details

```sh
pwd
git status --branch --short
git rev-parse --short HEAD
docmgr status --summary-only
docmgr ticket create --ticket CTK-CL-PERF-10 --title 'Shared native calls and precise Common Lisp suspension' --topics testing,tooling
docmgr doc add --ticket CTK-CL-PERF-10 --doc-type design-doc --title 'A calling convention for compiled Lisp modules and precise suspension'
docmgr doc add --ticket CTK-CL-PERF-10 --doc-type log --title 'Native calling convention design and implementation diary'
ls -ld node_modules
npm install --offline --ignore-scripts --no-audit --no-fund
python3 -B ttmp/2026/12/16/CTK-CL-PERF-10--shared-native-calls-and-precise-common-lisp-suspension/scripts/01-depth.py > ttmp/2026/12/16/CTK-CL-PERF-10--shared-native-calls-and-precise-common-lisp-suspension/sources/01-depth.tsv
```

All commands used `/tmp/ctk-perf10-conventions`. The analysis only parsed earlier timing evidence. I left the producer and all checked inputs untouched.

## Step 2: Revise the entry contract after the application census

I reviewed the first design against the source and the application profile. The profile changes the supported inputs. A name-only entry scheme cannot reach the reported anonymous functions. I revised the guide before requesting delivery.

### Prompt Context

**User prompt**

See Step 1.

**Assistant interpretation**

Use new evidence as it arrives and keep a detailed guide with the ticket. The coordinator owns the reMarkable bundle and later vault report.

**Inferred user intent**

Make performance work explainable and testable on existing programs as well as isolated recursive functions.

### What I did

- Wrote the guide from the source forms to generated fields, return points, admission, collection, fault publication and qualification.
- Checked the PERF-08 report for Gate `r11137` and compared `Machine.invoke` with `native-flow.ts`. Chose a value-based `FUNCALL` transfer in addition to calls by name.
- Reviewed the guide as a new reader and corrected the capture and scope contract. Filled the index and related source metadata. Confirmed the public entry points in the application exports and Mid guide.

### Why

The two most active anonymous functions in `repetition-closures.lisp` account for 18,936 of 50,388 VM instructions. `FUNCALL` is a common host operation, accounting for 1,234 of 5,989. These counts motivate the shape of a prototype. They do not say how much it will save.

### What worked

The guide is 7,745 words by `wc -w`. The metadata doctor passed. Every local Markdown destination in the guide, index, diary and ticket README existed. Re-reading the archived data reproduced the paired table exactly. PERF-09 agreed to exclude ordinary-only heap projections from stack entry. PERF-11 owns the activation policy. I will check the installed executable and pending state at the time of a compact transfer.

### What didn't work

The first conceptual design excluded every unnamed function. The PERF-08 results demonstrated that limitation before implementation. No production test was requested or executed in this step.

### What I learned

`Machine.invoke` stores captures in `slots` and starts `locals` empty. `native-flow.ts` starts the active slot sequence with the captures. Existing `adopt` can conflate the two because it assumes a closure with no captures. Preserve the distinction when we expose a closure from its packed segment.

### What was tricky to build

Scope depths count binding introductions in the current function. A capture must stay in the active slot map without being discarded when a nested scope closes. An evaluated closure is a value. A previously evaluated value can outlive the replacement of a global binding.

### What warrants a second pair of eyes

The review before editing recorded the following findings.

Reader review before revision. The draft explains a recursive service, then moves directly from direct symbol linkage to a private stack layout. That leaves the most common entry form in the new campaign unexplained. Show the measured anonymous closure rows and a complete FUNCALL example. Specify when multiple closures can share code, which object guards a call, how captured lexical slots and aliased cells survive suspension, how ordinary frame local counts exclude captures, what happens when a function is redefined and how to test this. Distinguish guest captures from collector roots. Describe incremental qualification and memory risks of widening entry. Correct the language about GC registration callbacks. Include instruction and capture bookkeeping in the review matrix. Keep services with callbacks out of the admission path.

### What should be done in the future

Request delivery of the guide, then implement and qualify a shared return path. Measure the number of eligible calls reaching a generated entry before making any inference about the application.

### Code review instructions

Read sections 2.1, 3.3, 4.3 and 5 of the guide. Follow the two `offset-reader` closures through `Machine.invoke`, `nativeFlow` and `Machine.adopt`. Compare the paired contrasts to the older campaign before reading forecasts.

### Technical details

```sh
set -e
docmgr task check --ticket CTK-CL-PERF-10 --id 4r4e
docmgr changelog update --ticket CTK-CL-PERF-10 --entry 'Document checked native continuations, archive paired service contrasts and include dynamic closure entry from Gate r11137.'
set -e
docmgr doctor --ticket CTK-CL-PERF-10 --stale-after 30
ticket=ttmp/2026/12/16/CTK-CL-PERF-10--shared-native-calls-and-precise-common-lisp-suspension
for f in "$ticket"/{index,README}.md "$ticket"/{design-doc,log}/*.md; do
  rg -o --no-filename --replace '$1' '\]\(([^)# ]+)\)' "$f" | while read -r link; do
    test -f "$(dirname "$f")/$link" || { echo "missing $f $link"; exit 1; }
  done
done
python3 -B "$ticket"/scripts/01-depth.py | cmp "$ticket"/sources/01-depth.tsv -
wc -w "$ticket"/design-doc/*.md
```

All changes in this step are scoped to this ticket. The receipt remains in the PERF-08 ticket and is identified by its exact relative location in the guide.

## Step 3: Return into one verified destination from services and compiled closures

Guide commit `96eed08` was delivered by the coordinator to `/ai/2026/12/16/Compiler-Toolkit/Common-Lisp/Performance/CTK-CL-PERF-10 Native calls and suspension.pdf`. I began implementation after that confirmation. The first complete route now handles compiled peers, closure calls and selected host services.

### Prompt Context

**User prompt**

See Step 1.

**Assistant interpretation**

Preserve source language behavior as the criterion and measure the actual route through generated code. Keep the existing opt-in Native.stack policy and bound its entire live invocation.

**Inferred user intent**

The pressure program depends on closures and first-class values. A faster recursive sum alone would not answer the original application question.

### What I did

- Reused `Native.extend`, stack planning, checked Mid windows and machine installation. Local pushes and returns stay in one array. The new dispatcher lends independent bindings, checks current executable ownership, rejects cycles and communicates by evaluated words.
- Added current closure lookup, canonical checked runtime procedures, one continuation destination per eligible call, and safe observation after collection or a fault. One walker identifies active words and can construct ordinary frames. Ordinary returns inspect only the stop.
- Extended activation planning to fixed-arity anonymous and captured closures. The self-call identity proof is local to a push. Global rebinding can no longer reject the actual root solely because its name is missing.
- Added three checks on each of the two existing adapters for exact invocations, real linked calls and two environments sharing one code index. Added a ticket-local narrowed suite including the workspace TypeScript check.

### Why

An activation belongs to a particular invocation. Its code can be shared across many closures. Passing the current environment into a verified return site preserves that distinction and isolates the ABI from deployment selection.

### What worked

Gate [r11163](../sources/03-mode.txt) ran 26 tests in each checks mode on both uu and bling. The depth-sixteen pair of reads used three generated invocations and one published frame. The two-value call crossed into a second linked unit and returned into two recursive callers. Reversing the order of two closures after collection preserved the correct offsets.

### What didn't work

Gate [r11155](../sources/02-smoke.txt) reported `checks-off 20 (6 failed)` on each host and `native delivers successive host results without expanding suspended callers: <string>:52: expected a function`. See the [failure extract](../sources/02-failure.txt). I had stored the continuation in `header.pc`. The ordinary entry switch consumes this field before stack dispatch. I moved the mode to `layout.enabled` and left the ordinary entry PC at zero. The same tests passed.

`npm run -s gate -- plan test --base 23216db --suites cl/continuations` initially reported `error: unable to create temporary file: Read-only file system` when Gate prepared a temporary Git index. The approval review for a plan retry timed out. I submitted the test through the authorized remote client and its printed plan confirmed both hosts. `rg -n '--no-supersede|--arch' -- tools/gate/docs/user-guide.md` reported `rg: unrecognized flag --no-supersede|--arch`. Moving `--` before the pattern fixed it. `git ls-files .gate.d/*local*` produced `zsh:1: no matches found: .gate.d/*local*` before the local ticket link existed. The link command then installed the intended file.

### What I learned

The generated dispatch order matters. Entry zero reaches stack dispatch, and the reserved stack mode selects fresh entry or a dense, checked continuation. A service stop can already be carrying an exact result if collection invalidated the prior proof.

### What was tricky to build

Private storage is per binding, including one local window partition within a larger group. A single independent call cannot silently borrow extra stack space or reenter a currently leased array. Completed child values wider than the caller's capacity must leave the child's own `done` intact for the ordinary machine.

### What warrants a second pair of eyes

Check the exact root sequence on allocation and the distinct paths for a rejected call, successful collection and an already thrown fault. A direct producer broadening the caller's packet requirements deserves explicit coverage. Verify that ordinary projection-only guards from PERF-09 suppress stack planning when combined.

### What should be done in the future

Exercise pressure, observable failures, controls, restoration, replacement, tracing, repeated leases and budget limits. Measure the controlled contrast and actual application calls on a checked build. Revisit the cost of compiling incoming-only layouts for many anonymous functions.

### Code review instructions

Read `native-stack.ts`, `native-stack-mid.ts`, `native-continuation.ts`, `Machine.adopt` and `Machine.drive` in order. Review the three cases added at the end of `native-stack.test.ts` and compare the two receipts.

### Technical details

```sh
npm run -s gate -- link ttmp/2026/12/16/CTK-CL-PERF-10--shared-native-calls-and-precise-common-lisp-suspension/gate
npm run -s gate -- plan test --base 23216db --suites cl/continuations
tmux new-session -d -s perf10-02-smoke -c /tmp/ctk-perf10-conventions 'ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate test --base 23216db --suites cl/continuations --no-supersede > ttmp/2026/12/16/CTK-CL-PERF-10--shared-native-calls-and-precise-common-lisp-suspension/sources/02-smoke.txt 2>&1'
ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate log r11155 cl/continuations@x64 > ttmp/2026/12/16/CTK-CL-PERF-10--shared-native-calls-and-precise-common-lisp-suspension/sources/02-failure.txt 2>&1
tmux new-session -d -s perf10-03-mode -c /tmp/ctk-perf10-conventions 'ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate test --base 23216db --suites cl/continuations --no-supersede > ttmp/2026/12/16/CTK-CL-PERF-10--shared-native-calls-and-precise-common-lisp-suspension/sources/03-mode.txt 2>&1'
set -e
sed -i 's/[ \t]*$//' ttmp/2026/12/16/CTK-CL-PERF-10--shared-native-calls-and-precise-common-lisp-suspension/sources/02-failure.txt
docmgr changelog update --ticket CTK-CL-PERF-10 --entry 'Implement packed continuations, linked peers and actual captured closures. Gate r11163 passed the first 26 native and WebAssembly cases in each check mode on both architectures.'
docmgr doc relate --doc ttmp/2026/12/16/CTK-CL-PERF-10--shared-native-calls-and-precise-common-lisp-suspension/design-doc/01-a-calling-convention-for-compiled-lisp-modules-and-precise-suspension.md --file-note '/tmp/ctk-perf10-conventions/apps/common-lisp/src/world/native-continuation.ts:Transfer through independently bound windows and defer suspension until needed' --file-note '/tmp/ctk-perf10-conventions/apps/common-lisp/test/native-stack.test.ts:Compare packets and exact generated execution paths'
git diff --check
```

The failure extract had the terminal's trailing padding removed. Gate reported a scheduler source revision different from this worktree and accepted both jobs. Neither request was a full checkpoint.

## Step 4: Protect deployment ownership and force real pressure through compact frames

Implementation commit `7da8a3c` introduced the first working path. The next step was to make both kinds of suspension fail visibly when a condition, a changed definition or an exhausted resource needs a real machine frame.

### Prompt Context

**User prompt**

See Step 1.

**Assistant interpretation**

Validate independently linked calls, actual closures and safepoint publication across deployment paths. Use the same pressure and debugger mechanisms applications already use.

**Inferred user intent**

Make the runtime preserve effects and function ownership for real programs even when optimization cannot continue.

### What I did

- Marked units installed without a deployment as bytecode-only. A planned deployment, including one not selected yet, can own a separate entry. The initial lookup cannot silently copy a future peer.
- Added restored group, cyclic lease, empty packet, wide result, deferred activation, observer, retained closure, bound cell, mutable capture, debugger and dynamic restart cases. Both adapters run each engine-sensitive case.
- Triggered an actual collection at the second pair operation with the first pair live only in the packed caller. Tested the storage refusal at the same boundary as `storage-pressure.test.ts`, using that fixture's existing capacity and reservation helpers.

### Why

At image installation the machine knows all symbol definitions before the first linker has finished. The absence of an executable can represent a future group member. A pending selector may require an actual call before deciding whether to compile.

### What worked

[Gate r11174](../sources/04-pressure.txt) passed 50 tests in both modes and on both hosts. A peer that forces collection retained the caller's pair and executed exactly two pair operations total. The pressure case made one service attempt, recorded one original fault and recovered the original storage condition after one cleanup. The traced alias delivered the two expected events, and releasing the last old reference allowed code retirement.

### What didn't work

The new runtime tests passed on their first submission. In preparatory inspection, `cat ttmp/2026/12/16/CTK-CL-PERF-07--performance-retrospective-and-release-qualification/scripts/24-timed.sh` reported `No such file or directory`. The script is `24-timing.sh`. `rg -n '(BATCH|batch|functions|case)' ttmp/2026/12/15/CTK-CL-016--general-common-lisp-native-compilation/scripts/41-sbcl* ttmp/2026/12/15/CTK-CL-015*/scripts/47-sbcl*` failed to expand the first glob. The CL-016 measurement driver reuses `47-sbcl.lisp` from CL-015.

### What I learned

The service collector can be triggered exactly when a generated value exists in a packed parent. Merely calling `heap.collect()` between independent requests cannot establish that property.

### What was tricky to build

Permitting only bytecode-only peers to be copied resolves both lazy installation and forward references during grouped restoration. A plan that eventually declines selection remains conservative. The associated capability is one Boolean. No execution policy or compiler object is retained in an otherwise cold bytecode unit.

### What warrants a second pair of eyes

Check how the first activation is rebuilt with `f.locals` excluding its captures and compare the two result-width cases. When merging with PERF-11, preserve the bytecode-only fact on registration and the deployment policy's pool ordinal.

### What should be done in the future

Merge the existing research helpers at `dff0225`, profile the actual restored application and perform the paired leaf and cross-unit experiment. Record code size, compiler work, fallback and collection costs. The annotated controls still apply.

### Code review instructions

Start in `native-stack.test.ts` with the two tests outside the adapter loop. Compare the bounded pressure test to its sibling fixture. Review Machine.register and Linkage.resolve for the conservative status bit.

### Technical details

```sh
tmux new-session -d -s perf10-04-pressure -c /tmp/ctk-perf10-conventions 'ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate test --base 23216db --suites cl/continuations --no-supersede > ttmp/2026/12/16/CTK-CL-PERF-10--shared-native-calls-and-precise-common-lisp-suspension/sources/04-pressure.txt 2>&1'
set -e
docmgr task check --ticket CTK-CL-PERF-10 --id vwms,rpep,6ko1
docmgr changelog update --ticket CTK-CL-PERF-10 --entry 'Protect restored and deferred ownership from copying. Gate r11174 passed 50 tests per mode and host including finalizers, storage refusal and nonlocal control.'
git diff --check
```

I changed the changelog term “finalizers” to “code retirement” for precision. An independent status for extra coverage is recorded in the task list. Release qualification is still the coordinator's responsibility.

## Step 5: Measure use before combining native operation changes

Commit `c812e39` records the pressure cases. Merge `0c7c82d` brought in the coordinator's verified service and profile helpers at `dff0225`. I used these to check the actual resolved transfer counts separately from the new character and array work.

### Prompt Context

**User prompt**

See Step 1.

**Assistant interpretation**

Compare the original controlled experiments to real linked, captured and opaque leaves. Verify the restored service without assuming that any planned call reaches its fast path.

**Inferred user intent**

Test changes under the application conditions that motivated optimization. Expose negative results before changing more code.

### What I did

- Added a seven-leaf paired driver with the original four controls, one two-value callee in a separate unit, one dynamic call to a closure and one unapproved service. Each case computes an independently checked sum at all four original depths. The same CTK and SBCL workers and calibration policy are used.
- Reused the saved report service and selected the application plus the three measured source locations from PERF-08. A check-only wrapper runs around the actual stored executable, preserving its link identity. It reports each observed stop and the measured path.
- Registered separate ticket suites for CTK, SBCL and the saved application. Prepared scripts for paired process timing and verification.

### Why

The baseline PERF-07 stack study saw little real use. Anonymous closure admission moves that boundary, but it cannot by itself make an unsupported instruction compact.

### What worked

Gate [r11193](../sources/05-path.txt) passed all five demands. CTK and the application passed on both architectures. The SBCL reference passed on uu. The [controlled audit](../sources/05-controls.txt) checked 28 paths per CTK configuration.

### What didn't work

The [first application probe](../sources/06-probe.txt) showed 702 packed entries and 12 cross-unit calls in two reports. No external call returned through a packed continuation. There were 714 expanded frames. The top three measured source locations stopped at `CHAR=`, `CHAR<=` or `global`. Ordinary generated invocations were 4,544 and the stack trial used 4,214. Both retained 11 links. Stack code occupied 368,304 bytes against 351,920 ordinary. These are checked counts, not elapsed time measurements.

### What I learned

The first code that prevents continuation is often a value read. Restored regular expression helpers use current dynamic bindings as well as lexical captures. The pair of compiled programs in the controlled trial is a positive control for work that was absent in the real request.

### What was tricky to build

The trial must preserve live entry capabilities. An ordinary request observer disables compact code. The verification path counts candidate plans at selection time and wraps the actual receiver's resume method for invocation evidence. The timed path uses neither action.

### What warrants a second pair of eyes

Review the exact source offsets, the no-replay assertions for allocation after collection and the marked difference between compact stack calls and ordinary host requests. The selected source files rely on the pinned image from CL-017.

### What should be done in the future

Run the independent timings on uu, integrate the reviewed PERF-09 work and repeat the application check. Investigate the dynamic binding stops and avoid unnecessary layout work for code that must immediately request an ordinary operation.

### Code review instructions

Start with `05-returns.lisp`, `05-paired.py` and `06-service.mjs`. Verify that `06-app.py` reuses the same image producer and checks input digests before and after a process. The corresponding Gate verdict lists each architecture.

### Technical details

```sh
git merge --no-edit dff0225
npm run -s gate -- link ttmp/2026/12/16/CTK-CL-PERF-10--shared-native-calls-and-precise-common-lisp-suspension/gate
tmux new-session -d -s perf10-05-path -c /tmp/ctk-perf10-conventions 'ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate test --base 23216db --suites cl/return-check,cl/return-reference,cl/return-app --no-supersede > ttmp/2026/12/16/CTK-CL-PERF-10--shared-native-calls-and-precise-common-lisp-suspension/sources/05-path.txt 2>&1'
ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate log r11193 cl/return-check@x64 > ttmp/2026/12/16/CTK-CL-PERF-10--shared-native-calls-and-precise-common-lisp-suspension/sources/05-controls.txt 2>&1
ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate log r11193 cl/return-app@x64 > ttmp/2026/12/16/CTK-CL-PERF-10--shared-native-calls-and-precise-common-lisp-suspension/sources/06-probe.txt 2>&1
```

The service and compiler experiments use different worker lifetimes. The paired worker reports the cost to load definitions and the service worker times requests after restore. Keep those observations separate.

## Step 6: Use the measured application stops to narrow planning and admit structure reads

Commit `2144ea8` defined the first paired measurement. I submitted both timing campaigns and merged PERF-09's guarded reads and character handling in `2805361`. That comparison showed two separate problems. Many plans could never reach an admitted continuation. The linked status-reader path reached a legitimate structure read that the machine could already perform safely.

### Prompt Context

**User prompt**

See Step 1.

**Assistant interpretation**

Keep independent measurements identifiable, combine the two native changes and revise based on the actual call graph. Handle redefinition and invalidation under real stack and collector pressure.

**Inferred user intent**

Improve useful work per request while retaining ordinary behavior for every observable operation.

### What I did

- Ran the isolated campaigns [r11205](../sources/clperf10-returns.log) and [r11207](../sources/clperf10-app.log). Reverified both receipts offline with the shared answer audit. The labels have a plus after the commit because tmux opened its run log before the tree snapshot.
- Merged `d67287e` and retained the rule that a projected indexed read belongs to a single ordinary entry. The first combined test [r11216](../sources/08-combined.txt) passed with [no successful service resumes](../sources/08-app.txt) in two reports.
- Planned only normal edges up to definite machine-only operations. Shared the checked instruction schedule across functions in a single planning call. A root that cannot return or reach an eligible compact call receives no plan.
- Registered the existing checked `CTK:STRUCTURE-REF` procedure as a non-reentrant leaf whose error path can allocate. Added word and validity lanes for nonforcing global and dynamic bindings. Preserve an unbound dynamic shadow. The ordinary machine still owns lazy constants and unbound-variable behavior.
- Added coverage for rebinding after exhaustion, collection while a visible binding changes, tracing a structure reader through a second name and stale mutable capture reads. Included all fifteen PERF-09 checks in the ticket suite.

### Why

A single successful compact read should remove the slope associated with the number of suspended callers. A visible application effect remains expensive when expansion is semantically required. Planning many impossible calls can add code, startup and publication work even if more individual opcodes are generated.

### What worked

The [independent results](../sources/clperf10-returns.tsv) cover 1,036 records from 27 workers. The first read at depth sixteen took 8.60 µs, with a paired increase of 2.81 µs over the constant. Its increase per caller after subtracting depth zero was 0.0015 µs at sixteen and −0.0063 at sixty-four. The negative value is sampling noise. The observation control took 72.45 µs at sixteen. The VM, ordinary native and SBCL first-read medians were 94.18, 162.61 and 0.0935 µs. Linked installation measured 1,037 ms with compact stacks versus 643 ms without. Peak process memory was 337 versus 215 MiB.

[Gate r11238](../sources/09-new.txt) passed 71 checks per mode and host plus the application. [The two-report ledger](../sources/09-work.txt) records 48 successful host leaves and 12 peer calls returning into their callers. It records 62 published frames, down from 714 in the first probe. [r11246](../sources/10-binding.txt) rechecked the revised trajectory, including a mutation during collection.

### What didn't work

The initial [application campaign](../sources/clperf10-app.tsv) lost in all four order pairs. Its median penalty was 1.456 ms per request at 1,000 requests per process. All 12 cross-unit calls in the two-report probe expanded their parents. The program still needs measurement after the changes.

`git merge --no-edit d67287e` produced `CONFLICT (content): Merge conflict in apps/common-lisp/src/world/native-stack.ts`. I kept the new projection exclusion and removed only the name requirement that would exclude anonymous closures. `gate log r11216 cl/return-app@x64` initially returned `no item that has an outcome failed` while the request was still active. Repeating it after completion returned the probe.

### What I learned

Structure readers generated by `defstruct` use a standard internal procedure. Its definition still performs the representation, identity, index and type checks. The failure path through `indexFault` builds a type list, so the operation needs the same scoped provider as allocation even though an ordinary read is nonmutating.

### What was tricky to build

A deferred global can allocate when forced. A dynamic binding can intentionally shadow a bound global with no value. Pack only an existing word. The presence flag distinguishes an unbound or deferred value from the valid integer zero. After any actual collection the machine resumes the completed call, re-reading later bindings at the new point.

### What warrants a second pair of eyes

Verify all marked leaf procedures, especially their fault paths and the trust boundary for internal registrations. Inspect the supported-edge test beside the lowering switch. Confirm that replacing an original symbol or tracing an alias cannot cause an old service to execute. Review the revised dynamic workload's additional verified peer call.

### What should be done in the future

Repeat the paired timing and live service timing, then inspect whether the new use of the return path translates into a repeatable request improvement. Update the guide and run a checkpoint on the final implementation.

### Code review instructions

Read `machine.ts` at registerHost and linkage, `structures.ts` at the three-argument reader, `native-stack.ts` at the reachable walk, and the final three paired tests. Use `07-report.py` with the archived file basenames. The first artifact has a different expected global-read path from the revised artifact.

### Technical details

```sh
tmux new-session -d -s clperf10-returns -c /tmp/ctk-perf10-conventions 'PATH="/tmp/ctk-perf10-conventions/ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet:$(dirname "$(command -v node)"):/usr/local/bin:/usr/bin:/bin" OUT=/tmp/ctk-perf10-conventions/ttmp/2026/12/16/CTK-CL-PERF-10--shared-native-calls-and-precise-common-lisp-suspension/sources tools/bench/uu.sh clperf10-returns > ttmp/2026/12/16/CTK-CL-PERF-10--shared-native-calls-and-precise-common-lisp-suspension/sources/clperf10-returns.log 2>&1'
tmux new-session -d -s clperf10-app -c /tmp/ctk-perf10-conventions 'PATH="/tmp/ctk-perf10-conventions/ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet:$(dirname "$(command -v node)"):/usr/local/bin:/usr/bin:/bin" OUT=/tmp/ctk-perf10-conventions/ttmp/2026/12/16/CTK-CL-PERF-10--shared-native-calls-and-precise-common-lisp-suspension/sources tools/bench/uu.sh clperf10-app > ttmp/2026/12/16/CTK-CL-PERF-10--shared-native-calls-and-precise-common-lisp-suspension/sources/clperf10-app.log 2>&1'
git merge --no-edit d67287e
git add -- apps/common-lisp/src/world/native-stack.ts
git commit -m 'Merge native operation guards while preserving closure entry and projection bounds'
tmux new-session -d -s perf10-08-combined -c /tmp/ctk-perf10-conventions 'ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate test --base 23216db --suites cl/continuations,cl/return-app --no-supersede > ttmp/2026/12/16/CTK-CL-PERF-10--shared-native-calls-and-precise-common-lisp-suspension/sources/08-combined.txt 2>&1'
ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate log r11216 cl/return-app@x64 > ttmp/2026/12/16/CTK-CL-PERF-10--shared-native-calls-and-precise-common-lisp-suspension/sources/08-app.txt 2>&1
tmux new-session -d -s perf10-09-new -c /tmp/ctk-perf10-conventions 'ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate test --base 23216db --suites cl/continuations,cl/return-app --no-supersede > ttmp/2026/12/16/CTK-CL-PERF-10--shared-native-calls-and-precise-common-lisp-suspension/sources/09-new.txt 2>&1'
ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate log r11238 cl/return-app@x64 > ttmp/2026/12/16/CTK-CL-PERF-10--shared-native-calls-and-precise-common-lisp-suspension/sources/09-work.txt 2>&1
tmux new-session -d -s perf10-10-binding -c /tmp/ctk-perf10-conventions 'ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate test --base 23216db --suites cl/continuations,cl/return-check --no-supersede > ttmp/2026/12/16/CTK-CL-PERF-10--shared-native-calls-and-precise-common-lisp-suspension/sources/10-binding.txt 2>&1'
python3 -B ttmp/2026/12/16/CTK-CL-PERF-10--shared-native-calls-and-precise-common-lisp-suspension/scripts/07-report.py ttmp/2026/12/16/CTK-CL-PERF-10--shared-native-calls-and-precise-common-lisp-suspension/sources/clperf10-returns.jsonl > ttmp/2026/12/16/CTK-CL-PERF-10--shared-native-calls-and-precise-common-lisp-suspension/sources/clperf10-returns.tsv
python3 -B ttmp/2026/12/16/CTK-CL-PERF-10--shared-native-calls-and-precise-common-lisp-suspension/scripts/07-report.py ttmp/2026/12/16/CTK-CL-PERF-10--shared-native-calls-and-precise-common-lisp-suspension/sources/clperf10-app.jsonl > ttmp/2026/12/16/CTK-CL-PERF-10--shared-native-calls-and-precise-common-lisp-suspension/sources/clperf10-app.tsv
sed -i 's/[ \t]*$//' ttmp/2026/12/16/CTK-CL-PERF-10--shared-native-calls-and-precise-common-lisp-suspension/sources/clperf10-*.state.txt
```

State files have trailing terminal whitespace removed. Worker JSONL records and Git identities are unchanged. Timing was scheduled only by `tools/bench/uu.sh` on uu.

## Step 7: Enter lexical functions and publish captured exits through independent windows

Commit `5041306` completed the live-binding and reachable-site changes in Step 6. Two remaining questions were whether an unrelated global could obstruct a lexical entry and whether a captured exit could bypass a pending native computation safely.

### Prompt Context

**User prompt**

See Step 1.

**Assistant interpretation**

Exercise a named lexical function and a closure transferring multiple values through an enclosing block.

**Inferred user intent**

Use the profile to identify real unsupported shapes and pin down behavior when captured state becomes observable.

### What I did

Added two cases to [the native stack tests](../../../../../../apps/common-lisp/test/native-stack.test.ts) for both the native linker and WebAssembly. Raised the local suite minimum by four, documented live entry, capabilities and counters in the application README, and submitted the focused Gate event.

### Why

The earlier global proof unnecessarily constrained named lexical roots. A copied arithmetic example could pass without testing lexical identity. A nonlocal exit must return the specified packet and bypass a pending addition while protected cleanup still runs.

### What worked

[r11264](../sources/11-exits.txt) passed 75 cases per check mode on both x86-64 and AArch64. The first case called the original reader across global replacement and collection. The second used two compact reads, published the waiting closure and its caller and delivered both values through the captured exit. Cleanup ran once.

### What didn't work

No new failures in this step.

### What I learned

The lexical function can be a direct root and a selected function in another program. The original name is only relevant when proving a local generated push. A nonlocal exit has to use the ordinary control machine even if the inner reads were cheap.

### What was tricky to build

The caller deliberately adds one to the normal result. Returning through the wrong branch changes the answer. Separate counter assertions prevent silent ordinary fallback from satisfying the test.

### What warrants a second pair of eyes

Inspect lexical slot numbering and block restoration in `Machine.adopt`, particularly how a captured exit identity survives while newly entered blocks receive fresh keys.

### What should be done in the future

Finish the two integrated timing audits and the milestone checkpoint.

### Code review instructions

Compare the two new tests with the existing debugger, fault and pressure cases. Look for `choose-x` and `apply-then-add`. Read `stackRedirects` together with `stackPeers`.

### Technical details

```sh
tmux new-session -d -s perf10-11-exits -c /tmp/ctk-perf10-conventions 'ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate test --base 23216db --suites cl/continuations --no-supersede > ttmp/2026/12/16/CTK-CL-PERF-10--shared-native-calls-and-precise-common-lisp-suspension/sources/11-exits.txt 2>&1'
```

## Step 8: Measure the integrated calling convention and the cost of installation

The focused experiments in Step 7 landed in `fd03448`. The measured compiler is `5041306`, before that documentation and test addition. Both measured campaigns ran on uu through the repository timing queue. The two exact Gate trees differ because the capture files are in the ticket.

### Prompt Context

**User prompt**

See Step 1.

**Assistant interpretation**

Repeat the controlled and restored experiments with both PERF-09 and PERF-10 present, including the cost of preparing a compiled program.

**Inferred user intent**

Find the workloads for which waiting callers matter, distinguish those from a broad claim about throughput and preserve the evidence needed to make a later policy decision.

### What I did

- Submitted paired timing `r11257` ([log](../sources/clperf10-returns-integrated.log), [measurements](../sources/clperf10-returns-integrated.jsonl), [table](../sources/clperf10-returns-integrated.tsv)) and application timing `r11259` ([log](../sources/clperf10-app-integrated.log), [measurements](../sources/clperf10-app-integrated.jsonl), [table](../sources/clperf10-app-integrated.tsv)).
- Probed the archived measurement keys with Python’s `json.loads` before calculating additional quantities. The controlled rows separated startup, load, steady, retained and process observations. The restored report blocks included per-request latencies and exact indices of collection-spanning replies.
- Reused the PERF-04 audit and the PERF-07 worker summary in [the report generator](../scripts/07-report.py). Added the same installation crossover calculation that the PERF-04 command-line printer computes. That printer expects its own workload object, so this script supplies the seven current cases to the existing audit and computes only the arithmetic after it returns.
- Regenerated tables for all four historical and integrated campaigns. Kept every JSONL unchanged. Removed layout whitespace at the ends of the new timing state lines for the Git whitespace check.
- Revised [the implementation guide](../design-doc/01-a-calling-convention-for-compiled-lisp-modules-and-precise-suspension.md) with the live projection contract, return modes, call sequence, result tables, reversal and limitations. Checked task `trf2` after the analysis.

### Why

The historical first-read increment was 79.17 µs at depth sixteen. A useful measured outcome must establish whether the implementation changes how this cost scales, while also exposing any regressions in installation and real applications.

### What worked

The admitted read published one record and used two generated invocations at every depth. At sixteen it took 7.06 µs with an increment of 2.22 µs above the constant. At sixty-four the paired increment was 2.46 µs. A separate two-value peer took 12.17 µs and the captured closure through two peers took 16.66 µs at depth sixteen. The restored service completed thirty compact returns per report. The median paired wall difference was −0.244 ms across the four 1,000-report rotations. The linked image grew by one 4 KiB page.

The offline audit independently reconstructed every TSV and the pre-change contrast table. `docmgr doctor` passed and all local Markdown targets resolved.

### What didn't work

A single scan of the runtime contracts initially looked for a wrong filename. The command `rg -n "(function checked|function typeFault|function fault|type-error|typeError)" apps/common-lisp/src/world/fault.ts apps/common-lisp/src/world/primitives.ts |head -16` printed `rg: apps/common-lisp/src/world/fault.ts: No such file or directory (os error 2)`. `rg -n 'function typeFault|function fault|function integerValue' apps/common-lisp/src/world/` found `faults.ts` and `bounds.ts`.

The saved service was slower by +0.125 ms in one order. Its dynamic closure redirection counter stayed zero. Large throughput claims from either experiment would be unjustified. Installation rose from 579.42 ms for ordinary native to 943.59 ms for the stack configuration on the controlled file. Median process peak RSS rose from 228.81 to 328.93 MiB. The depth-sixteen comparison with SBCL, 0.0931 µs, still leaves a factor of about 76.

### What I learned

The first read has a nearly fixed continuation cost. A control that requires publication still costs 215.67 µs and materializes 65 frames at depth 64. VM work in the restored application is unchanged. Among eight measured workers, 11 reports per 1,000 spanned a Lisp collection and accounted for 4.39% to 4.89% of cumulative reply latency. The fraction includes the ordinary work of those replies.

### What was tricky to build

The paired increase subtracts wall times inside one rotation before taking a median. A median of two independently computed summaries is a different statistic. For the loaded controlled file the installation estimate spans 2,811 to 4,242 first-read calls versus ordinary native and 9,137 to 11,732 versus bytecode. It pays back no installation cost against SBCL on this input.

### What warrants a second pair of eyes

Confirm every result against the raw event order and the checks in `05-paired.py` and `06-app.py`. Review the stack policy against both setup expense and the observed mix of requests. The reported crossover excludes worker startup and the first response.

### What should be done in the future

Keep the policy opt-in. Complete the milestone checkpoint. The coordinator owns the release-level comparison and updated guide delivery.

### Code review instructions

Read section 8 and then the paired differences at the end of each summary. Inspect the per-worker metrics for `stackResumes` and `stackPublished`. Compare the genuine control at `LENGTH` with the active path at `CAR`. Check the count of four separate rotations before interpreting any averages.

### Technical details

```sh
tmux new-session -d -s clperf10-returns-integrated -c /tmp/ctk-perf10-conventions 'PATH="/tmp/ctk-perf10-conventions/ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet:$(dirname "$(command -v node)"):/usr/local/bin:/usr/bin:/bin" OUT=/tmp/ctk-perf10-conventions/ttmp/2026/12/16/CTK-CL-PERF-10--shared-native-calls-and-precise-common-lisp-suspension/sources tools/bench/uu.sh clperf10-returns-integrated > ttmp/2026/12/16/CTK-CL-PERF-10--shared-native-calls-and-precise-common-lisp-suspension/sources/clperf10-returns-integrated.log 2>&1'
tmux new-session -d -s clperf10-app-integrated -c /tmp/ctk-perf10-conventions 'PATH="/tmp/ctk-perf10-conventions/ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet:$(dirname "$(command -v node)"):/usr/local/bin:/usr/bin:/bin" OUT=/tmp/ctk-perf10-conventions/ttmp/2026/12/16/CTK-CL-PERF-10--shared-native-calls-and-precise-common-lisp-suspension/sources tools/bench/uu.sh clperf10-app-integrated > ttmp/2026/12/16/CTK-CL-PERF-10--shared-native-calls-and-precise-common-lisp-suspension/sources/clperf10-app-integrated.log 2>&1'
python3 -B ttmp/2026/12/16/CTK-CL-PERF-10--shared-native-calls-and-precise-common-lisp-suspension/scripts/07-report.py ttmp/2026/12/16/CTK-CL-PERF-10--shared-native-calls-and-precise-common-lisp-suspension/sources/clperf10-app-integrated.jsonl > ttmp/2026/12/16/CTK-CL-PERF-10--shared-native-calls-and-precise-common-lisp-suspension/sources/clperf10-app-integrated.tsv
python3 -B ttmp/2026/12/16/CTK-CL-PERF-10--shared-native-calls-and-precise-common-lisp-suspension/scripts/07-report.py ttmp/2026/12/16/CTK-CL-PERF-10--shared-native-calls-and-precise-common-lisp-suspension/sources/clperf10-returns-integrated.jsonl > ttmp/2026/12/16/CTK-CL-PERF-10--shared-native-calls-and-precise-common-lisp-suspension/sources/clperf10-returns-integrated.tsv
sed -i 's/[ \t]*$//' ttmp/2026/12/16/CTK-CL-PERF-10--shared-native-calls-and-precise-common-lisp-suspension/sources/clperf10-*.state.txt
set -e
ticket=ttmp/2026/12/16/CTK-CL-PERF-10--shared-native-calls-and-precise-common-lisp-suspension
for name in clperf10-returns clperf10-app clperf10-returns-integrated clperf10-app-integrated; do
  python3 -B "$ticket"/scripts/07-report.py "$ticket"/sources/"$name".jsonl > "$ticket"/sources/"$name".tsv
done
set -e
ticket=ttmp/2026/12/16/CTK-CL-PERF-10--shared-native-calls-and-precise-common-lisp-suspension
for name in clperf10-returns clperf10-app clperf10-returns-integrated clperf10-app-integrated; do
  python3 -B "$ticket"/scripts/07-report.py "$ticket"/sources/"$name".jsonl | cmp "$ticket"/sources/"$name".tsv -
  wc -l "$ticket"/sources/"$name".jsonl "$ticket"/sources/"$name".tsv
done
git diff --check 23216db..HEAD -- apps/common-lisp "$ticket"
docmgr doc relate --doc ttmp/2026/12/16/CTK-CL-PERF-10--shared-native-calls-and-precise-common-lisp-suspension/design-doc/01-a-calling-convention-for-compiled-lisp-modules-and-precise-suspension.md --file-note "apps/common-lisp/src/world/structures.ts:Declare the allocation contract of the original structure reader" --file-note "apps/common-lisp/test/storage-pressure.test.ts:Test exact failure and cleanup under a reservation limit" --file-note "ttmp/2026/12/16/CTK-CL-PERF-10--shared-native-calls-and-precise-common-lisp-suspension/scripts/07-report.py:Audit paired worker measurements and request replies" --file-note "ttmp/2026/12/16/CTK-CL-PERF-10--shared-native-calls-and-precise-common-lisp-suspension/sources/clperf10-returns-integrated.tsv:Compare compiler setup and seven leaf programs across four engines" --file-note "ttmp/2026/12/16/CTK-CL-PERF-10--shared-native-calls-and-precise-common-lisp-suspension/sources/clperf10-app-integrated.tsv:Compare restored request workers in balanced rotations"
set -e
docmgr task check --ticket CTK-CL-PERF-10 --id trf2
docmgr changelog update --ticket CTK-CL-PERF-10 --entry 'Add verified packet and restored service comparisons on uu. Fold PERF-09 into the planner, keep actual lexical closures eligible, publish exact root scans and update the guide with Gate r11257, r11259 and r11264.'
set -e
docmgr doctor --ticket CTK-CL-PERF-10 --stale-after 30
ticket=ttmp/2026/12/16/CTK-CL-PERF-10--shared-native-calls-and-precise-common-lisp-suspension
for f in "$ticket"/{index,README}.md "$ticket"/{design-doc,log}/*.md; do
  rg -o --no-filename --replace '$1' '\]\(([^)# ]+)\)' "$f" | while read -r link; do
    test -f "$(dirname "$f")/$link" || { echo "missing $f $link"; exit 1; }
  done
done
python3 -B "$ticket"/scripts/01-depth.py | cmp "$ticket"/sources/01-depth.tsv -
wc -w "$ticket"/design-doc/*.md
```

## Step 9: Complete the milestone checkpoint and hand off the measured branch

The technical guide, reader, campaign evidence and Step 8 landed in `6e67025`. The milestone verdict covers the implementation and tests at `fd03448`. Subsequent commits update only the ticket.

### Prompt Context

**User prompt**

See Step 1.

**Assistant interpretation**

Verify all reached application work and the added workloads on the requested architectures, then leave the local branch ready to integrate.

**Inferred user intent**

Make the release decision depend on behavioral evidence while keeping the timing decision separate.

### What I did

Requested the unfiltered checkpoint from base `23216db`. Waited for the [full receipt](../sources/12-checkpoint.txt), detached the two local ticket configuration links and updated the index and changelog. Sent the coordinator the guide, branch and outstanding release responsibilities.

### Why

The 75 focused cases per mode were helpful for debugging. The broader Common Lisp and workbench suites were also needed to catch changes at the shared installation, compilation and observation interfaces.

### What worked

Gate `r11269` passed all 407 scheduled items in 11 minutes 49 seconds. Every item ran. The Common Lisp suites passed 966 tests per check mode on uu and bling. Workbench passed 56 per mode on uu. Both typechecks, both paired-engine workloads, both restored application workloads and the SBCL reference passed. The unlink command removed only `76-calls.local.ts` and `77-returns.local.ts`.

### What didn't work

No failures in this step. The scheduling estimate was shorter than the final runtime. The progress lines were provisional until the verdict.

### What I learned

An application test count and a Gate item count refer to different units. Each application item can execute multiple cases, and each check mode is counted separately.

### What was tricky to build

The compiler was unchanged while the long request ran. Gate reports separate tree identities because ticket evidence, including the log being written, also participates in the checkout fingerprint. Preserve the submitted tree and result instead of repeating the request for notes.

### What warrants a second pair of eyes

Confirm how the larger release combines the live runtime checks here with the other deployment policies. This ticket deliberately leaves compact calls disabled by default.

### What should be done in the future

The coordinator will own the combined release checks, article and updated delivery. A next optimization should test observed eligible sites and repeat whole-worker setup comparisons. The first deployment attempt shows how many empty plans can overwhelm the small cost of a useful call.

### Code review instructions

Compare `fd03448` to the final ticket commit and confirm only this ticket changes. Read the final receipt after the focused test and both timing summaries. Link the ticket configuration again only to repeat these experiments.

### Technical details

```sh
tmux new-session -d -s perf10-12-checkpoint -c /tmp/ctk-perf10-conventions 'ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate checkpoint --base 23216db --no-supersede > ttmp/2026/12/16/CTK-CL-PERF-10--shared-native-calls-and-precise-common-lisp-suspension/sources/12-checkpoint.txt 2>&1'
ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate status r11269
npm run -s gate -- unlink
docmgr changelog update --ticket CTK-CL-PERF-10 --entry 'Gate r11269 passed the milestone checkpoint with 407 of 407 items. Both hosts passed 966 Common Lisp cases per mode, the controlled workload and the saved service. The SBCL reference passed on uu.'
set -e
docmgr doctor --ticket CTK-CL-PERF-10 --stale-after 30
ticket=ttmp/2026/12/16/CTK-CL-PERF-10--shared-native-calls-and-precise-common-lisp-suspension
for f in "$ticket"/{index,README}.md "$ticket"/{design-doc,log}/*.md; do
  rg -o --no-filename --replace '$1' '\]\(([^)# ]+)\)' "$f" | while read -r link; do
    test -f "$(dirname "$f")/$link" || { echo "missing $f $link"; exit 1; }
  done
done
python3 -B "$ticket"/scripts/01-depth.py | cmp "$ticket"/sources/01-depth.tsv -
wc -w "$ticket"/design-doc/*.md
git diff --check 23216db..HEAD -- apps/common-lisp ttmp/2026/12/16/CTK-CL-PERF-10--shared-native-calls-and-precise-common-lisp-suspension
git status --short --branch
```
