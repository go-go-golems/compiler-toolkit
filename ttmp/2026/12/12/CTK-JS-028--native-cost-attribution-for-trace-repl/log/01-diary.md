---
Title: Diary
Ticket: CTK-JS-028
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
LastUpdated: 2026-12-12T12:27:39.177534523-05:00
WhatFor: ""
WhenToUse: ""
---

# Diary

## Step 1 — Select the join point

I created CTK-JS-028 and inspected both compiler-toolkit and trace-repl. The latter is in a separate worktree at ../trace-repl-wt/js-028 relative to its repository, on ctk-js-028/native-cost from 68ac7e6. Compiler work continues on the requested CTK branch from 1700258.

### Prompt Context

**User prompt (verbatim)**

> ok, create new ticket + design doc for trace-repl improvements, then implement it, commit at appropriate intervals and keep a detailed diary as you work (using the diary format from the skill)

**Assistant interpretation** Implement the direct-call workflow just discussed, from native costs to an actual REPL query.

**Inferred user intent** Replace the manual address correlation from CTK-JS-027 with reproducible attribution.

### What I did

Located the installed tool with go version -m and matched the checkout. Read the CTK stage schema and traced native lowering through x64 emission. Created the ticket, design and task list before production edits.

### Why

A label at the allocated call follows layout changes. Existing stage nodes already carry a site and arbitrary attributes.

### What worked

A batch probe of valgrind --tool=callgrind --dump-instr=yes --dump-line=no --compress-pos=no --compress-strings=no on /usr/bin/true produced positions: instr, events: Ir and a caller address immediately after calls=. The profile is in scripts/work/probe.cg.

### What didn't work

`head -65 "$R/AGENTS.md"` reported “No such file or directory”. The trace-repl guide is AGENT.md. `ls -d /home/manuel/go/pkg/mod/github.com/go-go-golems/trace-repl*` reported “no matches found”. Located the sibling Git checkout instead. Searches for packages/backend/src/native and packages/toolkit/src/*clone* missed the implementations in compile.ts and ir.ts.

### What I learned

tk.lower sets the active origin for each lowering, and module cloning also retains its source value. The test of this assumption is a real post-allocation capture.

### What was tricky to build

Function keys alone cannot distinguish adjacent comparisons to different literals. The call site must survive selection and allocation.

### What warrants a second pair of eyes

Check the separation of caller and callee addresses and whether a missing profile could be mistaken for cold code.

### What should be done in the future

Implement the producer, then the consumer and a joined capture.

### Code review instructions

Read design-doc/01 and compare the original manual evidence in CTK-JS-027 sources/switch.txt.

### Technical details

The Go worktree is isolated from main. The compiler worktree holds the common ticket and evidence. No new server or profiler is required.

## Step 2 — Record native calls at bytecode sites

I implemented the compiler side of the design from ab5ca33. The first end-to-end run found two machine copies per switch arm, and only one of each executed. All 30 equality calls in the function together reproduced the earlier caller count.

### Prompt Context

**User prompt** See Step 1.

**Assistant interpretation** Produce measured rows that the existing stage machinery can join to V8.

**Inferred user intent** Attribute costs even when one site has both speculative and fallback code.

### What I did

- Added opt-in x64CallSites to compileMid. The emitter adds local symbols before direct calls and retains their allocated values.
- Added native-costs.ts to compile the optimized IR clone, run the existing WASI host under Callgrind, check stdout and resolve the symbols with nm. The temporary directory is removed in finally.
- Used siteOfValue in stages.ts. Added --native-costs to the stages command and documented the fields.
- Added a parser test for repeated calls, separate caller PCs, a colliding address in another object and an absent image.

### Why

Using the same build for symbols and measurements avoids address drift. Recording the caller PC rather than the target distinguishes adjacent calls to the same builtin.

### What worked

`node --conditions=ctk-source --test apps/js/test/native-costs.test.ts` passed its one case. `node_modules/.bin/tsc -p apps/js --pretty false` produced no diagnostics. The joined run recorded 81 direct calls in getChildFormatContext. Its comparison records total 136,668 executions and 12,568,764 inclusive instructions, exactly the prior independent edge total.

### What didn't work

No failed builds or numerical mismatches. The parsed native stdout matched Node. The Go checkout has a lefthook template, but inspecting its installed pre-commit file with ls reported “No such file or directory”. No hook was bypassed.

### What I learned

Origins survived selection and allocation without a second propagation pipeline. Inline stages and native rows can name the same source even if the containing code has another name.

### What was tricky to build

On an outgoing call the profile switches callee metadata with cob=. The owning object remains ob=. The row below calls= is the only cost this importer charges. Counting every row at the call PC would double count the instruction itself.

### What warrants a second pair of eyes

The backend and application changes share the same scope boundary. No labels are requested by ordinary builds. A missing source origin is omitted. The first location found by the compiler is still the attribution rule for multiple origins.

### What should be done in the future

Use a separate metric to attribute instructions outside calls. Avoid summing nested inclusive costs.

### Code review instructions

Start in native-costs.ts, follow the x64CallSites map to x64/emit.ts and then check the native stage in stages.ts. Review the frontend command in apps/js/docs/trace-repl.md §11.

### Technical details

The Callgrind run measured 544,268,878 Ir for the process. The whole program runs even when the stage selection contains one function. The ticket scripts set TMPDIR to scripts/work.

## Step 3 — Query the measured archive

The producer is ff03ae2. The trace-repl change is 25bde37 on ctk-js-028/native-cost. I used the new server and the installed CLI client to join both tag comparisons to V8 and retain their cold copies. I stopped the server after verification.

### Prompt Context

**User prompt** See Step 1.

**Assistant interpretation** Deliver the workflow in trace-repl itself and provide a reproducible query.

**Inferred user intent** Find a repeated operation and see the evidence for choosing it without hand-reading assembly.

### What I did

- Added the CTK capture field to the existing Glazed command, the native track to pkg/ctk, and native(spec) to the ctk.v1 fragment.
- Added a model test for two PCs at one site. Documented the API in the Go help page and the compiler guide.
- Used `batch bash "$B/scripts/01-capture.sh" "$R"` with the ticket and trace-repl worktree paths in design-doc/01. The wrapper restricts recorded compiler stages to getChildFormatContext.
- Queried with `bash "$B/scripts/04-query.sh"` and a separate native({site:10}) selection. Formatted the JSON result under sources and compared it to the known observations. Closed both sessions and stopped the server with Ctrl-C (exit 130).

### Why

A dedicated query class would duplicate existing site selectors and join semantics. Keeping native calls as ordinary stage nodes allows the same projection, filter and join methods.

### What worked

The archive verified with both variants. The joined query reported Word64Equal at both sites. Each hot address recorded 9,942 calls and 904,722 inclusive Ir. Cold copies had zero for both counters. A local assertion checked the two distinct hot PCs, counts, tjs and TurboFan operations. `GOWORK=off batch go test ./pkg/ctk -run '^(TestNativeCalls|TestStages)$'` passed. The final focused Go check also passed after adding the missing-stage check. The app type-check exited 0 after final producer cleanup.

### What didn't work

No query or capture failures. The first capture's app stderr summary listed only the three original tracks even though the archive reported native=1. I added the optional count to that message and changed the selected-function membership check to reuse the compiled set. I did not repeat the heavy run for these edits. The new Go client also checks that the requested native track was present, to detect older compilers ignoring the flag.

### What I learned

The schema already represents multiple nodes at a site. Preserving the copies reveals which lowering ran without multiplying the counts by the number of mid nodes.

### What was tricky to build

The existing installed server is too old for this optional track. The test launched the branch's Go command and used the ordinary client for the wire protocol. The scripts keep the profiling jobs under batch and use only the worktree for generated trace data.

### What warrants a second pair of eyes

Review how a source operation with several origins is represented. This version follows the existing first-location rule. It attributes direct calls only. The two commits in different repositories must be used together for profiling.

### What should be done in the future

See the Later items in design-doc/01. No full test suite, broad gate or timing request was run.

### Code review instructions

Read sources/switch.json beside scripts/03-query.js. In the separate trace-repl checkout review `git show 25bde37`. In compiler-toolkit review `git show ff03ae2`.

### Technical details

The fixture used React SSR with six renders and a separate training profile. Program digest verification and the compiler's stdout check both succeeded. The local capture is ignored. The small query result is tracked.
