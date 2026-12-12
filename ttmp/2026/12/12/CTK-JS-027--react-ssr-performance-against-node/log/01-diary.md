---
Title: Diary
Ticket: CTK-JS-027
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
LastUpdated: 2026-12-12T11:35:00.284924615-05:00
WhatFor: ""
WhenToUse: ""
---

# Diary

## Step 1 — Locate the current costs

User request verbatim

> can  you now examine why react-ssr is so much slower than node, using a new docmgr ticket and writing a detailed analysis doc . use trace-repl to compare the optimizations at playa and all that. Create  a detailed analysis / design / implementation guide that is for a new intern, explaining all the parts of the system needed to understand what it is, with prose paragraphs and bullet point sand pseudocode and diagrams and api references and file references. It should be very clear and technical. Store in the ticket and the nupload to remarkable.

I started at 375dd14. CTK-JS-023 has a three-round timing pair and local six-render native counters from the same runtime. Its original React writeup predates collector changes. I will use fresh joins at the prop loop and attribute switch, and keep diagnostic experiments outside the production tree.

### Early evidence and failures

`batch bash $A/01-trace.sh pushStartGenericElement` followed by `bash $A/02-query.sh pushStartGenericElement` joined the exact @66. V8 LoadKeyed MEGAMORPHIC coexists with LoadFieldByIndex. The engine has special information from the enumeration. I stopped the server with Ctrl-C. This first run used 023's 04-stage-node.sh. I narrowed the stage wrapper to 03 for the additional roots.

`batch bash $A/01-trace.sh pushAttribute` failed with “decode turbo-pushAttribute-13.json: invalid character '>' after array element”. The same command with pushStyleAttribute gave “decode turbo-pushStyleAttribute-20.json: invalid character '>' after array element”. No graph claims from those attempts. A source search including apps/js/src/rtq/builtins.ts reported “No such file or directory”. The built-in definitions are in src/builtins.ts.

The next question is whether the final prototype needs sorting at all. In a private copy I changed only its OwnPropertyKeys filter. No later holder needs shadowing. Script 04 uses the same program, trainer output and build script as 023. The compiler's runtime source reader resolves relative to the copied module (rtq/sources.ts:7).

## Step 2 — Separate the cost of producing keys from the cost of consuming them

`batch bash $A/01-trace.sh exports.createElement` succeeded. I used 02 for exports.createElement, pushAttribute and pushStyleAttribute, then stopped the server. Only the first has its own TurboFan graph here. 09-graphs.py verifies the index input to LoadFieldByIndex in both successful captures. Script 06 reproduced 2,864 exits, 2,257 labelled keyed_load.

`batch bash $A/04-terminal.sh` and `batch bash $A/07-keyed.sh` tested independent edits in ignored copies of apps/js. The common build lines now live in 08. Script 05 checked the baseline, 544,265,383 Ir after filtering only the final holder and 686,138,549 Ir for the string-key fallback, both matching 51078 891038458. The latter still calls JSGetKeyed 36,384 times. `batch bash $A/11-check.sh` on the first copy matched Node for the new shadowing example and corpus/forin.js. The 20.94% reduction is an instruction count, with no timing claim.

An exploratory search including apps/js/src/import.ts reported “No such file or directory”. I looked up importProgram by symbol. A Python snippet generating script 07 warned “invalid escape sequence” for a backslash before ampersand. The printed diff confirmed the intended single edit to whole.ts. No production changes.
`git diff --cached --check` caught trailing whitespace in graphs.txt:27–31 for sites with no attributed nodes. Script 09 now prints a dash there.

## Step 3 — Guide review before revision

Evidence checkpoint a7e5664. During an initial sed and heredoc write the sandbox reported “bwrap: Can't bind mount /oldroot/ on /newroot/: Unable to apply mount flags: remount "/newroot/mnt/pico": No such device”. A follow-up wc confirmed the skeleton remained. Once the sandbox recovered I wrote and read back the complete draft.

### Comprehension review

The opening mentions the last holder before introducing inheritance. Define the prototype chain early and identify the toolkit and the host in the pipeline. The field-load diagram says “props parameter 3”, which could be mistaken for the third argument. Label node 3 with its actual Parameter[2]. Explain the cost of the visited check via ListHasKey.

### Technical review

The rank-order description should distinguish the temporary FixedArray of sorted entry numbers from the JSArray key lists. An Acorn comparison needs to explain what a fill does. Add exact API contracts for the enumeration operations and make the distinction between existing and future dynamic index loads explicit. Include a measured Node sample cross-check. Remove the suggestion that the two append deltas are statistically independent. Spell out how to read the artifacts on a clean checkout. Initial doctor flagged the conventional topic js as unknown in this repository's vocabulary. Use registered tooling and testing topics in this ticket.

## Step 4 — Deliver the reviewed guide

I addressed the review points above. The shell scripts passed bash -n, all four JSON joins had ok=true, ticket links and related files resolved, and I checked the diagrams against the code. docmgr validate frontmatter and doctor passed. The terminal-filter and fallback experiments remain isolated. No production change or timing request.

`remarquee upload bundle "$D" --name "CTK-JS-027 React SSR against Node" --remote-dir /ai/2026/12/12/CTK-JS-027 --toc-depth 2 --non-interactive` returned “OK: uploaded CTK-JS-027 React SSR against Node.pdf -> /ai/2026/12/12/CTK-JS-027”. This confirms cloud upload. Physical sync is unverified.

## Step 5 — Pin down the shadowing boundary

I extended the existing forin corpus program before editing the runtime. It uses the same last object both as a prototype and as a receiver so that losing its keys and leaking a shadowed key have distinct symptoms.

### Prompt Context

**User prompt (verbatim)**

> ok, now implement it.
>
> commit at appropriate intervals and keep a detailed diary as you work (using the diary format from the skill)

> don't overtest

**Assistant interpretation** Implement experiment A from the guide and keep validation narrow.

**Inferred user intent** Ship the measured local change while preserving JavaScript enumeration behavior.

### What I did

- Reused entries in apps/js/corpus/forin.js with a three-object chain drawn from scripts/10-shadow.js. Added no function or suite.
- Captured just forin.listing and forin.stdout with the repository capture script.

### Why

A single top-level case fits the existing compile. This is a semantic guard for a speed change. The old implementation should pass too.

### What worked

`batch /home/manuel/.cache/ctk-js/node-v22.23.5-linux-x64/bin/node --conditions=ctk-source apps/js/tools/capture-corpus.ts forin` produced 87 bytes. The listing header confirms Node 22.23.5. Git diff --check passed after recapture.

### What didn't work

- `head -65 apps/js/scripts/corpus.ts` reported “No such file or directory”. The package script points to tools/capture-corpus.ts.
- `batch npm run corpus -w apps/js -- forin` hit `OSError: [Errno 30] Read-only file system: '/run/user/1000/batch.start'`. Retried outside the sandbox. It ran, but the listing header said v24.18.0. Used the pinned executable directly for the final capture.
- `git diff --check` reported “apps/js/corpus/forin.stdout:2: trailing whitespace.” and the same on line 3. Added separators after both entry lists in the source before recapture.

### What I learned

The capture header uses the Node process running the script. Checking that header caught the version mismatch.

### What was tricky to build

The hidden middle x must block tail.x without suppressing tail.visible. Reading tail separately shows that x is enumerable there. The numeric key must precede the named keys.

### What warrants a second pair of eyes

Check that the generated listing and stdout came from the same final source. V8 addresses change throughout the listing.

### What should be done in the future

Run the fixture once against the changed native runtime at the next checkpoint.

### Code review instructions

Read the last lines of forin.js alongside the new stdout line. The production code is unchanged at this step.

### Technical details

Node printed `own=6 3=2 visible=4 | 3=2 x=1 visible=4 |`. No native verdict yet.

## Step 6 — Filter the last holder before collecting keys

I applied experiment A in the production runtime. The extended native fixture matched the pinned Node output. A source comparison also confirmed that the earlier React measurement exercised the same implementation, so I stopped there.

### Prompt Context

**User prompt** See Step 5.

**Assistant interpretation** Keep the measured optimization local to ForInEnumerate.

**Inferred user intent** Avoid unnecessary work in React's property loops without weakening shadowing rules.

**Commit (fixture)** `66d16eb` — CTK-JS-027: cover for-in shadowing through a null-prototype tail

### What I did

- In apps/js/runtime/keys.rtq, start each holder with KeysStrings and add KeysEnumerableOnly when its prototype is null.
- Updated the guide to identify the original comparison revision. On the new tree script 04 would apply no change.

### Why

Filtering every object would allow a hidden middle key to expose a deeper enumerable name. Skipping the last object would lose valid indices and names. The existing bit mask avoids both errors and needs no cache.

### What worked

- With TMPDIR set to this ticket's scripts/work, `batch node --conditions=ctk-source --stack-size=4000 apps/js/src/cli.ts run apps/js/corpus/forin.listing --whole --engine native --check` exited 0 with “same output as node”.
- From the repository root, with W pointing to that work directory, `diff -qr apps/js/src "$W/copy/src"` showed no differences. `diff -ru "$W/copy/runtime" apps/js/runtime` showed only the two comment lines by the new filter.

### What didn't work

No failures in the production edit or native check.

### What I learned

The earlier six-render React result applies to this source change. Its saved output is `51078 891038458`. The 20.94% instruction reduction remains an experimental measurement. There is no new wall-time result.

### What was tricky to build

The filter depends on the current holder. Testing the receiver once would miss the common Object.prototype case. The traversal still reads the prototype after collecting keys, so it keeps no extra pointer live across allocation.

### What warrants a second pair of eyes

Check that the visited list still sees hidden names on every nonterminal holder and that ForInNext still handles deletion. No changes to other callers of OwnPropertyKeys.

### What should be done in the future

Leave wall-time measurement and wider validation to the coordinator. No second optimization in this change.

### Code review instructions

Read ForInEnumerate at apps/js/runtime/keys.rtq:187 beside the fixture in 66d16eb. The native command above is the only new execution check.

### Technical details

OwnPropertyKeys already passes the enumerable flag to SortedDictionaryEntries before sorting and checks DontEnum in the fast descriptor loop. This saves temporary entries upstream while leaving the final attribute test in place.

## Step 7 — Measure the production runtime on uu

I timed only React SSR against Node for three rounds. The shared enumeration change at d7af2a9 reduced median elapsed time by 18.51% relative to r4695.

### Prompt Context

**User prompts (verbatim)**

> measure benchmark

> what's the SSR runtime though, is this an optmization in the compiler itself? what is react SSR specific?

**Assistant interpretation** Measure the wall time and distinguish the benchmark from the compiler runtime.

**Inferred user intent** Understand how much of the instruction saving reaches an application and which programs can benefit.

**Commit (code)** `d7af2a9` — CTK-JS-027: filter non-enumerable for-in keys on the last prototype holder

### What I did

With N set to the ticket directory, ran the following once.

~~~sh
batch env OUT="$(realpath "$N")/sources/timing" tools/bench-js/uu.sh js027-forin --workloads react-ssr --builds node,ours-pgo --rounds 3
~~~

### Why

This matches the React portion of r4695. Node in the new run supplies a contemporaneous reference.

### What worked

Request r4699 passed both items. Every checksum matched. Node took 343.81 ms versus 343.79 ms previously. Native PGO fell from 2,012.15 to 1,639.68 ms.

### What didn't work

No failed runs. The harness flagged the separate native startup row for spread. Neither React row was flagged.

### What I learned

The measured ratio fell from 5.85 to 4.77. The compiler supplies ForInEnumerate to compiled JavaScript generally. React supplies the repeated property loops in this benchmark.

### What was tricky to build

The benchmark times a process containing 200 renders. Dividing by 200 gives an amortized cost including startup, not an individual request latency.

### What warrants a second pair of eyes

The baseline comes from a separate request on the same host. The earlier 20.94% figure counts instructions for six renders.

### What should be done in the future

No additional measurement needed for this change.

### Code review instructions

Compare sources/timing/js027-forin.csv rows 4–5 with CTK-JS-023 sources/timing/js023-map-checks.csv rows 6–7.

### Technical details

Job j4701 ran on uu with Node 22.23.5. Native process times ranged from 1,637.50 to 1,641.91 ms. Compilation was outside the timed process.

## Step 8 — Connect CPU samples to a compiler decision

I profiled the production filter and isolated the cost of handling two internalized strings earlier in GenericStrictEqual. The new trace ties an individual call to its JavaScript literal. The comparison experiment is confined to scripts/work/equality.

### Prompt Context

**User prompts (verbatim)**

> ok, zone into the existing gap with trace-repl more. is it death by 1000 cuts, at this point?

> can you run a profiler or something like that to find actual hotspots (either through wasm / emulator or just using host `perf` or so?)

> can you trace native instructions back to which optimizations caused them? 8.6% is not all that much, do you think it's a whole set of optimization passes and techniques that overall make react ssr so much faster on node?

> you are allowed to use perf

> yeah i think it would be great if we could kind of "flamegraph optimization techniques" in addition to "flamegrap execution hotspot froms the original code", although both go hand in hand I think.
>
> Do you think extending trace-repl could help here?

> if you can't do perf by yourself, tell me if I can help you out and set things up properly

> how do I enable it (userspace perf)

> ok done

**Assistant interpretation** Find measured costs, trace them back to compilation choices and assess a trace-repl extension.

**Inferred user intent** Prioritize optimizations by work they can remove.

### What I did

At 200f4d0 I used scripts/01-trace.sh and 02-query.sh on getChildFormatContext, then stopped the loopback server. I ran scripts 12 through 15 individually under batch. Script 16 summarizes the saved artifacts. A and W below denote the ticket scripts directory and its work subdirectory.

### Why

Flat cycles locate CPU costs. Callgrind gives the actual calls that led there. Changing only one helper in a private copy tests how much of its inclusive budget is removable.

### What worked

- The new trace has one V8 graph. Fourteen word comparisons consume node 324. The CTK calls survive inline, simplify and gvn.
- Script 12 matched Node, reducing 544,265,383 to 497,478,107 Ir. Script 14 measured the first call at 0x13117d. Its separate run counted 544,263,951 Ir overall, a difference of 1,432. I kept the original paired baseline for percentages.
- The user enabled user-only sampling. The final script 15 captured 1,497 samples with zero lost and matched Node. I told the user they could restore the host policy.

### What didn't work

- `batch bash "$A/01-trace.sh" pushStartInstance` reported `decode turbo-pushStartInstance-12.json: invalid character '"' after array element`. The corresponding flushSubtree capture reported `decode turbo-flushSubtree-14.json: invalid character '>' after array element`. No graph claims for those functions. I removed their unused stage selections.
- `perf stat -e cycles:u true` initially reported “Access to performance monitoring and observability operations is limited.” at paranoid 4, also outside the sandbox. `sudo -n /usr/bin/perf stat -e cycles:u /usr/bin/true` returned “sudo: a password is required”. After user action the ordinary probe succeeded at 2.
- `batch bash "$A/13-sample.sh"` initially failed diff with “0a1” because gprofng printed “Creating experiment directory” on stdout. Filtering that line gave the expected checksum. I fixed the script. The header warned “Collection interval timer period was changed (997 -> 0); profile data may be unreliable”. Only 17 samples represented 1.72 seconds of user CPU. Discarded this profile and reused the binary.
- `batch bash "$A/15-perf.sh"` initially failed with the same access diagnostic using --call-graph dwarf,8192. The probes `batch perf record --all-user -N -e cycles:u -F 997 --call-graph dwarf,8192 -o "$W/sample/probe.data" -- /usr/bin/true` and `batch perf record --all-user -N -e cycles:u -F 997 --call-graph lbr -o "$W/sample/lbr.data" -- /usr/bin/true` were denied. Flat collection worked.
- The search `rg -n 'setitimer|SIGPROF|sigaction|timer_settime' packages/wasm*` failed with “no matches found: packages/wasm*”. I did not establish the timer issue's cause. Truncating output with head also produced “grep: write error: Broken pipe” and “gzip: stdout: Broken pipe”. Script 16 reads the full archive.

### What I learned

The top self cost by cycles is also the top one by Ir. The broad shortcut raises the cost of some non-string comparisons.

### What was tricky to build

The trace captures the 200-render source. The six-render binary has its own addresses. I checked the literal value, call target and order explicitly. There is no general machine-PC mapping in the stages file.

### What warrants a second pair of eyes

Inspect the experiment's type guards and avoid attributing all cycles of a shared helper to the illustrated caller.

### What should be done in the future

Use a compiler-produced origin map for broader attribution. Keep the experiments out of production.

### Code review instructions

Review sources/switch.txt with sources/getChildFormatContext.json and sources/hotspots.tsv. Script 16 checks that selected inclusive roots do not call one another.

### Technical details

perf sampled user cycles on the workstation. The previous process medians came from uu. No new timing request.

## Step 9 — Compare execution costs with optimization opportunities

I added the second report and an offline HTML view. The evidence commit is fe732df. The HTML separates measured cycle shares from caller costs and controlled deltas.

### Prompt Context

**User prompts** See Step 8.

**Assistant interpretation** Evaluate how trace-repl could connect execution and compiler decisions.

**Inferred user intent** Distinguish dispersed source costs from repeated optimization opportunities.

### What I did

Extended script 16 to render the saved counts as expandable tables and bars. Linked the view from index.md and design-doc/02. Documented the site join, its limits and a proposed first acceptance case.

### Why

A flat sample cannot recover a caller stack. Explicit measured edges answer the caller question for instructions while preserving the integrity of the cycle profile.

### What worked

Running `python3 "$A/16-hotspots.py"` regenerated the text evidence without differences. A local check found all report links, 28 balanced details elements and the retryNode increase of 726,468 Ir. `docmgr doctor --ticket CTK-JS-027 --stale-after 30` passed.

### What didn't work

No further collection attempted. No browser rendering check.

### What I learned

Four callers make up 91.22% of the strict comparison budget. Four non-nested runtime entry points cover 46.36% of total instructions.

### What was tricky to build

Use the sample period as the cycle weight and keep descendant costs out of the self ranking. The HTML explicitly labels the metric and denominator in each panel.

### What warrants a second pair of eyes

Check the manual site correspondence in the second report. An automated join would require a code range map from the same build.

### What should be done in the future

Start with the two switch arms as a small validation case before expanding trace-repl.

### Code review instructions

Open sources/hotspots.html locally and expand GenericStrictEqual and retryNode. Compare the deltas with sources/hotspots.tsv.

### Technical details

The HTML uses native details elements and embeds its counts. The trace-repl changes are a proposal only.
