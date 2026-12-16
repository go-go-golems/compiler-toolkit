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
