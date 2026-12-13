---
Title: Diary
Ticket: CTK-JS-044
Status: complete
Topics:
    - tooling
    - testing
DocType: log
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: "Reproduction, trace repair, profile analysis, offline replay and reporting."
LastUpdated: 2026-12-12T19:55:42.043702447-05:00
WhatFor: "Record decisions, failed attempts, verification and commits."
WhenToUse: "When reproducing the CTK-JS-044 evidence."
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

## Step 3 — Join execution counts to compiler decisions and replay a smaller lowering

**Commit (code)** c3dcf0b recorded the inputs, counters and trace capture. This step analyzes those files. No new profiling run was needed.

### Prompt Context

**User prompt** Original CTK-JS-044 request in step 1. **Assistant interpretation** Separate a hot source location from the work a compiler change could remove.

### What I did

- Read `nm -n -S` symbols and checked `objdump -d --no-show-raw-insn -M intel` on the generated x86-64 object. A probe of `readelf -SW` confirmed both .text virtual addresses and sizes. Ran `python3 "$S/05-costs.py"`. Cross-checked the function addresses at sampled instruction pointers using one common load address. Aggregated the original direct calls by site, caller and target.
- Ran `batch bash "$S/07-serve.sh" ../../trace-repl-wt/js-028` and `bash "$S/09-query.sh"`. A first successful join included an uninformative register assignment at 116. Queried the same archive at 121 instead for the intervening property access. All three responses had the requested site counts. Stopped the server with Ctrl-C (exit 130).
- Read the generated assembly alongside the V8 joins. Checked literal handling in source.ts, translate.ts, whole.ts, js.rtq and elements.rtq. Ran `python3 "$S/10-replay.py"` to test two recognition rules against all nine recorded function histories and reconstruct the hot output path.
- Compared the IR cost of the actual keyed definitions with the literal-store helper already used on exactly those slots. This is a substitution estimate from two observed sets of calls. The compiler and its outputs remain unchanged.

### Why

The hot JS frames contain inlined code, interruptible operations and calls to memory management. A recursive edge had 57 billion inclusive instructions in an 8.44 billion instruction run. Exclusive measurements and a small proof over the input IR distinguish them. JS-023's 07-cost.py requires compressed function IDs. This capture instead has uncompressed per-instruction positions. The ticket reuses the native origin join from native-costs.ts and separately accounts for instruction addresses.

### What worked

Exactly 8,443,798,867 self instructions reconcile to Callgrind. The recorded periods total 2,940,737,280 over 712 samples. All observed sample labels inside generated code agree with one page-aligned slide. The V8 variants each printed the expected line. At retryNode@112, one block has three computed slots and three ordered stores. Forbidding intervening loads matched nothing. Allowing an unrelated named load without moving it matched all three stores, accounting for all 1,354,800 JSDefineOwnKeyed calls.

### What didn't work

- `python3 "$S/05-costs.py"` first raised `KeyError: 'ctkw_memory_copy@plt'`. The linker stub has no generated function symbol. Charge it to host work. A stricter callee check then raised `AssertionError: ('(below main)', '0x25c5e0')`. Callgrind names the one entry below the host trampoline specially. Retained its target address and cross-checked every other in-image callee against nm. The chained `head` found no host.tsv until the corrected run.
- A Python summary of the initial 09-query.sh results raised `KeyError: 'compiles'`. The client wraps results in `{ok,value}`. The script now checks the wrapper and saves value only. A source inspection using `rg ... apps/js/runtime/{*heap*,*gc*,*alloc*}.rtq` gave `zsh:1: no matches found: apps/js/runtime/*heap*.rtq`. Read gc.rtq directly. An early-stop bytecode selection through awk produced `gzip: stdout: Broken pipe` after the selected listing. A truncated edge listing also printed `grep: write error: Broken pipe`.
- A strict contiguous initialization sequence failed because offset 121 reads task.keyPath. The fresh array does not appear in the load's operands. Kept the expression in place. Do not generalize the result to arbitrary intervening effects.

### What I learned

The output pass redirects an array builtin. The final flush loop calls a different function, already inlined here. Its cost spans tagged index conversion, guards and string accumulation. The three element definitions in retryNode have much simpler preconditions. A packed array starts initialized. Calling the existing literal-store helper with undefined again before the real definition repeats work.

### What was tricky to build

Callgrind and hardware counters count different events. In particular, the native collector clears old space and the library memset is unusually prominent under Valgrind. The native stack register is rsp, while rbp holds JS data too. Count only explicit rsp memory operands as a proxy, without labeling them all spills.

### What warrants a second pair of eyes

Verify that a future transformation treats mixed literals and holes separately and preserves a moving collector's roots across keyPath lookup. Verify that the property access can throw before any following store.

### What should be done in the future

Write a narrow proposal for literal initialization. Keep the flush loop as the competing, broader option. Check both against the budget already observed.

### Code review instructions

Start with sources/literal-replay.json and retryNode.json, then the cost records in sites.tsv. The unmodified native PC slice in flush.tsv supports the manual block boundaries in 10-replay.py. Check 05-costs.py's pending-call distinction against the Callgrind grammar.

### Technical details

Every table remains below the repository evidence size limit. The native symbol and capture details are pinned in sources/proof.json. The loop breakdown is tied to that generated text hash.

## Step 4 — Document the comparison and close the investigation

**Commit (code)** 0614647 recorded the native attribution, graph joins and replay. This step completes the report and closes the ticket.

### Prompt Context

**User prompt** Original request in step 1 and the GitHub link request in step 2. **Assistant interpretation** Give a short status summary and leave enough evidence for the next implementation.

### What I did

- Wrote the report, including the optional pass map at published revision 91b6357, the three site histories, five competing explanations, a scoped design and the evidence needed to keep the next change.
- Related the code and evidence through docmgr, checked off the third task and closed CTK-JS-044. Ran `docmgr doctor --ticket CTK-JS-044 --stale-after 30` and `git diff --check`. Checked shell syntax with `bash -n`.
- Verified the 61 links in the index and report against the worktree or the pinned Git tree. Read back the saved program outputs and the aggregate table columns and recomputed the helper costs from the recorded counts.

### Why

The fastest path to a decisive implementation is the fresh literal. The collector and the flush loop each have larger inclusive costs, and their removable share is less clear. Keeping evidence of those alternatives makes the decision revisitable.

### What worked

All docmgr and link checks passed. Three V8 outputs plus the CTK counter and sample runs matched Node. Self Ir, sample count and summed sample periods reconciled. The replay's full helper delta is 2.599% of total Ir.

### What didn't work

No new failures during reporting. The fallback generator in 01-input.sh remains unexercised because the original inputs were recovered. The investigation did not measure the proposed substitution on a changed executable.

### What I learned

The captured Ign graph still has the proof before TJS lowering. A direct frontend change can use that information without changing Mid. At createElement@186 an ordinary assignment to a hole would have different prototype behavior, so that case stays separate.

### What was tricky to build

Separating the measured two sets of helper invocations from the modeled substitution and from the scheduled time was important. The saved V8 rows use the final TurboFan graph, with the later machine pipeline outside that comparison.

### What warrants a second pair of eyes

A future implementation should confirm the plan applies to the same object when entering a generic resume block and that the first property expression is evaluated once.

### What should be done in the future

Consider CTK-JS-045 for the design in report section 7. The request ends with the investigation and overview.

### Code review instructions

Start with report sections 1, 5.3 and 7. Check the literal replay against the two helper paths. Section 8 gives the commands for regeneration.

### Technical details

No compiler or runtime edit, remote timing request, test suite, push or external publication. The loopback trace-repl server has been stopped.
