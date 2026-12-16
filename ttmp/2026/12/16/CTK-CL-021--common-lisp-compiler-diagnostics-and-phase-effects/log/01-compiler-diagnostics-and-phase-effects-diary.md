---
Title: Compiler diagnostics and phase effects diary
Ticket: CTK-CL-021
Status: active
Topics:
    - frontend
    - testing
DocType: log
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: "Investigation, experiments, decisions and validation of compiler diagnostic behavior."
LastUpdated: 2026-12-16T03:25:04.433729231-05:00
WhatFor: "Reconstruct the measurements and implementation steps."
WhenToUse: "Use while reviewing changes to Common Lisp compilation."
---

# Compiler diagnostics and phase effects diary

## Step 1 — Observe compiler diagnostics and the build driver's actual decision

I opened CTK-CL-021 and the separate `ctk-cl/021-diagnostics` branch at `8df03f6`. The initial assessment predicted that ordinary handled errors would mark a compilation as failed and that invalid generated code could bypass Lisp handlers. Every run in this step is on the original production implementation. The first guide sections define the questions and the supported observation domain.

### Prompt Context

**User prompt (verbatim)**

> ok, the goal is to create an industrial-grade lisp compiler. continue following the roadmap and for whatever tickets ahead of you Create  a detailed analysis / design / implementation guide that is for a new intern, explaining all the parts of the system needed to understand what it is, with prose paragraphs and bullet point sand pseudocode and diagrams and api references and file references. It should be very clear and technical. Store in the ticket and the nupload to remarkable.
>
> As you then go trough the tickets and work (in parallel subagents or serially), before you start a ticket, make sure to flesh out the design document in full with all the gained new knowledge, and then start working on them, commit at appropriate intervals and keep a detailed diary as you work (using the diary format from the skill)
>
> After each ticket is done,  write a detailed project report for the obsidian vault as a deep dive technical analysis blog post using a textbook writing style (no analogies, see skill).
>
> Do add some "retrospective" tickets in there that are used to assess and refactor and tighten up things and take a step back, to stay in line with building a powerful reusable toolkit, using common lisp as a pressure point to make the thing coherent, elegant, reusable, consistent, around a set of sound core components.
>
> Leverage the fact that we can so easily define IRs and compiler passes and different approaches to be bold and not hesitate to run experiments and try different avenues.
>
>  Commit and push the bsidian vault when done (go-go-parc vault).

**User prompt (verbatim)**

> ok continue with the main work, this is good enough for now

> continue

**Assistant interpretation** Examine the compiler's diagnostic return values, recovery behavior and observable phase effects across a real system. Confirm the behavior with independent Gate probes before production changes.

**Inferred user intent** Build a compiler whose Lisp clients can trust a build decision, recover from a bad compilation and verify what executed.

### What I did

I read the CLHS chapters on top-level processing, exceptional situations and compiler return values. I traced the path from `COMPILE`, `COMPILE-FILE` and `EVAL-WHEN` through `Conditions` and the resolver. I added two ticket observers to Gate. The first passes the same macro and forms to CTK and SBCL, collecting primary result kind, diagnostic flags and outward warning handlers. The second compiles a real four-file ASDF receipt codec with both CTK execution engines and a separate SBCL source tree. I coordinated the `conditions.ts` ownership boundary with the CL-019 storage agent.

### Why

A misleading compilation result matters to a build operator even when every application packet is correct. The direct probes distinguish local handling from caller-side suppression. The ASDF experiment checks what the local flags actually do.

### What worked

The first local x64 Gate request `35f6ab4329802e33` observed three separate false positives in both COMPILE and COMPILE-FILE. The macro caught its own ERROR, handled a parser error or muffled a warning. CTK returned `T T` even though the exterior handler saw nothing. SBCL returned `NIL NIL`. The expanded control on `7fd216fc886cfee8` used --non-interactive with an explicit LOAD. It confirmed `T NIL` for a style warning and `T T` for an ordinary warning in the absence of a muffle. Both CTK modes returned the same values for those inputs. Ordinary caller-side muffling differs, so the coordinator requested that the CTK behavior remain consistent with the existing contract.

On `940e790f305fa93f` all three ASDF observations completed. The cold event order and receipt packet agreed. Changing the schema's version byte with its timestamp restored rebuilt SCHEMA, CODEC and REPORT. Choosing a default field width instead of spelling out 24 recompiled CODEC and REPORT. The default ASDF policy on CTK allowed the build but printed two spurious warnings. This refutes the stronger prediction that the default driver would stop. UIOP's `uiop/lisp-build.lisp` chooses `:WARN` by default on CTK and `:ERROR` on SBCL.

### What didn't work

The original Gate plan in the sandbox reported `error: unable to create temporary file: Read-only file system` and `fatal: updating files failed` during its private Git index setup. The approved worktree metadata command produced the expected three demands. The dependency installation emitted `npm warn allow-scripts 1 package has install scripts not yet covered by allowScripts:` and named esbuild. No install policy was changed.

The expanded SBCL process in `0d02926ee3fd1db0` stopped with `No restart MUFFLE-WARNING is active for #<STYLE-WARNING {10017FE123}>.` The bare SIGNAL probe did not establish WARN's muffle restart. The SBCL --script driver handled the style condition differently from an ordinary loader. I preserved that failure, used an explicit LOAD in a non-interactive process, and recorded the resulting Lisp error for the bare SIGNAL input. The first version of this file, before the extra rows, is represented by `01-first-*.txt.gz`. The original and corrected commands are preserved below.

The baseline CTK observer recorded `HOST-ERROR 01-conditions.lisp:1852: <compile>:0: wrong number of operands`, the same message for `broken.lisp:42` and `HOST-ERROR 01-conditions.lisp:1852: expected a variable name`. The ASDF output included `WARNING: Lisp compilation failed while compiling #<CL-SOURCE-FILE "receipt-wire" "codec">` and `WARNING: Lisp compilation had style-warnings while compiling #<CL-SOURCE-FILE "receipt-wire" "codec">`. None of these observations is a new production requirement to reproduce SBCL's response to invalid input.

The initial source survey named a nonexistent `patterns.ts` and an overbroad job-log listing piped to head emitted `ls: write error: Broken pipe`. I used targeted source searches and the scoped log query in the commands below.

### What I learned

A recovered diagnostic has to be attributed at the point where Lisp condition search reaches the compiler's caller. A handled error behaves differently from a declined warning. The same SBCL release can also behave differently when the batch driver installs a warning handler.

### What was tricky to build

An unconditional Lisp handler for every ERROR would itself alter normal dispatch. The observation handler counts only outward warnings, and the Lisp HANDLER-CASE detects recovery transfers without obscuring the actual primary return kind. The JS observer reports a host escape independently and proceeds to the repaired row.

### What warrants a second pair of eyes

Check the raw outputs alongside the *compile-file-failure-behaviour* default in UIOP. The default policy only warns. A controlled :ERROR trial is needed to demonstrate the stronger build consequence. The unhandled case and a caller-muffled case must stay distinct.

### What should be done in the future

Run strict ASDF trials, complete the design guide with the resulting evidence and arrange the coordinator's review and upload before implementation.

### Code review instructions

Read `scripts/01-conditions.lisp` and compare `01-script-ctk.txt.gz` to `01-driver-sbcl.txt.gz`. Inspect the CODEC phase of `02-default-vm.txt.gz` and `02-default-native.txt.gz`. Confirm the corresponding SBCL packet and setup.

### Technical details

```sh
git worktree add -b ctk-cl/021-diagnostics /tmp/ctk-cl-021-diagnostics 8df03f6
docmgr ticket create --ticket CTK-CL-021 --title "Common Lisp compiler diagnostics and phase effects" --topics frontend,testing
docmgr doc add --ticket CTK-CL-021 --doc-type design-doc --title "Compile-time diagnostics, recovery and phase effects in a real ASDF system"
docmgr doc add --ticket CTK-CL-021 --doc-type log --title "Compiler diagnostics and phase effects diary"
docmgr task add --ticket CTK-CL-021 --text 'Capture the original COMPILE and COMPILE-FILE packets and condition visibility on CTK and SBCL.'
docmgr task add --ticket CTK-CL-021 --text 'Measure phase effects and diagnostic consequences through an independent multi-file ASDF workload.'
docmgr task add --ticket CTK-CL-021 --text 'Complete the intern guide and arrange review and reMarkable upload before implementation.'
docmgr task add --ticket CTK-CL-021 --text 'Address proven diagnostic ownership gaps with focused nested-handler tests.'
docmgr task add --ticket CTK-CL-021 --text 'Route supported compiler input failures through Lisp conditions and prove a subsequent build can succeed.'
docmgr task add --ticket CTK-CL-021 --text 'Verify real system edits, reloads and recovery under both toolkit check modes and engines.'
docmgr task add --ticket CTK-CL-021 --text 'Run the two-host Gate checkpoint, retain evidence and prepare the release report handoff.'
npm ci --offline --no-audit --no-fund
npm run -s gate -- link ttmp/2026/12/16/CTK-CL-021--common-lisp-compiler-diagnostics-and-phase-effects/gate/62-diagnostics.ts && npm run -s gate -- plan test --base 8df03f6 --suites cl/diagnostic-observe,cl/diagnostic-observe-sbcl |tail -n12
npm run -s gate -- plan test --base 8df03f6 --suites cl/diagnostic-observe,cl/diagnostic-observe-sbcl
CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base 8df03f6 --no-supersede --suites cl/diagnostic-observe,cl/diagnostic-observe-sbcl
ls -td /home/manuel/.cache/ctk-gate/gated/local-jobs/*|head -n4
find /home/manuel/.cache/ctk-gate/gated/local-jobs -maxdepth 2 -name log -mmin -3 -exec grep -Hm1 '^#gate cl/diagnostic-observe' {} + |cut -c1-99
CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base 8df03f6 --no-supersede --suites cl/diagnostic-observe,cl/diagnostic-observe-sbcl
ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate test --base 8df03f6 --no-supersede --suites cl/diagnostic-observe,cl/diagnostic-observe-sbcl
cd apps/common-lisp/src/world;rg -n 'throw (new )?Error\(|function fail\(|\bfault\(' resolve.ts environment.ts expand.ts syntax.ts patterns.ts |cut -c1-154 |sed -n '1,44p'
cd /tmp/ctk-cl-021-diagnostics
CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base 8df03f6 --no-supersede --suites cl/diagnostic-observe-sbcl
ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate test --base 8df03f6 --no-supersede --suites cl/diagnostic-observe,cl/diagnostic-observe-sbcl
CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base 8df03f6 --no-supersede --suites cl/diagnostic-schema-vm,cl/diagnostic-schema-sbcl,cl/diagnostic-schema-native
docmgr task check --ticket CTK-CL-021 --id 0fuy
docmgr changelog update --ticket CTK-CL-021 --entry "Recorded the pre-change compiler packets, SBCL driver differences, and multi-file receipt system with default ASDF warning policy."
docmgr doctor --ticket CTK-CL-021
```

## Step 2 — Measure strict ASDF and define the diagnostic ownership boundary

The default-policy fixture is committed at `2b3b50b`. I changed the private build invocations to select the documented ASDF `:ERROR` failure policy on both implementations. This step completes the implementation guide for coordinator review. No production code changed.

### Prompt Context

Continuing the request in Step 1.

### What I did

I applied the strict policy to the schema experiment and expanded the guide with the competing behaviors, source-level control flow, planned changes and acceptance checks. I also inspected the remote Gate jobs for the previous two observer requests and found that the second one reused the previous driver.

### Why

A strict builder should reject a genuinely failed compilation. An ordinary, locally handled parser condition in a valid macro should not cause a strict build to reject the file. The strict experiment isolates that consequence without changing ASDF.

### What worked

On local Gate `bd16ef02bd9da6d2` the strict CTK VM and native runs both reached `(:CODEC :EXPAND :GENERATED-COMPILE)` and returned `(:ERROR UIOP/LISP-BUILD:COMPILE-FILE-ERROR)` on the valid fallback. They retained the previous explicit-width program, as shown by the subsequent restored input and `(:RUN)`. SBCL built the fallback and returned the same packet as version two. The guide links 57 sources, including the HyperSpec, and docmgr doctor passed.

### What didn't work

The previous remote observation r9282 failed on SBCL under --script. Request r9286 on a different tree reported `3 items, 0 run, 3 shared, 0 already proven` and reused j9285. Its log still listed `Error: Command failed: sbcl --noinform --no-sysinit --no-userinit --disable-debugger --script probe.lisp`. That did not exercise the new non-interactive LOAD. The ticket directory is listed as inert in the repository configuration. Gate's tree index drops it before computing fingerprints. I included the digest of every experimental input in the existing suite argv and resubmitted with both control families as r9287. The guide preserves the earlier failures and the independent local results.

### What I learned

The scratch source in the declared workspace and the set of inputs used to reuse a prior verdict are different concerns. A script can appear in the enforced tree yet not change its demand fingerprint. A digest in the definition binds these two observations together for this ticket.

### What was tricky to build

The existing dynamic handler chain has a stable tail at compiler entry. A local handler that transfers out can stop search before that tail is visited. The empty caller list requires checking NIL as an actual boundary. A nested compiler must restore the previous invocation even after a transfer.

### What warrants a second pair of eyes

The coordinator should review the distinction between external suppression and local handling. The proposed change leaves exterior muffling semantics alone. The guide deliberately distinguishes ANSI diagnostic returns, measured SBCL choices and CTK-specific recovery behavior.

### What should be done in the future

Send the completed guide to the coordinator for review and upload. Wait for the resulting confirmation before production changes and capture r9287 when it settles.

### Code review instructions

Compare the default and strict logs with `scripts/02-schema.mjs` and read sections 4 through 9 of the guide. Inspect `tools/gate/cache.ts`, `.gate.d/02-data.ts`, and the exact SBCL command in the shared job's log.

### Technical details

```sh
CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base 8df03f6 --no-supersede --suites cl/diagnostic-schema-vm,cl/diagnostic-schema-sbcl,cl/diagnostic-schema-native
f=/home/manuel/.cache/ctk-gate/gated/local-jobs/1e91bf-j2/log; a=ttmp/2026/12/16/CTK-CL-021--common-lisp-compiler-diagnostics-and-phase-effects/sources/02-strict-vm.txt.gz; test ! -e "$a" && gzip -nc "$f" > "$a" && gzip -dc "$a" | cmp - "$f" && ls -l "$a" | awk '{print $5,$NF}'
f=/home/manuel/.cache/ctk-gate/gated/local-jobs/1e91bf-j3/log; a=ttmp/2026/12/16/CTK-CL-021--common-lisp-compiler-diagnostics-and-phase-effects/sources/02-strict-native.txt.gz; test ! -e "$a" && gzip -nc "$f" > "$a" && gzip -dc "$a" | cmp - "$f" && ls -l "$a" | awk '{print $5,$NF}'
f=/home/manuel/.cache/ctk-gate/gated/local-jobs/1e91bf-j4/log; a=ttmp/2026/12/16/CTK-CL-021--common-lisp-compiler-diagnostics-and-phase-effects/sources/02-strict-sbcl.txt.gz; test ! -e "$a" && gzip -nc "$f" > "$a" && gzip -dc "$a" | cmp - "$f" && ls -l "$a" | awk '{print $5,$NF}'
ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate log r9286 cl/diagnostic-observe-sbcl@x64 --tail 155
ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate test --base 8df03f6 --no-supersede --suites cl/diagnostic-observe,cl/diagnostic-observe-sbcl,cl/diagnostic-schema-vm,cl/diagnostic-schema-sbcl,cl/diagnostic-schema-native
docmgr doc relate --doc ttmp/2026/12/16/CTK-CL-021--common-lisp-compiler-diagnostics-and-phase-effects/design-doc/01-compile-time-diagnostics-recovery-and-phase-effects-in-a-real-asdf-system.md --file-note "apps/common-lisp/src/world/conditions.ts:Condition dispatch and current compilation" --file-note "apps/common-lisp/src/world/compiler-symbols.ts:Lisp COMPILE entry" --file-note "apps/common-lisp/src/world/session.ts:File callback and top-level processing" --file-note "apps/common-lisp/src/world/resolve.ts:Source checks and spans" --file-note "apps/common-lisp/src/world/recovery-macros.ts:Dynamic handler groups" --file-note "ttmp/2026/12/16/CTK-CL-021--common-lisp-compiler-diagnostics-and-phase-effects/scripts/01-conditions.lisp:Shared diagnostic probes" --file-note "ttmp/2026/12/16/CTK-CL-021--common-lisp-compiler-diagnostics-and-phase-effects/scripts/02-schema.mjs:Private source staging and ASDF builds" --file-note "ttmp/2026/12/16/CTK-CL-021--common-lisp-compiler-diagnostics-and-phase-effects/gate/62-diagnostics.ts:Scoped Gate suites and fixture identity"
docmgr task check --ticket CTK-CL-021 --id 171e
docmgr changelog update --ticket CTK-CL-021 --entry "Completed the pre-implementation guide. Confirmed strict ASDF rejects a valid handled fallback and isolated a Gate script fingerprint issue."
python3 - <<'PY'
from pathlib import Path
import re
chapter=Path('ttmp/2026/12/16/CTK-CL-021--common-lisp-compiler-diagnostics-and-phase-effects/design-doc/01-compile-time-diagnostics-recovery-and-phase-effects-in-a-real-asdf-system.md')
links=re.findall(r'\]\(([^ )#]+)',chapter.read_text())
missing=[link for link in links if not link.startswith("https://") and not (chapter.parent / link).exists()]
print(len(links), 'links', missing)
assert not missing
PY
docmgr doctor --ticket CTK-CL-021
git diff --check
```

## Step 3 — Place diagnostic accounting at the first caller handler

The coordinator reviewed guide commit `560a803`, uploaded the intern bundle and verified it in the requested reMarkable directory before I edited production code. Remote observer request `r9287` completed across both architectures on the original compiler. All eight observers ran on the submitted tree. Their [receipts](../sources/02-isolated.txt.gz) and the eight `02-remote-*.txt.gz` files retain the incorrect compiler results along with the reference data.

The first implementation commits the ownership decision to the existing dynamic handler search. A macro-local parser error now leaves both flags clear. On this tree the strict VM build compiles `codec,report`, emits the expected record and completes the load phase, including the validation performed by the generated encoder.

### Prompt Context

Continuing the request in Step 1.

### What I did

- Extended `Conditions.compiling` with the handler list at entry. `signal` classifies a condition as the cursor reaches this saved list, including an empty list.
- Added stress tests of anonymous, named and nested compiler calls, a handler signaling a new condition outside the compiler, ordinary and style warnings, an expansion that exits through `THROW`, and `STORAGE-CONDITION` as a sibling of `ERROR`.
- Added a focused test suite for the live compiler interface and recovery tests. Used the existing workspace typecheck. Joined the ticket suites to the checkpoint event and documented the flag policy in the application README.

### Why

The previous code marked the compiler immediately on entry to `signal`. A local transfer can resolve the condition without exposing it to the compiler. A caller may still muffle a warning that has already reached the compiler. Checking at the caller's first handler group distinguishes those situations.

### What worked

Local Gate tree `7ce580428f2aff32` passed all four selected items. The [focused suite](../sources/03-focused.txt.gz) passed 63 tests with checks disabled and 63 with checks enabled. The [direct observer](../sources/03-observe.txt.gz) recorded clean flags for caught errors, caught parse failures and locally muffled warnings. The [VM system](../sources/03-schema-vm.txt.gz) built the strict fallback in both modes.

### What didn't work

The two generated source failures still escaped to JavaScript as expected at this stage. For the file cases the direct observer recorded `01-conditions.lisp:1852: broken.lisp:42: wrong number of operands` and `01-conditions.lisp:1852: expected a variable name`. The local command below measures this remaining defect separately from the handler change.

### What I learned

A caller handler can signal a new error while handling an outward style warning. The new search starts after the original handler group because dispatch dynamically removes the active group. This must leave the compiler's existing warning at style severity.

### What was tricky to build

The last position in an empty search is significant. Stopping at NIL before testing the identity of the saved list would lose ordinary unhandled warning diagnostics. I reused the machine's dynamically retained list instead of allocating another handler.

### What warrants a second pair of eyes

The shared dispatch logic runs during ordinary signaling too. Review the ordering relative to `*BREAK-ON-SIGNALS*` and the temporary rebinding around a handler. The recovery and break tests ran in both modes.

### What should be done in the future

Route the observed resolver and declaration failures through Lisp's existing condition path. Strengthen the observers into acceptance checks after those changes.

### Code review instructions

Read [Conditions.signal](../../../../../../apps/common-lisp/src/world/conditions.ts) first. Compare the new [compiler](../../../../../../apps/common-lisp/test/compiler-interface.test.ts) and [file](../../../../../../apps/common-lisp/test/compile-file.test.ts) tests with the direct observer. The upload commands ran in the coordinator's main worktree. The remaining commands ran in the ticket worktree.

### Technical details

```sh
remarquee upload bundle /tmp/ctk-cl-021-diagnostics/ttmp/2026/12/16/CTK-CL-021--common-lisp-compiler-diagnostics-and-phase-effects/design-doc/01-compile-time-diagnostics-recovery-and-phase-effects-in-a-real-asdf-system.md --name "CTK-CL-021 Compiler diagnostics and build phases in Common Lisp" --remote-dir "/ai/2026/12/16/Compiler-Toolkit/Common-Lisp" --latex-header-file ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/03-wrapping.tex --toc-depth 2 --non-interactive
remarquee cloud ls /ai/2026/12/16/Compiler-Toolkit/Common-Lisp | grep 021
docmgr task check --ticket CTK-CL-021 --id o790
ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate log r9287 cl/diagnostic-observe@x64 --tail 300
ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate log r9287 cl/diagnostic-observe@arm64 --tail 300
ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate log r9287 cl/diagnostic-observe-sbcl@x64 --tail 300
ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate log r9287 cl/diagnostic-schema-vm@x64 --tail 300
ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate log r9287 cl/diagnostic-schema-vm@arm64 --tail 300
ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate log r9287 cl/diagnostic-schema-sbcl@x64 --tail 300
ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate log r9287 cl/diagnostic-schema-native@x64 --tail 300
ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate log r9287 cl/diagnostic-schema-native@arm64 --tail 300
CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base 8df03f6 --no-supersede --suites cl/diagnostic-focused,typecheck/apps/common-lisp,cl/diagnostic-observe,cl/diagnostic-schema-vm
f=/home/manuel/.cache/ctk-gate/gated/local-jobs/027b16-j3/log; a=ttmp/2026/12/16/CTK-CL-021--common-lisp-compiler-diagnostics-and-phase-effects/sources/03-focused.txt.gz; test ! -e "$a" && gzip -nc "$f" > "$a" && gzip -dc "$a" | cmp - "$f" && ls -l "$a" | awk '{print $5,$NF}'
f=/home/manuel/.cache/ctk-gate/gated/local-jobs/027b16-j4/log; a=ttmp/2026/12/16/CTK-CL-021--common-lisp-compiler-diagnostics-and-phase-effects/sources/03-observe.txt.gz; test ! -e "$a" && gzip -nc "$f" > "$a" && gzip -dc "$a" | cmp - "$f" && ls -l "$a" | awk '{print $5,$NF}'
f=/home/manuel/.cache/ctk-gate/gated/local-jobs/027b16-j5/log; a=ttmp/2026/12/16/CTK-CL-021--common-lisp-compiler-diagnostics-and-phase-effects/sources/03-schema-vm.txt.gz; test ! -e "$a" && gzip -nc "$f" > "$a" && gzip -dc "$a" | cmp - "$f" && ls -l "$a" | awk '{print $5,$NF}'
docmgr task check --ticket CTK-CL-021 --id x5s4
docmgr changelog update --ticket CTK-CL-021 --entry "Count diagnostics only at the active compiler boundary. Verified nested ownership, outward warning flags and strict receipt rebuild with local Gate."
docmgr doctor --ticket CTK-CL-021
git diff --check
```

## Step 4 — Recover from generated source errors in the live compiler

Ownership commit `af9b9ce` fixed false failure flags. It left malformed resolver input outside Lisp's condition system. I changed the resolver's source rejection helper and the declaration checks to invoke the existing `fault` function, preserving each message. I also promoted the shared CTK and SBCL driver to an exact comparison.

Both compiler entry points now deliver the two malformed expansions to a Lisp `PROGRAM-ERROR` handler. A subsequent submission can compile, load and execute corrected code. A JavaScript listener throwing after a successful file compile still raises a host exception.

### Prompt Context

Continuing the request in Step 1.

### What I did

- In `resolve.ts` changed the central source-error helper. In `environment.ts` changed the checks for empty declarations and invalid `SPECIAL` names.
- Added `UNWIND-PROTECT` assertions, restoration after a nested source error and retry in the same live session. Verified the corrected file in another session and the source location on an unhandled failure.
- Captured SBCL output and compared ordered rows from both implementations against the documented policy, with 16 macro inputs for each compiler entry. The revised driver intentionally has no JavaScript catch around a CTK submission.

### Why

The machine already recognizes `LispFault` and invokes the condition dispatcher while Lisp control frames are live. Converting the known source errors there preserves working restarts and user handlers.

### What worked

The [local recovery run](../sources/04-recovery.txt) passed typecheck, direct observation and all 65 focused tests in both modes. [CTK](../sources/04-compare-ctk.txt.gz) reported `(:CONDITION :PROGRAM-ERROR NIL)` on both malformed cases. [SBCL](../sources/04-compare-sbcl.txt.gz) independently returned a product with both flags true. [The comparison](../sources/04-comparison.txt) passed all 32 rows for each invocation.

### What didn't work

All acceptance tests passed on the first run. An inspection command for the next system test used a nonexistent directory glob. Zsh reported `zsh:1: no matches found: apps/common-lisp/src/systems/*`. I used `rg --files` to confirm the public facade is a single file.

### What I learned

The generated file expression keeps its own path and source offset through the fault path. Testing the caught condition and the uncaught message covers different obligations. Converting all exceptions at a session boundary would also let the Lisp handler absorb a broken host callback.

### What was tricky to build

An inner rejected compilation can leave the parent compiler active while the handler resumes. The parent must return a usable result with both flags clear if the error is handled within its own body. The nested regression executes this path with collection stress enabled.

### What warrants a second pair of eyes

Review the resolver's existing callers of `fail`. They now share the same rejection path. Review the exact packet table for intentional SBCL differences around exterior suppression, bare style signals and generated source.

### What should be done in the future

Check the full provider edit sequence against forced SBCL builds, then exercise the saved system and compiled files after the source session closes.

### Code review instructions

Begin with [the resolver](../../../../../../apps/common-lisp/src/world/resolve.ts), [declaration processing](../../../../../../apps/common-lisp/src/world/environment.ts), the [direct packet table](../scripts/01-conditions.mjs) and the [focused evidence](../sources/04-focused.txt.gz).

### Technical details

```sh
CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base 8df03f6 --no-supersede --suites cl/diagnostic-focused,typecheck/apps/common-lisp,cl/diagnostic-observe
CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base 8df03f6 --no-supersede --suites cl/diagnostic-observe,cl/diagnostic-observe-sbcl
rg -n '(type Action|output:|operation:|describe\()' apps/common-lisp/src/systems*.ts apps/common-lisp/src/systems/* 2>/dev/null|head -n17
rg --files apps/common-lisp/src|grep systems
f=/home/manuel/.cache/ctk-gate/gated/local-jobs/187e90-j3/log; a=ttmp/2026/12/16/CTK-CL-021--common-lisp-compiler-diagnostics-and-phase-effects/sources/04-focused.txt.gz; test ! -e "$a" && gzip -nc "$f" > "$a" && gzip -dc "$a" | cmp - "$f" && ls -l "$a" | awk '{print $5,$NF}'
f=/home/manuel/.cache/ctk-gate/gated/local-jobs/79dbdf-j2/log; a=ttmp/2026/12/16/CTK-CL-021--common-lisp-compiler-diagnostics-and-phase-effects/sources/04-compare-ctk.txt.gz; test ! -e "$a" && gzip -nc "$f" > "$a" && gzip -dc "$a" | cmp - "$f" && ls -l "$a" | awk '{print $5,$NF}'
f=/home/manuel/.cache/ctk-gate/gated/local-jobs/79dbdf-j3/log; a=ttmp/2026/12/16/CTK-CL-021--common-lisp-compiler-diagnostics-and-phase-effects/sources/04-compare-sbcl.txt.gz; test ! -e "$a" && gzip -nc "$f" > "$a" && gzip -dc "$a" | cmp - "$f" && ls -l "$a" | awk '{print $5,$NF}'
docmgr task check --ticket CTK-CL-021 --id ebh7
docmgr changelog update --ticket CTK-CL-021 --entry "Signal resolver and declaration errors to the live caller. Added same-session recovery, JavaScript observer separation and checked all 32 CTK and SBCL packets."
docmgr doctor --ticket CTK-CL-021
git diff --check
```

## Step 5 — Validate strict ASDF edits, delivered files and restored macro compilation

The direct recovery fix at `9838d8e` passed its isolated tests. I turned the ASDF observer into a checked build, ran it against the private source tree and followed the emitted artifacts into two fresh sessions. The test forces a Lisp compile failure policy of `:ERROR` throughout. A valid fallback must produce usable code.

There are distinct checks for running a saved application and loading the artifacts the compiler actually published. A restored image can preserve working definitions even when a fresh loader would reject the files. Loading the files without ASDF also makes the difference between compile-time and load-time effects observable.

### Prompt Context

Continuing the request in Step 1.

### What I did

- Asserted every compilation list, effect sequence and packet in the original five-step test. Added forced fresh SBCL builds covering the version 3 edit.
- Retained the successful `COMPILE-OP` output paths, saved the original session and closed it. A second session loaded exactly those files. A third restored the image, performed an unchanged load, compiled the fallback through a restored macro and then rebuilt the producer and consumers with the same modification dates.
- Added a separate invocation measurement around each generated encoder and decoder. Checked the largest representable payload and all three returned decoder values. Extended the guide with direct call and artifact examples.

### Why

A warning flag has a real consequence when ASDF evaluates the outcome of the compiler. The strongest practical check is to run strict ASDF with the original local recovery and show that the rebuilt codec executes, including after restoration.

### What worked

The [first local run](../sources/05-assert.txt) checked the VM and native systems in both modes, plus forced SBCL builds. [The VM](../sources/05-vm.txt.gz) and [native](../sources/05-native.txt.gz) paths each produced nine packets per mode, including separate file and image loads. [SBCL](../sources/05-sbcl.txt.gz) produced the full history and the expected packets on five successive builds. The stronger [generated-function check](../sources/05-vm-direct.txt.gz) also passed both VM modes. The two-host checkpoint will check it on both native targets.

### What didn't work

The first filtered checkpoint inspection produced no rows in the sandbox. I reran the same command with the worktree permissions used by Gate. It returned 15 required demands. The accepted checkpoint scheduled all 372 listed items. The [scheduler explanation](../sources/06-explain.txt) recorded a queue for available cores, with no job failure reported at that point.

### What I learned

The new image callback selects the native backend before reconnecting saved pools. The original `boot()` prepares ASDF on the VM before selecting the application backend. The direct invocation check keeps that distinction visible by isolating application calls from all initialization work.

### What was tricky to build

The first invocation measurement surrounded only `SUMMARY`. A call to the generated encoder or decoder could have used a different execution path. The final script also calls `PACKET` and `UNPACK` by symbol and reads their separate counter differences. All measurement commands inspect invocation counts and effects. They do not measure speed.

### What warrants a second pair of eyes

The archive named `05-assert` checks the original direct summary measurement. The `05-fields` run is the strengthened VM test. Review the three independent counter checks in the final script, then inspect the exact submitted fixture hash on each Gate job.

### What should be done in the future

Finish checkpoint `r9476`, inspect each required result and preserve the complete two-host records. The original 15 demands expanded to 372 separate items. I submitted the full event without narrowing it.

### Code review instructions

Begin at [the checked system driver](../scripts/02-schema.mjs) and [its forced reference](../scripts/02-reference.lisp). Compare the fresh-file history with the unchanged restored load and the two edited operations in the guide.

### Technical details

```sh
CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base 8df03f6 --no-supersede --suites cl/diagnostic-schema-vm,cl/diagnostic-schema-sbcl,cl/diagnostic-schema-native
CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base 8df03f6 --no-supersede --suites cl/diagnostic-schema-vm
f=/home/manuel/.cache/ctk-gate/gated/local-jobs/2691c4-j2/log; a=ttmp/2026/12/16/CTK-CL-021--common-lisp-compiler-diagnostics-and-phase-effects/sources/05-vm.txt.gz; test ! -e "$a" && gzip -nc "$f" > "$a" && gzip -dc "$a" | cmp - "$f" && ls -l "$a" | awk '{print $5,$NF}'
f=/home/manuel/.cache/ctk-gate/gated/local-jobs/2691c4-j3/log; a=ttmp/2026/12/16/CTK-CL-021--common-lisp-compiler-diagnostics-and-phase-effects/sources/05-native.txt.gz; test ! -e "$a" && gzip -nc "$f" > "$a" && gzip -dc "$a" | cmp - "$f" && ls -l "$a" | awk '{print $5,$NF}'
f=/home/manuel/.cache/ctk-gate/gated/local-jobs/2691c4-j4/log; a=ttmp/2026/12/16/CTK-CL-021--common-lisp-compiler-diagnostics-and-phase-effects/sources/05-sbcl.txt.gz; test ! -e "$a" && gzip -nc "$f" > "$a" && gzip -dc "$a" | cmp - "$f" && ls -l "$a" | awk '{print $5,$NF}'
f=/home/manuel/.cache/ctk-gate/gated/local-jobs/a0c86a-j2/log; a=ttmp/2026/12/16/CTK-CL-021--common-lisp-compiler-diagnostics-and-phase-effects/sources/05-vm-direct.txt.gz; test ! -e "$a" && gzip -nc "$f" > "$a" && gzip -dc "$a" | cmp - "$f" && ls -l "$a" | awk '{print $5,$NF}'
npm run -s gate -- plan checkpoint --base 8df03f6 2>&1|grep 'required' |awk '{print $2,$3}'|sort
ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate checkpoint --base 8df03f6 --no-supersede
ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate explain r9476
python3 - <<'PY'
from pathlib import Path
import re
chapter=Path('ttmp/2026/12/16/CTK-CL-021--common-lisp-compiler-diagnostics-and-phase-effects/design-doc/01-compile-time-diagnostics-recovery-and-phase-effects-in-a-real-asdf-system.md')
links=re.findall(r'\]\(([^ )#]+)',chapter.read_text())
missing=[link for link in links if not link.startswith("https://") and not (chapter.parent / link).exists()]
print(len(links), 'links', missing)
assert not missing
PY
docmgr task check --ticket CTK-CL-021 --id vp8p
docmgr changelog update --ticket CTK-CL-021 --entry "Run strict ASDF edits, fresh file loads and restored macro compiles on the VM and native backends in both local modes. Check the SBCL reference on five source steps."
docmgr doctor --ticket CTK-CL-021
git diff --check
```

## Step 6 — Verify the complete checkpoint and prepare the technical report

The full configured checkpoint `r9476` passed all 372 scheduled items on tree `373ddf0034220a0a`. The submitted code and application assertions are in `243a2c4`. The ten ticket-specific jobs produced complete logs, including the invocation counts around the two generated functions. I archived each log and extended the intern guide with direct references to all ten jobs.

I also prepared the project report “When a macro handles an error during Common Lisp compilation” for the coordinator. It follows the field-width example from the original parse failure through handler search, a strict ASDF operation, separate loading and restored compilation. The report is staged outside the compiler commit as requested. The coordinator owns vault publication and ticket closure.

### Prompt Context

Continuing the request in Step 1.

### What I did

- Read the receipt for the complete checkpoint, pulled the ten job logs, compressed each with `gzip -nc` and compared each decompressed stream with its input.
- Wrote a passive count script, regenerated the counts, added the checkpoint and evidence table to the guide, and closed the final implementation task.
- Used the Obsidian vault writing and textbook authoring skills and the published CL-016 and RET5 examples. In a second pass I clarified the warning result, added the protected cleanup to the malformed expansion example and defined the event recorder before its trace. I verified the four vault aliases and relevant source paths.

### Why

The workload is small enough that an invocation count around an entire build could hide a missing native application test. Recording the generated functions independently, after every fresh load and restored edit, checks the effect of the selected backend at the intended entry points.

### What worked

Both architectures ran 802 Common Lisp tests per mode. The workbench ran 56 per mode on x86-64. Both workspace typechecks passed. Each architecture produced 64 direct CTK packets over two modes, plus 18 receipt histories per backend. The two x86-64 SBCL jobs produced 32 packets and five forced build histories. Every native sample showed `PACKET=20 UNPACK=10 SUMMARY=199` and every VM sample showed three zeros. The [archive count](../sources/06-observations.txt) reproduced exactly. All 79 guide links resolved.

### What didn't work

No checkpoint job failed. The client identified a server revision (`b24aba9e4bbc`) different from the local Gate source (`f00d4eacdefd`). The [submitted verdict](../sources/06-checkpoint.txt) retains the exact configuration and source tree. I used the original submitted tree when citing the result.

### What I learned

One set of receipts can support separate claims about action order, arithmetic, persistence and native activity. The direct invocation differences include callees and have no performance interpretation. The focused suite repeats application coverage and does not increase the count of distinct application tests.

### What was tricky to build

The scheduler lists 15 demands and 372 items. Each application item can execute several tests. I retained the scheduler, test and observation counts separately. The system's nine checks per mode include five original builds, the fresh file load and three restored operations.

### What warrants a second pair of eyes

Read the [job table](../design-doc/01-compile-time-diagnostics-recovery-and-phase-effects-in-a-real-asdf-system.md) alongside the [log summarizer](../scripts/03-observations.sh). The SBCL branch measures a forced build. It supplies a reference for each result and cold event history, while CTK's own action data establish cache behavior.

### What should be done in the future

The coordinator will review the report, move it into the dated go-go-parc project folder, publish it and close the ticket. The broader malformed-form audit and deferred diagnostics remain separate questions in the guide.

### Code review instructions

Start with the established compiler contract, reproduce the archived counts, then follow the malformed expansion tests. The final article path check below ran on the untracked staging file before handoff.

### Technical details

```sh
ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate checkpoint --base 8df03f6 --no-supersede
ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate log r9476 cl/diagnostic-schema-native@arm64 --tail 300
ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate log r9476 cl/diagnostic-observe@x64 --tail 300
ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate log r9476 cl/diagnostic-observe@arm64 --tail 300
ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate log r9476 cl/diagnostic-observe-sbcl@x64 --tail 300
ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate log r9476 cl/diagnostic-focused@x64 --tail 300
ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate log r9476 cl/diagnostic-focused@arm64 --tail 300
ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate log r9476 cl/diagnostic-schema-vm@x64 --tail 300
ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate log r9476 cl/diagnostic-schema-vm@arm64 --tail 300
ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate log r9476 cl/diagnostic-schema-sbcl@x64 --tail 300
ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate log r9476 cl/diagnostic-schema-native@x64 --tail 300
bash ttmp/2026/12/16/CTK-CL-021--common-lisp-compiler-diagnostics-and-phase-effects/scripts/03-observations.sh > ttmp/2026/12/16/CTK-CL-021--common-lisp-compiler-diagnostics-and-phase-effects/sources/06-observations.txt
bash ttmp/2026/12/16/CTK-CL-021--common-lisp-compiler-diagnostics-and-phase-effects/scripts/03-observations.sh | cmp - ttmp/2026/12/16/CTK-CL-021--common-lisp-compiler-diagnostics-and-phase-effects/sources/06-observations.txt
python3 - <<'PY'
from pathlib import Path
import re
chapter=Path('ttmp/2026/12/16/CTK-CL-021--common-lisp-compiler-diagnostics-and-phase-effects/design-doc/01-compile-time-diagnostics-recovery-and-phase-effects-in-a-real-asdf-system.md')
links=re.findall(r'\]\(([^ )#]+)',chapter.read_text())
missing=[link for link in links if not link.startswith("https://") and not (chapter.parent / link).exists()]
print(len(links), 'links', missing)
assert not missing
PY
python3 - <<'PY'
from pathlib import Path
import re
article=Path('ttmp/2026/12/16/CTK-CL-021--common-lisp-compiler-diagnostics-and-phase-effects/sources/article.md')
body=article.read_text()
assert body.startswith("---\n") and body.count("```")%2==0
for note in re.findall(r'\[\[([^\]]+)\]\]',body):
    candidates=[p for p in Path('/home/manuel/code/wesen/go-go-golems/go-go-parc/Projects/2026/12').glob('**/*.md') if ('aliases: ['+note+']') in p.read_text()]
    print(note, len(candidates))
    assert len(candidates)==1
for path in re.findall(r'\x60((?:src|test|apps|scripts)/[^\x60]+)\x60',body):
    base=Path('ttmp/2026/12/16/CTK-CL-021--common-lisp-compiler-diagnostics-and-phase-effects') if path.startswith('scripts/') else Path('.') if path.startswith('apps/') else Path('apps/common-lisp')
    assert (base/path).exists(), path
for path in re.findall(r'\$ticket/(sources/[^"]+)',body):
    assert (Path('ttmp/2026/12/16/CTK-CL-021--common-lisp-compiler-diagnostics-and-phase-effects')/path).exists(), path
print('References exist')
PY
docmgr task check --ticket CTK-CL-021 --id 49xd
docmgr changelog update --ticket CTK-CL-021 --entry "Preserve full r9476 checkpoint verdict and ten diagnostic logs. Verified direct native invocation deltas on both architectures and the independent SBCL comparison."
docmgr doctor --ticket CTK-CL-021
git diff --check
```
