---
Title: Private deployment and compatibility diary
Ticket: CTK-CL-018
Status: active
Topics:
    - frontend
    - testing
DocType: log
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://apps/common-lisp/docs/install.md
      Note: Install, validate and roll back from source
    - Path: repo://apps/common-lisp/scripts/stage.ts
      Note: Create the private production-only source workspace
    - Path: repo://ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/gate/83-compatibility.ts
      Note: Historical and candidate Gate jobs
    - Path: repo://ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/gate/84-systems.ts
      Note: Offline pinned ASDF registration
    - Path: repo://ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/gate/capture/83-capture.ts
      Note: Opt-in historical and current producer
    - Path: repo://ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/reference/08-building-and-qualifying-an-offline-common-lisp-source-installation.md
      Note: Design and phase-specific release evidence
    - Path: repo://ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/scripts/81-imports.mjs
      Note: Real runtime, native, image, and C calls in an external ES module
    - Path: repo://ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/scripts/81-roots.mjs
      Note: Independent clean workspace materialization and controls
    - Path: repo://ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/scripts/82-artifacts.mjs
      Note: Cross-installation orchestration
    - Path: repo://ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/scripts/82-consumer.mjs
      Note: Packet checks in an independent process
    - Path: repo://ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/scripts/82-state.lisp
      Note: Runtime aliases and literal graphs
    - Path: repo://ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/scripts/83-prepare.sh
      Note: Detached earlier compiler installation
    - Path: repo://ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/scripts/83-worker.mjs
      Note: Version checks, source rebuild and state continuation
    - Path: repo://ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/scripts/84-consumer.mjs
      Note: Cross-installation system loading and action evidence
    - Path: repo://ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/sources/81-native-hosts.txt
      Note: Toolchain versions and Linux native evidence
    - Path: repo://ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/sources/82-results.txt
      Note: Both directions and checks settings
    - Path: repo://ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/sources/83-after.txt
      Note: Unmodified compressed 8a0833b artifacts
    - Path: repo://ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/sources/83-before.txt
      Note: Unmodified compressed 5ba799b artifacts
    - Path: repo://ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/sources/83-capture-evidence.txt
      Note: Independent /3 producers on both architectures
    - Path: repo://ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/sources/83-peer-evidence.txt
      Note: Peer reader coverage of both real /3 pairs
    - Path: repo://ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/sources/83-revision-results.txt
      Note: Reproduced earlier same-marker failure
    - Path: repo://ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/sources/84-arm64.txt
      Note: Installed application AArch64 observations
    - Path: repo://ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/sources/84-final-verdict.txt
      Note: Both Linux hosts, eleven required installation checks
    - Path: repo://ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/sources/84-results.txt
      Note: Installed application x64 observations
ExternalSources: []
Summary: Source packaging, installation isolation, application upgrade and compatibility rehearsals.
LastUpdated: 2026-12-16T06:47:09Z
WhatFor: Trace product and qualification changes to their supporting observations.
WhenToUse: Before repeating the clean source installation checks or changing the deployment contract.
---

# Private deployment and compatibility diary

## Step 1 — Define the private installation and its release evidence

This worktree covers the deployment and compatibility part of CL-018. The starting point is `075da218f7c3d6d9e56793fea19ed791e65b6735`. Before writing the installer I recorded the supported source domain, ownership boundaries, dependency graph, evidence, failure probes and release decision limits in the ticket's [installation design](../reference/08-building-and-qualifying-an-offline-common-lisp-source-installation.md).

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

**Assistant interpretation** Implement the clean source distribution, two-root deployment, dependency failure and upgrade rehearsal delegated for CL-018. The coordinator owns the combined guide and publication.

**Inferred user intent** A reviewer should be able to install the private compiler independently, use real native and file APIs, and recover with a known application and source set after a format change.

### What I did

Read the refreshed release guide, ticket state, relevant package manifests, npm lockfile, Gate input selection, library generator, artifact decoder, ASDF bootstrap and CLI. Re-read the docmgr, detailed diary and scoped commit instructions. The repository and Gate guidance inspected during CL-017 is unchanged at this revision. Created and related the numbered deployment reference and diary through docmgr. Reserved file number 08 for these documents to avoid conflicting with parallel work.

### Why

Only the toolkit is published. A checkout startup can hide absent runtime dependencies. Independent source deployments with npm's own offline workspace validation are closer to what this private package can honestly promise.

### What worked

The declared production graph reaches exactly six local packages. The backend depends on RV32 even on machines using x64 or AArch64 native compilation. The checked source set includes five C files, two headers and the Lisp SQL helper in addition to TypeScript. The existing ASDF bootstrap verifies its assembled bytes.

### What didn't work

`ls -d node_modules` reported `ls: cannot access 'node_modules': No such file or directory` in this fresh worktree. The shell loop `for f in packages/{toolkit,mid,run,backend}/package.json; do echo ====; cat "$f"; done` stopped with `zsh:1: === not found`. I replaced the separator with `printf`. `ls -l apps/common-lisp/{scripts,src,docs}` reported `ls: cannot access 'apps/common-lisp/docs': No such file or directory`. The product will gain a documentation directory.

### What I learned

Gate's `readWorkspaces` combines development and runtime dependencies and omits unresolved names. That is appropriate to test selection. A release producer instead needs the runtime-only links including evidence of missing dependencies. The lockfile provides those records directly.

### What was tricky to build

A separately launched node process still resolves packages relative to its importing module. The consumer module must be copied outside the checkout before starting it. The design explicitly checks its resolved paths on both installations.

### What warrants a second pair of eyes

Review whether the projected lockfile and package metadata carry only runtime dependencies while preserving the documented source export condition. Check the difference between same-source installation independence and cross-version migration.

### What should be done in the future

Use cached tools only. Probe actual offline npm behavior, workspace links, the Node source condition and TypeScript loading before implementing the product command.

### Code review instructions

Read `reference/08-building-and-qualifying-an-offline-common-lisp-source-installation.md` with the parent guide's installation requirements and the six package manifests.

### Technical details

```sh
git worktree add -b ctk-cl/018-install /tmp/ctk-cl-018-install 075da21
docmgr status --summary-only
docmgr doc list --ticket CTK-CL-018
docmgr doc add --ticket CTK-CL-018 --doc-type log --title 'Private deployment and compatibility diary' && docmgr doc add --ticket CTK-CL-018 --doc-type reference --title 'Building and qualifying an offline Common Lisp source installation'
mv ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/log/03-private-deployment-and-compatibility-diary.md ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/log/08-private-deployment-and-compatibility-diary.md && mv ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/reference/01-building-and-qualifying-an-offline-common-lisp-source-installation.md ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/reference/08-building-and-qualifying-an-offline-common-lisp-source-installation.md
docmgr doc relate --doc ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/reference/08-building-and-qualifying-an-offline-common-lisp-source-installation.md --file-note 'package-lock.json:Exact production workspace targets and resolved versions' --file-note 'apps/common-lisp/package.json:Private runtime exports and REPL launcher' --file-note 'apps/common-lisp/scripts/embed-library.ts:Derive the embedded library from checked Lisp modules' --file-note 'apps/common-lisp/src/systems.ts:ASDF boot, dependencies, action observations and resume' --file-note 'apps/common-lisp/src/world/artifact.ts:Version and integrity boundaries for files and images' --file-note 'packages/run/src/native/build.ts:Node addon, native host compiler and headers'
docmgr doc relate --doc ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/log/08-private-deployment-and-compatibility-diary.md --file-note 'ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/reference/08-building-and-qualifying-an-offline-common-lisp-source-installation.md:Design and phase-specific release evidence'
git ls-files apps/common-lisp/src packages/{run,backend,mid,rv32,toolkit}/src |sed -E 's/.*\.([^.]+)$/\1/'|sort|uniq -c
```

## Step 2 — Install two independent source distributions from the production graph

The [deployment design](../reference/08-building-and-qualifying-an-offline-common-lisp-source-installation.md) was committed in `461014d` before this implementation. Gate's minimal offline installation probe established that npm workspace links let Node load TypeScript from outside the development checkout.

### Prompt Context

Continuing the request in [Step 1](#step-1--define-the-private-installation-and-its-release-evidence).

### What I did

Added `apps/common-lisp/scripts/stage.ts`, the `stage` package command and an operator guide in `docs/install.md`. The producer reads local link targets from the lockfile, checks name, version and dependencies, preserves runtime exports, excludes developer metadata and creates a private root with a production-only lock. It verifies `embedLibrary()` before writing. Source files, adjacent C headers, the SQL Lisp helper, the original library, REPL example, instructions and license contribute to the `SHA256SUMS` manifest. Included the scripts in the app's TypeScript check. The worker tests list all six expected workspaces independently, build two clean source snapshots, then use new consumers, private temporary locations and empty caches.

### Why

Leaving npm responsible for link and version resolution avoids a second dependency manager. A normal checkout test can succeed by resolving a package from an ancestor directory. These consumers are physically outside the source tree. The harness uses each installed entry point's canonical location and a missing-link control to detect accidental resolution elsewhere.

### What worked

Offline setup populated this development worktree from its existing cache. Local Gate `cl/install-probe`, `typecheck/apps/common-lisp`, `cl/install-clean` and `cl/install-node22` passed. In each real qualification run the direct Node and npm-script producers emitted the same 338 files. Their manifest digest was `f6f291a22c5fee21bc4575b3d68222acfe1c30ac9d1c6e06d87b5f1692eba9ac`. Node 24.18.0 with npm 11.16.0 and the already installed Node 22.23.5 with npm 10.9.9 each ran the REPL, the documented JS snippet, all eleven entry imports, VM values, a native named function, image restore and a generated C operation beyond JavaScript's safe integer range. No release payload or npm cache was added to Git.

### What didn't work

The minimal direct-copy experiment reported `throw new ERR_UNSUPPORTED_NODE_MODULES_TYPE_STRIPPING(filename);` for a TypeScript file physically under `node_modules`. With the production coverage, the missing RV32 link produced `Error: expected a locked workspace for @go-go-golems/rv32`. A changed `lib/trees.lisp` produced `Error: stale apps/common-lisp/src/world/library-sources.ts, run npm run embed-library -w apps/common-lisp`. Removing a live toolkit link gave `Error [ERR_MODULE_NOT_FOUND]: Cannot find package '@go-go-golems/compiler-toolkit'` with its releasing path in `81-clean-results.txt`. A clean offline reinstall fixed the import. The initial npm wrappers printed an update notice, so I disabled the update notifier. An incidental `rg -l ... | xargs -r ls -t | head -1` used to locate the last typecheck job reported `ls: write error: Broken pipe` after head stopped reading. The Gate typecheck itself passed.

### What I learned

The projected npm lock is sufficient with an empty consumer cache. No TypeScript compiler, registry download or developer dependency is required to run the application. The physical Node workspace link changes how the TypeScript loader treats source files.

### What was tricky to build

The CLI producer and a workspace script use different current directories. The producer locates sources relative to its own module. The two clean roots have deliberately different names, including a space. Source identity uses sorted relative filenames and raw bytes, independent of current directory or native target.

### What warrants a second pair of eyes

Inspect the six-entry expected package map, the production lock projection, the regenerated library comparison and the explicit negative tests. Check `81-node22-results.txt` for the actual runtime and npm version. This establishes two tested releases on local Linux x64 and does not establish every Node version matching the declared range.

### What should be done in the future

Complete the independent host checks in Gate r8760. Exercise both transfer directions for compiled files and images, explicit version refusal and recovery. Then exercise ASDF with a provider and dependent client.

### Code review instructions

Begin with the install guide, then follow `stage.ts` through `81-roots.mjs`, `81-imports.mjs` and `gate/81-install.ts`. The raw output records producer recipes, the projected lock and library digests, consumer paths, named native invocation delta and recovery.

### Technical details

```sh
npm ci --offline --ignore-scripts --no-audit --no-fund && npm run -s gate -- plan test --base 075da21
npm run -s gate -- link ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/gate/81-install.ts && CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base 075da21 --no-supersede --suites cl/install-probe; npm run -s gate -- unlink 81-install.local.ts
npm run -s gate -- link ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/gate/81-install.ts && CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base 075da21 --no-supersede --suites typecheck/apps/common-lisp; npm run -s gate -- unlink 81-install.local.ts
npm run -s gate -- link ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/gate/81-install.ts && CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base 075da21 --no-supersede --suites cl/install-clean; npm run -s gate -- unlink 81-install.local.ts
npm run -s gate -- link ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/gate/81-install.ts && CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base 075da21 --no-supersede --suites cl/install-node22; npm run -s gate -- unlink 81-install.local.ts
npm run -s gate -- link ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/gate/81-install.ts && ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate test --detach --base 075da21 --no-supersede --suites cl/install-probe,cl/install-clean,typecheck/apps/common-lisp; npm run -s gate -- unlink 81-install.local.ts
ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate wait r8760
docmgr doc relate --doc ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/log/08-private-deployment-and-compatibility-diary.md --file-note 'apps/common-lisp/scripts/stage.ts:Create the private production-only source workspace' --file-note 'apps/common-lisp/docs/install.md:Install, validate and roll back from source' --file-note 'ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/scripts/81-roots.mjs:Independent clean workspace materialization and controls' --file-note 'ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/scripts/81-imports.mjs:Real runtime, native, image, and C calls in an external ES module'
```

## Step 3 — Verify real Linux installations and cross-process artifact transfers

Commit `8a0833b` introduced the private source producer and the clean-root checks. Gate `r8760` passed all five demanded items. The local artifact check then moved state in both directions through an external consumer in each root.

### Prompt Context

Continuing the request in [Step 1](#step-1--define-the-private-installation-and-its-release-evidence).

### What I did

Collected the exact remote versions and negative diagnostics in [81-native-hosts.txt](../sources/81-native-hosts.txt). Added a real Lisp workload, a worker copied to each isolated consumer, a driver for the transfer matrix, and a narrow Gate definition. A writer saves a compiled file, advances its session and saves an image. A second process in the other installation reads both files. A third process resumes the original writer's saved state. The driver exchanges files with sizes and SHA-256 digests. It runs with toolkit checks disabled and enabled, with VM to native and native to VM transfers in each mode.

### Why

A program that only returns the same constant on startup cannot distinguish a valid continuation from a fresh recompilation. Here a load-time cell and two displaced octet arrays expose separate properties of the live graph. The literal comes from trusted read-time evaluation. The writable array is allocated independently so the test never mutates a source literal. The Lisp form also checks a cyclic cons with `EQ`.

### What worked

On uu, Node 24.18.0, npm 11.16.0, GCC 11.4.0 and ld 2.38 built the installation. On bling, Node 26.8.1, npm 11.19.0, GCC 13.3.0 and ld 2.42 built the same 338-file manifest `f6f291a22c5fee21bc4575b3d68222acfe1c30ac9d1c6e06d87b5f1692eba9ac`. Both hosts executed a generated C binding, a named native entry, a second startup from bytes and the expected negative cases. In the initial local transfer matrix, the writer advanced to 45. A fresh file load returned 43 and 50 on deltas 3 and 7. The saved image and rollback worker both produced 48 and 55. The low octet of the displaced writable view agreed with its base after every wrap. Every packet reported one initialization, a cycle, both aliases and the preserved octet type and data. See [82-results.txt](../sources/82-results.txt).

### What didn't work

Expected refusals on independent copies were `expected artifact format CTK-FASL/1`, `expected artifact format CTK-IMAGE/2`, `wrong artifact length` and `wrong artifact checksum`. Each is asserted by the worker, including the exact diagnostic text. The original bytes remain available for the subsequent continuation. No unanticipated failure.

### What I learned

A native invocation count of 27 versus 0 in this particular local session confirms native and VM execution. Only a positive count for native and absence for VM are tested. The exact count is free to change with lowering decisions.

### What was tricky to build

Each process needs its own selected backend. The worker configures the receiver in the `restore` callback and invokes `start` with a tagged integer allocated in that receiver's world.

### What warrants a second pair of eyes

Review the independent fresh and resumed expectations in `82-consumer.mjs`. The two roots are built from the same revision. Their artifact digests protect transport and do not require identical code generation across revisions.

### What should be done in the future

Collect r8766 on x64 and arm64. Qualify version changes with genuine historical artifacts and inspect a dependent ASDF build.

### Code review instructions

Read [82-state.lisp](../scripts/82-state.lisp) first, then [82-artifacts.mjs](../scripts/82-artifacts.mjs) and [82-consumer.mjs](../scripts/82-consumer.mjs). Reproduce with the commands below from the compiler root.

### Technical details

```sh
for host in x64 arm64; do ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate log r8760 cl/install-clean@$host --tail 35; done
npm run -s gate -- link ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/gate/82-artifacts.ts && CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base 075da21 --no-supersede --suites cl/install-artifacts; npm run -s gate -- unlink 82-artifacts.local.ts
npm run -s gate -- link ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/gate/82-artifacts.ts && ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate test --detach --base 075da21 --no-supersede --suites cl/install-artifacts; npm run -s gate -- unlink 82-artifacts.local.ts
ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate wait r8766
docmgr doc relate --doc ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/log/08-private-deployment-and-compatibility-diary.md --file-note 'ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/scripts/82-state.lisp:Runtime aliases and literal graphs' --file-note 'ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/scripts/82-artifacts.mjs:Cross-installation orchestration' --file-note 'ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/scripts/82-consumer.mjs:Packet checks in an independent process' --file-note 'ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/sources/81-native-hosts.txt:Toolchain versions and Linux native evidence' --file-note 'ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/sources/82-results.txt:Both directions and checks settings'
```

## Step 4 — Rehearse actual historical readers and discover the reused image identity

Commit `709754b` recorded successful transfer tests on equivalent installations. The next step asked what changes when the compiler itself changes. A historical /1 pair exercised the expected mismatch behavior. A second /2 example demonstrated an unintended acceptance that an entry-point test would have missed.

### Prompt Context

Continuing the request in [Step 1](#step-1--define-the-private-installation-and-its-release-evidence).

### What I did

Created a detached `5ba799b` worktree. The earlier revision `50f6ea3` lacked the complete execution package declaration. The next commit supplies it before the octet representation changed. Added a shared one-installation setup and a separate external worker that uses only public module imports. Generated a real compiled file and live image through that detached compiler, retained their counted and hashed bytes in the ticket, and tested them in the first candidate `8a0833b`. Rebuilt from the same trusted source and used the resulting pair to test refusal and real recovery in the earlier reader. Extended the worker to inspect the destination's STEP macro, ten history bindings and two nominal subtype edges after both the load and the continuation. Ran it on a detached `f6fc049` tree where these facts changed. Updated the reference guide with commands, observations and interpretation.

### Why

The format marker and compiled runtime revision are independent decisions. Header editing alone never reaches the latter. The arithmetic entry point distinguishes initial state from saved state but cannot cover changes elsewhere in the initial world.

### What worked

The `5ba799b` producer and matching recovery both passed. The `8a0833b` candidate refused the incorrect runtime and image format and rebuilt its native entry from source. Each version returned 17 from a fresh compiled load and 22 and 23 from its saved image. The old reader gave `invalid compiled file runtime revision` and `expected artifact format CTK-IMAGE/1` on the candidate pair. The candidate reader gave the same compiled runtime error and `expected artifact format CTK-IMAGE/2` on the old pair. The `83-confirm-old` and `83-confirm-candidate` reruns passed including the new predicates.

### What didn't work

The command recorded as `83-revision` below failed, Gate tree `5b2a7c2bcc014dfa`. The new `f6fc049` reader silently accepted the previous /2 image. The new assertion after continuation raised `AssertionError [ERR_ASSERTION]: Expected values to be strictly deep-equal:` with `actual: [ 'NIL', '(NIL NIL NIL NIL NIL NIL NIL NIL NIL NIL)', 'NIL', 'NIL' ]` and `expected: [ 'T', '(T T T T T T T T T T)', 'T', 'T' ]`. See [83-revision-results.txt](../sources/83-revision-results.txt). The compiled-only result of 17, eight observed native entries, image results 22 and 23, and ten unbound history symbols all came from that run. During file inspection, `ls -l /tmp/ctk-cl-018-legacy/apps/common-lisp/{scripts,docs}` also reported `ls: cannot access '/tmp/ctk-cl-018-legacy/apps/common-lisp/docs': No such file or directory`. The historical tree has no installation guide. The preparation script supplies the staging script and documentation as untracked files and checks that its tracked contents remain unchanged.

### What I learned

The old and new /2 images both fit a wire layout, and their bytecode starts correctly. Restoring the old package state reinstates old macro visibility and old bindings. The image selector must change. The compiled-file protocol still works, because compiling or loading into a fresh world uses current definitions.

### What was tricky to build

Avoided keeping an old compiler fork by using the exact Git revision and two retained gzip and base64 transport records. Gate emitted the raw bytes in the local job log. The checked artifacts are 57,731 and 57,931 bytes in this representation. Decompression is bounded by each trusted fixture's original length, with an independent digest and header check before using the real readers. A clean tracked diff was checked in both historical worktrees.

### What warrants a second pair of eyes

Verify `git diff 8a0833b -- apps/common-lisp packages package.json package-lock.json LICENSE` at this step. Check [the shared program](../scripts/83-shared.lisp) for accidental reliance on later features. Compare the fresh and hydrated state predicates in [83-worker.mjs](../scripts/83-worker.mjs) with the exact failure.

### What should be done in the future

The coordinator is advancing the image marker to /3. Retain the /1 and /2 pairs and add a fresh /3 producer and reverse reader tests. The new reader should reject the old /2 image and use the /2 compiled file in a fresh world. Preserve the full cross-architecture and ASDF records separately.

### Code review instructions

Inspect the command log below and the reference guide's artifact matrix. The copied files on historical revisions are only the installation recipe, its operator guide, the test harness and its input records. The real source versions are immutable Git objects. The command that uses `cp --parents` targets the isolated `f6fc049` worktree for the failing comparison.

### Technical details

```sh
git worktree add --detach /tmp/ctk-cl-018-legacy 5ba799ba60f330abedc09da7461226276cb8c810
cd /tmp/ctk-cl-018-legacy && npm ci --offline --ignore-scripts --no-fund --no-audit
ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/scripts/83-prepare.sh /tmp/ctk-cl-018-legacy && cd /tmp/ctk-cl-018-legacy && npm run -s gate -- link ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/gate/83-compatibility.ts && CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base 075da21 --no-supersede --suites cl/install-legacy; npm run -s gate -- unlink 83-compatibility.local.ts
log=$(rg -l -F '#gate cl/install-legacy:' /home/manuel/.cache/ctk-gate/gated/local-jobs/*/log | xargs -r ls -t | head -1) && rg -v '^HISTORY ' "$log" > ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/sources/83-legacy-results.txt && rg '^HISTORY ' "$log" > ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/sources/83-before.txt && wc -lc ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/sources/83-before.txt
npm run -s gate -- link ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/gate/83-compatibility.ts && CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base 075da21 --no-supersede --suites cl/install-upgrade; npm run -s gate -- unlink 83-compatibility.local.ts
log=$(rg -l -F '#gate cl/install-upgrade:' /home/manuel/.cache/ctk-gate/gated/local-jobs/*/log | xargs -r ls -t | head -1) && rg -v '^HISTORY ' "$log" > ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/sources/83-upgrade-results.txt && rg '^HISTORY ' "$log" > ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/sources/83-after.txt && wc -lc ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/sources/83-after.txt
ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/scripts/83-prepare.sh /tmp/ctk-cl-018-legacy && cd /tmp/ctk-cl-018-legacy && npm run -s gate -- link ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/gate/83-compatibility.ts && CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base 075da21 --no-supersede --suites cl/install-rollback; npm run -s gate -- unlink 83-compatibility.local.ts
log=$(rg -l -F '#gate cl/install-rollback:' /home/manuel/.cache/ctk-gate/gated/local-jobs/*/log | xargs -r ls -t | head -1) && rg -v '^HISTORY ' "$log" > ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/sources/83-rollback-results.txt
npm run -s gate -- link ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/gate/83-compatibility.ts && ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate test --detach --base 075da21 --no-supersede --suites cl/install-upgrade; npm run -s gate -- unlink 83-compatibility.local.ts
ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate wait r8769
git worktree add --detach /tmp/ctk-cl-018-compare f6fc049
cd /tmp/ctk-cl-018-compare && npm ci --offline --ignore-scripts --no-fund --no-audit
cp --parents apps/common-lisp/scripts/stage.ts apps/common-lisp/docs/install.md ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/gate/{81-install,83-compatibility}.ts ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/scripts/{81-roots.mjs,83-*} ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/sources/83-{before,after}.txt /tmp/ctk-cl-018-compare && cd /tmp/ctk-cl-018-compare && git diff --exit-code HEAD -- && npm run -s gate -- link ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/gate/83-compatibility.ts && CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base 075da21 --no-supersede --suites cl/install-upgrade; npm run -s gate -- unlink 83-compatibility.local.ts
log=$(rg -l -F '#gate cl/install-upgrade:' /home/manuel/.cache/ctk-gate/gated/local-jobs/*/log | xargs -r ls -t | head -1) && rg -v '^HISTORY ' "$log" > ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/sources/83-revision-results.txt
ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/scripts/83-prepare.sh /tmp/ctk-cl-018-legacy && cd /tmp/ctk-cl-018-legacy && npm run -s gate -- link ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/gate/83-compatibility.ts && CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base 075da21 --no-supersede --suites cl/install-rollback; npm run -s gate -- unlink 83-compatibility.local.ts
log=$(rg -l -F '#gate cl/install-rollback:' /home/manuel/.cache/ctk-gate/gated/local-jobs/*/log | xargs -r ls -t | head -1) && rg -v '^HISTORY ' "$log" > ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/sources/83-confirm-old-results.txt
npm run -s gate -- link ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/gate/83-compatibility.ts && CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base 075da21 --no-supersede --suites cl/install-upgrade; npm run -s gate -- unlink 83-compatibility.local.ts
log=$(rg -l -F '#gate cl/install-upgrade:' /home/manuel/.cache/ctk-gate/gated/local-jobs/*/log | xargs -r ls -t | head -1) && rg -v '^HISTORY ' "$log" > ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/sources/83-confirm-candidate-results.txt
docmgr doc relate --doc ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/log/08-private-deployment-and-compatibility-diary.md --file-note 'ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/gate/83-compatibility.ts:Historical and candidate Gate jobs' --file-note 'ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/scripts/83-prepare.sh:Detached earlier compiler installation' --file-note 'ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/scripts/83-worker.mjs:Version checks, source rebuild and state continuation' --file-note 'ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/sources/83-before.txt:Unmodified compressed 5ba799b artifacts' --file-note 'ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/sources/83-after.txt:Unmodified compressed 8a0833b artifacts'
docmgr doc relate --doc ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/reference/08-building-and-qualifying-an-offline-common-lisp-source-installation.md --file-note 'apps/common-lisp/docs/install.md:Operator installation instructions' --file-note 'apps/common-lisp/scripts/stage.ts:Private lock projection and staged source writer' --file-note 'ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/scripts/81-roots.mjs:Two-root setup, toolchain checks and dependency controls' --file-note 'ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/scripts/82-consumer.mjs:Compiled application and session transfer checks' --file-note 'ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/scripts/83-worker.mjs:Historical and current Lisp artifact readers'
```

## Step 5 — Qualify dependent ASDF systems through the installed API

Commit `ef4ca1b` preserved the old image disagreement and matching controls. The installed source workspace also needs to support real system definitions, incremental builds and application continuations. Gate exercised an ASDF provider and dependent client in multiple isolated Node processes.

### Prompt Context

Continuing the request in [Step 1](#step-1--define-the-private-installation-and-its-release-evidence).

### What I did

Reused the CTK-CL-017 pinned corpus descriptor. [84-systems.ts](../gate/84-systems.ts) only checks for the provisioned source tree. It performs no download. [84-systems.mjs](../scripts/84-systems.mjs) provides the two clean roots and a separate data directory. The provider defines a macro. A second ASDF system specifies `:depends-on` and compiles an application function that expands that macro. The checked consumer selects native compilation for application spans, uses the VM for ASDF, checks every entry's native counter delta, and records only completed compile and load actions. Extended the guide with the dependency diagram, the action and value table and the new /3 identity decision before the next implementation step.

### Why

A correct unchanged reload, reuse from another installation and resumption of an initialized world have distinct behavior. Only a genuine system dependency exercises the loader's compilation inputs. Testing a change at the same write date checks content-sensitive invalidation across system boundaries.

### What worked

The x64 [local Gate record](../sources/84-results.txt) and [AArch64 worker log](../sources/84-arm64.txt) agree. Cold and same-session calls returned 41, 42, 43, 44. The same saved application resumed at 45 and continued to 46, 47 with zero completed compile or load actions. A fresh installation reused both files, loaded both systems and returned 41 and 42. A same-length, same-date provider macro edit required recompiling both components. The client action listed both system definitions and both sources. Deliberately truncating only the client product forced only the client compile and load actions. Both incremental paths and a clean build returned 42 and 44. The [equal-source transfer](../sources/82-arm64.txt) and [earlier release rehearsal](../sources/83-arm64.txt) workers on bling also passed.

### What didn't work

No implementation failures. At this step the x64 remote requests were queued on uu. Gate reported `queued 9.8 min, rank 0: would delay j8549, which starts on uu in about 0 s` for r8766. That is scheduler state. The verdict belongs to the original request, so I left the client waiting in tmux.

### What I learned

Identical source manifests across architectures do not imply identical session images. The first saved ASDF image was 4,515,699 bytes on local x64 and 4,515,678 on bling. Each installation resumed the exact bytes it received. The correctness checks compare state, action sets and application output.

### What was tricky to build

The image callback uses `app.resume()` to reconnect services before the stored world becomes active. The warm-session path boots a new ASDF world, so cache reuse is visible as zero compiles but two completed load actions. Switching the artifact directory to an empty one after the repair gives a separate clean-build comparison.

### What warrants a second pair of eyes

Check the completion filters and the distinction between the system name and the file component name. Confirm that the selected native policy sees `/sample/` source spans and the action log records all transitive inputs. The cache revision uses the distribution digest because the compilation policy is identical across these checks.

### What should be done in the future

Run the /3 deployment matrix once the new production image identity is available. Record final remote verdicts independently from local controls.

### Code review instructions

Begin with [client.asd](../scripts/84-example/client.asd), [provider.asd](../scripts/84-example/provider.asd), [macros.lisp](../scripts/84-example/macros.lisp) and [logic.lisp](../scripts/84-example/logic.lisp). Follow the external worker from [84-systems.mjs](../scripts/84-systems.mjs) to [84-consumer.mjs](../scripts/84-consumer.mjs).

### Technical details

```sh
npm run -s gate -- link ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/gate/84-systems.ts && CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base 075da21 --no-supersede --suites cl/install-systems; npm run -s gate -- unlink 84-systems.local.ts
npm run -s gate -- link ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/gate/84-systems.ts && ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate test --detach --base 075da21 --no-supersede --suites cl/install-systems; npm run -s gate -- unlink 84-systems.local.ts
ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate wait r8772
ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate log r8766 cl/install-artifacts@arm64 --tail 84
ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate log r8769 cl/install-upgrade@arm64 --tail 28
ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate log r8772 cl/install-systems@arm64 --tail 48
ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate explain r8766 |tail -11
ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate hosts |head -15
docmgr doc relate --doc ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/log/08-private-deployment-and-compatibility-diary.md --file-note 'ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/gate/84-systems.ts:Offline pinned ASDF registration' --file-note 'ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/scripts/84-consumer.mjs:Cross-installation system loading and action evidence' --file-note 'ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/sources/84-results.txt:Installed application x64 observations' --file-note 'ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/sources/84-arm64.txt:Installed application AArch64 observations'
docmgr doc relate --doc ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/reference/08-building-and-qualifying-an-offline-common-lisp-source-installation.md --file-note 'ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/scripts/84-example/client.asd:Depends-on edge under test' --file-note 'ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/scripts/84-consumer.mjs:Native application with VM ASDF and cache repair' --file-note 'ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/sources/83-revision-results.txt:Initial state disagreement between CTK-IMAGE/2 producers'
```

## Step 6 — Verify the image correction with two current producers and all three readers

Commit `9530af8` introduced the installed ASDF workload and documented the /3 correction before implementation. Merge `83a378b9c72eeb5bcd998f70b22e29918f173107` incorporated the coordinator's production change `4b810d8`. I then verified independent /1, /2 and /3 consumers with actual bytes produced under the ordinary offline installation path.

### Prompt Context

Continuing the request in [Step 1](#step-1--define-the-private-installation-and-its-release-evidence).

### What I did

Separated the compiled runtime revision from the image marker in [83-worker.mjs](../scripts/83-worker.mjs). Added [a capture configuration](../gate/capture/83-capture.ts) that only a producer explicitly links. The normal comparison requires all reviewed pairs and never silently generates a missing input. A fresh /3 producer first established a small local specimen and the three-reader matrix. Gate r8791 then generated the two real /3 products on uu and bling. I extracted the counted records from those logs and ran both current receivers and both historical receivers on those exact files. The three disposable historical checkouts held only this task's test harness, captured inputs and offline installation dependencies. I checked their status and removed them after the last regeneration check. The development branch and all durable evidence remain.

### Why

The initial state defect affected images only. Rejecting compatible compiled code would remove a working path. Testing a reverse read is also important for operators switching back to the previous installation during rollout. A source-only rebuild is insufficient evidence that a retained earlier session still resumes.

### What worked

Gate r8766, r8769 and r8772 all passed on x64 and arm64 for the earlier candidate. For /3, r8794 passed all eleven requested remote checks. The installed source identity was `e450d5f61ccb23732cf8a31cead296f3ce850903e40d9d5f187de5a029cb0bf7` on both hosts and pinned Node 22.23.5. In r8791 each host produced an independently framed, live, 318,896-byte image. Gate r8806 loaded both /3 images on both hosts. The correct world exposed the STEP macro, all ten history bindings and the CONDITION and METHOD subtype edges. Both /3 readers rejected the earlier /2 image and executed the /2 compiled file natively. The prior /2 reader also ran both /3 compiled products natively, rejected both /3 images, and reopened its own pair. The /1 reader rejected the later core and images and recovered its retained state. Both detached historical producers successfully ran again with the new explicit capture configuration. The final local rerun passed all four items, as recorded in [84-fixed-local.txt](../sources/84-fixed-local.txt).

### What didn't work

The concurrent local `84-final-local` request selected the preliminary one-host name `83-current.txt`. I normalized those inputs to `83-current-x64.txt` and `83-current-arm64.txt` before its queued worker began. It reported `Error: ENOENT: no such file or directory, lstat 'ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/sources/83-current.txt'`. The other three jobs passed. [84-final-missing.txt](../sources/84-final-missing.txt) preserves the full worker error. I reran the complete four-item local request using the final file names and left its inputs fixed throughout the run. Two source-navigation commands initially named files that do not exist. `rg -n 'link.*(path|\.ts)|g\.join' tools/gate/src/{config,cli}.ts` printed `rg: tools/gate/src/config.ts: No such file or directory (os error 2)`. `rg -n 'tail.*(lim|log)|maxLine|truncate|\.slice\(.*4_096' tools/gate/src/{cli,remote,executor}.ts` similarly reported `rg: tools/gate/src/executor.ts: No such file or directory (os error 2)`. I checked the real implementations in `tools/gate/load.ts` and `tools/gate/src/hostd.ts`.

### What I learned

The /3 source installation has a repeatable 338-file manifest across the tested machines. Image content varies even for one program. The uu and bling candidate digests begin `5cf914c7` and `3db7142d` respectively. A successful transfer is demonstrated by validating the specific producer's length and SHA-256 and observing the receiver's behavior. These digests are provenance for the test run and do not constrain future compiler output.

### What was tricky to build

The historical reader's runtime can differ independently of the producer's outer FASL magic. The worker verifies these decisions separately. The host write path created its Lisp state with real named native calls. No global pointer, host path or executable mapping is copied by the harness. Each consumer invokes a separately opened application or a newly restored session. Host evidence collection uses `gate log` and preserves the exact payload records separately from short readable output.

### What warrants a second pair of eyes

Review [83-peer-evidence.txt](../sources/83-peer-evidence.txt) for both image identities on both receivers and compare against [83-capture-evidence.txt](../sources/83-capture-evidence.txt). The old [reader 1](../sources/83-peer-1-results.txt) and [reader 2](../sources/83-peer-2-results.txt) controls use separate source worktrees. Review the explicit marker in their preparation script. No publication or third-party dependency downloads took place.

### What should be done in the future

Rebuild the staged manifest for the coordinator's final combined production inputs. A changed digest identifies new source contents. Retain this rehearsal's real previous products as compatibility checks and requalify new products through the same capture and reader steps when the saved-world contract changes.

### Code review instructions

Follow the [release guide](../reference/08-building-and-qualifying-an-offline-common-lisp-source-installation.md). All jobs use Gate test with branch base `075da21` and `--no-supersede` in tmux. The script links for production capture and the everyday comparison are intentionally distinct. `84-final-hosts` includes the first /3 installation suite and `83-peer-hosts` is the follow-up on the final two-host inputs. The latter used the already-linked local definitions. The included tmux commands below are the actual shell payloads.

### Technical details

```sh
git merge --no-edit --no-stat 4b810d8 && git rev-parse HEAD
git worktree add --detach /tmp/ctk-cl-018-prior 8a0833b
cd /tmp/ctk-cl-018-prior && npm ci --offline --ignore-scripts --no-fund --no-audit
npm run -s gate -- link ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/gate/capture/83-capture.ts && CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base 075da21 --no-supersede --suites cl/install-capture; npm run -s gate -- unlink 83-capture.local.ts
log=$(rg -l -F '#gate cl/install-capture:' /home/manuel/.cache/ctk-gate/gated/local-jobs/*/log | xargs -r ls -t | head -1) && rg -v '^HISTORY ' "$log" > ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/sources/83-current-produce-results.txt && rg '^HISTORY ' "$log" > ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/sources/83-current.txt && wc -lc ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/sources/83-current.txt
ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/scripts/83-prepare.sh /tmp/ctk-cl-018-legacy && cd /tmp/ctk-cl-018-legacy && npm run -s gate -- link ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/gate/83-compatibility.ts && CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base 075da21 --no-supersede --suites cl/install-rollback; npm run -s gate -- unlink 83-compatibility.local.ts
cp /home/manuel/.cache/ctk-gate/gated/local-jobs/9d0bc8-j2/log ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/sources/83-check-1-results.txt
ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/scripts/83-prepare.sh /tmp/ctk-cl-018-prior && cd /tmp/ctk-cl-018-prior && npm run -s gate -- link ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/gate/83-compatibility.ts && CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base 075da21 --no-supersede --suites cl/install-rollback; npm run -s gate -- unlink 83-compatibility.local.ts
cp /home/manuel/.cache/ctk-gate/gated/local-jobs/b3af4c-j2/log ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/sources/83-check-2-results.txt
npm run -s gate -- link ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/gate/83-compatibility.ts && CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base 075da21 --no-supersede --suites cl/install-upgrade; npm run -s gate -- unlink 83-compatibility.local.ts
cp /home/manuel/.cache/ctk-gate/gated/local-jobs/9a3c6b-j2/log ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/sources/83-check-3-results.txt
npm run -s gate -- link ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/gate/capture/83-capture.ts && ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate test --detach --base 075da21 --no-supersede --suites cl/install-capture; npm run -s gate -- unlink 83-capture.local.ts
ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate wait r8791
for arch in x64 arm64; do ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate log r8791 cl/install-capture@$arch --tail 40 | tee ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/sources/83-capture-$arch.raw | rg -v 'HISTORY '; done
npm run -s gate -- link ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/gate/{81-install,82-artifacts,83-compatibility,84-systems}.ts && ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate test --detach --base 075da21 --no-supersede --suites cl/install-probe,cl/install-clean,cl/install-artifacts,cl/install-upgrade,cl/install-systems,typecheck/apps/common-lisp; npm run -s gate -- unlink 81-install.local.ts 82-artifacts.local.ts 83-compatibility.local.ts 84-systems.local.ts
ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate wait r8794
npm run -s gate -- link ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/gate/{81-install,82-artifacts,83-compatibility,84-systems}.ts && CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base 075da21 --no-supersede --suites cl/install-node22,cl/install-artifacts,cl/install-upgrade,cl/install-systems; npm run -s gate -- unlink 81-install.local.ts 82-artifacts.local.ts 83-compatibility.local.ts 84-systems.local.ts
for arch in x64 arm64; do sed -n -i 's/^    | \(HISTORY .*\)/\1/p' ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/sources/83-capture-$arch.raw && mv ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/sources/83-capture-$arch.raw ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/sources/83-current-$arch.txt; done; wc -lc ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/sources/83-current-*.txt; mv ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/sources/83-current.txt /tmp/ctk-cl-018-compare/ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/sources/83-local-only.txt
ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate test --detach --base 075da21 --no-supersede --suites cl/install-upgrade
ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate wait r8806
for arch in x64 arm64; do ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate log r8806 cl/install-upgrade@$arch --tail 47; done
ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/scripts/83-prepare.sh /tmp/ctk-cl-018-legacy && cd /tmp/ctk-cl-018-legacy && npm run -s gate -- link ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/gate/83-compatibility.ts && CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base 075da21 --no-supersede --suites cl/install-rollback; npm run -s gate -- unlink 83-compatibility.local.ts
cp /home/manuel/.cache/ctk-gate/gated/local-jobs/29f277-j2/log ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/sources/83-peer-1-results.txt
ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/scripts/83-prepare.sh /tmp/ctk-cl-018-prior && cd /tmp/ctk-cl-018-prior && npm run -s gate -- link ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/gate/83-compatibility.ts && CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base 075da21 --no-supersede --suites cl/install-rollback; npm run -s gate -- unlink 83-compatibility.local.ts
cp /home/manuel/.cache/ctk-gate/gated/local-jobs/f47d10-j2/log ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/sources/83-peer-2-results.txt
for arch in x64 arm64; do for suite in clean artifacts systems; do ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate log r8794 cl/install-$suite@$arch --tail 60; done; done
cp /home/manuel/.cache/ctk-gate/gated/local-jobs/b95a03-j4/log ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/sources/84-final-missing.txt
npm run -s gate -- link ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/gate/{81-install,82-artifacts,83-compatibility,84-systems}.ts && CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base 075da21 --no-supersede --suites cl/install-node22,cl/install-artifacts,cl/install-upgrade,cl/install-systems; npm run -s gate -- unlink 81-install.local.ts 82-artifacts.local.ts 83-compatibility.local.ts 84-systems.local.ts
cp /home/manuel/.cache/ctk-gate/gated/local-jobs/108b31-j2/log ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/sources/84-fixed-node22.txt
cd /tmp/ctk-cl-018-legacy && npm run -s gate -- link ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/gate/capture/83-capture.ts && CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base 075da21 --no-supersede --suites cl/install-capture; npm run -s gate -- unlink 83-capture.local.ts
rg -v '^HISTORY ' /home/manuel/.cache/ctk-gate/gated/local-jobs/89a9ba-j2/log > ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/sources/83-replay-1-results.txt
cd /tmp/ctk-cl-018-prior && npm run -s gate -- link ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/gate/capture/83-capture.ts && CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base 075da21 --no-supersede --suites cl/install-capture; npm run -s gate -- unlink 83-capture.local.ts
rg -v '^HISTORY ' /home/manuel/.cache/ctk-gate/gated/local-jobs/69991e-j2/log > ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/sources/83-replay-2-results.txt
docmgr doc relate --doc ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/reference/08-building-and-qualifying-an-offline-common-lisp-source-installation.md --file-note 'ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/sources/84-fixed-node22.txt:Offline /3 build and API use on pinned Node 22' --file-note 'ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/sources/84-final-evidence.txt:Stage, install, relocation and ASDF on x86-64 and AArch64' --file-note 'ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/gate/capture/83-capture.ts:Reproducible producer for reviewed image pairs' --file-note 'ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/sources/83-current-x64.txt:Current actual x86-64 products' --file-note 'ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/sources/83-current-arm64.txt:Current actual AArch64 products'
docmgr doc relate --doc ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/log/08-private-deployment-and-compatibility-diary.md --file-note 'ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/gate/capture/83-capture.ts:Opt-in historical and current producer' --file-note 'ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/sources/83-revision-results.txt:Reproduced earlier same-marker failure' --file-note 'ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/sources/83-capture-evidence.txt:Independent /3 producers on both architectures' --file-note 'ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/sources/83-peer-evidence.txt:Peer reader coverage of both real /3 pairs' --file-note 'ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/sources/84-final-verdict.txt:Both Linux hosts, eleven required installation checks'
git worktree remove --force /tmp/ctk-cl-018-legacy && git worktree remove --force /tmp/ctk-cl-018-prior && git worktree remove --force /tmp/ctk-cl-018-compare
docmgr validate frontmatter --doc ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/log/08-private-deployment-and-compatibility-diary.md --suggest-fixes && docmgr validate frontmatter --doc ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/reference/08-building-and-qualifying-an-offline-common-lisp-source-installation.md --suggest-fixes
```
