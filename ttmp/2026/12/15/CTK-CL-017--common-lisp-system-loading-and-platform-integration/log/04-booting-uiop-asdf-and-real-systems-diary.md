---
Title: Booting UIOP ASDF and real systems diary
Ticket: CTK-CL-017
Status: active
Topics:
    - frontend
    - testing
DocType: log
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://apps/common-lisp/src/asdf.ts
      Note: Pinned CTK portability branch edits
    - Path: repo://ttmp/2026/12/15/CTK-CL-017--common-lisp-system-loading-and-platform-integration/gate/64-asdf.ts
      Note: Scoped Gate configuration
    - Path: repo://ttmp/2026/12/15/CTK-CL-017--common-lisp-system-loading-and-platform-integration/scripts/20-port.mjs
      Note: Upstream bootstrap and registry probe
ExternalSources: []
Summary: Build upstream Lisp systems using CTK implementation branches in UIOP and the ASDF planner.
LastUpdated: 2026-12-15T22:39:55.02602664-05:00
WhatFor: Reproduce system bootstrap, answer dependency and cache questions and assess client coverage.
WhenToUse: Use alongside the system loading design when reproducing real application failures.
---

# Booting UIOP ASDF and real systems diary


## Step 1 — Apply CTK's platform selection to the pinned UIOP

The system loader needs to evaluate all of ASDF inside CTK. I started at `54feebc` with the verified upstream source set and the coordinator's unsupported-implementation probe. The first changes affect platform selections. They preserve the upstream system planner, methods and actual source forms.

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

**User prompt (verbatim)**

> ok continue with the main work, this is good enough for now

> continue

**Assistant interpretation** Port the pinned UIOP and ASDF systems to CTK, then use their actual plans for compilation, invalidation and tests.

**Inferred user intent** A compiler that can build and maintain real Common Lisp programs with evidence of what runs.

### What I did

- Created the diary using `docmgr doc add --ticket CTK-CL-017 --doc-type log --title 'Booting UIOP ASDF and real systems diary'` and selected number 04 for this independent branch.
- Read the ticket design, AGENTS, the toolkit materials and Gate working loop and feature playbook. Confirmed the initial planner lists x64 and arm64.
- Constructed a ticket test that stages a private copy, concatenates the exact files in make-asdf.sh order, installs a file provider rooted at the staging directory and reports the failing span and machine frames.
- Added a narrow port in `apps/common-lisp/src/asdf.ts`. Bootstrap uses the CTK feature and the Linux and Unicode capabilities of the selected host. UIOP sees no ambient environment or command line. Its current directory resolves within the configured file provider.

### Why

ASDF system definitions can contain ordinary Lisp effects. Running a separate planner in another Lisp would select a different feature set and change the dynamic environment seen by those definitions.

### What worked

The actual compilation entered UIOP's pathname and image modules. After the platform selection edits, the first unresolved host capability was COMPILE-FILE-PATHNAME at offset 289131 in uiop/lisp-build.lisp. The private copy and debugger APIs worked in the scoped Gate job.

### What didn't work

The exact iteration command is the last line below. The first two UIOP edits assumed identical negative feature lists. The first assertion was `Error: ASDF port needs a unique match for #-(or abcl allegro clasp clisp clozure cmucl cormanlisp ecl gcl genera lispworks mcl mezzano mkcl sbcl scl xcl)` followed by `(not-implemented-error 'chdir)`. Removing MCL alone left `Error: ASDF port needs a unique match for #-(or abcl allegro clasp clisp clozure cmucl cormanlisp ecl gcl genera lispworks mezzano mkcl sbcl scl xcl)`. CHDIR omits MEZZANO too. I now require the adjacent condition to be the unique negative implementation check.

Further failures included `Error: asdf.lisp:129264: expected a pathname designator` in NIL-PATHNAME, `Error: asdf.lisp:255188: asdf.lisp:87669: asdf.lisp:8061: No package named UIOP` inside the RAW-COMMAND-LINE-ARGUMENTS fallback and `Error: asdf.lisp:289131: unbound function COMPILE-FILE-PATHNAME`. A log viewer pattern `grep -E "^(FAIL |PASS |[|submitted|TypeError)"` failed with `grep: Unmatched [, [^, [:, [., or [=`. I removed the unused bracket from the viewer.

### What I learned

NIL from USER-HOMEDIR-PATHNAME is legal for a capability-restricted host. Passing that NIL as the DEFAULTS designator for MAKE-PATHNAME was not. The CTK branch joins an existing UIOP choice that constructs a neutral pathname with all components supplied.

### What was tricky to build

The fallback for an unsupported host operation can use a UIOP package that is still being constructed. The first diagnostic about FIND-PACKAGE therefore did not identify the missing host branch. The borrowed debugger stop showed the complete transfer through the image hook.

### What warrants a second pair of eyes

Review the version and unique match checks. Review which platform features are activated, the deliberate absence of ambient process values and the exact meaning of *DEFAULT-PATHNAME-DEFAULTS* when UIOP changes directories.

### What should be done in the future

Coordinate the real COMPILE-FILE-PATHNAME and module support with the file and platform branches. Probe later stages independently and qualify the complete integrated system.

### Code review instructions

Start at `scripts/20-port.mjs` and `gate/64-asdf.ts`. Compare its first evaluation against `scripts/02-boot.mjs` and the unchanged `sources/02-boot.log`.

### Technical details

```sh
npm run -s gate -- link ttmp/2026/12/15/CTK-CL-017--common-lisp-system-loading-and-platform-integration/gate/64-asdf.ts
npm run -s gate -- plan test --base 54feebc --suites cl/asdf-boot
CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base 54feebc --no-supersede --suites cl/asdf-boot
```

## Step 2 — Bootstrap ASDF 3.3.7.3 with real platform bindings

CTK executed the full UIOP and ASDF source, registered both systems and initialized an isolated source registry and output translations. This qualifies the bootstrap on the local x64 Gate. The actual loading of an external system remains separate work.

### Prompt Context

Continuing the request in Step 1.

### What I did

- Explored the next bootstrap calls in diagnostic runs where the missing literal pathname and identity inputs were fixed to their intended values. Those discovery runs were deliberately ineligible to pass.
- Integrated `e470f74` as `c6ead69` and `e0e5fd9` as `15d7252` and removed all temporary stand-ins from the probe. The implementation now provides the real platform and file operations.
- Supplied the port's CTK-controlled XDG settings map, registered Linux/Unix, Unicode and the actual architecture, and exercised both registries. Captured `sources/20-boot-results.txt`.

### Why

The probes identified which missing functions were blocking the port so other work could proceed independently. The qualification needed a new session with each binding installed by its production subsystem.

### What worked

Scoped Gate tree `277cf87c18f64ae7` passed the typecheck and bootstrap. ASDF reported `3.3.7.3`, `ctk-0.1.0-linux-x64`, cwd `/` and module names ASDF, asdf, UIOP and uiop. The XDG selected cache was `/cache/` inside the private provider.

### What didn't work

The first command below reported, in successive independent probes, `Error: asdf.lisp:110608: unbound function LISP-IMPLEMENTATION-VERSION`, `Error: asdf.lisp:396088: unbound function PROVIDE` and `Error: asdf.lisp:717286: unbound variable *LOAD-VERBOSE*`. The provider merges resolved those. Output translation then raised `Error: asdf.lisp:80283: Invalid pathname #P"common-lisp/ctk-0.1.0-linux-x64/": Expected an absolute pathname` because USER-HOMEDIR-PATHNAME is intentionally empty. The explicit CTK settings map fixed that. The first implementation-type assertion had `actual: [ ':CTK', ':CTK' ], expected: [ ':CTK' ]`. UIOP's FIRST-FEATURE returns both the short and the long name, so the probe now checks both.

### What I learned

A bootstrap that only checks ASDF-VERSION is insufficient. The first real output-translation path exposed an absolute cache assumption after the version already worked.

### What was tricky to build

UIOP obtains host paths through GETENV before the embedding application has initialized the public output translations. The CTK implementation selects only the caller's explicit Lisp association list. The Node process environment is outside that contract.

### What warrants a second pair of eyes

Verify the script creates a private source and filesystem root, and that the host policy selects the architecture from MACHINE-TYPE. The source registry explicitly ignores inherited configuration.

### What should be done in the future

Exercise actual ASDF actions, CTK compilation and the edited macro provider. Expose synchronous execution through a documented component with passive action inspection.

### Code review instructions

From the ticket worktree link `gate/64-asdf.ts`, then use the second command. Compare the output with `sources/20-boot-results.txt`.

### Technical details

```sh
CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base 54feebc --no-supersede --suites cl/asdf-boot
CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base 54feebc --no-supersede --suites cl/asdf-boot,typecheck/apps/common-lisp
```

## Step 3 — Run a user-defined ASDF method on the real plan

The bootstrap in `46aeeee` loaded all upstream definitions. I then asked the planner to operate on an in-memory DEFSYSTEM that adds its own TEST-OP. This isolates dispatch from file compilation, which is under active development in the file worktree.

### Prompt Context

Continuing the request in Step 1.

### What I did

- Merged `992fbb0` as `05f8bf8` so observers are ordinary session-owned Lisp function cells.
- Added a focused compiler-interface suite in `64-asdf.ts` and implemented WITH-COMPILATION-UNIT in `63ac642`.
- Verified successful TEST-OP dispatch after the macro was installed. The attached observer received a detached event without replacing the ASD method.

### Why

ASDF executes user code through CLOS. The test increments a Lisp variable in its own method, so merely loading the source cannot produce the expected value.

### What worked

Local Gate tree `1d0540b0d2821ab2` passed all three requested items. The compiler-interface checks ran with TK_CHECKS disabled and enabled. The in-memory system performed exactly once. See `sources/20-interface.txt` and `sources/20-method.txt`.

### What didn't work

The initial `cl/asdf-boot` request on `058648b597581b4f` stopped with `Error: asdf.lisp:551109: unbound function WITH-COMPILATION-UNIT`. The nearest stack frame was ASDF’s PERFORM-PLAN wrapper. The error is unrelated to the ASDF portability branch.

### What I learned

CTK emits diagnostics as they occur. No warning queue currently spans COMPILE calls. A compilation unit still has visible semantics for :OVERRIDE, zero or multiple values, nested units and nonlocal exits.

### What was tricky to build

An empty body must return NIL even when :OVERRIDE has a true value. A separate body PROGN preserves both this rule and arbitrary result packets.

### What warrants a second pair of eyes

If compilation later defers diagnostics, the condition machinery will need an enclosing dynamic boundary and independent nested units when :OVERRIDE is true.

### What should be done in the future

Observe actual compile and load actions. Associate provider content evidence with translated ASDF outputs.

### Code review instructions

Inspect `installCompilation` and the final test in `test/compiler-interface.test.ts`. Follow `plan.lisp` from PERFORM-PLAN to PERFORM-WITH-RESTARTS and then the inline system method.

### Technical details

```sh
CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base 54feebc --no-supersede --suites cl/asdf-boot
CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base 54feebc --no-supersede --suites cl/asdf-interface,cl/asdf-boot,typecheck/apps/common-lisp
```

## Step 4 — Attach real action inputs and verify SAMPLE across Worlds

The systems entry in `3b4e0dc` now has working compiler dependencies. ASDF supplies component selection, dependencies, action order and standard methods. The host contributes a digest predicate that can make a nominally current operation stale.

### Prompt Context

Continuing the request in Step 1.

### What I did

- Merged the validated artifact codec `3efc474` as `64b9408`. Merged nested file operations `4bf6ae8` as `3e4e539`.
- Collected actual declared files through ASDF/PLAN:MAP-DIRECT-DEPENDENCIES and ASDF:INPUT-FILES. Added CALL-NEXT-METHOD preserving operation guards and completion observers for DEFINE-OP, COMPILE-OP, LOAD-OP and TEST-OP.
- Added a host policy digest, ordered content hashes, per-world compile-only scope and a byte-for-byte check of a trusted sidecar against current inputs and object SHA. Reused bounded reads and same-directory publication from the file loader. An undeclared read or a compile action with no observed compilation prevents publication.
- Added memory-provider tests for source, artifact, policy, ordered dependency, feature and metadata changes, undeclared reads and passive inspection.

### Why

Two writes can occur in a single universal-time second. A changed macro can affect a consumer even if the consumer bytes have never changed.

### What worked

`cl/asdf-interface,typecheck/apps/common-lisp` passed on `560706c5d7715732`. On `12c73c289a6ccdea` the real registry loaded SAMPLE, cold returned 41 and 42, repeat returned 43 and 44, and a fresh World loaded three objects with no compiler calls and returned 41 and 42. A timestamp-preserving edit to OPS recompiled OPS and READER. The edited and newly built programs returned 42 and 44. Truncating READER rebuilt only READER. Editing the ASD at the same timestamp reloaded its definition and rebuilt every component. A new policy invalidated the original artifacts.

### What didn't work

- `git merge --no-ff 3efc474 -m 'Merge validated compiled-file encoding for ASDF-managed artifacts'` produced `CONFLICT (content): Merge conflict in apps/common-lisp/src/index.ts`. I retained the new value export for CompiledFile, ArtifactLimits, the platform types and Arity, then ran `git add apps/common-lisp/src/index.ts && git diff --cached --check -- apps/common-lisp/src/index.ts && git commit --no-edit`.
- `cl/asdf-cold` before the file implementation, tree `5f424eebab990ea2`, reported `Error while trying to load definition for system sample from pathname /sample/sample.asd: UNDEFINED-FUNCTION LOAD`. After the merge, `cl/asdf-cold,typecheck/apps/common-lisp` on `a336fad3a02f24b4` ran the whole source but repeated compilation. The assertion showed `actual: [ '41', '42' ], expected: [ '43', '44' ]`.
- A pathname output designator selected `/cache/package.ctkfasl` for `/sample/package.lisp`. UIOP/CONFIGURATION:RESOLVE-ABSOLUTE-LOCATION applies WILDEN only to non-pathname designators. Supplying the cache as a string produced `/cache/sample/package.ctkfasl`.
- The first attempt to append this step to the diary raised `SyntaxError: Unexpected identifier 'Merge'` in the tool invocation. I used a multiline string for the quoted commands.

### What I learned

UIOP reserves a temporary object in the output directory. A blanket rule against additional reads incorrectly considered this an undeclared input. Only the exact output path reported by COMPILE-FILE should be excluded from the read set.

### What was tricky to build

The Lisp operation may nest inside another operation. The host holds a stack of active actions and pops it from UNWIND-PROTECT. Failed actions supply evidence but no valid record.

### What warrants a second pair of eyes

The sidecar validates consistency within a caller-controlled directory. The revision supplied to artifacts must change when compiler settings or external expansion policies change.

### What should be done in the future

Validate a nested system with repeated basenames and compare the conservative dependency policy with narrower evidence.

### Code review instructions

Start with `scripts/21-sample.mjs`, `apps/common-lisp/src/systems.ts` and `apps/common-lisp/src/system-facts.ts`.

### Technical details

```sh
CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base 54feebc --no-supersede --suites cl/asdf-interface,typecheck/apps/common-lisp
CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base 54feebc --no-supersede --suites cl/asdf-cold
CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base 54feebc --no-supersede --suites cl/asdf-cold,typecheck/apps/common-lisp
CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base 54feebc --no-supersede --suites cl/asdf-sample,typecheck/apps/common-lisp
CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base 54feebc --no-supersede --suites cl/asdf-interface,cl/asdf-sample,typecheck/apps/common-lisp
```

Final local check `608963780559e6d5` passed the three requested items including the directory-preserving translation. `sources/21-verdict.txt` contains the scoped verdict and `sources/21-sample.txt` records actual actions and keys.

## Step 5 — Compile two pinned libraries and compare the upstream tests

The ASDF cache in `64fe4da` passed its seven scoped Gate items on uu and bling, request `r8223`. The next workloads share a nested-module idiom. Their first definitions exposed a pathname bug before either library compiled.

### Prompt Context

Continuing the request in Step 1.

### What I did

- Booted the same pinned ASDF source under SBCL using isolated roots and ignored inherited configuration. Captured pathname, library and test-operation observations.
- Fixed MAKE-PATHNAME in `cd96c18` with a regression distinguishing it from MERGE-PATHNAMES. Ran CTK using the actual ASDF definitions in both TK_CHECKS modes.
- Verified Alexandria IOTA, FLATTEN and MEAN, its own TEST-OP with RT and both modes of the registered tests. Compiled CL-PPCRE and verified SCAN captures, SCAN-TO-STRINGS with an unmatched group and a reused scanner on three inputs.

### Why

A nested ASDF :MODULE supplies a relative directory plus a parent default pathname. CTK eagerly combined the directories and UIOP then rejected the resulting absolute pathname. The [HyperSpec definition of MAKE-PATHNAME](https://www.lispworks.com/documentation/HyperSpec/Body/f_mk_pn.htm) says the defaults fill omitted components. The old regression expected a merge even with an explicit directory.

### What worked

On `757a18cff9782829` SBCL returned `"more/file.txt"` and `"inside/"`. After the fix, local Gate `f8a1ad86c23fdbf9` passed all four items. Gate `3c5749e9464e6ede` also passed both libraries with TK_CHECKS off and on, plus the SBCL comparison. CTK’s Alexandria TEST-OP reported 250/250, no failures, twice per run. SBCL reported 251/251 twice. The extra test is GAUSSIAN-RANDOM.2 guarded by #+SBCL in alexandria-1/tests.lisp. The CL-PPCRE packets matched exactly. SBCL ran all three CL-PPCRE suites. The independent input count found 1,629 Perl records including five upstream skips and 80 simple forms.

### What didn't work

The CTK request on `6794a4f87be29fc8` reported `Invalid pathname #P"/cl-alexandria/alexandria-1/": Expected a relative pathname` and `Invalid pathname #P"/cl-ppcre/test/": Expected a relative pathname`. An initial edit command had a quoting error, `SyntaxError: Unexpected identifier 'DIRECTORY'`. Reissuing it with a multiline string applied the changes.

### What I learned

The portable library tests select :SB-RT only under SBCL. The CTK source registry must contain the independent RT package. The comparison cannot assume the two runtimes register identical counts.

### What was tricky to build

Upstream CL-PPCRE prints dots for progress rather than an exact count. The SBCL reference re-read both files through Flexi Streams and enumerated the skipped IDs. The observed CTK scanner packets do not establish a CTK upstream test pass.

### What warrants a second pair of eyes

The initial failure was a CTK language bug. The ASDF port still leaves the planner, package definitions and user methods untouched.

### What should be done in the future

Run CL-PPCRE/TEST on CTK when the actual Gray and Flexi implementations are integrated.

### Code review instructions

See `scripts/23-reference.lisp`, `scripts/23-libraries.mjs` and the selected Gate lines in `sources/23-packets.txt`. The first line of each library job records the execution command.

### Technical details

```sh
ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate test --base 54feebc --no-supersede --suites cl/asdf-interface,cl/asdf-boot,cl/asdf-sample,typecheck/apps/common-lisp
CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base 54feebc --no-supersede --suites cl/asdf-alexandria,cl/asdf-cl-ppcre
CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base 54feebc --no-supersede --suites cl/asdf-reference
CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base 54feebc --no-supersede --suites cl/asdf-alexandria,cl/asdf-cl-ppcre,cl/asdf-interface,typecheck/apps/common-lisp
CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base 54feebc --no-supersede --suites cl/asdf-alexandria,cl/asdf-cl-ppcre,cl/asdf-reference
```

## Step 6 — Try a narrower dependency key and show the counterexample

A conservative graph can rebuild more than necessary. The candidate in `scripts/22-edges.mjs` records the macro export used by the consumer, the direct provider source and the consumer bytes while all other policy inputs are fixed.

### Prompt Context

Continuing the request in Step 1.

### What I did

- Built an executable ASD with an active and inactive feature branch, shared prerequisites, independent definitions, a TEST-OP side effect and an EVAL-WHEN compile-only side effect.
- Compared definition identities and values under edits to independent and unused prerequisites, an indirectly invoked expansion helper, a feature, a package export and a constant.
- Loaded the actual archived consumer under the narrower decision and compared it with ASDF’s conservative result.
- Corrected expansion-event rendering in `bb08628`. Detached inspection uses the printer’s escape mode for opaque literals. Added a focused test using a live instance in a macro expansion.

### Why

CL macros can inspect function cells. An export name and the direct provider source cannot describe every expansion dependency.

### What worked

Local Gate `6c3ab31a8048e5aa` passed the edge experiment, 22 focused tests in both modes and typechecking. The independent edit recompiled one file and retained consumer identity. Editing an unused dependency recompiled two files, one more than the narrower candidate needed. An indirect helper edit recompiled three files, changed the value from 41 to 42 and demonstrated the unsoundness of the candidate. Compile-only setup ran again in a new World. The changed constant rebuilt five components and gave the same 54 as the clean eight-component build. Both loads of the undeclared-data system recorded `undeclared reads /edges/data`.

### What didn't work

`cl/asdf-edges` on `e62453b2f71f4b4e` failed with `Error while trying to load definition for system edges from pathname /edges/edges.asd: PRINT-NOT-READABLE`. Expansion observation had requested readable serialization of an embedded EQL specializer. The expansion was legal. The representation requested by the observer caused the failure.

### What I learned

The narrower key remained unchanged while the macro invoked AMOUNT through SYMBOL-FUNCTION. Loading the previous compiled consumer returned 41 in the corrected World. This is a miscompilation, so the product retains ASDF’s transitive inputs.

### What was tricky to build

The experiment archives an actual CTK object, then asks LOAD to install it only in the throwaway execution used for the negative control. It never overrides the ASDF scheduler.

### What warrants a second pair of eyes

A feature or export change presently invalidates every component that depends on the package. That conservatism is intentional until stronger dependency evidence exists.

### What should be done in the future

Check that image restoration preserves the identity evidence for previously installed definitions.

### Code review instructions

Inspect the literal packets, the candidate key, and the order printed in `sources/22-edges.txt`. The two independent repetitions are TK_CHECKS off and on.

### Technical details

```sh
CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base 54feebc --no-supersede --suites cl/asdf-edges
CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base 54feebc --no-supersede --suites cl/asdf-edges,cl/asdf-interface,typecheck/apps/common-lisp
```

## Step 7 — Reattach ASDF capabilities with no source bootstrap during restore

`f794ef4` archived the executable dependency and library experiments. The new image service from `2c405d0` was merged as `f9da543`. `bec2323` separates host reattachment from running the bootstrap.

### Prompt Context

Continuing the request in Step 1.

### What I did

- Added `systems(...).resume()` for the existing restore callback. Boot and resume use the same code that installs the filesystem, compile listener and named session operations.
- Moved the per-World identities of installed definitions into a Lisp hash table. Each image also preserves the originating World identity for compile-only evidence, the actual port digest and registry signature.
- Renamed cl-asdf away before restoration in the private fixture to prove the callback requires no source installation.

### Why

ASDF serializes component-operation times in Lisp. A separate JS-only map would lose the content identity for installed definitions. In particular, an ASD edited without a timestamp change could leave stale component structure in an image.

### What worked

`712231d9b92a0bcf` passed locally in both modes. The ASDF images measured 4,509,050 and 4,509,055 bytes. The restored operation compiled no files and returned 43, 44. Editing the macro and then the ASD triggered the expected actions. Remote `r8261` passed all 16 requested items on uu and bling, including the negative control, sample edits, restoration, library packets, both Alexandria test modes and the SBCL comparison.

### What didn't work

No failures in this step.

### What I learned

The existing traced image graph already captures ordinary Lisp tables. Saving that state in a second host registry would duplicate ownership.

### What was tricky to build

The setup callback runs while the fresh kernel cannot accept evaluation. It can install named functions. The existing definition cells are matched to these names during relocation. Restored code then sends the saved registry signature and input key with each operation.

### What warrants a second pair of eyes

The build revision remains a caller-controlled reproducibility input. The saved registry must refer to the same physical source and artifact roots.

### What should be done in the future

Check real stream dependencies, full native library tests and concurrent publication.

### Code review instructions

Review `connect()` and `resume()` in systems.ts. Follow the two edits in `scripts/24-resume.mjs` and the actual evidence in `sources/24-resume.txt`.

### Technical details

```sh
CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base 54feebc --no-supersede --suites cl/asdf-resume,typecheck/apps/common-lisp
ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate test --base 54feebc --no-supersede --suites cl/asdf-interface,cl/asdf-boot,cl/asdf-sample,cl/asdf-edges,cl/asdf-resume,cl/asdf-alexandria,cl/asdf-cl-ppcre,cl/asdf-reference,typecheck/apps/common-lisp
```

## Step 8 — Switch all application compilation to native and start the CL-PPCRE suite

The fixture first loads UIOP and ASDF in the VM. Before the first application operation it selects `native(nativeWindow)`. That selection applies to the application, its dependencies and the tests compiled by RT.

### Prompt Context

Continuing the request in Step 1.

### What I did

- Ran the Alexandria upstream operation and CL-PPCRE scanner packets using both native checks modes.
- Merged the Lisp Gray protocol `223f68e` at `d37a30d` and the I/O path `e6dcf27` at `3b40f85`. Applied the version-checked implementation branches to the private Trivial Gray Streams copy only.
- Submitted native Alexandria and the CL-PPCRE TEST-OP for the VM and native strategy on both remote architectures. Started an independent optimized-character sweep using the upstream entry point and verbose probability output.

### Why

Successful compilation of CL-PPCRE does not establish that its test suite can read the Perl fixtures through actual Flexi Streams. The native checks also need evidence that runtime invocations entered generated code.

### What worked

Local Gate `5fb88506efeff39e` passed. Each checks mode ran the two 250-test Alexandria batches. The native invocation counters totalled 5,798,868 and 5,798,569 respectively, and 44,726 for each scanner run. The first Perl record was read using a Flexi Stream and TEST-OP began exercising the upstream file. The separate sweep entered the first probability. These are intermediate observations for CL-PPCRE.

### What didn't work

`git merge --no-ff e6dcf27 -m 'Integrate Gray stream I/O for CL-PPCRE upstream tests'` reported `CONFLICT (content): Merge conflict in apps/common-lisp/src/world/streams.ts`. The save method acquired both an image liveness filter and a prohibition on active output captures. I kept both and ran `git add apps/common-lisp/src/world/streams.ts && git diff --cached --check -- apps/common-lisp/src/world/streams.ts && git commit --no-edit`. A log-inspection command using `tail -4` on two files returned `tail: option used in invalid context -- 4`. `tail -n 4` read both correctly.

### What I learned

The Perl test input contains 1,629 forms. Five intentional upstream skips leave 1,624 checks. A short sequence of records near 300 has unusually large regular expressions. A page of ten progress dots need not correspond to the same amount of work as another page.

### What was tricky to build

Upstream DO-TESTS catches a body error and then reads the next record. A missing stream implementation can repeatedly fail before advancing. The fixture consumes a complete form using the same external format before starting the unmodified TEST-OP.

### What warrants a second pair of eyes

The 25-native summary is from the pre-Gray scanner run. It cannot establish the later result of the upstream CL-PPCRE operation. The full operation requires the test-system method and all three upstream group summaries.

### What should be done in the future

Collect the long-running suite results, including all unanticipated failures and upstream exclusions.

### Code review instructions

Trace the private port in `scripts/12-gray-port.mjs`, the checks in `scripts/23-libraries.mjs` and the progress evidence in `sources/25-native-summary.txt`.

### Technical details

```sh
CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base 54feebc --no-supersede --suites cl/asdf-native-alexandria,cl/asdf-native-cl-ppcre
CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base 54feebc --no-supersede --suites cl/asdf-ppcre-upstream,typecheck/apps/common-lisp
ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate test --base 54feebc --no-supersede --suites cl/asdf-ppcre-upstream,cl/asdf-native-ppcre-upstream,cl/asdf-native-alexandria
CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base 54feebc --no-supersede --suites cl/asdf-character-sweep
```
