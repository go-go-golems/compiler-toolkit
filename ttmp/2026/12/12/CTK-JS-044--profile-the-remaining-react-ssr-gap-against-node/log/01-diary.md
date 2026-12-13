---
Title: Diary
Ticket: CTK-JS-044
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
LastUpdated: 2026-12-12T19:55:42.043702447-05:00
WhatFor: ""
WhenToUse: ""
---

# Diary

## Step 1 — Reproduce the measured configuration

I started from the JS-043 baseline branch at `ca3acc4`. The compiler is the one merged at `91b6357`. The trace-repl worktree is at `b408b66`. The investigation covers the optimized 200-render React server rendering workload, not other workloads or a change to the compiler.

### Prompt Context

**User prompt (verbatim)** “Ok,ok, let's do CTK-JS-044, and then after writing your report, give me a concise overview of where things are at.”

**Assistant interpretation** Profile the remaining performance gap using native samples, instruction accounting and matched compiler traces. Evaluate allocation, generic calls, property initialization, temporary objects and generated code. Design the next change.

**Inferred user intent** Identify a justified direction after the 042 passes and time it only once a new implementation exists.

### What I did

- Created the investigation branch and ticket. Inspected JS-041's native profiling, JS-028's trace-repl capture and JS-043's build records.
- Compared the old pinned sources with the measured job. Retrieved only our benchmark's bundle, profile and native object by `scp -B` from `manuel@uu.local:ctk-uu/timing/js043-baseline-7fe25317b5dd3169/work/js/` into ignored scripts/work. The files were `react-ssr-N200-R200-SEED12345.js`, `react-ssr-N2-R50-SEED54321.profile.json` and `react-ssr-N200-R200-SEED12345.iteration.pgo.so`. See scripts/01-input.sh for the original input digests.
- Probed the six userspace counters on `true` via batch. Probed objcopy on the retained object. Ran `batch bash "$S/03-capture.sh" ../../trace-repl-wt/js-028`, with S the ticket scripts directory. The trace-repl CLI compiles the application once using a private copy of apps/js with the five experiment selections. It preserves the Callgrind file and operation origins that native-costs.ts ordinarily discards.

### Why

The earlier pinned input hash started with 2b6d04a9. The required one starts with 817d8a8a. Esbuild embeds different relative paths in the bundle. The CLI's standard stages mode also leaves the five passes off. Either issue would weaken the comparison.

### What worked

Both recovered inputs matched the JS-043 records. The counter probe reported values for cycles, instructions, branches, branch misses, cache references and cache misses. The trace-repl capture started with the correct bytecode input. The profiled and timed text sections both start at 0x8080. Nine bytes differed before 0x8140, where the compiler's first function begins. The raw text comparison used `objcopy -O binary --only-section=.text`.

### What didn't work

The first search using `rg -n 'scp |ssh uu' ttmp/2026/12/12/CTK-JS-0*/scripts/*.sh tools/gate/src/ssh*` reported `zsh:1: no matches found: tools/gate/src/ssh*`. Found the host in .gate.d/01-hosts.ts. An early `ls -l "$W"/ctk-costs-*` had no matches before compilation reached the backend. Piping inspection commands through head produced `grep: write error: Broken pipe` and `sed: couldn't flush stdout: Broken pipe` when the reader stopped. These were display truncations.

### What I learned

The baseline used the ordinary production native binary with no call-site labels. Local assembler labels change the symbol table. The match to check for attribution is the byte sequence in the generated function ranges.

### What was tricky to build

The trace-repl CLI runs stages in its own directory. The wrapper must be absolute. It limits the recorded compiler histories while retaining the native attribution for all functions separately. Per-site attribution uses the existing first-origin rule.

### What warrants a second pair of eyes

Check that the ELF labels and sampled instruction pointers map to the enclosing function. Recursive call costs overlap.

### What should be done in the future

Read the flat ranking before choosing the V8 filters. Keep elapsed-time statements tied to r4779.

### Code review instructions

Review scripts/01 through 04 and compare the private edits to apps/js/src/stages.ts and apps/js/src/native-costs.ts.

### Technical details

Outputs exceeding the repository's evidence limit stay in ignored scripts/work. No timing or verdict requests. The original capture and all downstream profiles use batch serially.

## Step 2 — Verify executable identity, collect counters and recover the V8 graphs

The selected build ran successfully. Its first generated instruction is at 0x8140. The 2,461,999 bytes from there to the end of .text match the benchmark object. This gives us a basis for attributing native costs to the five enabled passes' output.

### Prompt Context

**User prompt (verbatim)** “where is the react-ssr specific IR and compiler code?” followed by “give me github links”

**Assistant interpretation** Link the actual local IR definitions and installation points at the published compiler revision. Show their relationship to this renderer.

### What I did

- Ran `batch bash "$S/04-perf.sh"`. Compared both standard outputs and the sampled run. Counted 712 userspace samples. Inspected native-costs.ts and the retained direct calls.
- Identified the selected graphs in apps/js/src and sent links pinned to 91b6357. Checked the body of destination.push at line 5545 of the bundle. It is a user closure that appends to a captured string.
- Ran `batch bash "$S/06-v8.sh" ../../trace-repl-wt/js-028 flushSubtree exports.createElement retryNode`. Retained the originals before the trace-repl importer. Both flush graphs, one createElement graph and one retryNode graph are available.

### Why

The profiled binary has extra labels. Its whole-file hash cannot prove identical execution. The local counters and the scheduled timing answer different questions. Treating destination.push as array push would also select the wrong optimization.

### What worked

The selected counts were iteration 34, dispatch 3, output 1, scan 1 and strings 1. Node and both CTK runs printed `51078 891038458`. Comparing the text slices using Python gave the same SHA-256 starting with 015362eb8f. Perf reported full event coverage. A minimal Python JSON probe on the two malformed V8 files found one instance of each broken literal per file. Escaping them decoded all 52 phases in each file. The final capture verified the archive.

### What didn't work

- The first 06-v8.sh command above reported `variant name "v-flushSubtree": use a-z, 0-9, '.', '_' and '-' (pass --variant)`. Lowercased the variant spelling only.
- Retrying reported `decode turbo-flushSubtree-14.json: invalid character '>' after array element`. Running `batch bash "$S/06-v8.sh" ../../trace-repl-wt/js-028 flushSubtree` with the raw file retained reproduced the error. The two unescaped quotes in HTML string constants occur after the graph phases. The wrapper fixes only those strings. No JavaScript or graph edges were edited.
- A history search with a date brace expansion reported `zsh:1: no matches found: ttmp/2026/12/11/CTK-JS-026*`. Searched ttmp/2026/12 recursively to find the failures in JS-023 and JS-027. A lookup for JS-043 sources/*.tsv similarly found no matches. The timing data is in CSV, Markdown and JSON. An inspection pipeline with grep -m4 produced `cat: write error: Broken pipe` after four matches.

### What I learned

A direct call site can have many compiled copies. Some record no calls because execution took an inlined path. Summing every inclusive call would count the renderer repeatedly.

### What was tricky to build

V8 deletes its staging directory on import failure. A minimal node wrapper runs the same binary with the same arguments and copies out the raw JSON before the importer sees it.

### What warrants a second pair of eyes

Check the two string replacements in 06-node.sh and the installed selections in 03-capture.sh.

### What should be done in the future

Reconcile self instruction costs to the exact Callgrind total and inspect the selected site histories.

### Code review instructions

Read the .tsv files as event, count and percent scheduled. Compare 06-v8.sh with trace-repl/pkg/v8/capture.go.

### Technical details

All generated outputs are in the ignored work directory. The trace archive variants are c, v-flushsubtree, v-createelement and v-retrynode.
