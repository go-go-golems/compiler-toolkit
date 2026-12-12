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
Summary: ""
LastUpdated: 2026-12-12T18:06:21.197463231-05:00
WhatFor: ""
WhenToUse: ""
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
