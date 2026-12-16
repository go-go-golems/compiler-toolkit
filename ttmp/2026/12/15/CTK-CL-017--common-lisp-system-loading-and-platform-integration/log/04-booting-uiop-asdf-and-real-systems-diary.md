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
