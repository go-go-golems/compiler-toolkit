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
