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

## Step 9 — Bind cache evidence to the actual file and test an editable application

Commit `320c1ad` added the native and VM library checks described above. `3dd8490` makes an ASDF action validate the bytes it accepts and publishes. `67c3644` adds a real, editable system and public usage instructions. `d685b50` then integrated the startup library correction from `decd18c`.

### Prompt Context

Continuing the request in Step 1.

### What I did

- Used the same filesystem abstraction for manifest checks, the open handle acquired by Lisp and the temporary file from the compiler's completion observer.
- Added simulated writer replacement before and after opening for LOAD, replacement before publication and source changes mid-compilation. The record now carries the port digest and reader settings explicitly.
- Wrote `event-report`. The parser uses CL-PPCRE captures over service logs, the summary uses Alexandria and the macro in rules.lisp controls slow-response classification. Read the same input after rebuilding at an unchanged source timestamp and after restoring a quiescent session.
- Staged SBCL separately under the same pinned source versions and compared forced rebuilds to the two expected result packets.

### Why

There is a window between an ASDF freshness decision and execution, and another between compilation and a sidecar rename. Computing a hash of whatever final filename happens to exist would attest a competing writer's output. The application also needed a case in which an unchanged consumer's expansion changes.

### What worked

The first x64 build in each mode produced three service rows and rejected line 3. After changing the threshold from 400 to 200 the API slow count rose from 1 to 2. Both reports matched SBCL. Before fixing the first scheduling assertion, the native caller alone crossed into native execution 4,164 and 4,124 times. The local compiler interface and type checks passed with all publication guards. On the next VM run, the unchanged phase compiled zero files and the edit compiled only rules, parser and summary.

### What didn't work

The `26-events` command below reported `FAIL  test ctk-cl/017-asdf (r1) on tree f98684d290c95c13`. Both VM and native failed `AssertionError [ERR_ASSERTION]: Expected values to be strictly deep-equal:` when 43 files compiled on the second operation. The app already returned the expected packets. I split the feature change and source change into separate operations. The `27-cache` command then failed with `Error: image requires a different Lisp library`. Gate r8311 also reported image failures. The optional Gray library entry was in the full source inventory but absent from the startup inventory. `git merge --no-ff decd18c -m 'Align optional Gray modules with the image startup library'` first reported `error: Your local changes to the following files would be overwritten by merge: apps/common-lisp/README.md`. I committed the example and its documentation together before repeating the same merge successfully. A diagnostic loop using `echo ==== $i` also gave `zsh:1: === not found`, so I used `echo $i`. `git log -n6 --oneline ctk-cl/017` failed with `fatal: ambiguous argument 'ctk-cl/017': unknown revision or path not in the working tree.` I switched to commit IDs.

### What I learned

The load-time PUSHNEW in CL-PPCRE specials.lisp adds `:CL-PPCRE` to `*FEATURES*`. The next invocation must revalidate reader-conditionals under this new state. A claim about a minimal source edit therefore requires a stabilized reader environment first.

### What was tricky to build

UIOP can rename the compiler's output after the compiler observer has returned. The observer retains the digest of its temporary, and publication verifies it against the translated destination. Reading from a validated handle also uses explicit offsets, preserving the caller's initial position.

### What warrants a second pair of eyes

This is integrity evidence inside a trusted build root. A hostile writer with the ability to change both artifacts and metadata is outside the trust model. In-place modification after opening is outside the stable-input contract. Independent concurrent builds with different policies should select separate destinations.

### What should be done in the future

Check the merged image runtime on both architectures, keep the application edit assertions and record the native memory findings separately.

### Code review instructions

See `src/system-facts.ts`, `test/systems.test.ts`, `examples/event-report` and `scripts/26-application.mjs`. The public protocol, cache assumptions and example appear in the application's README under Loading systems with ASDF.

### Technical details

```sh
CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base 54feebc --no-supersede --suites cl/asdf-events-reference,cl/asdf-events,cl/asdf-native-events
CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base 54feebc --no-supersede --suites cl/asdf-interface,cl/asdf-events,typecheck/apps/common-lisp
ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate test --base 54feebc --no-supersede --suites cl/asdf-interface,cl/asdf-sample,cl/asdf-resume,cl/asdf-edges,cl/asdf-events,cl/asdf-events-reference,typecheck/apps/common-lisp
CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base 54feebc --no-supersede --suites cl/asdf-events,cl/asdf-interface,cl/asdf-resume,cl/asdf-events-reference,typecheck/apps/common-lisp
ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate test --base 54feebc --no-supersede --suites cl/asdf-events,cl/asdf-native-events,cl/asdf-interface,cl/asdf-resume,cl/asdf-events-reference,cl/asdf-sample,cl/asdf-edges,typecheck/apps/common-lisp
```

## Step 10 — Separate test groups and reproduce ARM64 native retention

After startup-module selection was corrected the VM build, the edited image, restoration, the reference run, the compiler interface and the type check passed together on tree `11dedeac1a7c6b46`. The two image files were 8,523,765 and 8,523,612 bytes. A separate failure in the upstream native workload was reported to the integration owner with the exact load order.

### Prompt Context

Continuing the request in Step 1.

### What I did

- Captured the ARM64 job at `sources/28-native-full.txt`, including 43 initial compilation actions and 43 more after CL-PPCRE advertised its feature.
- Integrated octet arrays from `d647bf2` as `4a0d655` and the public file runtime identifier from `975c735` as `c399c0b`. Commit `5f855f7` now binds ASDF keys and manifests to the same revision the compiled file decoder verifies.
- Started independent upstream SIMPLE-TESTS and PERL-TEST calls on the explicitly loaded test system for both backends. The complete suite now directly requests TEST-OP from a fresh world, which lets ASDF order and load its own dependencies.
- Integrated the native lifetime fix `1116b1c` as `ab24914` and submitted r8359 for the full native TEST-OP again. The JavaScript heap setting was unchanged.

### Why

Each validation targets a distinct issue. Calling the two file-based groups independently preserves useful failure information while the exhaustive character check runs. The ASDF test method is still exercised in the complete pass. The runtime revision prevents a previous file-format generation being selected from stale metadata before the loader even sees it.

### What worked

The complete VM TEST-OP advanced past all 163 progress dots for the Perl records without diagnostic output. The independent verbose sweep passed probability 0 and reached .001. This is intermediate progress only. For the edited application, both restored sessions returned the packet previously checked against SBCL.

### What didn't work

`r8285 cl/asdf-native-ppcre-upstream @arm64` reported `exited 134`. Its output ended with `FATAL ERROR: Ineffective mark-compacts near heap limit Allocation failed - JavaScript heap out of memory` after the second compile of perl-tests.lisp. The final collection retained 4,062.9 MB. The first log request before a failure was settled reported `r8285: no item that has an outcome failed`. I repeated it on the failing demand. Piping a large log through `cat .../28-native-full.txt | head -n10 | cut -c1-150` also emitted `write error: Broken pipe` when head closed the pipe.

### What I learned

An executable retaining its compilation context can keep both the original and private Mid graphs alive across thousands of loaded functions. Repeated real compilation exposed this earlier than a scanner-only run. An independent replay in the parent branch loads the test system twice to verify retention on the original path.

### What was tricky to build

The upstream DO-TESTS macro prints before every tenth read, including the final end-of-file attempt. Its progress output only checks rounded counts. Exact counts come from enumerating the pinned forms with the reference script. The independent calls also require a true primary return, and the full invocation requires a successful summary and the actual ASDF test-system event.

### What warrants a second pair of eyes

The first exhaustive VM probability consumed about 14 minutes of Gate wall time. The earlier x64 native event report consumed over four times its VM Gate duration. I therefore allowed four times the VM job timeout for the native full suite. Scheduler wall durations inform timeout selection only. They are not benchmark data.

### What should be done in the future

Collect the direct file-based and complete upstream verdicts on both architectures, keeping any differences between native and VM visible.

### Code review instructions

Compare `sources/27-report.txt`, `sources/27-retest.txt`, `sources/28-native-full.txt` and `scripts/23-libraries.mjs`. No CL-PPCRE library or test forms are edited.

### Technical details

```sh
ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate log r8285 cl/asdf-ppcre-upstream@x64 --tail 7
ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate log r8285 cl/asdf-native-ppcre-upstream@arm64 --tail 46
ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate log r8285 cl/asdf-native-ppcre-upstream@arm64 --tail 400
ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate test --base 54feebc --no-supersede --suites cl/asdf-ppcre-files,cl/asdf-native-ppcre-files,cl/asdf-interface,typecheck/apps/common-lisp
ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate test --base 54feebc --no-supersede --suites cl/asdf-native-ppcre-upstream
CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base 54feebc --no-supersede --suites cl/asdf-ppcre-files,cl/asdf-interface,typecheck/apps/common-lisp
```

## Step 11 — Prove cache invalidation across file probes and restored Worlds

Commit `d66e8bc` separated the complete ASDF test operation from the independently callable upstream groups. `73eb56b` adds real observer and restoration checks. `76f07cc` fixes an undeclared-input omission found through the new experiment, and `9eac25e` explains these mechanisms in a dedicated reference chapter.

### Prompt Context

Continuing the request in Step 1.

### What I did

- Verified a real PERFORM method with a caught THROW and a subsequent three-value packet. The observer saw `done, failed, done`. Checked that mutations of callback or query descriptions do not change history.
- Added missing-object and missing-record cases for READER, and attempted restoration with a changed artifact root. Recorded the first full successful sequence in `sources/29-trace.txt`. Restricted Gate input globs to the files imported by each diagnostic, so editing the inline method example alone cannot invalidate every expensive library check.
- Added a separate source containing `#.(if (probe-file "/cache/build-flag") 1 0)` to the private ASDF experiment and reproduced a wrong result. Narrowed the metadata lookup exception to the actual destination and its parents. The post-compile callback still identifies UIOP's temporary.
- Wrote the [reference chapter](../reference/01-how-ctk-runs-asdf-and-validates-a-lisp-build.md), linked it from the application README and related seven source and test files via docmgr. Reread the draft for terminology and code consistency, corrected the call order and the distinction between measured extra work and a candidate's predicted savings, and verified the linked files and digest prefixes against the traces.

### Why

A compiled program can depend on a file's existence even when it never reads the bytes. A lookup in the artifact directory has the same language semantics as one in the source directory. A blanket exclusion obscured this case.

### What worked

Both toolkit check modes passed the expanded SAMPLE and restoration tests on tree `085471fe14f2a062`. The corrected existence check now observes the flag in both modes. Both local demands on `39d6a011a6ec61b1` passed, and all 15 demands in r8402 passed on `e5508a16dc511692`. The earlier event workload after the startup library correction passed all 14 of r8332's demands. On each machine the native caller exercised more than four thousand native invocations per phase. The two native Alexandria demands of r8285 passed with 250/250 twice in both modes, while the other demands of that request keep their own verdicts. The reference had 40 valid relative links and 16 matching digest prefixes at initial publication, and `docmgr doctor --ticket CTK-CL-017` reported `All checks passed`.

### What didn't work

The original `29-presence` command on tree `dc378608e8bec1c9` failed two checks. The unit assertion reported `actual: 'no record'` and `expected: 'undeclared reads /cache/build-flag'`. The system-level assertion reported `actual: [ '9', '0' ]` and `expected: [ '9', '1' ]`. A diagnostic loop with `for f in .../scripts/2?.*.mjs .../scripts/2?-*.mjs` encountered `zsh:1: no matches found: ttmp/2026/12/15/CTK-CL-017--common-lisp-system-loading-and-platform-integration/scripts/2?.*.mjs`. The second pattern alone matched the files. The earlier r8311 sweep failed only the two image-related demands on both machines. The original native x64 CL-PPCRE demand in r8285 also reproduced `FATAL ERROR: Ineffective mark-compacts near heap limit Allocation failed - JavaScript heap out of memory` after the second load, with 4,044.9 MB retained.

### What I learned

A macro can observe contents through OPEN, existence through PROBE-FILE and directory membership through DIRECTORY. Output bookkeeping must suppress only the lookups the publisher itself requires. Defining the whole artifact tree as irrelevant was too broad.

### What was tricky to build

The compiler learns the temporary name after UIOP has already probed it. Removing just that one observed name when COMPILE-FILE reports completion preserves the remaining evidence.

### What warrants a second pair of eyes

The system still assumes a stable input set within one build and truthful declarations of external compiler settings. The guard does not attempt to infer effects of arbitrary host functions. The same limitation is explicit in the reference.

### What should be done in the future

Collect the long file and character checks by individual demand. Keep the prior native failures visible.

### Code review instructions

Read `src/system-facts.ts` from `observe` through `end` and compare `sources/29-presence-evidence.txt` to `scripts/22-edges.mjs`. For the library checks, `sources/29-native-libraries.txt` records the real packets, native invocations and the pre-fix x64 failure.

### Technical details

```sh
CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base 54feebc --no-supersede --suites cl/asdf-resume,cl/asdf-sample
CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base 54feebc --no-supersede --suites cl/asdf-interface,cl/asdf-boot,cl/asdf-edges
CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base 54feebc --no-supersede --suites cl/asdf-interface,cl/asdf-edges
ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate test --base 54feebc --no-supersede --suites cl/asdf-interface,cl/asdf-sample,cl/asdf-edges,cl/asdf-events,cl/asdf-boot,cl/asdf-resume,cl/asdf-reference,cl/asdf-events-reference,typecheck/apps/common-lisp
ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate explain r8359
ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate log r8285 cl/asdf-native-ppcre-upstream@x64 --tail 28
ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate log r8285 cl/asdf-native-alexandria@arm64 --tail 72
ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate log r8285 cl/asdf-native-alexandria@arm64 --tail 650
ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate log r8285 cl/asdf-native-alexandria@x64 --tail 650
ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate log r8332 cl/asdf-native-events@arm64 --tail 350
ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate log r8332 cl/asdf-native-events@x64 --tail 350
docmgr doc add --ticket CTK-CL-017 --doc-type reference --title "How CTK runs ASDF and validates a Lisp build"
docmgr doctor --ticket CTK-CL-017
```

## Step 12 — Retain per-test RT evidence and count distinct cases

`591d5b4` archived the two-host application and cache verdicts. The Alexandria logs now also retain every test name and the surrounding compile and load sequence. Separating repeated invocations from distinct names matters when comparing implementations.

### Prompt Context

Continuing the request in Step 1.

### What I did

- Retrieved the native Alexandria jobs from r8285 and the VM jobs from r8261. The full logs start with Gate's setup header and contain all four RT invocations in each job.
- Compressed each unedited Gate response with `gzip -nc`. Verified decompressed bytes with `cmp`, including the 28 lines of trailing whitespace in each report.
- Added `scripts/29-rt-evidence.sh` to inventory the names printed between RT's start and success lines. Stored the resulting summary in `sources/29-rt-counts.txt`.

### Why

A pair of equal totals alone cannot distinguish the same tests executed twice from two different sets of equal size. A name inventory can expose that difference and preserves evidence for a future comparison.

### What worked

The VM jobs each contained 769 Gate log lines and the native jobs each contained 853. All 16 RT passes reported 250 distinct names. The intersection and union also both had size 250, so all 4,000 observations describe repetitions of the same 250 cases on CTK. The independent x64 VM file-group run also returned T for both `SIMPLE-TESTS` and `PERL-TEST` before entering the second check mode.

### What didn't work

The initial `--tail 650` request began partway through the first suite and contained only three `Doing 250 pending tests` lines. The `--tail 2000` requests below cover the complete logs. The archive format avoids changing raw whitespace to meet the repository's text whitespace check.

### What I learned

A test name containing a package qualifier (`::`) identifies each RT case in these exact logs. Restricting the scan to RT's own start and success boundaries avoids counting unrelated package-qualified expressions in the ASDF trace.

### What was tricky to build

Prior results for native and VM were in different Gate requests. Specifically, r8285 also had two CL-PPCRE failures before the native retention correction. This inventory reads only r8285's successful Alexandria demands.

### What warrants a second pair of eyes

The count applies to this pinned Alexandria and RT combination. The SBCL-only Gaussian test makes its separately counted reference suite one case larger.

### What should be done in the future

Complete the independent CL-PPCRE file groups and the exhaustive character runs. Keep exact group verdicts distinct from the earlier load and scanner checks.

### Code review instructions

Run the inventory script and compare its last two lines to `sources/29-rt-counts.txt`. Use `gzip -dc` on any of the four raw logs to inspect a named test or the ASDF actions.

### Technical details

```sh
ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate log r8261 cl/asdf-alexandria@x64 --tail 2000
ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate log r8261 cl/asdf-alexandria@arm64 --tail 2000
ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate log r8285 cl/asdf-native-alexandria@x64 --tail 2000
ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate log r8285 cl/asdf-native-alexandria@arm64 --tail 2000
for f in ttmp/2026/12/15/CTK-CL-017--common-lisp-system-loading-and-platform-integration/sources/29-rt-*.txt; do gzip -nc "$f" > "$f.gz" && gzip -dc "$f.gz" | cmp - "$f" && mv "$f" /tmp/ctk17-asdf-spare-0449/ || exit 1; done
bash ttmp/2026/12/15/CTK-CL-017--common-lisp-system-loading-and-platform-integration/scripts/29-rt-evidence.sh > ttmp/2026/12/15/CTK-CL-017--common-lisp-system-loading-and-platform-integration/sources/29-rt-counts.txt
```

## Step 13 — Distinguish eight file-group passes from a full ASDF test

Commit `6d7f92d` archived the Alexandria RT inventory. This step preserves the independent CL-PPCRE checks, the successful AArch64 VM test operation from the earlier request and the calculation of how many characters each sweep must check. Three different paths through the upstream tests now have their own evidence.

The full direct test operation on the combined branch is still running. The isolated tests call the upstream group functions directly. They supply more diagnostic detail if a full operation fails or exceeds a job's budget.

### Prompt Context

Continuing the request in Step 1.

### What I did

- Fast-forwarded to `2a67aad` for the combined Gray Stream and executable artifact support. Commit `1d273ca` reserves additional time for the full VM job. The initial allowance was 240 minutes for both modes. The first VM file group needed about 25 Gate minutes in one mode and a single verbose probability needed about 24. Five such groups plus file tests in each mode could exceed the original allowance. I reserved the original allowance once per mode. Nothing changed in the test inputs or character limit.
- Submitted the direct VM test operation as r8590. Its x64 job waited for a slot while uu was running a timing request. Both architectures eventually started.
- Collected the independent group results from r8351 plus the local VM file groups and the local standalone character sweep. Captured the complete 437-line log of r8285's successful AArch64 VM job, including both test operations.
- Added `scripts/28-ppcre-evidence.sh` to extract the independent test returns, skip list, counts and backend invocation measurements from the archived logs. Expanded the reference chapter to derive the comparison count.

### Why

The file reader, scanner and character representations exercise different code. A single success line loses the distinction. A single failure in a separate native job must also leave the VM evidence available.

### What worked

Request r8351 passed all seven demands on tree `72a3c2625b942e9b`. Its four library jobs covered two architectures and two backends, each in both toolkit modes. All eight calls to SIMPLE-TESTS and all eight calls to PERL-TEST returned true. Each native mode reported 194,168,928 invocations during the post-load workload including the scanner and stream probes. The two files yield 1,624 applicable Perl cases plus 80 simple forms per mode. The eight remote passes therefore cover 13,632 file-case executions.

Local Gate tree `6395fe81d6a45cf6` passed three demands including both modes of the file groups. Local tree `a256249358b1fb71` passed the standalone verbose sweep with all five probabilities through 1. The AArch64 VM demand j8289 from r8285 on `314a5a22f783676d` reported `All tests passed.` twice, with the ASDF events for CL-PPCRE/TEST and CL-PPCRE each time. The first local eager VM mode on `3d15c59d90bd41e5` reported the same. Its second mode was still running at this point.

### What didn't work

The known native failures in r8285 remain. Both indicated `FATAL ERROR: Ineffective mark-compacts near heap limit Allocation failed - JavaScript heap out of memory` before this branch integrated `1116b1c`. They do not erase j8289's result. No new failures occurred during the isolated checks.

### What I learned

CTK's CODE-CHAR returns NIL for the 2,048 surrogate values, so a complete sweep compares 1,112,064 valid scalar values across six variants and five probabilities. The resulting 33,361,920 comparisons are implied by successful completion of the upstream loops. They exclude the separate construction of the six predicates. This is one randomized sample for each probability, not exhaustive enumeration of all character subsets.

### What was tricky to build

CL-PPCRE's verbose sweep prints `Probability is 1` without a newline. The direct function's return packet appears on the same line. I preserved it unedited. The pinned skip list and the SBCL enumeration establish the exact file counts because progress dots alone resolve counts only in groups of ten.

### What warrants a second pair of eyes

Check the difference between the file-group path and the fresh ASDF TEST-OP path in `23-libraries.mjs`. The combined rerun is needed to assess the latter on the integrated tree. The elapsed values in Gate logs are job reports, unsuitable for performance comparisons.

### What should be done in the future

Retain the complete eager VM and direct VM/native results as individual demand logs. Report differences by tree and backend, including the pre-fix failures.

### Code review instructions

Run `scripts/28-ppcre-evidence.sh` under Bash and compare its output with `sources/28-ppcre-counts.txt`. Inspect the two AArch64 VM test operation summaries with `gzip -dc sources/25-eager-vm-arm64.txt.gz`.

### Technical details

```sh
git merge --ff-only 2a67aad
ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate test --base 54feebc --no-supersede --suites cl/asdf-ppcre-upstream
ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate explain r8590
ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate log r8351 cl/asdf-ppcre-files --tail 360
ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate status r8351
ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate explain r8351
ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate log r8351 cl/asdf-ppcre-files --tail 900
ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate log r8351 cl/asdf-native-ppcre-files --tail 900
ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate log r8351 cl/asdf-ppcre-files@x64 --tail 900
ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate log r8351 cl/asdf-native-ppcre-files@x64 --tail 900
ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate status r8285
ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate log r8285 cl/asdf-ppcre-upstream --tail 1500
f=/home/manuel/.cache/ctk-gate/gated/local-jobs/ff7444-j2/log; a=ttmp/2026/12/15/CTK-CL-017--common-lisp-system-loading-and-platform-integration/sources/25-sweep-job.txt.gz; test ! -e "$a" && gzip -nc "$f" > "$a" && gzip -dc "$a" | cmp - "$f" && ls -l "$a" | awk '{print $5,$NF}'
f=/home/manuel/.cache/ctk-gate/gated/local-jobs/aa7fd2-j4/log; a=ttmp/2026/12/15/CTK-CL-017--common-lisp-system-loading-and-platform-integration/sources/28-files-job.txt.gz; test ! -e "$a" && gzip -nc "$f" > "$a" && gzip -dc "$a" | cmp - "$f" && ls -l "$a" | awk '{print $5,$NF}'
p=ttmp/2026/12/15/CTK-CL-017--common-lisp-system-loading-and-platform-integration/sources/25-sweep.txt; a=ttmp/2026/12/15/CTK-CL-017--common-lisp-system-loading-and-platform-integration/sources/25-sweep.txt.gz; grep -q '^PASS  test ctk-cl/017-asdf (r1) on tree a256249358b1fb71' "$p" && test ! -e "$a" && gzip -nc "$p" > "$a" && gzip -dc "$a" | cmp - "$p" && mv "$p" /tmp/ctk17-asdf-spare-0449/ && ls -l "$a" | awk '{print $5,$NF}'
p=ttmp/2026/12/15/CTK-CL-017--common-lisp-system-loading-and-platform-integration/sources/28-files.txt; a=ttmp/2026/12/15/CTK-CL-017--common-lisp-system-loading-and-platform-integration/sources/28-files.txt.gz; grep -q '^PASS  test ctk-cl/017-asdf (r1) on tree 6395fe81d6a45cf6' "$p" && test ! -e "$a" && gzip -nc "$p" > "$a" && gzip -dc "$a" | cmp - "$p" && mv "$p" /tmp/ctk17-asdf-spare-0449/ && ls -l "$a" | awk '{print $5,$NF}'
p=ttmp/2026/12/15/CTK-CL-017--common-lisp-system-loading-and-platform-integration/sources/28-separate.txt; a=ttmp/2026/12/15/CTK-CL-017--common-lisp-system-loading-and-platform-integration/sources/28-separate.txt.gz; grep -q '^PASS  test ctk-cl/017-asdf (r8351) on tree 72a3c2625b942e9b' "$p" && test ! -e "$a" && gzip -nc "$p" > "$a" && gzip -dc "$a" | cmp - "$p" && mv "$p" /tmp/ctk17-asdf-spare-0449/ && ls -l "$a" | awk '{print $5,$NF}'
p=ttmp/2026/12/15/CTK-CL-017--common-lisp-system-loading-and-platform-integration/sources/25-eager-first.txt; a=ttmp/2026/12/15/CTK-CL-017--common-lisp-system-loading-and-platform-integration/sources/25-eager-vm-arm64.txt.gz; grep -q '^r8285 cl/asdf-ppcre-upstream @arm64 .*its items passed' "$p" && test ! -e "$a" && gzip -nc "$p" > "$a" && gzip -dc "$a" | cmp - "$p" && mv "$p" /tmp/ctk17-asdf-spare-0449/ && ls -l "$a" | awk '{print $5,$NF}'
bash ttmp/2026/12/15/CTK-CL-017--common-lisp-system-loading-and-platform-integration/scripts/28-ppcre-evidence.sh > ttmp/2026/12/15/CTK-CL-017--common-lisp-system-loading-and-platform-integration/sources/28-ppcre-counts.txt
docmgr doctor --ticket CTK-CL-017
```

## Step 14 — Trace completion of both integrated AArch64 paths and the local eager VM

Commit `f2ed0a1` preserved the independent file checks. The full ASDF test also has a character sweep, a success summary from the library and completed actions for both the test and primary systems. This step records those observables for each settled execution, including the two early native failures.

### Prompt Context

Continuing the request in Step 1.

### What I did

I extracted the AArch64 direct VM and native logs and both earlier x86-64 logs that had settled. I retained the local VM Gate verdict and added an action counter with separate fields for starts, summaries and ASDF completions. The reference chapter now shows where to read those fields and where the native counter starts.

### Why

A progress dot in the Perl tests or one completed load operation cannot demonstrate a successful upstream test operation. The historical failures also need precise placement in the ASDF event stream.

### What worked

AArch64 VM j8592 on `9d95395d1137c6a6` and native j8361 on `bf100d2f7593166b` each completed both modes. Every pass had 43 completed compilations, 43 completed loads, all three upstream groups, the success summary and both completed test actions. The native invocation differences were 1,128,187,339 and 1,131,792,505. The local VM on `3d15c59d90bd41e5` passed both modes with 86 compilations and 86 loads in each. The ticket doctor passed.

### What didn't work

The earlier x86-64 native job j8290 from r8285 reached 86 compilations, 86 loads and two Perl progress marks before `FATAL ERROR: Ineffective mark-compacts near heap limit Allocation failed - JavaScript heap out of memory`. The arm64 native failure j8291 reached 86 compilations and 85 loads. The x86-64 result corrects my earlier assumption that both had failed inside loading. During a preview of compressed traces the pipeline below produced `grep: write error: Broken pipe` and `gzip: stdout: Broken pipe` when `head` exited early. The counter consumes each full stream.

### What I learned

The direct test on the corrected tree starts after ASDF boot and includes native library compilation, upstream testing and the final scanner and stream probes. The invocation counter cannot assign a cost to a particular phase.

### What was tricky to build

The double load in the earlier trial had a different reader configuration during its second operation. The event counter also needs to report an unfinished attempt when a fatal error arrives before the parent completion.

### What warrants a second pair of eyes

Review the differences between the pre-fix eager test, the post-fix direct test and the separate three-load scanner experiment r8365. Neither of the last two is a post-fix repetition of the combined native eager sequence.

### What should be done in the future

Keep waiting for the three remote x86-64 demands and preserve their exact Gate verdicts. The coordinator requested that we avoid an additional combined full sweep.

### Code review instructions

Compare `scripts/25-test-op-evidence.sh` with the two `28-direct-*-arm64.txt.gz` logs. Check the Gate launcher for check-mode order and `23-libraries.mjs` for the interval bracketed by reads of the native invocation counter.

### Technical details

```sh
ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate log r8285 cl/asdf-native-ppcre-upstream@x64 --tail 1400
ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate log r8590 cl/asdf-ppcre-upstream --tail 1400
ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate log r8359 cl/asdf-native-ppcre-upstream --tail 1400
f=/home/manuel/.cache/ctk-gate/gated/local-jobs/2ccbcc-j3/log; a=ttmp/2026/12/15/CTK-CL-017--common-lisp-system-loading-and-platform-integration/sources/25-eager-vm-local.txt.gz; test ! -e "$a" && gzip -nc "$f" > "$a" && gzip -dc "$a" | cmp - "$f" && ls -l "$a" | awk '{print $5,$NF}'
for f in ttmp/2026/12/15/CTK-CL-017--common-lisp-system-loading-and-platform-integration/sources/{25-eager-vm-arm64,28-direct-vm-arm64}.txt.gz; do gzip -dc "$f" | grep 'ASDF compile-op' | awk '{if ($9=="inputs") print $5,$9,$10}' | head -n3; gzip -dc "$f" | grep 'ASDF compile-op' |head -n3; done
bash ttmp/2026/12/15/CTK-CL-017--common-lisp-system-loading-and-platform-integration/scripts/25-test-op-evidence.sh > ttmp/2026/12/15/CTK-CL-017--common-lisp-system-loading-and-platform-integration/sources/25-test-op-counts.txt
docmgr doctor --ticket CTK-CL-017
git diff --check
```

## Step 15 — Separate the two x86-64 VM passes from the failed historical native request

The complete x86-64 eager VM log joined the previously retained AArch64 and local logs. This completes the historical request documented in `60ba61d`.

### Prompt Context

Continuing the request in Step 1.

### What I did

I read all 437 lines returned by Gate for j8288, archived them together with the overall r8285 verdict and regenerated the ASDF action table. I linked the two additional artifacts in the test chapter.

### Why

The parent request failed for two different demands. Preserving its verdict together with the VM log makes both observations checkable.

### What worked

On x86-64 the eager VM completed 86 compilations and 86 loads in each mode. Both passes printed each test-group announcement, the upstream success summary, and completion of both ASDF test actions. The overall r8285 ledger also lists both native Alexandria demands as successful.

### What didn't work

The r8285 ledger says `FAIL  test ctk-cl/017-asdf (r8285) on tree 314a5a22f783676d`. Both early native CL-PPCRE processes exited 134. Their original heap diagnostics and points of failure are in Step 14. There was no additional failure in the last demand.

### What I learned

A request-level failure contains independent results. Reading the matching architecture's whole log verifies both check modes and avoids accidentally counting the two successful native Alexandria instances as CL-PPCRE.

### What was tricky to build

The same upstream success line contains the first ASDF completion. The counter uses independent matches for both records.

### What warrants a second pair of eyes

Distinguish the eager VM runs on this earlier tree from the integrated direct operation with one load on the newer tree.

### What should be done in the future

Collect the two remaining direct x86-64 demands as each settles.

### Code review instructions

Decompress `sources/25-full-remote.txt.gz` and compare the x86-64 row to `sources/25-eager-vm-x64.txt.gz` and the counter output.

### Technical details

```sh
ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate log r8285 cl/asdf-ppcre-upstream@x64 --tail 1500
p=ttmp/2026/12/15/CTK-CL-017--common-lisp-system-loading-and-platform-integration/sources/25-eager-x64-log.txt; a=ttmp/2026/12/15/CTK-CL-017--common-lisp-system-loading-and-platform-integration/sources/25-eager-vm-x64.txt.gz; grep -q '^r8285 cl/asdf-ppcre-upstream @x64 .*its items passed' "$p" && test ! -e "$a" && gzip -nc "$p" > "$a" && gzip -dc "$a" | cmp - "$p" && mv "$p" /tmp/ctk17-asdf-spare-0449/ && ls -l "$a" | awk '{print $5,$NF}'
p=ttmp/2026/12/15/CTK-CL-017--common-lisp-system-loading-and-platform-integration/sources/25-full-remote.txt; a=ttmp/2026/12/15/CTK-CL-017--common-lisp-system-loading-and-platform-integration/sources/25-full-remote.txt.gz; grep -q '^FAIL  test ctk-cl/017-asdf (r8285) on tree 314a5a22f783676d' "$p" && test ! -e "$a" && gzip -nc "$p" > "$a" && gzip -dc "$a" | cmp - "$p" && mv "$p" /tmp/ctk17-asdf-spare-0449/ && ls -l "$a" | awk '{print $5,$NF}'
bash ttmp/2026/12/15/CTK-CL-017--common-lisp-system-loading-and-platform-integration/scripts/25-test-op-evidence.sh > ttmp/2026/12/15/CTK-CL-017--common-lisp-system-loading-and-platform-integration/sources/25-test-op-counts.txt
git diff --check
docmgr doctor --ticket CTK-CL-017
```

## Step 16 — Close the integrated VM run on both architectures

The x86-64 direct `TEST-OP` returned the final verdict for `r8590` while I was working on compiler diagnostics. Both targets passed. I updated the [ASDF chapter](../reference/01-how-ctk-runs-asdf-and-validates-a-lisp-build.md) from `eebb92d` with the remaining full job log and the Gate record.

### Prompt Context

Continuing the request in Step 1.

### What I did

Archived all 251 returned lines for job `j8591`, verified both compressed files against the original input and regenerated the [action table](../sources/25-test-op-counts.txt). I then reproduced all three count tables and checked the chapter links.

### Why

This is the direct VM path on the integrated compiler, distinct from the historically successful eager VM tests. The shared verdict covers both AArch64 and x86-64 under a single submitted source tree.

### What worked

The [r8590 verdict](../sources/28-vm-integrated.txt.gz) passed both items on tree `9d95395d1137c6a6`. The [x86-64 log](../sources/28-direct-vm-x64.txt.gz) and [AArch64 log](../sources/28-direct-vm-arm64.txt.gz) each have two passes, 43 compile and 43 load events per pass, all three upstream group announcements, the successful summary and both ASDF completions.

### What didn't work

A previous link inspection used `Path.is_file()` for every chapter reference. It reported `../scripts/sample/` and raised `AssertionError` because that valid link targets a directory. The corrected check uses `Path.exists()`. It found no missing paths among the 67 links in this revision. Both command bodies appear below.

### What I learned

A two-target outcome is meaningful only once both jobs have completed. The exact action counts agree across these VM runs even though their character subsets are sampled independently.

### What was tricky to build

Gate reports the active checkout separately from the submitted tree. I used the tree in the verdict and retained the entire request ledger to preserve that distinction.

### What warrants a second pair of eyes

Review the difference between direct ASDF compilation and explicit eager loading. One invocation compiles the library once in each mode. The eager variant also observes a reader-feature change after its initial load.

### What should be done in the future

Complete the direct native request when its remaining x86-64 result is available.

### Code review instructions

Compare the two `28-direct-vm-*.txt.gz` entries at the bottom of the action table. The commands below use the CL-017 worktree.

### Technical details

```sh
ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate test --base 54feebc --no-supersede --suites cl/asdf-ppcre-upstream
ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate log r8590 cl/asdf-ppcre-upstream@x64 --tail 1400
p=ttmp/2026/12/15/CTK-CL-017--common-lisp-system-loading-and-platform-integration/sources/28-direct-vm-last.txt; a=ttmp/2026/12/15/CTK-CL-017--common-lisp-system-loading-and-platform-integration/sources/28-direct-vm-x64.txt.gz; grep -q '^r8590 cl/asdf-ppcre-upstream @x64 .*its items passed' "$p" && test ! -e "$a" && gzip -nc "$p" > "$a" && gzip -dc "$a" | cmp - "$p" && mv "$p" /tmp/ctk17-asdf-spare-0449/ && ls -l "$a" | awk '{print $5,$NF}'
p=ttmp/2026/12/15/CTK-CL-017--common-lisp-system-loading-and-platform-integration/sources/28-vm-integrated.txt; a=ttmp/2026/12/15/CTK-CL-017--common-lisp-system-loading-and-platform-integration/sources/28-vm-integrated.txt.gz; grep -q '^PASS  test ctk-cl/017-asdf (r8590) on tree 9d95395d1137c6a6' "$p" && test ! -e "$a" && gzip -nc "$p" > "$a" && gzip -dc "$a" | cmp - "$p" && mv "$p" /tmp/ctk17-asdf-spare-0449/ && ls -l "$a" | awk '{print $5,$NF}'
bash ttmp/2026/12/15/CTK-CL-017--common-lisp-system-loading-and-platform-integration/scripts/25-test-op-evidence.sh > ttmp/2026/12/15/CTK-CL-017--common-lisp-system-loading-and-platform-integration/sources/25-test-op-counts.txt
for check in 25-test-op 28-ppcre 29-rt; do bash ttmp/2026/12/15/CTK-CL-017--common-lisp-system-loading-and-platform-integration/scripts/$check-evidence.sh | cmp - ttmp/2026/12/15/CTK-CL-017--common-lisp-system-loading-and-platform-integration/sources/$check-counts.txt || exit 1; echo "$check verified";done
python3 - <<'PY'
from pathlib import Path
import re
chapter=Path('ttmp/2026/12/15/CTK-CL-017--common-lisp-system-loading-and-platform-integration/reference/01-how-ctk-runs-asdf-and-validates-a-lisp-build.md')
links=re.findall(r'\]\(([^ )#]+)',chapter.read_text())
missing=[link for link in links if not (chapter.parent / link).is_file()]
print(len(links), 'links', missing)
assert not missing
PY
python3 - <<'PY'
from pathlib import Path
import re
chapter=Path('ttmp/2026/12/15/CTK-CL-017--common-lisp-system-loading-and-platform-integration/reference/01-how-ctk-runs-asdf-and-validates-a-lisp-build.md')
links=re.findall(r'\]\(([^ )#]+)',chapter.read_text())
missing=[link for link in links if not (chapter.parent / link).exists()]
print(len(links), 'links', missing)
assert not missing
PY
docmgr doctor --ticket CTK-CL-017
git diff --check
```

## Step 17 — Complete the direct native CL-PPCRE operation on x86-64

Request `r8359` completed successfully on both architectures. I gathered the remaining x86-64 evidence after `f5a5990` and linked it in the [ASDF chapter](../reference/01-how-ctk-runs-asdf-and-validates-a-lisp-build.md). The direct VM and native requests now include all eight combinations of engine, architecture and toolkit check setting.

The native result uses tree `bf100d2f7593166b` with the lifetime correction. The integrated VM result uses `9d95395d1137c6a6`. The history of the earlier eager native failures remains in the chapter.

### Prompt Context

Continuing the request in Step 1.

### What I did

Read the full 333-line x86-64 log for `j8360`. Archived the input and the original request ledger using deterministic compression, verified both against their source, rebuilt the action counts and compared all three observation tables.

### Why

The completed AArch64 job covered one target. The x86-64 VM run covered a different backend. Neither could establish a complete native operation on x86-64.

### What worked

The [x86-64 result](../sources/28-direct-native-x64.txt.gz) reports two passes with 43 completed compilations, 43 loads, the three group announcements, the upstream success message and both ASDF completions per pass. The native invocation differences were 1,128,655,594 with checks off and 1,131,008,376 with checks on. The [two-host ledger](../sources/28-native-fixed.txt.gz) records two executed demands with no shared result. All three comparison tables reproduced, 69 chapter links resolved and docmgr reported success.

### What didn't work

An interim request for the last seven lines while the job was running only reported `r8359: no item that has an outcome failed (npm run gate -- log r8359 SUITE: a demand's jobs anyway; status r8359: what is pending)`. I kept the original waiting client and retrieved the full log after settlement. The final native request had no failed demand.

### What I learned

A reported number of native invocations covers the entire build and test interval. It includes both the upstream workload and the additional scanner and stream checks. The suite's random character samples are independent across runs.

### What was tricky to build

The upstream success text and the first completed ASDF action share a line. The existing event counter checks each substring independently and verified both success and completion in each attempt.

### What warrants a second pair of eyes

Please distinguish the successful direct native tests and repeated native scanner loads from a combined eager-plus-full native rerun. The latter was not performed after the lifetime correction.

### What should be done in the future

The coordinator can integrate the evidence, finalize the report and close CTK-CL-017. There are no outstanding ASDF jobs from this branch.

### Code review instructions

Start at the native table in section 7 of the chapter. The [action count](../sources/25-test-op-counts.txt) contains separate lines for each raw input, making partial historical attempts and successful direct runs independently auditable.

### Technical details

```sh
ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate test --base 54feebc --no-supersede --suites cl/asdf-native-ppcre-upstream
ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate log r8359 cl/asdf-native-ppcre-upstream@x64 --tail 7
ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate log r8359 cl/asdf-native-ppcre-upstream@x64 --tail 1400
p=ttmp/2026/12/15/CTK-CL-017--common-lisp-system-loading-and-platform-integration/sources/28-direct-native-last.txt; a=ttmp/2026/12/15/CTK-CL-017--common-lisp-system-loading-and-platform-integration/sources/28-direct-native-x64.txt.gz; grep -q '^r8359 cl/asdf-native-ppcre-upstream @x64 .*its items passed' "$p" && test ! -e "$a" && gzip -nc "$p" > "$a" && gzip -dc "$a" | cmp - "$p" && mv "$p" /tmp/ctk17-asdf-spare-0449/ && ls -l "$a" | awk '{print $5,$NF}'
p=ttmp/2026/12/15/CTK-CL-017--common-lisp-system-loading-and-platform-integration/sources/28-native-fixed.txt; a=ttmp/2026/12/15/CTK-CL-017--common-lisp-system-loading-and-platform-integration/sources/28-native-fixed.txt.gz; grep -q '^PASS  test ctk-cl/017-asdf (r8359) on tree bf100d2f7593166b' "$p" && test ! -e "$a" && gzip -nc "$p" > "$a" && gzip -dc "$a" | cmp - "$p" && mv "$p" /tmp/ctk17-asdf-spare-0449/ && ls -l "$a" | awk '{print $5,$NF}'
bash ttmp/2026/12/15/CTK-CL-017--common-lisp-system-loading-and-platform-integration/scripts/25-test-op-evidence.sh > ttmp/2026/12/15/CTK-CL-017--common-lisp-system-loading-and-platform-integration/sources/25-test-op-counts.txt
for check in 25-test-op 28-ppcre 29-rt; do bash ttmp/2026/12/15/CTK-CL-017--common-lisp-system-loading-and-platform-integration/scripts/$check-evidence.sh | cmp - ttmp/2026/12/15/CTK-CL-017--common-lisp-system-loading-and-platform-integration/sources/$check-counts.txt || exit 1; echo "$check verified";done
python3 - <<'PY'
from pathlib import Path
import re
chapter=Path('ttmp/2026/12/15/CTK-CL-017--common-lisp-system-loading-and-platform-integration/reference/01-how-ctk-runs-asdf-and-validates-a-lisp-build.md')
links=re.findall(r'\]\(([^ )#]+)',chapter.read_text())
missing=[link for link in links if not (chapter.parent / link).exists()]
print(len(links), 'links', missing)
assert not missing
PY
docmgr doctor --ticket CTK-CL-017
git diff --check
```
