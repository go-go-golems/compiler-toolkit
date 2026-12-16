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
    - Path: repo://ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/reference/08-building-and-qualifying-an-offline-common-lisp-source-installation.md
      Note: Design and phase-specific release evidence
    - Path: repo://ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/scripts/81-imports.mjs
      Note: Real runtime, native, image, and C calls in an external ES module
    - Path: repo://ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/scripts/81-roots.mjs
      Note: Independent clean workspace materialization and controls
ExternalSources: []
Summary: Source packaging, installation isolation, application upgrade and compatibility rehearsals.
LastUpdated: 2026-12-16T00:49:53.313742062-05:00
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
