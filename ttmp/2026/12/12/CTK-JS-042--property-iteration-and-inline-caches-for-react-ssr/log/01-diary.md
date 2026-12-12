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
