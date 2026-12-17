---
Title: Cross application qualification diary
Ticket: CTK-CL-PERF-12
Status: active
Topics:
    - testing
    - tooling
DocType: log
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: Implementation evidence and decisions for CTK-CL-PERF-12
LastUpdated: 2026-12-16T15:14:27.537859581-05:00
WhatFor: Record the work and its validation
WhenToUse: Before resuming implementation or interpreting the measurements
---

# Implementation diary

## Step 1: Freeze an independent application before integration

I chose a build-impact analysis over the Common Lisp compiler's own TypeScript modules as the second application. This input exercises graph traversal, arrays, ordinary calls, result construction and repeated computation without the regular expression service. The shape is grounded in the earlier release, before any tuning on this workload.

### Prompt Context

**User prompt (verbatim)**

> ok, create the tickets, for each Create  a detailed analysis / design / implementation guide that is for a new intern, explaining all the parts of the system needed to understand what it is, with prose paragraphs and bullet point sand pseudocode and diagrams and api references and file references. It should be very clear and technical. Store in the ticket and the nupload to remarkable.
>
> Adjust when and if needed and update the design docs accordingly.
>
> Then work on them, in parallel if appropriate, and after each big milestone,  write a detailed project report for the obsidian vault as a deep dive technical analysis blog post using a textbook writing style (no analogies, see skill).
>  Commit and push the bsidian vault when done (go-go-parc vault).

**Assistant interpretation**

Requalify the new paths on a separate workload and review the toolkit before changing any defaults.

**Inferred user intent**

Make each performance claim traceable to correct behavior on a reproducible workload.

### What I did

- Created the docmgr workspace and guide, then inspected existing dependency extraction and pinned the source tree at `e544e74`.
- Captured the sorted file names and directed dependency relation in `sources/00-modules.json`. Inspected local declarations before writing the extractor. Built a separate qualification design which compares all affected and mutually reachable sets.
- Cross-linked the earlier measured scope of stack planning. Verified `docmgr doctor` and 33 relative links before adding the final index and README pointers. Uploaded the guide.

### Why

The event reporter is now development data. Choosing hot library programs in that application and using the same application for the only qualification result would overstate generalization.

### What worked

`python3 -B ttmp/2026/12/16/CTK-CL-PERF-12--requalifying-common-lisp-performance-across-applications/scripts/00-input.py` reported `e544e74901ab2017a9bd5227f1cbe05d695703b6 149 files 1021 declarations 985 distinct edges 3d9bc51395d507aeb0cc66df11da02a5bf0d97c41b5e5a9ba96d29e72aaa847f`. The cloud returned `OK: uploaded CTK-CL-PERF-12 Cross application qualification.pdf -> /ai/2026/12/16/Compiler-Toolkit/Common-Lisp/Performance`.

### What didn't work

The command `rg -n 'createSourceFile|preProcessFile|dependenc(y|ies).*(source|import)|imports\\(' scripts/ tools/ .gate.d/ -g'*.{mjs,ts,py}'` printed `rg: scripts/: No such file or directory (os error 2)`. The bundling code is in `packages/toolkit/scripts/quickjs-check.mjs`. A search limited to semicolon-terminated imports undercounted declarations. The input extractor admits the observed optional terminator and verifies each target against the same pinned tree.

### What I learned

A name-only inventory of edge endpoints misses isolated files. A full list from `git ls-tree` establishes the actual vertex population. Include the diagonal in the reference closure so an edited file always affects itself.

### What was tricky to build

Our input is a declared, syntactic dependency relation, including type-only imports and re-exports. It is suitable for the application study without a general TypeScript parser. The bundler rewrites code and drops type imports, so it would answer a different question.

### What warrants a second pair of eyes

Review that the active source tree cannot leak into graph extraction. The second review point is the distinction between solving a single query repeatedly, doing all module queries and timing a previously computed answer.

### What should be done in the future

Implement the independent oracle and application, measure the controls and revisit qualification when the three implementation branches exist. Preserve the original held-out measurement before adapting any deployment policy.

### Code review instructions

Read the guide sections on relation direction and independence. Compare the digest in the guide with the output of the generator. Check the pinned tree and membership of isolated vertices.

### Technical details

```sh
docmgr ticket create --ticket CTK-CL-PERF-12 --topics testing,tooling --title 'Requalifying Common Lisp performance across applications' && docmgr doc add --ticket CTK-CL-PERF-12 --doc-type design-doc --title 'Checking the compiler against SBCL on a second application and reviewing the toolkit' && docmgr doc add --ticket CTK-CL-PERF-12 --doc-type log --title 'Cross application qualification diary'
docmgr task add --ticket CTK-CL-PERF-12 --text 'Freeze a second application, its answers, the comparison policy and a release manifest' && docmgr task add --ticket CTK-CL-PERF-12 --text 'Exercise all combined optional paths and repeat semantic and installed checks' && docmgr task add --ticket CTK-CL-PERF-12 --text 'Measure both applications across fresh processes with SBCL and the earlier toolkit as controls' && docmgr task add --ticket CTK-CL-PERF-12 --text 'Review shared APIs, choose defaults and publish the final engineering decisions'
python3 -B ttmp/2026/12/16/CTK-CL-PERF-12--requalifying-common-lisp-performance-across-applications/scripts/00-input.py
docmgr doctor --ticket CTK-CL-PERF-12 --stale-after 30
remarquee upload bundle ttmp/2026/12/16/CTK-CL-PERF-12--requalifying-common-lisp-performance-across-applications/design-doc/01-checking-the-compiler-against-sbcl-on-a-second-application-and-reviewing-the-toolkit.md --name "CTK-CL-PERF-12 Cross application qualification" --remote-dir "/ai/2026/12/16/Compiler-Toolkit/Common-Lisp/Performance" --latex-header-file ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/03-wrapping.tex --toc-depth 2 --non-interactive
```

## Step 2: Freeze every graph answer and measure the cost of a request

I built the second service before integrating any new compiler implementation. Its source and the independent answer are complete. The first pilot exposed a communication effect large enough to change how to measure SBCL.

### Prompt Context

**User prompt**

See Step 1.

**Assistant interpretation**

Requalify the new paths on a separate workload and review the toolkit before changing any defaults.

**Inferred user intent**

Make each performance claim traceable to correct behavior on a reproducible workload.

### What I did

- Implemented graph indexing, bounded marking, complete sorted sets and a checked numeric projection in `scripts/02-impact.lisp`. Added an independent bitset transitive closure and checked the five-node hand example in `02-answer.py`.
- Exercised the same generated source via `Session` and `restore` on both hosts and SBCL compile-file on uu. Built one image per installation, rechecked every vertex and measured a sweep and a cached reply for each engine.
- Kept the complete relation, all answers and live counters including the path through the generated code.

### Why

Every module identity matters. The graph deliberately exercises vector reads and writes with changing values, worklists and back edges without inheriting the earlier scanner workload. An executable path with zero VM steps can still cross the native boundary repeatedly.

### What worked

`r11169` proved image argument passing, vector construction, a native link with 158 invocations and a valid SBCL comparison on x64. `r11177` passed all three items. All modules agreed exactly, with 12,280 affected memberships, 66 distinct components and a largest component of 79 modules. The reserved CPU pilot `r11186` measured 2.110 s for 149 VM requests and 5.296 s on entry. Both native policies executed 2,376,500 invocations and 2,852,659 services while VM dispatches fell from 10,511,806 to zero.

### What didn't work

The probe reported `SBCL absent` on bling. That is why the independent SBCL check is required on uu while both toolkit targets stay required. The pilot measured 1.608 ms for 149 SBCL cached responses compared with 2.477 ms for actual computations. Subtracting two protocol timings would be a fragile estimate of the algorithm cost.

### What I learned

One language-level sweep can retain full validation at each vertex in correctness mode and reduce the request channel to one exchange in timing mode. This is a protocol adjustment determined by the control. No compiler choice used the graph outcomes for tuning.

### What was tricky to build

The number of live Lisp integer results differs from the number of host operations. The worker must close the session and compare released, linked and live bytes even when the entire warm sequence used no interpreted instruction.

### What warrants a second pair of eyes

Check that the source from `02-answer.py` is the same byte string offered to both compilers, and that each engine visits all vertices in increasing order. A single total alone cannot prove correctness.

### What should be done in the future

Use a complete in-language sweep in the final timing protocol and retain the client-per-vertex measurement as its pilot. Stage both releases in a shared request as in PERF-07.

### Code review instructions

Read `02-answers.json` with `02-ctk-x64.txt`, `02-ctk-arm64.txt` and `02-sbcl-x64.txt`. Verify the FULL digest, then the REPORT digest, and inspect both sides of the timing interval in the raw pilot.

### Technical details

```sh
python3 -B ttmp/2026/12/16/CTK-CL-PERF-12--requalifying-common-lisp-performance-across-applications/scripts/02-answer.py > ttmp/2026/12/16/CTK-CL-PERF-12--requalifying-common-lisp-performance-across-applications/sources/02-answers.json
npm run -s gate -- link ttmp/2026/12/16/CTK-CL-PERF-12--requalifying-common-lisp-performance-across-applications/gate/88-impact.ts
tmux new-session -d -s 'ctk-p12-01-probe' -c '/home/manuel/code/wesen/go-go-golems/compiler-toolkit' '( ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate test --base 0dc91bf --no-supersede --also cl/impact-probe --suites cl/impact-probe ) >/home/manuel/code/wesen/go-go-golems/compiler-toolkit/ttmp/2026/12/16/CTK-CL-PERF-12--requalifying-common-lisp-performance-across-applications/sources/01-probe.log 2>&1'
tmux new-session -d -s 'ctk-p12-02-check' -c '/home/manuel/code/wesen/go-go-golems/compiler-toolkit' '( ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate test --base 0dc91bf --no-supersede --also cl/impact-ctk,cl/impact-sbcl --suites cl/impact-ctk,cl/impact-sbcl ) >/home/manuel/code/wesen/go-go-golems/compiler-toolkit/ttmp/2026/12/16/CTK-CL-PERF-12--requalifying-common-lisp-performance-across-applications/sources/02-check.log 2>&1'
tmux new-session -d -s 'clperf12-pilot' -c '/home/manuel/code/wesen/go-go-golems/compiler-toolkit' '( PATH="$PWD/ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet:$(dirname "$(command -v node)"):/usr/local/bin:/usr/bin:/bin" OUT="$PWD/ttmp/2026/12/16/CTK-CL-PERF-12--requalifying-common-lisp-performance-across-applications/sources" tools/bench/uu.sh clperf12-pilot ) >/home/manuel/code/wesen/go-go-golems/compiler-toolkit/ttmp/2026/12/16/CTK-CL-PERF-12--requalifying-common-lisp-performance-across-applications/sources/clperf12-pilot.log 2>&1'
ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate status r11186
```

The first `git diff --cached --check -- ttmp/2026/12/16/CTK-CL-PERF-12--requalifying-common-lisp-performance-across-applications ttmp/2026/12/16/CTK-CL-PERF-ROADMAP--common-lisp-performance-roadmap/sources/reader-next-12.txt` reported `ttmp/2026/12/16/CTK-CL-PERF-12--requalifying-common-lisp-performance-across-applications/sources/01-probe-arm64.txt:4: trailing whitespace.` and `ttmp/2026/12/16/CTK-CL-PERF-12--requalifying-common-lisp-performance-across-applications/sources/01-probe-x64.txt:4: trailing whitespace.` in the printed shell command. I trimmed only the trailing whitespace with `sed -i 's/[[:blank:]]*$//' ttmp/2026/12/16/CTK-CL-PERF-12--requalifying-common-lisp-performance-across-applications/sources/01-probe-*.txt` and repeated the check.

## Step 3: Move the sweep inside Lisp and recheck all 149 identities

The first pilot exposed a channel cost comparable to a complete SBCL sweep. I moved the enumeration into Lisp and preserved exact per-vertex checks. Both generations of the workload remain independently auditable.

### Prompt Context

**User prompt**

See Step 1.

**Assistant interpretation**

Requalify the new paths on a separate workload and review the toolkit before changing any defaults.

**Inferred user intent**

Make each performance claim traceable to correct behavior on a reproducible workload.

### What I did

- Frozen per-index protocol `0ae6424`. Introduced a complete sweep response of 22,037,295,098. A shared entry returns an individual report for a vertex or the sum of the checked report values when invoked with NIL.
- Merged the measured read changes as `fde7ffd`, feedback as `60fd82a` and cold evidence as `e5f5254`. The second pilot uses those two implementations, before integrating continuations.
- Implemented `03-read.py` and `03-audit.py` for both historical protocols, with independent hashes of all full responses and the actual source for each run.

### Why

A complete sweep in the measured program preserves all reachability work and removes 148 of the 149 exchanges per sweep. A cached reply tests the remaining cost. The VM results cannot be paired across the two pilots because their protocol and installed code both changed.

### What worked

`r11251` passed on both hosts and the SBCL reference, including the two set comparisons for every vertex, the scalar replies and the full sweep. `r11255` measured 720 µs per SBCL sweep and 12.84 µs per PING, a control of 1.78% of total time compared with about 65% in `r11186`. VM took 2.158 s and on-entry native took 4.911 s. The new PING interval executed no Lisp instructions.

### What didn't work

There was no additional failure in the service. The single-shot timing still gives no estimate of between-process spread. An important remaining cost is 2,140,194 invocations for 597 native entries.

### What I learned

A fixed random-state comparison from PERF-11 found that freshly built images differ in random generation work. Hold the initial Lisp random state constant for the cross-release event comparison.

### What was tricky to build

The identical FULL and scalar reply digests deliberately survive this protocol change. The source digest and meaning of the first response change. The audit checks both identities and keeps both protocols distinct.

### What warrants a second pair of eyes

Review that response sums are checked against the Python oracle, and verify that every program does a new traversal before returning a SWEEP response.

### What should be done in the future

Compare multiple fresh staged deployments with the same complete sweep. Include explicit controls for compilation cost, cross-image invalidation, and native mappings after close.

### Code review instructions

Read `03-jobs.tsv` alongside `clperf12-pilot.tsv` and `clperf12-sweep.tsv`. The historical source for the first deployment is in `0ae6424`. Replaying the result tables only needs the current scripts and committed Gate outputs.

### Technical details

```sh
python3 -B ttmp/2026/12/16/CTK-CL-PERF-12--requalifying-common-lisp-performance-across-applications/scripts/02-answer.py > ttmp/2026/12/16/CTK-CL-PERF-12--requalifying-common-lisp-performance-across-applications/sources/02-answers.json
tmux new-session -d -s 'ctk-p12-03-sweep' -c '/home/manuel/code/wesen/go-go-golems/compiler-toolkit' '( ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate test --base 0ae6424 --no-supersede --also cl/impact-ctk,cl/impact-sbcl --suites cl/impact-ctk,cl/impact-sbcl ) >/home/manuel/code/wesen/go-go-golems/compiler-toolkit/ttmp/2026/12/16/CTK-CL-PERF-12--requalifying-common-lisp-performance-across-applications/sources/03-sweep.log 2>&1'
tmux new-session -d -s 'clperf12-sweep' -c '/home/manuel/code/wesen/go-go-golems/compiler-toolkit' '( PATH="$PWD/ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet:$(dirname "$(command -v node)"):/usr/local/bin:/usr/bin:/bin" OUT="$PWD/ttmp/2026/12/16/CTK-CL-PERF-12--requalifying-common-lisp-performance-across-applications/sources" tools/bench/uu.sh clperf12-sweep ) >/home/manuel/code/wesen/go-go-golems/compiler-toolkit/ttmp/2026/12/16/CTK-CL-PERF-12--requalifying-common-lisp-performance-across-applications/sources/clperf12-sweep.log 2>&1'
set -e; for study in pilot sweep; do python3 -B ttmp/2026/12/16/CTK-CL-PERF-12--requalifying-common-lisp-performance-across-applications/scripts/03-read.py ttmp/2026/12/16/CTK-CL-PERF-12--requalifying-common-lisp-performance-across-applications/sources/clperf12-$study.jsonl > ttmp/2026/12/16/CTK-CL-PERF-12--requalifying-common-lisp-performance-across-applications/sources/clperf12-$study.tsv; done; python3 -B ttmp/2026/12/16/CTK-CL-PERF-12--requalifying-common-lisp-performance-across-applications/scripts/03-audit.py > ttmp/2026/12/16/CTK-CL-PERF-12--requalifying-common-lisp-performance-across-applications/sources/03-jobs.tsv
```

## Step 4: Freeze the combined compiler and run the release checks

The main question is whether all the optimizations can coexist in a single release. I kept the experiments independently diagnosable while creating one shared production revision. The first release requests run while I build the application comparisons.

### Prompt Context

**User prompt**

See Step 1.

**Assistant interpretation**

Requalify the new paths on a separate workload and review the toolkit before changing any defaults.

**Inferred user intent**

Make each performance claim traceable to correct behavior on a reproducible workload.

### What I did

Merged PERF-09 in `fde7ffd`, PERF-11 in `60fd82a` and the checked continuation path in `e4389bd`. The remaining updates to those branches were all documentation, test receipts or analysis. I verified a clean `git diff --stat e4389bd..HEAD -- apps packages`. The sweep protocol and audit are in `399ae4a`.

| Worktree suffix | Gate request | Record |
|---|---|---|
| `10-ordinary` | `r11283` | [launch](../sources/10-ordinary.log) |
| `11-stack` | `r11280` | [launch](../sources/11-stack.log) |
| `12-integrated` | `r11295` | [launch](../sources/12-integrated.log) |
| `14-combined` | `r11288` | [launch](../sources/14-combined.log) |
| `15-deploy` | `r11326` | [launch](../sources/15-deploy.log) |
| `16-pressure` | `r11302` | [launch](../sources/16-pressure.log) |

### Why

Each Gate configuration changes a different part of the plan. The ordinary Common Lisp regression runner and the instrumented stack version use the same suite name. Separate detached worktrees make it possible to compare both from exactly the same production revision. The checkpoint uses `ab414dc` to include the complete performance roadmap since PR 126. The targeted comparisons start at the first qualified release `e544e74`.

### What worked

Offline installation succeeded in all six worktrees. The two language requests cover the portable VM, ordinary native installation and a stack-enabled installation on both machines. The combined CL-PPCRE request includes source, ordinary and preloaded variants. Gate accepted all six. I retained the plans and added [a replay command](../scripts/04-qualification.sh) parameterized by two new paths to avoid replacing evidence.

### What didn't work

These are long requests. A submitted request and a provisional pass count do not settle any of them. No submission failed.

### What I learned

The same code tree can still mean different suite selections and run parameters. Separate receipts and source-level answer sets are needed even after confirming identical revisions.

### What was tricky to build

The two profiles with the same suite name must keep their own Gate links. The clean checkpoint uses no ticket-specific override. Using `--no-supersede` leaves other pending requests alone.

### What warrants a second pair of eyes

Check the release revision against every job log and keep the comparison of actual outcomes independent of the scheduler’s suite verdict.

### What should be done in the future

Collect the focused workload logs, compare language identities with the preceding qualified release and track actual use of private stack frames. Compare separately installed versions on equivalent service inputs.

### Code review instructions

Start with `scripts/04-qualification.sh`. Inspect the three `*.plan` files, the configuration links and the eventual host-specific logs. The launch commands below are the original record and include absolute paths. For repetition use the script with fresh paths.

### Technical details

```sh
tmux new-session -d -s 'ctk-perf12-10-ordinary' -c '/home/manuel/code/wesen/go-go-golems/compiler-toolkit' '( set -e && git worktree add -q --detach /tmp/ctk-perf12-10-ordinary e4389bd && cd /tmp/ctk-perf12-10-ordinary && npm ci --offline --ignore-scripts --no-audit --no-fund && git rev-parse HEAD && git status --short && npm run -s gate -- link ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/gate/52-observe.ts && npm run -s gate -- plan test --base e544e74 --also cl/rt-vm,cl/rt-native --suites cl/rt-vm,cl/rt-native > /home/manuel/code/wesen/go-go-golems/compiler-toolkit/ttmp/2026/12/16/CTK-CL-PERF-12--requalifying-common-lisp-performance-across-applications/sources/10-ordinary.plan && cat /home/manuel/code/wesen/go-go-golems/compiler-toolkit/ttmp/2026/12/16/CTK-CL-PERF-12--requalifying-common-lisp-performance-across-applications/sources/10-ordinary.plan && ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate test --base e544e74 --also cl/rt-vm,cl/rt-native --suites cl/rt-vm,cl/rt-native --no-supersede --detach ) >/home/manuel/code/wesen/go-go-golems/compiler-toolkit/ttmp/2026/12/16/CTK-CL-PERF-12--requalifying-common-lisp-performance-across-applications/sources/10-ordinary.log 2>&1'
tmux new-session -d -s 'ctk-perf12-11-stack' -c '/home/manuel/code/wesen/go-go-golems/compiler-toolkit' '( set -e && git worktree add -q --detach /tmp/ctk-perf12-11-stack e4389bd && cd /tmp/ctk-perf12-11-stack && npm ci --offline --ignore-scripts --no-audit --no-fund && git rev-parse HEAD && git status --short && npm run -s gate -- link ttmp/2026/12/16/CTK-CL-PERF-07--performance-retrospective-and-release-qualification/gate/stack/73-stack.ts && npm run -s gate -- plan test --base e544e74 --also cl/rt-native --suites cl/rt-native > /home/manuel/code/wesen/go-go-golems/compiler-toolkit/ttmp/2026/12/16/CTK-CL-PERF-12--requalifying-common-lisp-performance-across-applications/sources/11-stack.plan && cat /home/manuel/code/wesen/go-go-golems/compiler-toolkit/ttmp/2026/12/16/CTK-CL-PERF-12--requalifying-common-lisp-performance-across-applications/sources/11-stack.plan && ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate test --base e544e74 --also cl/rt-native --suites cl/rt-native --no-supersede --detach ) >/home/manuel/code/wesen/go-go-golems/compiler-toolkit/ttmp/2026/12/16/CTK-CL-PERF-12--requalifying-common-lisp-performance-across-applications/sources/11-stack.log 2>&1'
tmux new-session -d -s 'ctk-perf12-12-integrated' -c '/home/manuel/code/wesen/go-go-golems/compiler-toolkit' '( set -e && git worktree add -q --detach /tmp/ctk-perf12-12-integrated e4389bd && cd /tmp/ctk-perf12-12-integrated && npm ci --offline --ignore-scripts --no-audit --no-fund && git rev-parse HEAD && git status --short && npm run -s gate -- plan checkpoint --base ab414dc > /home/manuel/code/wesen/go-go-golems/compiler-toolkit/ttmp/2026/12/16/CTK-CL-PERF-12--requalifying-common-lisp-performance-across-applications/sources/12-integrated.plan && cat /home/manuel/code/wesen/go-go-golems/compiler-toolkit/ttmp/2026/12/16/CTK-CL-PERF-12--requalifying-common-lisp-performance-across-applications/sources/12-integrated.plan && ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate checkpoint --base ab414dc --no-supersede --detach ) >/home/manuel/code/wesen/go-go-golems/compiler-toolkit/ttmp/2026/12/16/CTK-CL-PERF-12--requalifying-common-lisp-performance-across-applications/sources/12-integrated.log 2>&1'
tmux new-session -d -s 'ctk-perf12-14-combined' -c '/home/manuel/code/wesen/go-go-golems/compiler-toolkit' '( set -e && git worktree add -q --detach /tmp/ctk-perf12-14-combined e4389bd && cd /tmp/ctk-perf12-14-combined && npm ci --offline --ignore-scripts --no-audit --no-fund && git rev-parse HEAD && bash ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/scripts/12-candidate.sh combined e544e74 ) >/home/manuel/code/wesen/go-go-golems/compiler-toolkit/ttmp/2026/12/16/CTK-CL-PERF-12--requalifying-common-lisp-performance-across-applications/sources/14-combined.log 2>&1'
tmux new-session -d -s 'ctk-perf12-15-deploy' -c '/home/manuel/code/wesen/go-go-golems/compiler-toolkit' '( set -e && git worktree add -q --detach /tmp/ctk-perf12-15-deploy e4389bd && cd /tmp/ctk-perf12-15-deploy && npm ci --offline --ignore-scripts --no-audit --no-fund && git rev-parse HEAD && bash ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/scripts/12-candidate.sh deploy e544e74 ) >/home/manuel/code/wesen/go-go-golems/compiler-toolkit/ttmp/2026/12/16/CTK-CL-PERF-12--requalifying-common-lisp-performance-across-applications/sources/15-deploy.log 2>&1'
tmux new-session -d -s 'ctk-perf12-16-pressure' -c '/home/manuel/code/wesen/go-go-golems/compiler-toolkit' '( set -e && git worktree add -q --detach /tmp/ctk-perf12-16-pressure e4389bd && cd /tmp/ctk-perf12-16-pressure && npm ci --offline --ignore-scripts --no-audit --no-fund && git rev-parse HEAD && npm run -s gate -- link ttmp/2026/12/15/CTK-CL-014C--common-lisp-streams-pathnames-and-formatted-output/gate/57-format.ts && npm run -s gate -- link ttmp/2026/12/16/CTK-CL-023--qualify-the-combined-common-lisp-compiler-and-runtime/gate/50-deployment.ts && npm run -s gate -- link ttmp/2026/12/16/CTK-CL-PERF-01--common-lisp-performance-measurement-and-workload-attribution/gate/75-events.ts && npm run -s gate -- link ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/gate/85-streams.ts && npm run -s gate -- link ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/gate/91-churn.ts && npm run -s gate -- link ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/gate/92-faults.ts && ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate test --base e544e74 --no-supersede --also cl/format,cl/deployment,cl/perf-events,cl/qual-printing,cl/fault-recovery,cl/fault-load,cl/fault-native,cl/fault-sqlite,cl/churn-vm-single,cl/churn-vm-cohort,cl/churn-native-single,cl/churn-native-cohort --suites cl/format,cl/deployment,cl/perf-events,cl/qual-printing,cl/fault-recovery,cl/fault-load,cl/fault-native,cl/fault-sqlite,cl/churn-vm-single,cl/churn-vm-cohort,cl/churn-native-single,cl/churn-native-cohort ) >/home/manuel/code/wesen/go-go-golems/compiler-toolkit/ttmp/2026/12/16/CTK-CL-PERF-12--requalifying-common-lisp-performance-across-applications/sources/16-pressure.log 2>&1'
tmux new-session -d -s 'ctk-perf12-wait-r11283' -c '/tmp/ctk-perf12-10-ordinary' '( ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate wait r11283 ) >/home/manuel/code/wesen/go-go-golems/compiler-toolkit/ttmp/2026/12/16/CTK-CL-PERF-12--requalifying-common-lisp-performance-across-applications/sources/10-ordinary.watch.txt 2>&1'
tmux new-session -d -s 'ctk-perf12-wait-r11280' -c '/tmp/ctk-perf12-11-stack' '( ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate wait r11280 ) >/home/manuel/code/wesen/go-go-golems/compiler-toolkit/ttmp/2026/12/16/CTK-CL-PERF-12--requalifying-common-lisp-performance-across-applications/sources/11-stack.watch.txt 2>&1'
tmux new-session -d -s 'ctk-perf12-wait-r11295' -c '/tmp/ctk-perf12-12-integrated' '( ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate wait r11295 ) >/home/manuel/code/wesen/go-go-golems/compiler-toolkit/ttmp/2026/12/16/CTK-CL-PERF-12--requalifying-common-lisp-performance-across-applications/sources/12-integrated.watch.txt 2>&1'
```

## Step 5: Run both applications in independent installations and correct the full-store expectation

The production code stays fixed at `e4389bd` while the ticket develops the evidence. `e1fd170` contains the first request plans and graph checks. Both versions now execute from isolated npm installs in each experiment.

### Prompt Context

**User prompt**

See Step 1.

**Assistant interpretation**

Requalify the new paths on a separate workload and review the toolkit before changing any defaults.

**Inferred user intent**

Make each performance claim traceable to correct behavior on a reproducible workload.

### What I did

The preparation code in `c7dab68` uses PERF-07's deployment projection and staging. It emits a 19-path manifest and an ephemeral overlay. Graph workers verify code identity, closure answers and the complete sweep. In `22c4276` I added the event comparison with the same program selector across releases and a separate combined policy. I specified that training occurs only inside the two report requests and that it uses the exact original image. The worker checks both event inputs against the SBCL answers. In `e5b69cd` I corrected the revision control and made it compare the complete store contents.

### Why

The earlier package has no feedback entry point. Selecting the new mechanism only in the new release makes it possible to compare the two ordinary policies faithfully. An image profile, a compilation unit and an executable product have different identity rules. A change in the declared build tests the final rule while the profile and the source remain fixed.

### What worked

Gate `r11377` passed on both machines. The package manifests match across hosts and differ between releases. The sweep produced the expected value on every path. Gate `r11389` passed on both hosts with a separate SBCL reference on uu. Each training run counted 1,273 calls in 31 programs. Both machines hit all five products across the changed input. When only the deployment build changed, every lookup missed. Executing the new code with a full store skipped all five publications, accounted for all five releases, and left the directory contents unchanged.

### What didn't work

The first `r11385` run failed on both architectures. Both worker logs ended in `assert store['published']==end['linked']` followed by `AssertionError` at `07-event.py:57`. The complete command and traceback are in the technical details and `sources/07-service-{x64,arm64}.txt`. I had assumed automatic eviction. `packages/run/src/native/window-store.ts` refuses a publication that would exceed the directory budget. The deployment can explicitly call `evict()`. I changed the experimental assertion and verified all counters. There was no production bug here.

### What I learned

The initial timing `r11380` produced 36 independently launched graph workers. The integrated first-entry policy removed 237,356 physical invocations per sweep, but still made 2,140,194 for 597 entries. No toolkit Lisp allocation or collection occurred in the timed interval. A first sweep had linked four functions and the subsequent full-set check reached the fifth. The worker reader permits this extra link before the timed block and requires zero new links during it.

### What was tricky to build

A full store after five admissions is a stronger invalidation control than an empty second directory. The new build must not receive any of the previously published executable products. A correct result, five misses, five skips and unchanged files demonstrate the actual behavior. The two storage limits differ by architecture because they are computed from real products.

### What warrants a second pair of eyes

Inspect the five cache counters together, the source identities behind each worker, and the training interval. The initial application study records one setup sequence per campaign. It does not perform those preparatory steps separately in every trial.

### What should be done in the future

Repeat with reversed producer order. Complete the combined mutation, collection and debugger exercise separately from wall-clock measurements. Archive exact case identities, including the existing failures.

### Code review instructions

Review `scripts/05-prepare.py`, `05-stage.py`, `06-impact.py`, `07-service.mjs` and `07-event.py`. The isolated release is valid only after a successful `cmp` of the projection with `sources/05-projection.tsv` and a successful installation manifest check on the actual Gate host.

### Technical details

```sh
tmux new-session -d -s 'ctk-12-06-packages' -c '/home/manuel/code/wesen/go-go-golems/compiler-toolkit' '( set -eo pipefail; git worktree add -q --detach /tmp/ctk-perf12-graph c7dab68 && cd /tmp/ctk-perf12-graph && npm ci --offline --ignore-scripts --no-audit --no-fund && git rev-parse HEAD && python3 -B ttmp/2026/12/16/CTK-CL-PERF-12--requalifying-common-lisp-performance-across-applications/scripts/05-prepare.py --materialize |cmp - ttmp/2026/12/16/CTK-CL-PERF-12--requalifying-common-lisp-performance-across-applications/sources/05-projection.tsv && npm run -s gate -- link ttmp/2026/12/16/CTK-CL-PERF-12--requalifying-common-lisp-performance-across-applications/gate/89-packages.ts && ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate test --base e544e74 --no-supersede --also cl/impact-packages --suites cl/impact-packages ) >/home/manuel/code/wesen/go-go-golems/compiler-toolkit/ttmp/2026/12/16/CTK-CL-PERF-12--requalifying-common-lisp-performance-across-applications/sources/06-packages.log 2>&1'
tmux new-session -d -s 'ctk-12-07-packages' -c '/home/manuel/code/wesen/go-go-golems/compiler-toolkit' '( set -eo pipefail; git worktree add -q --detach /tmp/ctk-perf12-event 22c4276 && cd /tmp/ctk-perf12-event && npm ci --offline --ignore-scripts --no-audit --no-fund && git rev-parse HEAD && python3 -B ttmp/2026/12/16/CTK-CL-PERF-12--requalifying-common-lisp-performance-across-applications/scripts/05-prepare.py --materialize |cmp - ttmp/2026/12/16/CTK-CL-PERF-12--requalifying-common-lisp-performance-across-applications/sources/05-projection.tsv && npm run -s gate -- link ttmp/2026/12/16/CTK-CL-PERF-12--requalifying-common-lisp-performance-across-applications/gate/86-services.ts && ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate test --base e544e74 --no-supersede --also cl/qual-events-check,cl/qual-events-reference --suites cl/qual-events-check,cl/qual-events-reference ) >/home/manuel/code/wesen/go-go-golems/compiler-toolkit/ttmp/2026/12/16/CTK-CL-PERF-12--requalifying-common-lisp-performance-across-applications/sources/07-packages.log 2>&1'
git -C /tmp/ctk-perf12-event merge --ff-only e5b69cd && tmux new-session -d -s 'ctk-12-07-cache-control' -c '/home/manuel/code/wesen/go-go-golems/compiler-toolkit' '( set -eo pipefail; cd /tmp/ctk-perf12-event && git rev-parse HEAD && ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate test --base e544e74 --no-supersede --also cl/qual-events-check,cl/qual-events-reference --suites cl/qual-events-check,cl/qual-events-reference ) >/home/manuel/code/wesen/go-go-golems/compiler-toolkit/ttmp/2026/12/16/CTK-CL-PERF-12--requalifying-common-lisp-performance-across-applications/sources/07-cache-control.log 2>&1'
tmux new-session -d -s 'clperf12-package-graph' -c '/tmp/ctk-perf12-graph' '( PATH="$PWD/ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet:$(dirname "$(command -v node)"):/usr/local/bin:/usr/bin:/bin" OUT="/home/manuel/code/wesen/go-go-golems/compiler-toolkit/ttmp/2026/12/16/CTK-CL-PERF-12--requalifying-common-lisp-performance-across-applications/sources" tools/bench/uu.sh clperf12-package-graph forward ) >/home/manuel/code/wesen/go-go-golems/compiler-toolkit/ttmp/2026/12/16/CTK-CL-PERF-12--requalifying-common-lisp-performance-across-applications/sources/clperf12-package-graph.log 2>&1'
tmux new-session -d -s 'clperf12-package-events' -c '/tmp/ctk-perf12-event' '( PATH="$PWD/ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet:$(dirname "$(command -v node)"):/usr/local/bin:/usr/bin:/bin" OUT="/home/manuel/code/wesen/go-go-golems/compiler-toolkit/ttmp/2026/12/16/CTK-CL-PERF-12--requalifying-common-lisp-performance-across-applications/sources" tools/bench/uu.sh clperf12-package-events forward ) >/home/manuel/code/wesen/go-go-golems/compiler-toolkit/ttmp/2026/12/16/CTK-CL-PERF-12--requalifying-common-lisp-performance-across-applications/sources/clperf12-package-events.log 2>&1'
tmux new-session -d -s 'clperf12-package-graph-reverse' -c '/tmp/ctk-perf12-graph' '( PATH="$PWD/ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet:$(dirname "$(command -v node)"):/usr/local/bin:/usr/bin:/bin" OUT="/home/manuel/code/wesen/go-go-golems/compiler-toolkit/ttmp/2026/12/16/CTK-CL-PERF-12--requalifying-common-lisp-performance-across-applications/sources" tools/bench/uu.sh clperf12-package-graph-reverse reverse ) >/home/manuel/code/wesen/go-go-golems/compiler-toolkit/ttmp/2026/12/16/CTK-CL-PERF-12--requalifying-common-lisp-performance-across-applications/sources/clperf12-package-graph-reverse.log 2>&1'
set -e; python3 -B ttmp/2026/12/16/CTK-CL-PERF-12--requalifying-common-lisp-performance-across-applications/scripts/06-read.py ttmp/2026/12/16/CTK-CL-PERF-12--requalifying-common-lisp-performance-across-applications/sources/clperf12-package-graph.jsonl > ttmp/2026/12/16/CTK-CL-PERF-12--requalifying-common-lisp-performance-across-applications/sources/clperf12-package-graph.tsv; python3 -B ttmp/2026/12/16/CTK-CL-PERF-12--requalifying-common-lisp-performance-across-applications/scripts/06-read.py ttmp/2026/12/16/CTK-CL-PERF-12--requalifying-common-lisp-performance-across-applications/sources/clperf12-package-graph.jsonl pairs > ttmp/2026/12/16/CTK-CL-PERF-12--requalifying-common-lisp-performance-across-applications/sources/clperf12-package-graph-pairs.tsv; python3 -B ttmp/2026/12/16/CTK-CL-PERF-12--requalifying-common-lisp-performance-across-applications/scripts/06-read.py ttmp/2026/12/16/CTK-CL-PERF-12--requalifying-common-lisp-performance-across-applications/sources/clperf12-package-graph.jsonl builds > ttmp/2026/12/16/CTK-CL-PERF-12--requalifying-common-lisp-performance-across-applications/sources/clperf12-package-graph-builds.tsv
```

### Evidence formatting

`git diff --cached --check` reported `clperf12-package-graph-builds.tsv:4: trailing whitespace.` and the analogous trailing empty fields in all six SBCL worker lines. The table writer now prints `NA` for measurements the runtime does not supply. I regenerated both tables and the paired contrasts from the unmodified JSON lines.

## Step 6: Force a scan, a debugger stop and explicit eviction in a feedback deployment

I added a second, deterministic consumer specifically for cases the application workload cannot reliably exercise. It shares the public training, installation, debugger, native and heap interfaces. It does not depend on a time threshold or a special production entry point.

### Prompt Context

**User prompt**

See Step 1.

**Assistant interpretation**

Requalify the new paths on a separate workload and review the toolkit before changing any defaults.

**Inferred user intent**

Make each performance claim traceable to correct behavior on a reproducible workload.

### What I did

After `42798df` I added `08-composed.mjs`, `08-check.py` and `84-composed.ts` to the ticket. The VM trains on the checked scenario, leaving one same-file program unseen. Consumers group the selected programs by file and execute the same assertions with ordinary and native scanning. The fixture first measures how many bytes the checked products need, then exercises admission, hits, deletion while live and rebuilding. Section 11 of the guide describes the exact evidence.

### Why

The release needs actual positive evidence of the new execution path even if an existing conformance suite never selects its plans. A collection triggered by a child can expose an unrooted parent value even when ordinary answer checks pass.

### What worked

The final request `r11416` passed on x64 and arm64 in both checks modes. Each compiled worker recorded eight peer entries, ten resumptions, a fault in an approved service, one private scan and two missed guards. Every process closed every mapping. `r11295` also passed all 2,698 checkpoint items, of which 435 ran and 2,263 reused evidence. The Common Lisp tests reported 969 per architecture and mode. `r11326` passed all 49 deployment items and `r11302` all 23 pressure items. The full edit cohorts recorded 4,129 edits and 26,534 packets.

### What didn't work

In `r11410` the VM reported `1156 !== 2` on x64 and `1157 !== 2` on arm64 at `08-composed.mjs:113:12`. I first suspected unrelated allocations and narrowed the hook to a fresh token. The next run, `r11413`, still failed with `Error: peer.lisp:123: Expected values to be strictly equal:` and `1157 !== 2`. The fixture inherited an existing `private count` property from `Heap`. A TypeScript field declared private is still addressable by ordinary JavaScript. The test had changed it. I isolated both fields with `#token` and `#calls` and kept the precise token predicate. These failed runs provide no production correctness evidence.

### What I learned

The existing two release versions differ in 19 package inputs. The shared toolkit packages did not change between `e544e74` and `e4389bd`. The appropriate place for the new composition check is the Lisp ticket, using the shared scheduler, scanner interface and window store as they stand.

### What was tricky to build

The test must retain the token without retaining the pair that the parent constructs from it. A root from the token back to that pair would accidentally make an incorrect private scan pass. The callback modifies a resident binding so continuing with an out-of-date cached projection would also fail.

### What warrants a second pair of eyes

Inspect the hook's two private fields and the exact count assertions. Check that changing a function cell increments the replacement counter exactly once and that the subsequent report uses the original definition. The controlled full-store revision and the explicit eviction exercise different behaviors.

### What should be done in the future

Complete the four timed release comparisons, gather final upstream evidence and reconcile the full regression inventory. Summarize the separate packet-copy experiment without admitting an optimization that changes an observable argument.

### Code review instructions

Read `scripts/08-composed.mjs` from `exercise` to `consume`. The logs `08-private-x64.txt` and `08-private-arm64.txt` contain two complete sets of worker results each. Cross-check them with the independent evidence from the broader deploy and pressure requests.

### Technical details

```sh
npm run -s gate -- link ttmp/2026/12/16/CTK-CL-PERF-12--requalifying-common-lisp-performance-across-applications/gate/84-composed.ts
tmux new-session -d -s 'ctk-p12-08-combined' -c '/home/manuel/code/wesen/go-go-golems/compiler-toolkit' '( ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate test --base e544e74 --no-supersede --also cl/qualified-composition --suites cl/qualified-composition ) >/home/manuel/code/wesen/go-go-golems/compiler-toolkit/ttmp/2026/12/16/CTK-CL-PERF-12--requalifying-common-lisp-performance-across-applications/sources/08-combined.log 2>&1'
tmux new-session -d -s 'ctk-p12-08-identity' -c '/home/manuel/code/wesen/go-go-golems/compiler-toolkit' '( ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate test --base e544e74 --no-supersede --also cl/qualified-composition --suites cl/qualified-composition ) >/home/manuel/code/wesen/go-go-golems/compiler-toolkit/ttmp/2026/12/16/CTK-CL-PERF-12--requalifying-common-lisp-performance-across-applications/sources/08-identity.log 2>&1'
tmux new-session -d -s 'ctk-p12-08-private' -c '/home/manuel/code/wesen/go-go-golems/compiler-toolkit' '( ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate test --base e544e74 --no-supersede --also cl/qualified-composition --suites cl/qualified-composition ) >/home/manuel/code/wesen/go-go-golems/compiler-toolkit/ttmp/2026/12/16/CTK-CL-PERF-12--requalifying-common-lisp-performance-across-applications/sources/08-private.log 2>&1'
tmux new-session -d -s 'ctk-capture-r11302' -c '/home/manuel/code/wesen/go-go-golems/compiler-toolkit' '( set -eo pipefail; ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate status r11302 > ttmp/2026/12/16/CTK-CL-PERF-12--requalifying-common-lisp-performance-across-applications/sources/16-pressure.status.txt && bash ttmp/2026/12/16/CTK-CL-PERF-07--performance-retrospective-and-release-qualification/scripts/14-receipts.sh ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate r11302 pressure ttmp/2026/12/16/CTK-CL-PERF-12--requalifying-common-lisp-performance-across-applications/sources && echo SAVED-r11302 ) >/tmp/ctk-clperf07-staging.xYipaT7w/capture-r11302.log 2>&1'
tmux new-session -d -s 'ctk-capture-r11326' -c '/home/manuel/code/wesen/go-go-golems/compiler-toolkit' '( set -eo pipefail; ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate status r11326 > ttmp/2026/12/16/CTK-CL-PERF-12--requalifying-common-lisp-performance-across-applications/sources/15-deploy.status.txt && bash ttmp/2026/12/16/CTK-CL-PERF-07--performance-retrospective-and-release-qualification/scripts/14-receipts.sh ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate r11326 deploy ttmp/2026/12/16/CTK-CL-PERF-12--requalifying-common-lisp-performance-across-applications/sources && echo SAVED-r11326 ) >/tmp/ctk-clperf07-staging.xYipaT7w/capture-r11326.log 2>&1'
tmux new-session -d -s 'ctk-capture-r11295' -c '/home/manuel/code/wesen/go-go-golems/compiler-toolkit' '( set -eo pipefail; ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate status r11295 > ttmp/2026/12/16/CTK-CL-PERF-12--requalifying-common-lisp-performance-across-applications/sources/12-integrated.status.txt && true && echo SAVED-r11295 ) >/tmp/ctk-clperf07-staging.xYipaT7w/capture-r11295.log 2>&1'
```

## Step 7: Qualify the argument copy and prepare the performance PR

The two sets of six Gate requests finished. The last production change is `465f855`. The request at hand is “create a PR for the performance branch, then stop”.

### Prompt Context

**User prompt**

See Step 1.

**Assistant interpretation**

Requalify the new paths on a separate workload and review the toolkit before changing any defaults.

**Inferred user intent**

Make each performance claim traceable to correct behavior on a reproducible workload.

### What I did

I recorded the argument-copy design in `f2b67fd`, kept the operand reference snapshot in `465f855` and archived the preceding application comparison in `8d191ea`. I integrated the ticket-only Mid experiment at `934e7e4` via `b25425f`. Both qualification campaigns have their original Gate verdicts in `sources/` and `sources/calls/` respectively.

### Why

A callback can mutate a later slot on the suspended caller’s stack. Capturing all packet references before indexing a packet preserves the order visible to that callback.

### What worked

The earlier implementation with the new tests passed r11422. The new implementation passed r11426, with 23 call cases per test mode on each host and both composed checks. Checkpoint r11441 ran 406 items and reused 2,292. The Common Lisp suite passed 972 cases per mode on x64 and arm64. Ordinary, stack, combined, deployment and pressure requests r11447, r11452, r11434, r11479 and r11455 all passed their configured expectations.

### What didn't work

A direct walk changed the observed pair from (1,2) to (1,3). See the recorded counterexample in the 40 series. Running `python3 -B scripts/05-prepare.py --calls` from this ticket initially printed only three metadata rows. Git interpreted the paths relative to the ticket. The script now changes to the repository root and checks that the projection names exactly machine.ts for this comparison.

### What I learned

In r11407 the snapshot implementation reduced the median elapsed time for 1,000 reports from 11.977 s to 10.544 s. The four pairs all favored it. The installed distributions in the earlier 144-worker study predate this change.

### What was tricky to build

The whole-region experiment used a separately written Mid program and a dense graph representation. Its steady-state measurements cannot be attributed to the Common Lisp compiler.

### What warrants a second pair of eyes

Review root visibility during getter reentry and the precise order of packet access. Check the scope of the recorded checkpoint separately from the full PR verdict.

### What should be done in the future

The second installed comparison has only a prepared manifest. Independent ledger comparisons and final publications are still open at the requested stop.

### Code review instructions

Start with `git show 465f855`. Compare `sources/calls/12-integrated.watch.txt` to the qualification script and `sources/09-contrasts.tsv` to the earlier two revisions. The graph control has its own diary and r11534 checkpoint.

### Technical details

`git diff --stat 465f855..b25425f -- ':!ttmp'` produced no output. The six reruns used tree `f312552b5eab6184`. `sources/calls/05-projection.tsv` records the single-file input to a future comparison.
