---
Title: Implementation diary
Ticket: CTK-CL-018
Status: active
Topics:
    - frontend
    - testing
DocType: log
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: "Build an auditable release decision from conformance results, supported configurations, endurance, upgrade and application evidence."
LastUpdated: 2026-12-15T10:05:55.582211997-05:00
WhatFor: "Build an auditable release decision from conformance results, supported configurations, endurance, upgrade and application evidence."
WhenToUse: "Read before planning or changing this subsystem."
---

# Implementation diary

## Step 1 — Refresh qualification around a working system loader

I started with the integration tree `1cc4a2c`. The application now has real file phases and a host-independent representation of saved sessions. It can attempt to install the pinned upstream test infrastructure as a Lisp system. I rewrote the guide before starting that work and retained the original CL-011 and CL-012 comparison to show which statements belong to older revisions.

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

Verbatim continuation

continue

Verbatim status request

ok where are we at right now?

### What I did

- Matched the recorded upstream SHA-256, read the original bootstrap and chapter driver and compared the previous registrars and observers with the current Session API.
- Reviewed the 15,270-name union, the 6,559 gaps and all six non-pending names. The 721 distinct literal source paths cannot provide all the generated registrations.
- Prepared the isolated worktree, installed 40 dependencies offline and checked the ticket with docmgr. Expanded the guide with candidate profiles, an ordered RT experiment, expected data, debugger and resource-pressure checks, staging, saved state and alternatives. Uploaded it and listed the remote directory.

### Why

A series of VM expression comparisons cannot establish how the current compiler handles the loader, the assembled systems, other hosts or the lifetime of an old closure. The qualification needs all of those dimensions to remain independently observable.

### What worked

The archive digest matched `751860c5cc616b4868b94fd8288cbb168347e061cff747504355d03fe36635c9`. The two original loaders are separable from the upstream invocation of DO-TESTS. docmgr returned `All checks passed`. The remote listing contains `CTK-CL-018 Qualifying real systems and the complete ANSI registry`.

### What didn't work

The first `git diff --cached --check` reported `log/01-implementation-diary.md:33: trailing whitespace.` I trimmed the trailing blanks in the quoted request. An initial source listing used `echo ====`. zsh reported `zsh:1: === not found`. I used `printf '%s\\n' "$f"` to identify each file. An attempted lookup `rg -n 'snapshot|save|compile|describe|close|replace' apps/common-lisp/src/session.ts` returned `rg: apps/common-lisp/src/session.ts: IO error for operation on apps/common-lisp/src/session.ts: No such file or directory (os error 2)`. Session lives in `src/world/session.ts`.

### What I learned

The two driver omissions depend on the loader's dynamic extent. All four disabled entries are stream cases. An implementation that only scans literal DEFTEST names would miss, among other things, 1,597 names in the printer chapter with no literal location in the old inventory.

### What was tricky to build

Preserving execution evidence from the earlier commits without promoting it into a candidate verdict requires two views. The historical union answers which inputs deserve attention. A candidate run starts with the independently registered names and the current source identity.

### What warrants a second pair of eyes

Review the decision to treat the project as a private source distribution. No release is published by this work. Check the per-profile ledger design against the application and native backend evidence.

### What should be done in the future

Test the real gclload1 and gclload2 bootstrap using the reviewed archive in a private filesystem. Report where the original source stops before attempting execution.

### Code review instructions

Read the candidate review at the top of the guide, then the install and recovery procedures. Trace how the examples connect an external test identity to observations from a specific profile.

### Technical details

```sh
git worktree add -b ctk-cl/018-qualify /tmp/ctk-cl-018-qualify 1cc4a2c
npm ci --offline --ignore-scripts --no-audit --no-fund
sha256sum /home/manuel/code/wesen/go-go-golems/_third_party/archives/ansi-test-b9536e286dcff1c221c8aa8aa235e45d1cfc4b4b.tar.gz
for f in doit.lsp gclload.lsp gclload1.lsp gclload2.lsp numbers/load.lsp; do echo ====; tar -xOzf /home/manuel/code/wesen/go-go-golems/_third_party/archives/ansi-test-b9536e286dcff1c221c8aa8aa235e45d1cfc4b4b.tar.gz --wildcards "*/$f" | grep -v '^;' | head -40; done
docmgr doctor --ticket CTK-CL-018 --stale-after 30
remarquee upload bundle /tmp/ctk-cl-018-qualify/ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/design-doc/01-qualifying-a-long-running-common-lisp-compiler-and-runtime.md --name "CTK-CL-018 Qualifying real systems and the complete ANSI registry" --remote-dir "/ai/2026/12/16/Compiler-Toolkit/Common-Lisp" --latex-header-file ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/03-wrapping.tex --toc-depth 2 --non-interactive
remarquee cloud ls /ai/2026/12/16/Compiler-Toolkit/Common-Lisp
```

## Step 2 — Load the real driver and check every registered identity

The complete pinned RT library and both chapter loaders constructed 21,830 entries in one CTK world. Exactly 21,829 appeared in the SBCL inventory in the same order. I used `RT:DO-TEST` to execute the first one. These are registration results with one smoke test.

### Prompt Context

Continuing the request in Step 1.

### What I did

- Imported all 906 files using `memoryFiles`. Recorded compilation inputs, the current debugger frames and the first condition.
- Probed the two-value VM packet, native expression and restored image. Repaired class reporting, bootstrap and initialization in `36cbba0`. Integrated the Gray and ASDF evidence with `5cd13fb`.
- Compared actual symbol names, preserving case and reader syntax. Generated the SBCL character-name table and joined the 82 generated cases by generator input. Compared the order and the set.
- Made the live declaration scanner signal a style warning for an unknown custom identifier. Covered reentrant evaluation, warning transfer, muffling, compiled values, user-defined type and recognized declaration paths. Regenerated the embedded library.

### Why

The archived expressions depend on runtime definitions, macro expansions and package identity. Running them in the world that registered them removes the need for a substitute harness. A numeric discrepancy can combine omissions and extras.

### What worked

- Gate local tree `5cc09fd8d900c496` passed type checking and 51 class/stream tests per checking mode. Tree `3757ab5c50229061` passed type checking, registration and 18 compiler tests per mode. Tree `d2d3d09a84b72630` passed the final ordered check with `SYMBOL-&ALLOW-OTHER-KEYS` returning its own name.
- The declaration warning recovered eight entries. `DISASSEMBLE.ERROR.3` is expressly conditional. See `sources/02-first.txt` for the two SHA-256 digests.

### What didn't work

- `cl18-boot` stopped with `/compile-and-load.lsp:1538: expected a real`. Directly imported WASI nodes had no date. The Lisp file provider assigned one. `cl18-dated` then reported `/objects/defgeneric.lsp:22156: expected a standard instance class`.
- `cl18-classes-before` failed with `AssertionError [ERR_ASSERTION]: Expected values to be strictly deep-equal:`. The class test observed `STANDARD-CLASS` for fixed layouts. `cl18-classified` exposed `<string>:64: no applicable method`. After giving stream subclasses the right initialization methods, `cl18-layout` exposed `unknown class METHOD-COMBINATION` in bootstrap. The exact outputs are in `sources/01-*.txt`.
- `git merge --no-ff 2a67aad -m 'Bring complete Gray stream support into upstream qualification'` stopped with `Your local changes to the following files would be overwritten by merge: apps/common-lisp/README.md`. I committed the class work first and integrated `ff7da3a`.
- The attempted `sed` substitution adding the registry import failed with `sed: -e expression #1, char 53: unknown option to 's'`. `cl18-identities` consequently raised `ReferenceError: withRegistry is not defined`. I replaced the import explicitly and repeated the check.
- `ls -ld ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/scripts` reported `No such file or directory` prior to ticket setup. My lookup in `word.ts` missed the actual type in `heap.ts`. `rg -n 'warn\b|warning\b|styleWarning|signal\(' apps/common-lisp/src/world/{session,conditions,macro*,compile*,resolve}.ts` failed with `no matches found: apps/common-lisp/src/world/macro*.ts`. The runtime is in `expand.ts`. The diagnostic `rg '^(.*test|\\()' /dev/null` had an unclosed group.

### What I learned

The runtime's metaclass choice is observable in a loader before the first call under test. CTK and SBCL both constructed entries for 82 reader characters with different names. A case-insensitive string join would silently conflate inputs.

### What was tricky to build

The declaration identifier and type namespaces are mutually exclusive. Asking a type expander to run could require parameters or execute user code. The nominal type registry already knows whether a name is in use. Its query now serves both proclamation validation and warning selection.

### What warrants a second pair of eyes

Review the new method metaclass policy and direct stream subclass test. Verify that a warning handler can transfer control from a nested `EVAL` and that a proclamation suppresses the warning. Confirm the raw and projected digest domains.

### What should be done in the future

Execute the original ordered upstream cases, preserve name-level failures and separate the cases disabled only by SBCL. Repeat the image transfer check after the library changes.

### Code review instructions

Start with `scripts/01-archive.mjs` and `02-registry.mjs`, then `src/world/nominal-types.ts` and `environment.ts`. Compare `sources/02-identities.txt` to `02-first.txt`.

### Technical details

```sh
# cl18-boot
npm run -s gate -- link ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/gate/50-bootstrap.ts && CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base 1cc4a2c --no-supersede --also cl/registry-boot --suites cl/registry-boot; npm run -s gate -- unlink 50-bootstrap.local.ts
# cl18-dated
npm run -s gate -- link ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/gate/50-bootstrap.ts && CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base 1cc4a2c --no-supersede --also cl/registry-boot --suites cl/registry-boot; npm run -s gate -- unlink 50-bootstrap.local.ts
# cl18-classes-before
npm run -s gate -- link ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/gate/50-bootstrap.ts && CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base 1cc4a2c --no-supersede --also cl/qualification-classes --suites cl/qualification-classes; npm run -s gate -- unlink 50-bootstrap.local.ts
# cl18-classified
npm run -s gate -- link ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/gate/50-bootstrap.ts && CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base 1cc4a2c --no-supersede --also cl/qualification-classes,cl/registry-boot,typecheck/apps/common-lisp --suites cl/qualification-classes,cl/registry-boot,typecheck/apps/common-lisp; npm run -s gate -- unlink 50-bootstrap.local.ts
# cl18-layout
npm run -s gate -- link ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/gate/50-bootstrap.ts && CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base 1cc4a2c --no-supersede --also cl/qualification-classes,typecheck/apps/common-lisp --suites cl/qualification-classes,typecheck/apps/common-lisp; npm run -s gate -- unlink 50-bootstrap.local.ts
# cl18-class-dispatch
npm run -s gate -- link ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/gate/50-bootstrap.ts && CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base 1cc4a2c --no-supersede --also cl/qualification-classes,typecheck/apps/common-lisp --suites cl/qualification-classes,typecheck/apps/common-lisp; npm run -s gate -- unlink 50-bootstrap.local.ts
# cl18-identities
npm run -s gate -- link ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/gate/50-bootstrap.ts && CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base 1cc4a2c --no-supersede --also cl/registry-boot --suites cl/registry-boot; npm run -s gate -- unlink 50-bootstrap.local.ts
# cl18-names
if test -L .gate.d/50-bootstrap.local.ts; then CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base 1cc4a2c --no-supersede --suites cl/registry-boot; else npm run -s gate -- link ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/gate/50-bootstrap.ts && CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base 1cc4a2c --no-supersede --suites cl/registry-boot; npm run -s gate -- unlink 50-bootstrap.local.ts; fi
# cl18-keys
npm run -s gate -- link ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/gate/51-identities.ts && CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base 1cc4a2c --no-supersede --also cl/identity-inputs --suites cl/identity-inputs; npm run -s gate -- unlink 51-identities.local.ts
# cl18-warn
npm run -s gate -- link ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/gate/50-bootstrap.ts && CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base 1cc4a2c --no-supersede --also cl/qualification-declarations,cl/registry-boot,typecheck/apps/common-lisp --suites cl/qualification-declarations,cl/registry-boot,typecheck/apps/common-lisp; npm run -s gate -- unlink 50-bootstrap.local.ts
# cl18-first
npm run -s gate -- link ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/gate/50-bootstrap.ts && CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base 1cc4a2c --no-supersede --also cl/registry-boot --suites cl/registry-boot; npm run -s gate -- unlink 50-bootstrap.local.ts
npm run -s embed-library -w apps/common-lisp
```
