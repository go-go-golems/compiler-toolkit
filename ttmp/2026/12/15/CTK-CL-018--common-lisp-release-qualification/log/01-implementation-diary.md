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

## Step 3 — Collect real RT verdicts and fix missing debugging operations

Commit `075da21` completed the declaration scanner and identity check. In `662cac1` I started collecting one RT verdict for every enabled case. The first two chapters showed a missing STEP macro and unbound history variables. These affected the public language even in batch sessions.

### Prompt Context

Continuing the request in Step 1.

### What I did

- Reviewed the original driver, RT predicate and environmental effects. Stored an index of file paths and line numbers for the pinned archive. Retained the unmodified notes and RT conditions. Implemented a separate Python audit from the independently recorded name order.
- Started a continuous VM run and a separate native execution run after VM registration. Added a fresh registry selection for earlier feedback while expensive randomized array cases run.
- Created the ten specials when constructing a world. Left rotation with the REPL, including preservation when a second REPL attaches to an existing session.
- Implemented dynamic call observation for STEP in the existing TRACE service. Added a debugger pause using SIMPLE-CONDITION and CONTINUE. Native operator guards still ask a passive question. Only the actual call reports. The machine roots the chosen closure before entering the observer.

### Why

A macro returning its input could preserve results but leave the debugger unable to observe the caller. The two engines share invocation and restart services, which gives one place to handle stopped code and nested evaluation.

### What worked

Tree `6fd5a333ede91840` passed type checking and 40 tests per toolkit checking mode. In both engines a debugger redefined TRIP during the stop. The original function returned 10 and 9 through a collection. The next call returned :NEW and 1. Nonlocal transfer left through nested STEP without leaking the observer. All 1,145 initial native symbol cases entered generated code. Only 1,143 of them matched in that first run.

### What didn't work

- `cl18-debug-before` proved both gaps with `<string>:6: unbound variable *` and `observe.lisp:14: unbound function STEP`. `cl18-debug` failed the test fixtures with `Expected values to be strictly deep-equal`. The printer labeled the identical last form in `+` and `-`. The debugger returned the encoded word `22n` for 11. I corrected the fixture to check sharing and decode the word using `heap.integerValue`.
- `cl18-debug-packet` still saw `AssertionError [ERR_ASSERTION]: The input did not match the regular expression /STEP requires one form/`. The test callback was still assuming every condition was a step when the deliberate invalid invocation produced `PROGRAM-ERROR`. I detached the debugger for that assertion. See `sources/04-*.txt`.
- During reconnaissance, `rg ... apps/common-lisp/src/world/{*.ts}` produced `no matches found`. I used `apps/common-lisp/src/world/*.ts`. `head -25 apps/common-lisp/test/native.test.ts` and `rg ... apps/common-lisp/docs` reported `No such file or directory`. The tests are in `native-machine.test.ts`. Searches for `CTK-CL-*iteration*/design-doc/*.md` and `CTK-CL-014D*/reference/*.md` found no matches. The original LOOP evidence is in the CL-014D diary and `sources/40-results.tsv`. An index display truncated with `head` produced `cut: write error: Broken pipe`. The initial web lookup assumed a structured response and got `TypeError: Cannot read properties of undefined (reading 'map')`. Retried reading the returned text.

### What I learned

RT enabled four OPEN tests under CTK that were disabled on SBCL. Two other load-context omissions still apply. This makes 21,828 live executions distinct from 21,829 reference names and 21,830 CTK registrations.

### What was tricky to build

The observer must distinguish checking a potential native call from entering it. A nested evaluation can allocate, change a binding or transfer control. The selected closure needs protection before the observer, even though a machine frame for it does not yet exist.

### What warrants a second pair of eyes

Verify the dynamic extent of reporting and stepping in `src/world/tracing.ts`. Check the ownership of the callee through collection in `Machine.invoke` and the no-debugger redirect. Inspect both observation streams independently of Gate job success.

### What should be done in the future

Inspect the results of the repeat, prioritize real reader and condition failures and record the known four arithmetic LOOP discrepancies separately.

### Code review instructions

Review `03-ledger.py`, `03-run.mjs`, `test/tracing.test.ts` and `test/session.test.ts`. Read the "Interactive inspection" section of the application README.

### Technical details

```sh
python3 ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/scripts/03-review.py /home/manuel/code/wesen/go-go-golems/_third_party/archives/ansi-test-b9536e286dcff1c221c8aa8aa235e45d1cfc4b4b.tar.gz >ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/sources/03-review.tsv
# cl18-ordered
npm run -s gate -- link ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/gate/52-observe.ts && CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base 1cc4a2c --no-supersede --also cl/rt-vm --suites cl/rt-vm; npm run -s gate -- unlink 52-observe.local.ts
# cl18-native
CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base 1cc4a2c --no-supersede --also cl/rt-native --suites cl/rt-native
# cl18-debug-before
npm run -s gate -- link ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/gate/53-debug.ts && CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base 1cc4a2c --no-supersede --also cl/qual-debug --suites cl/qual-debug; npm run -s gate -- unlink 53-debug.local.ts
# cl18-debug
npm run -s gate -- link ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/gate/53-debug.ts && CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base 1cc4a2c --no-supersede --also cl/qual-debug,typecheck/apps/common-lisp --suites cl/qual-debug,typecheck/apps/common-lisp; npm run -s gate -- unlink 53-debug.local.ts
# cl18-debug-packet
npm run -s gate -- link ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/gate/53-debug.ts && CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base 1cc4a2c --no-supersede --also cl/qual-debug,typecheck/apps/common-lisp --suites cl/qual-debug,typecheck/apps/common-lisp; npm run -s gate -- unlink 53-debug.local.ts
# cl18-debug-arity
npm run -s gate -- link ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/gate/53-debug.ts && CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base 1cc4a2c --no-supersede --also cl/qual-debug,typecheck/apps/common-lisp --suites cl/qual-debug,typecheck/apps/common-lisp; npm run -s gate -- unlink 53-debug.local.ts
# cl18-later
npm run -s gate -- link ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/gate/54-chapters.ts && CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base 1cc4a2c --no-supersede --also cl/rt-vm-language,cl/rt-vm-io --suites cl/rt-vm-language,cl/rt-vm-io; npm run -s gate -- unlink 54-chapters.local.ts
python3 ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/scripts/03-ledger.py --partial /home/manuel/.cache/ctk-gate/gated/local-jobs/6b6b01-j2/log
python3 ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/scripts/03-ledger.py --partial /home/manuel/.cache/ctk-gate/gated/local-jobs/c1e54a-j2/log
```

## Step 4 — Reproduce the maximum-rank boundary and classify reference differences

The debugger work landed as `1821c24`. A fresh application of the unmodified drivers confirmed that all five missing symbol and evaluation cases now match. I traced a different failure in MAKE-ARRAY.28 to the reader's recursion budget.

### Prompt Context

Continuing the request in Step 1.

### What I did

- Applied the independent ledger checker to the six chapters and preserved rows and failure diagnostics.
- Replayed the arithmetic indices and compound condition requests as authored examples on SBCL 2.2.9.debian. Read the archive's notes on the ambiguous condition case.
- Added a nonempty maximum-rank round trip with collection and heap verification. Updated both negative nesting boundaries and the manual.

### Why

A rank limit counts axes. A reader activation also needs the outer dispatch form and the last operand. Raising the limit arbitrarily would not express this relationship.

### What worked

The six-chapter audit completed 5,213 cases with 5,208 matches. Local Gate tree `263c718774797323` passed all 41 reader and array tests in each checking mode plus type checking. The corrected reference script read rank 128 at its own maximum.

### What didn't work

- My first SBCL script requested CTK's rank 255 and got `The value 129 is not of type (MOD 129)` from SBCL. I read the reference's own `ARRAY-RANK-LIMIT` and checked its last supported rank.
- The first CTK test raised `Error: <string>:260: reader nesting limit exceeded`, the same defect as the upstream expression. The old budget admitted the outer dispatch and all 255 list levels. It had no space left for the element.

### What I learned

CL-014D already diagnosed the arithmetic indices. The reference implementation and CTK agree with each other and disagree with the expected values in the archive. This is different from an internal inconsistency between reading and array allocation.

### What was tricky to build

The common cursor handles terminal delimiters and ordinary operands. Keeping its single recursion guard covers both host-defined reader functions and built-in macros.

### What warrants a second pair of eyes

Check that the rank and nesting tests still include a negative control and that the physical reader stack supports the reported maximum in both architectures.

### What should be done in the future

Audit signed-zero hashes, standard method and condition precedence and the recognizable subtype returned by TYPE-OF.

### Code review instructions

Start with `sources/04-language.json` and `05-sbcl.txt`. Compare the failing and successful tests, then inspect the definition of `nestingLimit` in `src/world/reader.ts`.

### Technical details

```sh
python3 ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/scripts/03-ledger.py --save 04-language /home/manuel/.cache/ctk-gate/gated/local-jobs/7647d9-j2/log
# cl18-types
CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base 1cc4a2c --no-supersede --also cl/rt-vm-types --suites cl/rt-vm-types
# cl18-boundaries
npm run -s gate -- link ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/gate/55-reference.ts && CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base 1cc4a2c --no-supersede --also cl/rt-boundaries --suites cl/rt-boundaries; npm run -s gate -- unlink 55-reference.local.ts
# cl18-sbcl-limit
npm run -s gate -- link ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/gate/55-reference.ts && CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base 1cc4a2c --no-supersede --also cl/rt-boundaries --suites cl/rt-boundaries; npm run -s gate -- unlink 55-reference.local.ts
# cl18-rank-before
npm run -s gate -- link ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/gate/56-reader.ts && CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base 1cc4a2c --no-supersede --also cl/qual-reader --suites cl/qual-reader; npm run -s gate -- unlink 56-reader.local.ts
# cl18-rank
npm run -s gate -- link ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/gate/56-reader.ts && CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base 1cc4a2c --no-supersede --also cl/qual-reader,typecheck/apps/common-lisp --suites cl/qual-reader,typecheck/apps/common-lisp; npm run -s gate -- unlink 56-reader.local.ts
```

## Step 5 — Use the same type relations at dispatch, inspection and the Lisp handler boundary

Commit `f6fc049` repairs the original six chapters from hash tables through characters. I used the first host escape and the pending RT entries as separate findings. I integrated the printer team's commits through `7b90dcd` as `4a49643` after this test.

### Prompt Context

Continuing the request in Step 1.

### What I did

- Split public type specifiers from dispatch classes for nonnegative integers and used the existing nominal graph for the condition and method edges.
- Normalized both signs of floating zero in `SXHASH`. Retained `EQL` collision checks, including for complex components.
- Passed the string designator and active length through the existing sequence and array checks. Character errors now reach Lisp conditions with inspectable fields. Added collection-sensitive and behavioral tests.
- Added `57-identity.ts` and replayed the original RT group from the full registry. See `sources/06-*`.

### Why

The original `TYPE-OF.1` goes beyond “can I apply TYPEP?”. It also asks for the provable containment of the answer in built-in types. Altering the dispatch class to return an integer range would have changed class lookup and specialization.

### What worked

Gate tree `5592ccb2fe1be199` passed type checking and 87 tests in each mode. In `4ad87c-j2` the VM reported 158 + 500 + 1,394 + 626 + 509 + 259 = 3,446 matches. The ledger independently checked the name order and empty unresolved set.

### What didn't work

`f46c59-j2` recorded eight mismatches, then `/rt.lsp:9402: /auxiliary/char-aux.lsp:3086: expected one character` escaped at `CHARACTER.2`. On `9437cb-j2`, the initial class, interval and hash assertions failed as expected. I also wrote a Lisp character literal inside a JS template without `String.raw`. It failed to load with `SyntaxError [ERR_INVALID_TYPESCRIPT_SYNTAX]: Bad character escape sequence, expected 2 hex characters`. I corrected the template. On `89ea7f-j3`, 84 tests passed. Two class precedence expectations lacked `STANDARD-OBJECT` and a string length check expected `/invalid string length/` but got `text.lisp:0: sequence index out of bounds`. I changed the latter to exercise the Lisp handler and check the datum. The two failed attempts and the final request below are in chronological order.

### What I learned

A more precise public specifier can improve the information available to a compiler without changing the run-time tagging scheme.

### What was tricky to build

An open lower bound above the most positive fixnum expresses the positive bignums without allocating a new threshold bignum. The nested type list has to survive the allocator.

### What warrants a second pair of eyes

Inspect the two signed-zero keys in `test/types.test.ts`. The shared bucket is intentional. Confirm the class edges and fixed-layout method restrictions remain independent.

### What should be done in the future

Check the inherited state in the full run. Test the tiny values generated by the original numeric formatting cases.

### Code review instructions

Read the type specifier in `src/world/types.ts`, then the two consumers of `range` in `src/world/strings.ts`. Compare `06-types-escape.txt` and `06-types.txt` before reading the per-name TSV.

### Technical details

```sh
CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base 1cc4a2c --no-supersede --also cl/rt-vm-types --suites cl/rt-vm-types
npm run -s gate -- link ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/gate/57-identity.ts && CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base 1cc4a2c --no-supersede --also cl/qual-identity --suites cl/qual-identity; npm run -s gate -- unlink 57-identity.local.ts
npm run -s gate -- link ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/gate/57-identity.ts && CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base 1cc4a2c --no-supersede --also cl/qual-identity,typecheck/apps/common-lisp --suites cl/qual-identity,typecheck/apps/common-lisp; npm run -s gate -- unlink 57-identity.local.ts
npm run -s gate -- link ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/gate/57-identity.ts && CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base 1cc4a2c --no-supersede --also cl/qual-identity,typecheck/apps/common-lisp --suites cl/qual-identity,typecheck/apps/common-lisp; npm run -s gate -- unlink 57-identity.local.ts
CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base 1cc4a2c --no-supersede --also cl/rt-vm-types --suites cl/rt-vm-types
python3 ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/scripts/03-ledger.py --save 06-types /home/manuel/.cache/ctk-gate/gated/local-jobs/4ad87c-j2/log
```

## Step 6 — Trace the apparent formatting error to the producer of the number

Commit `1621685` changes the final rounding path for real exponentials. The upper and lower control cases continue to signal.

### Prompt Context

Continuing the request in Step 1.

### What I did

I compared the original `87-fields.lisp` component stages in SBCL and CTK. The old path treated a very negative exponent as evidence for the same tiny-root policy used by `SIN`. I used the existing explicit format conversion in the real power branch and kept a separate guard for binary64 underflow before conversion.

### Why

The printer is allowed to see the smallest positive subnormal. No formatter adjustment can repair a condition that ends argument evaluation.

### What worked

`f8ae53200db76d51` passed type checking, 25 tests in both modes, the comparison with SBCL and the 663-case historical driver. `sources/08-exp.txt` has all eight nonzero round trips. The offset one quarter is small enough for the exact exponential factor to round to one unit at the lower endpoint.

### What didn't work

The original `sources/87-before-log.txt` reports `:EXP FLOATING-POINT-UNDERFLOW` on five of eight inputs. The first staged diff check below reported `sources/08-exp.txt:50: new blank line at EOF.` I removed the empty terminal log line and reran the check.

### What I learned

The distinction between inexact conversion to a nonzero subnormal and loss to zero already exists in `asFloat`. The power branch needs both this distinction and detection of a zero that arrived from the host computation.

### What was tricky to build

For the input with negative infinite mathematical range, checking the converted value alone loses the original signal. The control uses a finite exponent whose exponential rounds to zero on the host.

### What warrants a second pair of eyes

Check that the integer and complex paths retain their separate operations, and that `SIN` and `SCALE-FLOAT` keep their inexact tiny-result behavior.

### What should be done in the future

Verify the complete printed fields through the original Lisp driver. Record unrelated field width differences separately.

### Code review instructions

Start with `test/complex.test.ts`, compare the logs and step into `elementary` only once the failing stage is known.

### Technical details

```sh
npm run -s gate -- link ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/gate/58-powers.ts && npm run -s gate -- link ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/gate/87-fields.ts && npm run -s gate -- link ttmp/2026/12/15/CTK-CL-014--common-lisp-numeric-tower-and-arithmetic/gate/80-numbers.ts && CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base 1cc4a2c --no-supersede --also cl/print-fields,cl/qual-powers,typecheck/apps/common-lisp,cl/numbers --suites cl/print-fields,cl/qual-powers,typecheck/apps/common-lisp,cl/numbers; npm run -s gate -- unlink 80-numbers.local.ts; npm run -s gate -- unlink 87-fields.local.ts; npm run -s gate -- unlink 58-powers.local.ts
git diff --cached --check -- apps/common-lisp ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/design-doc/01-qualifying-a-long-running-common-lisp-compiler-and-runtime.md ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/log/01-implementation-diary.md ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/gate/58-powers.ts ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/sources/{08-*,cl18-powers.txt}
sed -i '${/^$/d;}' ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/sources/08-exp.txt
```

## Step 7 — Reject a saved world with an obsolete bootstrap and transfer current images between hosts

Commit `4b810d8` increments the image format alone. The installation branch first demonstrated why a successful function call is an insufficient upgrade check. I added an assertion for the first boot of a restored world to the application suite and the cross-machine rehearsal.

### Prompt Context

Continuing the request in Step 1.

### What I did

- Required `CTK-IMAGE/3` at the existing frame reader. Compared the ordered initial parent edges in `NominalTypes.restoreTypes` to relocated symbol identities before publishing the graph.
- Added a current-frame corruption check, earlier revision check and a test that a user-defined warning retains its precedence.
- Reused CTK-CL-017's process and verifier scripts with an explicit directory for the current receipts. I retained the previous revision's producer bytes. Captured the x64 and arm64 compressed images from r8780, recomputed both SHA256 digests, then restored each world on the other architecture.

### Why

Old images erased a new macro, history bindings and type edges. Old compiled Core can still initialize definitions into a correct fresh kernel. There is no compatibility decoder.

### What worked

Local typecheck, 22 cases per mode, process and live system passed. Gate r8780 passed 10/10 including stress on both machines. Both uncompressed images have 332,050 bytes. Gate r8809 passed 4/4. Every cross-host recipient observed four true kernel facts, first result 43 followed by 44 and the correct historic binding, alias and counter. `sources/43-restore.txt` includes invocation and collection counts.

### What didn't work

On `f6fc049` the installation experiment logged the old counter as 22, 23 yet the old state predicates as NIL. See the deployment diary for the exact Gate reproduction. My first fixture patch looked for `export default (g:GateConfig)=>{` and failed with `AssertionError` because this file spells it with spaces. The first verification below still read the older default and printed 331000 and 331003. I discarded that output. I added a required directory argument to the verifier and ran it again, obtaining the two digests in `43-verify.txt`.

### What I learned

A library source digest has no information about the host-defined initial world. State from an old image can be internally well formed and still be incompatible.

### What was tricky to build

The verifier originally selected a directory relative to its own script. The receiving session also needs the designated record from the opposite host. I made that input explicit at both call sites.

### What warrants a second pair of eyes

Check the negative fixture in `test/image.test.ts` and the class owner before examining the new typed predicate. An image checksum detects accidental damage. Loading code still requires a trusted producer.

### What should be done in the future

Check later changes for new world invariants before closing. Preserve this pair as a transfer test for the current format.

### Code review instructions

Compare the producer SHA with both consumer modes on the opposite host. Check `src/world/image.ts` and `src/world/nominal-types.ts`, then the installed package verification on the deployment branch.

### Technical details

```sh
npm run -s gate -- link ttmp/2026/12/15/CTK-CL-017--common-lisp-system-loading-and-platform-integration/gate/70-image-transfer.ts && CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base 1cc4a2c --no-supersede --also cl/image,cl/image-process,cl/image-system,typecheck/apps/common-lisp --suites cl/image,cl/image-process,cl/image-system,typecheck/apps/common-lisp; npm run -s gate -- unlink 70-image-transfer.local.ts
npm run -s gate -- link ttmp/2026/12/15/CTK-CL-017--common-lisp-system-loading-and-platform-integration/gate/70-image-transfer.ts && ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate test --base 1cc4a2c --no-supersede --also cl/image-emit,cl/image-stress,cl/image-process,cl/image-system,cl/image --suites cl/image-emit,cl/image-stress,cl/image-process,cl/image-system,cl/image; npm run -s gate -- unlink 70-image-transfer.local.ts
set -e; for arch in x64 arm64; do ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate log r8780 cl/image-emit@$arch --tail 10 | sed -n "s/^.*| IMAGE /IMAGE /p" > ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/sources/43-$arch.txt; done; python3 ttmp/2026/12/15/CTK-CL-017--common-lisp-system-loading-and-platform-integration/scripts/43-verify.py ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/sources/
python3 ttmp/2026/12/15/CTK-CL-017--common-lisp-system-loading-and-platform-integration/scripts/43-verify.py ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/sources/ |tee ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/sources/43-verify.txt
npm run -s gate -- link ttmp/2026/12/15/CTK-CL-017--common-lisp-system-loading-and-platform-integration/gate/70-image-transfer.ts && ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate test --base 1cc4a2c --no-supersede --also cl/image-receive,cl/image-process --suites cl/image-receive,cl/image-process; npm run -s gate -- unlink 70-image-transfer.local.ts
set -e; for arch in x64 arm64; do ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate log r8809 cl/image-receive@$arch --tail 10 | sed -n 's/^.*| consumer /consumer /p'; done > ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/sources/43-restore.txt; wc -l ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/sources/43-restore.txt; cut -c1-191 ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/sources/43-restore.txt
```

## Step 8 — Separate numeric reader labels from storage sizes and preserve incomplete evidence

The original registry exposed two reader errors after the printer interruption. I ran the remaining chapters in a fresh world, saved the interrupted prefixes separately and changed the exact representation of a label.

### Prompt Context

Continuing the request in Step 1.

### What I did

- Changed only the standard label dispatch to use the original bigint. Kept numeric checks before host indexing and tested cyclic identities across the first adjacent collision in binary64.
- Extended the reference probe for missing dispatch handlers during suppression. Preserved cursor advancement, escaping and the reserved reader errors.
- Split the late chapter selections. Added a diagnostic-only output format for incomplete ledgers and recorded the two early stops.

### Why

Reporting 16,360 matches without the incomplete denominator would hide over five thousand cases. An interrupted run can provide actionable observations without constituting a completed test.

### What worked

`07-misc` matched 740/740. The first `07-reader` matched 957/959. The final `09-reader` matched 959/959. Gate `d53f48721bc0f270` passed type checking and 43 focused tests in each mode. SBCL reported `LABELS T T NIL` for the adjacent identities, `NIL 8` for `#garbage` and end-of-file for an isolated `#g` under suppression.

### What didn't work

The earlier tree `769da3e447830a92` stopped after 16,381 of 21,828 at `/rt.lsp:9402: /auxiliary/char-aux.lsp:3086: expected one character`. The I/O subgroup on `c3b52cba18b6b92e` stopped after 2,338 of 4,461 at `/rt.lsp:9402: <eval>:0: FORMAT field exceeds string length limit`. These led to `f6fc049` and `8131fa1` respectively. The first focused reader run failed with `reader-call.lisp:27: <stream>:2: unknown dispatch #g` and `<string>:19: dispatch prefix exceeds safe integer range`. The raw proof is in `09-label-before.txt`. The initial `git diff --cached --check` reported `trailing whitespace` at 723 and 724 of both reader TSVs. Those were empty counters for the two original omissions. I wrote a dash for a counter that cannot be observed and regenerated both tables.

### What I learned

The same textual prefix can describe an identity or a quantity. Only the latter is a host size. A dispatch continuation with no object resumes the ordinary reader.

### What was tricky to build

Suppressing the undefined prefix by returning NIL immediately would leave the rest of the token unread. Skipping through the next whitespace would break escaped tokens.

### What warrants a second pair of eyes

Look at the fresh read and the recursive read paths in `Reader.invoke`. Verify the bounds tests on vectors still run. Review the two pending sequence cases under `09-order.incomplete.json`.

### What should be done in the future

Implement compound sequence construction. Recheck the full registry with the printer and sequence fixes together.

### Code review instructions

The image fixture commit is `6aabc8a`. For this step compare `sources/07-reader.json` and `09-reader.json` and read the adjacent graph assertions.

### Technical details

```sh
npm run -s gate -- link ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/gate/52-observe.ts && CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base 1cc4a2c --no-supersede --also cl/rt-vm --suites cl/rt-vm; npm run -s gate -- unlink 52-observe.local.ts
npm run -s gate -- link ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/gate/54-chapters.ts && CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base 1cc4a2c --no-supersede --also cl/rt-vm-language,cl/rt-vm-io --suites cl/rt-vm-language,cl/rt-vm-io; npm run -s gate -- unlink 54-chapters.local.ts
npm run -s gate -- link ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/gate/54-chapters.ts && CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base 1cc4a2c --no-supersede --also cl/rt-vm-reader,cl/rt-vm-misc --suites cl/rt-vm-reader,cl/rt-vm-misc; npm run -s gate -- unlink 54-chapters.local.ts
npm run -s gate -- link ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/gate/56-reader.ts && npm run -s gate -- link ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/gate/55-reference.ts && CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base 1cc4a2c --no-supersede --also cl/qual-reader,cl/rt-boundaries --suites cl/qual-reader,cl/rt-boundaries; npm run -s gate -- unlink 55-reference.local.ts; npm run -s gate -- unlink 56-reader.local.ts
npm run -s gate -- link ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/gate/56-reader.ts && npm run -s gate -- link ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/gate/54-chapters.ts && CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base 1cc4a2c --no-supersede --also cl/qual-reader,cl/rt-vm-reader,typecheck/apps/common-lisp --suites cl/qual-reader,cl/rt-vm-reader,typecheck/apps/common-lisp; npm run -s gate -- unlink 54-chapters.local.ts; npm run -s gate -- unlink 56-reader.local.ts
python3 ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/scripts/03-ledger.py --partial --save 09-io /home/manuel/.cache/ctk-gate/gated/local-jobs/7647d9-j3/log
python3 ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/scripts/03-ledger.py --partial --save 09-order /home/manuel/.cache/ctk-gate/gated/local-jobs/6b6b01-j2/log
python3 ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/scripts/03-ledger.py --save 09-reader /home/manuel/.cache/ctk-gate/gated/local-jobs/82dd20-j3/log
```

## Step 9 — Resolve compound sequence shapes before constructing a result

Commit `ee7a339` closes the two MAP discrepancies from the first ordered run. I integrated the system, deployment and printer branches at `99389c3`, `29058bb` and `ef02a23` respectively.

### Prompt Context

Continuing the request in Step 1.

### What I did

- Replaced the one-use array-only type accessor with `Types.withType`. The normalized type and its membership callback live within the same root scope. The caller can retain an expanded type while Lisp code constructs a new result.
- Kept direct selection for list, cons, null and concrete array types. For compound vectors, reused the storage inventory and subtype proof at a fixed length. No mapper runs during the proof.
- Added two focused tests including a stressed GC run and allocated arguments. Exercised MAP, COERCE, CONCATENATE, MERGE and MAKE-SEQUENCE.

### Why

Original `MAP.48` specified a length that matched the second alternative. `MAP.ERROR.11` requested a length matching neither. Retrying a function with a different representation could duplicate effects.

### What worked

At tree `4185c239bc6010af` the focused tests passed 51 in each mode. Typecheck passed. The VM chapter matched all 3,287 original cases in `10-sequences.tsv`, with digest `21edd488b16324ea4a10aaf8d8349aa0e8d132d42e5b902012856d2e3469cc14`.

### What didn't work

The initial runs failed at `sequences.lisp:89: expected a concrete sequence result type` and `sequences.lisp:340: expected a concrete sequence result type`. The original negative MAP case caught the right condition but found that the reported offending datum satisfied its purported expected type. The new mismatch path reports the requested length and the actual type constraint.

### What I learned

The subtype operation already models disjunction and intersection, including upgraded element types. Allocation can ask a finite number of concrete questions without reverse engineering the syntax or running callbacks.

### What was tricky to build

CHARACTER and NIL are both specializations accepted by STRING. Preserve the existing rule that a requested string uses CHARACTER. For an unspecified element use T. Leave incompatible specializations ambiguous rather than taking the first term.

### What warrants a second pair of eyes

Review `withType` in types.ts and the lifetime of a constructed list during a SATISFIES predicate. Inspect the two directions of the length mismatch test.

### What should be done in the future

Apply the same rooted type scope to the unresolved condition conjunction. Compare both application and installed module behavior on the integrated build.

### Code review instructions

Read `sources/09-order.incomplete.json` entries MAP.48 and MAP.ERROR.11 alongside `test/sequences.test.ts`. The complete sequence receipt is independent of the initial stopped tree.

### Technical details

```sh
npm run -s gate -- link ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/gate/59-shapes.ts && CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base 1cc4a2c --no-supersede --also cl/qual-shapes --suites cl/qual-shapes; npm run -s gate -- unlink 59-shapes.local.ts
npm run -s gate -- link ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/gate/59-shapes.ts && npm run -s gate -- link ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/gate/54-chapters.ts && CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base 1cc4a2c --no-supersede --also cl/qual-shapes,cl/rt-vm-sequences,typecheck/apps/common-lisp --suites cl/qual-shapes,cl/rt-vm-sequences,typecheck/apps/common-lisp; npm run -s gate -- unlink 54-chapters.local.ts; npm run -s gate -- unlink 59-shapes.local.ts
python3 ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/scripts/03-ledger.py --save 10-sequences /home/manuel/.cache/ctk-gate/gated/local-jobs/7114d0-j3/log
```

## Step 10 — Construct positive condition intersections inside the existing nominal graph

The original `MAKE-CONDITION.4` uses two built-in condition types. There is no declared term with both contracts. I implemented the intersection as an additional private condition subtype. The standard type graph retains the same answers for queries between existing types.

### Prompt Context

Continuing the request in Step 1.

### What I did

Reviewed the constructor, the condition section of the HyperSpec and the existing class, slot, method, type proof and image machinery. Wrote two stress cases and the Gate configuration first. Refactored `ConditionClasses.make` to run its initializer under the normalized type scope. Added a lookup on the ordered direct parents of a class and kept all condition-specific policy in the constructor. Added nested order and computed class designators to the second test after inspecting the traversal.

### Why

Reparenting SIMPLE-TYPE-ERROR changes a standard relationship. Choosing an arbitrary user-defined subclass makes unrelated initforms run. A separate registry of synthetic classes would duplicate the authoritative state restored by the image loader.

### What worked

The first corrected attempt passed type checking and 84 cases in each checking mode. The tests inspect class identity before and after restore, inherited state, dispatch, checks after initialization, a predicate rejection and forced collection.

### What didn't work

The baseline job 0615ee-j2 completed 82 of 84 checks. The two new cases stopped with `Error: <string>:22: expected a condition type` and `Error: <string>:644: expected a condition type`. See `sources/11-before.txt`. The first working traversal used breadth-first search, which could prioritize a later sibling over an earlier nested class. I changed it to a left-to-right stack walk and strengthened the test.

### What I learned

The existing subtype proof never calls a SATISFIES function. Calling it after initialization makes a user slot reader legal and gives a precise object to a handler on a false result. The same strategy keeps the derived class name private across restore.

### What was tricky to build

Projection onto most-specific parents must follow alias expansion and preserve relative order. The method chosen by the two reverse requests in the test differs. A class set sorted by numeric heap handles would not preserve this distinction.

### What warrants a second pair of eyes

Review definition invalidation of the derived layouts and the retention of names over a long-lived world. The intended scope is positive nominal constraints with constructible witnesses. General solving of arbitrary user predicates is out of scope.

### What should be done in the future

Finish the strengthened case and full ordered execution. Preserve both native service-only cases and code invocations in the evidence.

### Code review instructions

Read apps/common-lisp/src/world/condition-classes.ts starting at intersection, then nominal-types.ts, followed by the two adjoining tests in test/condition-classes.test.ts.

### Technical details

```sh
npm run -s gate -- link ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/gate/60-condition-shapes.ts && CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base 1cc4a2c --no-supersede --also cl/qual-condition-shapes --suites cl/qual-condition-shapes; npm run -s gate -- unlink 60-condition-shapes.local.ts
npm run -s gate -- link ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/gate/60-condition-shapes.ts && CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base 1cc4a2c --no-supersede --also cl/qual-condition-shapes,typecheck/apps/common-lisp --suites cl/qual-condition-shapes,typecheck/apps/common-lisp; npm run -s gate -- unlink 60-condition-shapes.local.ts
npm run -s gate -- link ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/gate/54-chapters.ts && npm run -s gate -- link ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/gate/60-condition-shapes.ts && CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base 1cc4a2c --no-supersede --also cl/rt-native-lists,cl/qual-condition-shapes,typecheck/apps/common-lisp --suites cl/rt-native-lists,cl/qual-condition-shapes,typecheck/apps/common-lisp; npm run -s gate -- unlink 60-condition-shapes.local.ts; npm run -s gate -- unlink 54-chapters.local.ts
```

## Step 11 — Freeze the production tree and distinguish a complete submission from a language verdict

I committed condition support at `28928d9` and integrated the service-only control observations at `65ae713`. The repeated, nested-order test group passed 84/84 per mode. Candidate `d088918` changes the collector of observations, leaving those production files intact. Current requests use that application's code. They have distinct Gate tree identifiers because of ticket files and temporary config links.

### Prompt Context

Continuing the request in Step 1.

### What I did

Used the existing Node gzip and SHA-256 transport from the image transfer exercise. Verified the known-answer zero random counter from the Lisp library before loading the unmodified suite. Added separate entry and invocation observations and resource counts after each explicit collection. Set the scheduler estimates from the observed progress, never using the laptop to benchmark performance. Submitted r8844 for both full ordered engines and platforms, r8849 for the clean checkpoint, r8856 for the earlier 155 items, r8993 for unmodified CL-PPCRE TEST-OP and r8998 for the installation, library, file, image and foreign application checks.

### Why

Gate truncates a remote tail to 5,000 lines and one MiB. The raw interrupted VM log had 1,182,938 bytes already. Gzip plus base64 transported those same bytes in 140,880 bytes. A single packed final line lets the old independence check run against the full set of completed observations.

### What worked

The `-ef` probe confirmed that a Gate symlink and its ticket suite identify the same file. The candidate worktree's `npm ci --offline --ignore-scripts --no-audit --no-fund` restored 40 workspaces and dependencies. The first full transport exercise (local job 32fe91-j3) yielded 1,882/1,882 original cons tests through native selection. Both the ordinary log and the packed receipt agreed. It had 90,090 selected function entries, 252,095 generated calls, 2,686 linked and 2,686 released units at the chapter boundary. See `sources/11-cons.txt`. This is a separate cohort.

### What didn't work

The first `npm run -s gate -- plan checkpoint --base 1cc4a2c` in /tmp/ctk-cl-018-candidate failed during staging with `error: unable to create temporary file: Read-only file system` and `fatal: updating files failed`. Repeating with Git metadata access produced six demands. `gate log r8844 cl/rt-vm@x64 --tail 3` during execution printed `r8844: no item that has an outcome failed`. The log API only joins jobs with completed item outcomes. For a progress check I read the live logs for our own named jobs from the published directories on uu. Neither a queue estimate nor a live marker is a verdict.

### What I learned

The additional controlled probe by the stream investigation showed that a selected native function can perform its whole task via immediate requests. A nonzero selection count alone does not prove generated instructions executed. Distinguish both columns from the overall RT answer.

### What was tricky to build

A later test request on this branch must retain `--no-supersede`. Use the separate clean worktree for checkpoints. Keep the long upstream library tests independent so shorter failures can be examined as they complete.

### What warrants a second pair of eyes

Check the parser against a malformed or truncated receipt. A Gate exit status on an observation suite certifies completion only. Do not combine or average chapter runs to substitute for an ordered profile.

### What should be done in the future

Complete a clause and implementation-choice table, add independent cross-boundary programs and audit each completed profile with reference outcomes.

### Code review instructions

Inspect `scripts/03-run.mjs` and `scripts/03-ledger.py`, then `scripts/12-candidate.sh` and the exact sources selected by `gate/61-application.ts`.

### Technical details

```sh
python3 ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/scripts/03-ledger.py --packed --save 11-cons /home/manuel/.cache/ctk-gate/gated/local-jobs/32fe91-j3/log && python3 ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/scripts/03-ledger.py /home/manuel/.cache/ctk-gate/gated/local-jobs/32fe91-j3/log
npm run -s gate -- link ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/gate/52-observe.ts && ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate test --base 1cc4a2c --no-supersede --also cl/rt-vm,cl/rt-native --suites cl/rt-vm,cl/rt-native; npm run -s gate -- unlink 52-observe.local.ts
git worktree add -b ctk-cl/018-candidate /tmp/ctk-cl-018-candidate d088918
cd /tmp/ctk-cl-018-candidate
npm ci --offline --ignore-scripts --no-audit --no-fund
npm run -s gate -- plan checkpoint --base 1cc4a2c
ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate checkpoint --base 1cc4a2c --no-supersede
bash ttmp/2026/12/15/CTK-CL-RET5--review-native-runtime-and-compiler-toolkit-reuse/scripts/48-replay.sh 1cc4a2c
cd /tmp/ctk-cl-018-qualify
bash ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/scripts/12-candidate.sh upstream
bash ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/scripts/12-candidate.sh deploy
```

## Step 12 — Link standard roles and eight interaction requirements to observed values

After the deployment harness in `43f2844` I merged the paired printer evidence at `646b571` and the sustained-session and fault work at `0c8d09c`. The production diff from `d088918` remained empty. The chapter register now covers all 26 HyperSpec chapters and all 24 disjoint upstream cohorts.

### Prompt Context

Continuing the request in Step 1.

### What I did

Fleshed out the designed interaction cases, wrote `13-obligations.mjs` and its Gate script, collected host responses, audited both configurations and compared all initial CL package cells from r8856. Wrote `reference/91-the-language-coverage-map-and-implementation-choices.md`. The offline script checks every local link in that reference and rejoins the cohort counts to the old manifest.

### Why

An archive stamp cannot establish a complete language specification. The separate register distinguishes package roles, observations of original cases and requirements whose effects span multiple operations, such as redefinition during an effective method.

### What worked

r8849 passed all 391 items, including 797 Lisp tests per mode on both hosts. r8856 accepted 155 historical cases (135 executed and 20 prior proofs). r9059 verified eight local requirements under two backends, two checking configurations and two architectures. The role audit contained 1,156 rows for 978 names. It retained 928 bound cells, 223 catalogue entries and five global differences. I checked the normative context of all five. Docmgr doctor passed.

### What didn't work

A lookup for the earlier replay at `head -30 ttmp/2026/12/15/CTK-CL-017--common-lisp-system-loading-and-platform-integration/scripts/48-replay.sh` reported `No such file or directory`. The historical script belongs to RET5. A diagnostic shell glob for `apps/common-lisp/test/environment*.ts` returned `zsh:1: no matches found: apps/common-lisp/test/environment*.ts`. The actual host tests are in platform.test.ts. The audit uses the verified file names.

### What I learned

CALL-METHOD, LOOP-FINISH and two pretty-printing macros are local constructs. The reference setter for CONCATENATED-STREAM-STREAMS is additional to the required reader. Copying these global definitions would not be a useful response to the raw comparison.

### What was tricky to build

A Lisp slot reader after class replacement can return an apparently valid but unrelated field. The fixture changes both the order and the initial contents of the other field. The closure case separately proves retention and release using the underlying handle.

### What warrants a second pair of eyes

A chapter map cannot supply clause-complete evidence. The individual extension and safety cases require their own dispositions. Audit any changes to the role classification and actual enabled names independently.

### What should be done in the future

Rejoin completed profiles with the independently observed SBCL dispositions. Preserve the timeout and the five-way local reference difference. Review the remaining installation, application and ownership observations.

### Code review instructions

Read the matrix, then `scripts/13-obligations.mjs`, `sources/13-x64.txt` and `scripts/14-audit.py`. The CLI may abbreviate a response without `--tail`.

### Technical details

```sh
npm run -s gate -- link ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/gate/62-obligations.ts && CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base 1cc4a2c --no-supersede --also cl/obligations --suites cl/obligations; npm run -s gate -- unlink 62-obligations.local.ts
npm run -s gate -- link ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/gate/62-obligations.ts && ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate test --base 1cc4a2c --no-supersede --also cl/obligations --suites cl/obligations; npm run -s gate -- unlink 62-obligations.local.ts
for arch in x64 arm64; do ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate log r9059 cl/obligations@$arch --tail 70 > ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/sources/13-$arch.txt && grep '^    | OBLIGATIONS' ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/sources/13-$arch.txt|cut -c1-70; done
ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate log r8856 cl/library-roles@x64 --tail 5000 > ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/sources/14-roles-gate.txt && sed -n 's/^    | //p' ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/sources/14-roles-gate.txt |grep -E '^(ABSENT|ROLES|REFERENCE)'
python3 ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/scripts/14-audit.py
git diff --stat d088918..HEAD -- apps packages tools
docmgr task check --ticket CTK-CL-018 --id 8my0
docmgr doctor --ticket CTK-CL-018 --stale-after 30
```

## Step 13 — Verify the first complete ordered run and reproduce a four-way system measurement

The first complete registry on the pinned candidate finished on bling using the VM. I checked the packed transcript and reconstructed the missing, extra and active names from outside RT. The result is 21,818 matches and ten discrepancies in 21,828 completed observations. The two standard omissions and the SBCL interruption are separate records.

A complete run also produced measurements in 48 fresh worker processes. The eager backend currently takes about a minute to produce the first checked answer after restoring the application. I opened a separate review at CTK-CL-RET6 to investigate that cost without changing this candidate.

### Prompt Context

Continuing the request in Step 1.

### What I did

Merged the ordered SBCL reference `c8029c6`, fresh process replays `6ac9e0a`, order controls `8ba2fe9`, the explicit stream audit `90a207d`, seeded decimal comparison `a3859f1` and memory studies `579556b` and `aacd934`. Integrated production stayed equal to `d088918`. Created the release review, regenerated the first table from the raw Gate tail, and implemented a matrix that requires all four profiles before publishing. Challenged the independent reader with duplicate and reordered observations, incomplete runs and altered digests.

### Why

Gate validates that the observation job completed. RT decides which original expectations match. The reference implementation can disagree with RT for a different reason or argument. A release decision needs all three records.

### What worked

The complete ARM64 VM ledger shows all 21,677 SBCL matches as CTK matches. All nine fixed reports agree on their actual values after line wrapping. The tenth reports different arguments from the SBCL run. Both new CTK inputs agreed with the exact fraction under SBCL, CTK VM and CTK native. All 11 inputs have three-way checks. The intact receipt and eight negative controls passed on `35ec0e3da4dd36fd`. The ASDF timing `r9062` (CPU 15) contained 923 rows, four rotations and 48 workers. The state and counter arithmetic passed for every worker.

### What didn't work

The older local `cl/rt-native` request on tree `ff57e826a92fd64e`, started at `5cd13fb` plus worktree changes, returned `FAIL  cl/rt-native @x64                    laptop    ok 0 (1 failed)`. The first escape was `/rt.lsp:9402: /auxiliary/char-aux.lsp:3086: expected one character` at `CHARACTER.2`. I preserved the first 16,381 observations only as a diagnostic prefix. No result in that run counts toward the four candidate profiles. A shell glance at two release logs with `tail -3` on more than one file returned `tail: option used in invalid context -- 3`. I repeated it with `tail -n 3`.

### What I learned

The previous expectation of one new discrepancy per distinct printed report would be wrong. SBCL's isolated replay preserved 149 of 149 classifications but only 61 of 145 failure texts matched exactly. Original execution order is part of the diagnostic. See the 70-series reference and 76-series controls.

### What was tricky to build

I compared actual packet text only for the nine known fixed forms and removed printer indentation at line boundaries. I kept the complete diagnostics in the JSON records. The final join operates on the case names and states. A changed native invocation count would be a useful diagnostic, never a conformance criterion.

### What warrants a second pair of eyes

Read the separate interrupted record for COPY-SEQ.19 and the disabled OPEN cases. Confirm that every occurrence of the earlier image revision is historical. Re-check both benchmark phases and the difference between native entries and invocations.

### What should be done in the future

Wait for all profiles, repeat the stream corpus audit on the selected candidate, inspect the deployment and fault results, and write the scoped decision. No release is implied by these observations.

### Code review instructions

Read `reference/92-*.md`. Run `python3 scripts/15-matrix.py vm-arm64` inside this ticket and check the result against `sources/15-vm-arm64.join.txt`. Use `sources/16-summary.txt` for timings.

### Technical details

```sh
CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base 1cc4a2c --no-supersede --also cl/rt-native --suites cl/rt-native
python3 ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/scripts/03-ledger.py --partial --save 11-native /home/manuel/.cache/ctk-gate/gated/local-jobs/c1e54a-j2/log
ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate log r8844 cl/rt-vm@arm64 --tail 12 >ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/sources/15-vm-arm64.gate.txt && python3 ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/scripts/03-ledger.py --packed --save 15-vm-arm64 ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/sources/15-vm-arm64.gate.txt && python3 ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/scripts/73-compare.py ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/sources/15-vm-arm64.tsv >ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/sources/15-vm-arm64.join.txt && head -19 ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/sources/15-vm-arm64.join.txt && python3 -c 'import json;print(list(json.load(open("ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/sources/15-vm-arm64.json"))))'
npm run -s gate -- link ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/gate/63-receipts.ts && CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base 1cc4a2c --no-supersede --also cl/ledger --suites cl/ledger; npm run -s gate -- unlink 63-receipts.local.ts
npm run -s gate -- link ttmp/2026/12/15/CTK-CL-017--common-lisp-system-loading-and-platform-integration/gate/71-system-bench.ts && PATH="/tmp/ctk-cl-018-qualify/ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet:$(dirname "$(command -v node)"):/usr/local/bin:/usr/bin:/bin" OUT=/tmp/ctk-cl-018-qualify/ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/sources tools/bench/uu.sh cl18-systems; npm run -s gate -- unlink 71-system-bench.local.ts
python3 ttmp/2026/12/15/CTK-CL-017--common-lisp-system-loading-and-platform-integration/scripts/47-summary.py ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/sources/cl18-systems.jsonl > ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/sources/16-summary.txt
npm run -s gate -- link ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/gate/91-churn.ts && npm run -s gate -- link ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/gate/92-faults.ts && ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate test --base 1cc4a2c --no-supersede --also cl/churn-vm-single,cl/churn-native-single,cl/churn-vm-cohort,cl/churn-native-cohort,cl/fault-recovery,cl/fault-load,cl/fault-native,cl/fault-sqlite --suites cl/churn-vm-single,cl/churn-native-single,cl/churn-vm-cohort,cl/churn-native-cohort,cl/fault-recovery,cl/fault-load,cl/fault-native,cl/fault-sqlite; npm run -s gate -- unlink 92-faults.local.ts; npm run -s gate -- unlink 91-churn.local.ts
npm run -s gate -- link ttmp/2026/12/15/CTK-CL-017--common-lisp-system-loading-and-platform-integration/gate/62-gray.ts && ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate test --base 1cc4a2c --no-supersede --also cl/tgs,cl/flexi,cl/flexi-files-kafka,cl/flexi-files-tilton,cl/flexi-files-mac_chars,cl/flexi-files-hebrew,cl/flexi-files-russian,cl/flexi-files-xjt,cl/flexi-files-unicode_demo-utf8,cl/flexi-files-unicode_demo-ucs2_le,cl/flexi-files-unicode_demo-ucs2_be,cl/flexi-files-unicode_demo-ucs4_le,cl/flexi-files-unicode_demo-ucs4_be --suites cl/tgs,cl/flexi,cl/flexi-files-kafka,cl/flexi-files-tilton,cl/flexi-files-mac_chars,cl/flexi-files-hebrew,cl/flexi-files-russian,cl/flexi-files-xjt,cl/flexi-files-unicode_demo-utf8,cl/flexi-files-unicode_demo-ucs2_le,cl/flexi-files-unicode_demo-ucs2_be,cl/flexi-files-unicode_demo-ucs4_le,cl/flexi-files-unicode_demo-ucs4_be; npm run -s gate -- unlink 62-gray.local.ts
{ git rev-parse d088918 && git ls-tree d088918 -- apps/common-lisp apps/workbench packages/{run,toolkit,mid,backend} tools/gate package-lock.json package.json .gate.d && git diff --exit-code d088918 43f2844 -- apps packages tools .gate.d package.json package-lock.json && git diff --exit-code d088918 HEAD -- apps packages tools .gate.d package.json package-lock.json; } >ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/sources/15-candidate.txt
docmgr doc add --doc-type reference --ticket CTK-CL-018 --title "Release decision, candidate matrix and reproducible evidence"
```

## Step 14 — Reconcile three ordered profiles and the application and durability checks

The precision study arrived in `02d3595` and was merged in `31d11b8`. I collected the packed x64 VM and ARM native ledgers and audited the separate independent deployment, churn and external stream runs against the same application sources.

### Prompt Context

Continuing the request in Step 1.

### What I did

- Verified the gzip receipts and independent reference joins for two more completed jobs. Used the partial matrix mode that withholds the final four-profile reports until x64 native completes.
- Preserved all eleven Flexi Streams file partition logs and the separately checked coverage. Recorded deployment and reliability claims in the release study with the limitations on allocation recovery.
- Marked the deployment and long-lived workload tasks complete. Kept the registry task and release decision open.

### Why

A test runner can finish successfully with differing answers. Joining the names and reports is the necessary observation. For applications the major risk is silently missing a partition, conversion or phase of restoration.

### What worked

The [three-way comparison](../sources/15-three.txt) reports zero differing statuses and no shared discrepancy with a differing diagnostic. Each run has 21,818 matching cases from 21,828 executed. The ARM native invocation count is positive in 21,795 cases. Requests `r8998`, `r9085` and `r9102` passed 49, 16 and 15 items. The independent Flexi audit passed on `60562d6995be6edb` for 51 sources, 459 pairs and 3,672 answers.

### What didn't work

No failed commands in this step.

### What I learned

Most active names can invoke generated code even when the test harness is interpreted. The number with an invocation is lower than the number selected. Keep both counts visible.

### What was tricky to build

The final partition totals are a sum of products. The individual group sizes differ, so a simple multiple of the source count is insufficient.

### What warrants a second pair of eyes

Check the arm64 receipt and each selected profile's stack of rows. Keep the known arena refusal visible even though the defined fault scenarios pass.

### What should be done in the future

Reconcile the final x64 native profile and upstream application runs. Review the public description against these counts, publish and sign the scoped decision.

### Code review instructions

Inspect `15-three.txt` and the compact `.join.txt` files first. The two `.gate.txt` files contain compressed, digest-checked original ledgers. Do not rely on the console tail alone.

### Technical details

```sh
ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate log r8844 cl/rt-vm@x64 --tail 12 >ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/sources/15-vm-x64.gate.txt && python3 ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/scripts/03-ledger.py --packed --save 15-vm-x64 ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/sources/15-vm-x64.gate.txt && python3 ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/scripts/73-compare.py ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/sources/15-vm-x64.tsv >ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/sources/15-vm-x64.join.txt && head -19 ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/sources/15-vm-x64.join.txt && python3 -c 'import json;print(list(json.load(open("ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/sources/15-vm-x64.json"))))'
ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate log r8844 cl/rt-native@arm64 --tail 12 >ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/sources/15-native-arm64.gate.txt && python3 ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/scripts/03-ledger.py --packed --save 15-native-arm64 ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/sources/15-native-arm64.gate.txt && python3 ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/scripts/73-compare.py ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/sources/15-native-arm64.tsv >ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/sources/15-native-arm64.join.txt && head -19 ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/sources/15-native-arm64.join.txt && python3 -c 'import json;print(list(json.load(open("ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/sources/15-native-arm64.json"))))'
python3 ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/scripts/15-matrix.py vm-x64 vm-arm64 native-arm64 >ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/sources/15-three.txt && tail -10 ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/sources/15-three.txt
bash ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/scripts/12-candidate.sh deploy
npm run -s gate -- link ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/gate/91-churn.ts && npm run -s gate -- link ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/gate/92-faults.ts && ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate test --base 1cc4a2c --no-supersede --also cl/churn-vm-single,cl/churn-native-single,cl/churn-vm-cohort,cl/churn-native-cohort,cl/fault-recovery,cl/fault-load,cl/fault-native,cl/fault-sqlite --suites cl/churn-vm-single,cl/churn-native-single,cl/churn-vm-cohort,cl/churn-native-cohort,cl/fault-recovery,cl/fault-load,cl/fault-native,cl/fault-sqlite; npm run -s gate -- unlink 92-faults.local.ts; npm run -s gate -- unlink 91-churn.local.ts
npm run -s gate -- link ttmp/2026/12/15/CTK-CL-017--common-lisp-system-loading-and-platform-integration/gate/62-gray.ts && ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate test --base 1cc4a2c --no-supersede --also cl/tgs,cl/flexi,cl/flexi-files-kafka,cl/flexi-files-tilton,cl/flexi-files-mac_chars,cl/flexi-files-hebrew,cl/flexi-files-russian,cl/flexi-files-xjt,cl/flexi-files-unicode_demo-utf8,cl/flexi-files-unicode_demo-ucs2_le,cl/flexi-files-unicode_demo-ucs2_be,cl/flexi-files-unicode_demo-ucs4_le,cl/flexi-files-unicode_demo-ucs4_be --suites cl/tgs,cl/flexi,cl/flexi-files-kafka,cl/flexi-files-tilton,cl/flexi-files-mac_chars,cl/flexi-files-hebrew,cl/flexi-files-russian,cl/flexi-files-xjt,cl/flexi-files-unicode_demo-utf8,cl/flexi-files-unicode_demo-ucs2_le,cl/flexi-files-unicode_demo-ucs2_be,cl/flexi-files-unicode_demo-ucs4_le,cl/flexi-files-unicode_demo-ucs4_be; npm run -s gate -- unlink 62-gray.local.ts
set -o pipefail; for f in kafka tilton mac_chars hebrew russian xjt unicode_demo-utf8 unicode_demo-ucs2_le unicode_demo-ucs2_be unicode_demo-ucs4_le unicode_demo-ucs4_be; do echo "$f"; ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate log r9102 "cl/flexi-files-$f@x64" --tail 96 | sed -E 's/[[:blank:]]+$//' >ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/sources/13-files-"$f".txt || break;done
npm run -s gate -- link ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/gate/63-receipts.ts && CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base 1cc4a2c --no-supersede --also cl/qualification-flexi --suites cl/qualification-flexi; npm run -s gate -- unlink 63-receipts.local.ts
docmgr task check --ticket CTK-CL-018 --id z54a,idbw
```

## Step 15 — Join the completed four-profile registry by identity

The x64 native receipt closes the only remaining language row. I replayed all four original compressed receipts and independently checked differences across processors. One clock-polling case accounts for all of the variation in native invocation counts.

I kept the original SBCL registration control fixed and added an explicit receipt directory parameter so a subsequent compiler can use the same procedure without replacing the reference.

### Prompt Context

Continuing the request in Step 1.

### What I did

- Retrieved the full packed result for x64 native on tree `89e9fb8c1e428066` and verified 906 files, the name correspondence, counts, order and final pending names.
- Recomputed the [chapter table](../sources/15-chapters.tsv), [exceptions](../sources/15-exceptions.tsv), [native scope](../sources/15-native-scope.tsv) and [profile comparison](../sources/15-matrix.txt).
- Updated the application coverage entry points. Retained the distinction between earlier static compilation and the live upstream study.

### Why

Total counts by themselves conceal substitutions and missing test names. Native selection also does not establish entry to generated code. Retain separate counts for both.

### What worked

All four r8844 jobs ran and completed in 177:26. The [join](../sources/15-native-x64.join.txt) reports 21,818 matches and ten disagreements in x64 native, with identical classifications and reports on the other three profiles. The default projection and the explicit directory projection agreed. Both native runs invoked generated code during 21,795 cases and selected native execution in 21,817 cases.

### What didn't work

No failed commands in this step.

### What I learned

GET-UNIVERSAL-TIME.3 waits for a whole-second change. Its x64 and arm64 counts were 38,104 and 300,952. Subtracting them gives the same 262,848 difference as the complete native invocation totals. The clock test and its restriction on time going backwards succeeded on each architecture.

### What was tricky to build

The raw native counts also include programs that only publish a request or return a direct service. Describing a profile as running every Lisp test entirely inside machine code would misrepresent the data.

### What warrants a second pair of eyes

Review the four named omissions and extra file cases against the actual registrations, particularly the distinction between the two omitted by DOIT and the four additional cases disabled on SBCL.

### What should be done in the future

Retain the direct complete upstream operation as a separate decision input. Finish the deployment report when both native application jobs finish.

### Code review instructions

Replay scripts/15-matrix.py directly from the root. Check sources/15-native-scope.tsv against the counters saved in both native projections and the clock source. Check each of the ten reports against the reference section on decimal precision and LOOP.

### Technical details

```sh
ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate log r8844 cl/rt-native@x64 --tail 12 >ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/sources/15-native-x64.gate.txt && python3 ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/scripts/03-ledger.py --packed --save 15-native-x64 ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/sources/15-native-x64.gate.txt && python3 ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/scripts/73-compare.py ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/sources/15-native-x64.tsv >ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/sources/15-native-x64.join.txt && head -19 ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/sources/15-native-x64.join.txt && python3 -c 'import json;print(list(json.load(open("ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/sources/15-native-x64.json"))))'
python3 ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/scripts/15-matrix.py >ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/sources/15-matrix.txt
tar -xOzf /home/manuel/code/wesen/go-go-golems/_third_party/archives/ansi-test-b9536e286dcff1c221c8aa8aa235e45d1cfc4b4b.tar.gz --wildcards '*/environment/get-universal-time.lsp' | sed -E '/^;+/d;/^\s*$/d'
python3 ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/scripts/15-matrix.py >ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/sources/15-matrix.txt && python3 ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/scripts/15-matrix.py --receipts r8844 ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/sources/ | diff -u ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/sources/15-matrix.txt - && grep -E "^No native|^Observed|^Cross-ISA" ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/sources/15-matrix.txt && wc -l ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/sources/15-{chapters,exceptions,native-scope}.tsv
```
