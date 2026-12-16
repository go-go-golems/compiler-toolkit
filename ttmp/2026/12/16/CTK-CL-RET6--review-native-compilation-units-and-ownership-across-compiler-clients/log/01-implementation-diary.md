---
Title: Implementation diary
Ticket: CTK-CL-RET6
Status: active
Topics:
    - frontend
    - testing
DocType: log
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: ""
LastUpdated: 2026-12-16T02:44:37.19308048-05:00
WhatFor: ""
WhenToUse: ""
---

# Implementation diary

## Step 1 — Count whole units, active duplicates and calls before choosing a layer

The release build installs thousands of native images in a real system. I started at the compiler boundary and compared two possible sources of unnecessary work. The first is repeated assembly while an equivalent image is still alive. The second is compiling a new unit that is never entered.

A complete saved ASDF application gave a much stronger answer than an isolated expression. Two starts reached only one of the 1,043 linked units. This makes entry time a more promising place to reduce work than caching shared objects.

### Prompt Context

**User request (verbatim)**

ok, the goal is to create an industrial-grade lisp compiler. continue following the roadmap and for whatever tickets ahead of you Create  a detailed analysis / design / implementation guide that is for a new intern, explaining all the parts of the system needed to understand what it is, with prose paragraphs and bullet point sand pseudocode and diagrams and api references and file references. It should be very clear and technical. Store in the ticket and the nupload to remarkable.

As you then go trough the tickets and work (in parallel subagents or serially), before you start a ticket, make sure to flesh out the design document in full with all the gained new knowledge, and then start working on them, commit at appropriate intervals and keep a detailed diary as you work (using the diary format from the skill)

After each ticket is done,  write a detailed project report for the obsidian vault as a deep dive technical analysis blog post using a textbook writing style (no analogies, see skill).

Do add some "retrospective" tickets in there that are used to assess and refactor and tighten up things and take a step back, to stay in line with building a powerful reusable toolkit, using common lisp as a pressure point to make the thing coherent, elegant, reusable, consistent, around a set of sound core components.

Leverage the fact that we can so easily define IRs and compiler passes and different approaches to be bold and not hesitate to run experiments and try different avenues.

 Commit and push the bsidian vault when done (go-go-parc vault).

**Continuation (verbatim)**

continue

### What I did

Created this worktree at `8df03f6` and registered the ticket before editing any production code. Read `Session.use`, `Machine.installPool`, `Native.compile`, `withWindowImage`, the N-API loader and the toolkit instrumentation and stage contracts. Used isolated local Gate trees for a minimal probe, a cold system, ordinary FASL loads, repeated EVAL and a restored application. Split the observer from the first driver for the second experiment. Retained both original receipts.

### Why

A string duplicate in the generated assembly gives only an upper bound on live sharing. A delayed decision can avoid work before target emission and avoid a new sharing protocol.

### What worked

The stage hook yielded two equal 3,482-character assembly strings for two evaluations of the same arithmetic form. In the full cold build 120 of 2,276 requests coincided with another live copy. On restore the two starts returned 43 and 44 and entered one function eight times in total. Local Gate trees `3070db3954129ce6`, `1217db3dd786a288` and `f27683b2cc07ac07` passed.

### What didn't work

An initial directory check `ls ttmp/2026/12/16/CTK-CL-RET6--review-native-compilation-units-and-ownership-across-compiler-clients/gate/` returned `No such file or directory`. I created the directory for this ticket's Gate scripts. Two exploratory searches included nonexistent filenames. `rg -n 'graph\(|tk.stages|formGraph|bytecode.*node' apps/common-lisp/src/world/{core,image,bytecode,unit,compiler,session,machine}.ts` reported `rg: apps/common-lisp/src/world/compiler.ts: No such file or directory (os error 2)`. `rg -n 'define\w*\(|.cache\b' packages/toolkit/src/graph.ts` reported `rg: packages/toolkit/src/graph.ts: No such file or directory (os error 2)`. I read `world/bytecode.ts` and `packages/toolkit/src/stages.ts`. No Gate verdict failed.

### What I learned

A link per installed pool is an appropriate ownership boundary. It is an unnecessarily early decision point on restore. The experiment deliberately keeps all assembly strings for exact comparison. The executable must never acquire that responsibility.

### What was tricky to build

A single region can return an immediate request without calling native code. I counted actual calls to each generated function separately from linked images, total functions and resumptions.

### What warrants a second pair of eyes

A restored image and a fresh program have different initial entries. Keep active callers in their original execution mode when another entry switches a shared pool. Preserve the existing publication of roots before a user callback.

### What should be done in the future

Deliver the design before implementation, including the eager control, observable policy timing, real workloads and a measurement plan on uu.

### Code review instructions

Compare the exact aggregation in `scripts/01-observe.mjs` to the UNITS records in `sources/01-census.txt` and `sources/02-restore.txt`. Start with `scripts/00-probe.mjs` to trace a single link.

### Technical details

```sh
docmgr ticket create --ticket CTK-CL-RET6 --title "Review native compilation units and ownership across compiler clients" --topics frontend,testing && docmgr doc add --ticket CTK-CL-RET6 --doc-type design-doc --title "Choosing a native compilation unit and measuring repeated compiler work" && docmgr doc add --ticket CTK-CL-RET6 --doc-type log --title "Implementation diary"
docmgr task add --ticket CTK-CL-RET6 --text 'Count declared functions, exact duplicate images and simultaneous ownership on real Lisp workloads' && docmgr task add --ticket CTK-CL-RET6 --text 'Specify a measured compilation strategy with explicit scope, lifetime, diagnostics and a second caller' && docmgr task add --ticket CTK-CL-RET6 --text 'Exercise both native targets, observer failure, registry cleanup, equivalent program results and isolation' && docmgr task add --ticket CTK-CL-RET6 --text 'Measure the cost of preparation, linking, execution and release on uu, keep only a justified design' && docmgr task add --ticket CTK-CL-RET6 --text 'Publish the review with limitations and concrete next steps for production Lisp'
npm run -s gate -- link ttmp/2026/12/16/CTK-CL-RET6--review-native-compilation-units-and-ownership-across-compiler-clients/gate/50-census.ts && CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base 8df03f6 --no-supersede --also cl/window-probe --suites cl/window-probe; npm run -s gate -- unlink 50-census.local.ts
npm run -s gate -- link ttmp/2026/12/16/CTK-CL-RET6--review-native-compilation-units-and-ownership-across-compiler-clients/gate/50-census.ts && CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base 8df03f6 --no-supersede --also cl/window-census --suites cl/window-census; npm run -s gate -- unlink 50-census.local.ts
if test -L .gate.d/50-census.local.ts; then CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base 8df03f6 --no-supersede --also cl/window-restore --suites cl/window-restore; else npm run -s gate -- link ttmp/2026/12/16/CTK-CL-RET6--review-native-compilation-units-and-ownership-across-compiler-clients/gate/50-census.ts && CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base 8df03f6 --no-supersede --also cl/window-restore --suites cl/window-restore; npm run -s gate -- unlink 50-census.local.ts; fi
```

## Step 2 — Select a pool at program entry and preserve the current frame

Committed the baseline as `63b8498` and the 5,947-word pre-implementation guide as `b6a9837`. The guide was available on reMarkable before editing the machine. Its recommendation follows from the difference between two simultaneous copies and completely unused code.

Keeping the policy in the Lisp runtime is a deliberate boundary. The monitoring hook is reusable toolkit infrastructure. First-entry activation needs the particular language's ownership and resumption rules.

### Prompt Context

Continuing the request in Step 1.

### What I did

Documented the target interface, lifecycle, alternatives, evidence, callback order, workload controls, verification and file map. Identified `fromCore(...).set('bytecode',...)` as the existing graph operation used for relocated files. Related the design to the key owners and checked the ticket.

### Why

Rebuilding from the two stable installed program fields allows a delayed link without retaining expansion state, stage closures or loader temporaries.

### What worked

docmgr doctor reported all checks passed. The upload and independent directory listing show `CTK-CL-RET6 Native compilation by program entry` in the December 16 folder.

### What didn't work

The first `git diff --cached --check -- ttmp/2026/12/16/CTK-CL-RET6--review-native-compilation-units-and-ownership-across-compiler-clients/{index.md,tasks.md,changelog.md,README.md,gate,log,sources,scripts}` reported `log/01-implementation-diary.md:35: trailing whitespace.` I trimmed trailing spaces from the reproduced prompt line and reran the scoped check before committing.

### What I learned

Only `Machine.drive` reads `frame.unit`. It can keep a borrowed executable, which makes nested activation local to future calls with no polling in the hot loop.

### What was tricky to build

A top-level installer already publishes its frame before linking. Preserve that order for both modes. A restored program has no new entry frame.

### What warrants a second pair of eyes

Verify the entry count is per offered program entry, not per service request. Inspect both the existing eager control and the schedule that rejects the initializer.

### What should be done in the future

Implement selection and its caller-facing documentation, then check both execution paths in isolation before launching the complete matrix.

### Code review instructions

Read the two experimental tables, the entry contract and the nested-call timeline before reviewing machine.ts.

### Technical details

```sh
docmgr task check --ticket CTK-CL-RET6 --id v43i && docmgr doc relate --doc ttmp/2026/12/16/CTK-CL-RET6--review-native-compilation-units-and-ownership-across-compiler-clients/design-doc/01-choosing-a-native-compilation-unit-and-measuring-repeated-compiler-work.md --file-note "apps/common-lisp/src/world/machine.ts:Entry publication, program ownership and release" --file-note "apps/common-lisp/src/world/backend.ts:Portable language backend and executable contract" --file-note "apps/common-lisp/src/world/image.ts:Recovered pools and independent verification" --file-note "packages/toolkit/src/stages.ts:Fixed Core and bytecode inputs" --file-note "packages/run/src/native/window-image.ts:Private verified native mappings" && docmgr doctor --ticket CTK-CL-RET6 --stale-after 30
remarquee upload bundle /tmp/ctk-cl-ret6-units/ttmp/2026/12/16/CTK-CL-RET6--review-native-compilation-units-and-ownership-across-compiler-clients/design-doc/01-choosing-a-native-compilation-unit-and-measuring-repeated-compiler-work.md --name "CTK-CL-RET6 Native compilation by program entry" --remote-dir "/ai/2026/12/16/Compiler-Toolkit/Common-Lisp" --latex-header-file ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/03-wrapping.tex --toc-depth 2 --non-interactive
remarquee cloud ls /ai/2026/12/16/Compiler-Toolkit/Common-Lisp |grep RET6
```
