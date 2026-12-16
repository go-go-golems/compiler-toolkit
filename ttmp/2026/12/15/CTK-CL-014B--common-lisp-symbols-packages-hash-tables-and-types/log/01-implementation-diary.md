---
Title: Implementation diary
Ticket: CTK-CL-014B
Status: active
Topics:
    - frontend
    - testing
DocType: log
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: "Support package creation and changes from Lisp, a coherent type algebra, hash tables and remaining symbol operations."
LastUpdated: 2026-12-15T10:04:25.595457508-05:00
WhatFor: "Support package creation and changes from Lisp, a coherent type algebra, hash tables and remaining symbol operations."
WhenToUse: "Read before planning or changing this subsystem."
---

# Implementation diary

## Step 1 — Check the implementation boundaries before changing the runtime

The starting commit is `df8f90a`. I reviewed the guide against the live code, exercised its language assumptions using SBCL through Gate and uploaded the revised guide. No runtime code changed in this step.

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

**Assistant interpretation** Continue the industrial Common Lisp roadmap in measured, independently reviewed increments.

**Inferred user intent** Produce a usable compiler and a reusable toolkit, preserving evidence that a new contributor can independently evaluate.

### What I did

- Inspected the package entry graph, symbol registration, dynamic binding scope, file phases, nominal record classification, type specification consumers, equality operations and the compiled unit loader.
- Added `gate/63-identity.ts` and `scripts/01-reference.mjs`. Captured the bootstrap observations in `sources/identity-reference.txt` and the Gate receipt in `sources/b14-probe.txt`.
- Revised the guide and related seven concrete files. `docmgr doctor --ticket CTK-CL-014B --stale-after 30` passed. Uploaded the pre-implementation revision to the requested folder.

### Why

The opening program distinguishes the current dynamic package from the package of a compiled literal. That distinction must work after file relocation and after an ordinary call. Hash presence and subtype certainty also require two returned values.

### What worked

All twelve reference packets matched the predicted results on tree `e494cab220e7528b`. The combined case returned `(NIL T T NIL)` followed by `(NIL T T T)`. The array key matched after its inactive contents and storage representation changed between key constructions.

### What didn't work

The first file search `rg -n 'TYPEP|TYPE-OF|COERCE|SYMBOL-NAME|GET-PROPERTIES|PACKAGE-ERROR-PACKAGE|REMPROP|WITH-PACKAGE-ITERATOR|WITH-HASH-TABLE-ITERATOR' apps/common-lisp/src/world/{*.ts}` produced `zsh:1: no matches found: apps/common-lisp/src/world/{*.ts}`. Repeated it from the directory with `rg -g '*.ts'`. The first guide still assumed pre-RET3 symbol lifetime. Replaced it with the traced ownership model and removed the obsolete plan to extract equality again.

### What I learned

Type membership is used by construction and handler selection. A DEFTYPE or SATISFIES callback may therefore cause allocation in a path that used to compute membership without allocating. File binding values also need tracing when a reader or loader runs outside Machine.drive.

### What was tricky to build

The default host Readtable exists even on bare worlds whose tests expect zero heap allocations. A Lisp readtable word should only be introduced as the execution environment is installed or a handle is requested.

### What warrants a second pair of eyes

Check the previously assumed nonallocating calls of Types.matches. Verify projections, uninterned names and pending words survive a forced collection between two top-level forms.

### What should be done in the future

Integrate the independent package, table and type changes. Measure resizing on the same standard symbol keys and account for every new archive observation.

### Code review instructions

Read the activation section at the end of the guide first. Review the ordered packets against the actual expressions in `scripts/01-reference.mjs`. Consult the web references in the guide for type certainty and stable hashing.

### Technical details

```sh
npm run -s gate -- link ttmp/2026/12/15/CTK-CL-014B--common-lisp-symbols-packages-hash-tables-and-types/gate/63-identity.ts && CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base df8f90a --no-supersede --suites cl/identity; npm run -s gate -- unlink 63-identity.local.ts
remarquee upload bundle ttmp/2026/12/15/CTK-CL-014B--common-lisp-symbols-packages-hash-tables-and-types/design-doc/01-implementing-package-identity-hashing-and-type-relations.md --name "CTK-CL-014B Symbol identity, tables and types - revised implementation guide" --remote-dir "/ai/2026/12/15/Compiler-Toolkit/Common-Lisp" --latex-header-file ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/03-wrapping.tex --toc-depth 2 --non-interactive
```

OK: uploaded CTK-CL-014B Symbol identity, tables and types - revised implementation guide.pdf -> /ai/2026/12/15/Compiler-Toolkit/Common-Lisp

## Step 2 — Trace file bindings and join package, hash and type services

I connected the readtable and package handles to the reader and file entry points, installed the new runtime services and checked relocation. The variable holding a copied readtable survives repeated collection between two forms. Its binding ends at file return.

### Prompt Context

Continuing the request in Step 1.

### What I did

- In `3db3fbe` I added tracked readtable handles, copy semantics, current table access at read time and tracing of host-installed bindings outside the VM driver.
- In `872bfd3` I connected the scoped type service and the DEFTYPE destructuring entry point from `f019cc9` to the active execution. `130c722` added the decision procedure.
- Integrated the `d01684d` package graph and `157a8e8` hash tables in `80b7e38`. The package iterator and hash iterator share `Syntax.iterator`. DEFCONSTANT uses the existing phased execution machinery. CONSTANTP recognizes self-evaluating objects, constant cells and quoted forms. SPECIAL-OPERATOR-P checks language identity.

### Why

Callbacks must use the active bindings. A plain World is also used in host tests before a Machine is installed. Introducing a table on its heap for every reader would make that lifetime unnecessarily expensive. One grammar for two iterators eliminates repeated capture and MACROLET code.

### What worked

The first Gate request covered 42 tests. The next reached 44 with the two compiler-symbol cases. The corrected integration reached 45 of 45 and typechecking. All 15 reference packets matched after interactive initialization and fresh-world loading on local tree `be71e60e96a24ffa`. See `sources/identity-actual.jsonl`.

### What didn't work

The third binding request on `b2b0896f64ba1618` had `44` passes and one failure. The exact error was `Error: unknown CL name CTK:REQUIRE-PACKAGE` at `apps/common-lisp/test/primitives.test.ts:37:29`. The first package installer exposed private helpers in the bare function table. The package author restricted their registration to the running machine. The fourth binding request passed.

### What I learned

The heap's root provider must see the current contents of a binding entry. SETQ can replace the original handle. A fresh object in the current binding becomes vulnerable before the next bytecode dispatch if only its initial object was retained.

### What was tricky to build

A bound cell in the type service is an executable dependency. Running a SATISFIES predicate can allocate or leave by transfer. `Machine.drive` installs the active type context and restores the previous context in finally. A nested call therefore sees the right machine without retaining a closed session.

### What warrants a second pair of eyes

Review READTABLE-CASE mode assignment and collector retirement of host associations. Double-check that all phase-sensitive definitions register in the fresh loader. LOAD-TIME-VALUE is classified by the language as a special operator and its actual file initialization semantics are still scheduled for CL-014D.

### What should be done in the future

Replay the complete cumulative suite after the pending string classification changes. Keep symbols tested by package visibility distinct from functions verified by execution.

### Code review instructions

Start at `test/file-bindings.test.ts`. Follow `Session.fileScope` into `Machine.withBinding` and compare `World.readtable` with `Reader.table`. Review the two consumers of `Syntax.iterator` and the top-level constant expansion in `compiler-symbols.ts`.

### Technical details

The first four binding requests used the same command. After the additional SBCL probe, the last request combined both suites.

```sh
npm run -s gate -- link ttmp/2026/12/15/CTK-CL-014B--common-lisp-symbols-packages-hash-tables-and-types/gate/67-integration.ts && CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base df8f90a --no-supersede --suites cl/identity-integration,typecheck/apps/common-lisp; npm run -s gate -- unlink 67-integration.local.ts
npm run -s gate -- link ttmp/2026/12/15/CTK-CL-014B--common-lisp-symbols-packages-hash-tables-and-types/gate/63-identity.ts && CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base df8f90a --no-supersede --suites cl/identity; npm run -s gate -- unlink 63-identity.local.ts
npm run -s gate -- link ttmp/2026/12/15/CTK-CL-014B--common-lisp-symbols-packages-hash-tables-and-types/gate/63-identity.ts && npm run -s gate -- link ttmp/2026/12/15/CTK-CL-014B--common-lisp-symbols-packages-hash-tables-and-types/gate/67-integration.ts && CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base df8f90a --no-supersede --suites cl/identity,cl/identity-integration,typecheck/apps/common-lisp; npm run -s gate -- unlink 67-integration.local.ts; npm run -s gate -- unlink 63-identity.local.ts
```

Tree `2d2017886f51599a` confirmed SBCL's answers for the three added probes. Only the printed representation of the single-float threshold differs between hosts. The runner checks its floating format and compares its exact value.

## Step 3 — Qualify review-mode observations and repair a string classification

The four chapters include one registration for each of the 978 standard names. A single helper underlies those 978 observations. I checked its two failure paths and kept the distinction between a package observation and a successful function call visible in the ticket.

### Prompt Context

Continuing the request in Step 1.

### What I did

I recorded all 2,429 registrations, rechecked their links to source, audited helper dependencies and pinned the explicit selection by digest. The CL-004 registrar can now return an unavailable reference and the upstream packet in review mode. Other modes still require their existing reference protocol. CL-011 now uses the live printer for qualified symbols. I changed classification of rank-one arrays of empty element type in `4ba8609`. The two corrected CL-014A probes retain the SBCL observations as recorded differences.

### Why

A zero-length NIL vector has no readable elements. Testing string membership is still meaningful. MAKE-SYMBOL.11 and INTERN.3 use precisely this designator. The union of vector types in the [standard](https://www.lispworks.com/documentation/HyperSpec/Body/t_string.htm) includes it. Eight cases that appeared to pass also required the missing TAC class graph. I deferred all seventeen dependent bodies to CL-015.

### What worked

Local job `be2a9c-j5` recorded 16 array cases, 14 reference agreements and two explicit expectations. The five-item request on `6d83aa0c9491e5aa` passed. The catalog and three complete intermediate executions are summarized in `sources/40-*.txt` and `sources/40-diagnosis.tsv`.

### What didn't work

The first reference run `22ce3b-j2` ended at MAKE-SYMBOL.11 with `Unhandled TYPE-ERROR` and `#<(SIMPLE-ARRAY NIL (0)) {1004F7F1CF}> is not of type STRING when binding STRING`. After recording separate reference failures, `2a306a-j2` reached `1963 !== 1970`. On `d7eb39-j2`, `package-fixtures:267: missing )` explained all 303 package setup failures. The extractor had stopped at the first closing parenthesis within a fixture. GENSYM.ERROR.8 reported `<eval>:0: unknown heap handle`. The package implementation fixed that path. On `891592-j2` the package problem narrowed to 13, including `unbound function NOT-MV`, and 15 type results still differed.

### What I learned

The archive registers statements before the observer evaluates them. A name can depend on a fixture that is never mentioned as a call in the body. Reading the enclosing file matters.

### What was tricky to build

A helper implemented in LOOP walks all property indicators. I kept the original predicate and used TAGBODY for that iteration until CL-014D. The negative checks use an unknown name and an isolated session with a private property and two visible indicators.

### What warrants a second pair of eyes

The reduced printer check for 163 originals uses PRINC-TO-STRING. It exercises the active condition formatter but does not check a complete upstream pprint configuration. The fixture map remains visible for every case.

### What should be done in the future

Run the same bodies again when LOOP, arbitrary stream destinations and class definitions are installed. Replace the specialized helper only when the whole dependency can be loaded.

### Code review instructions

Read the original bodies captured by `cl/identity-catalog` and compare `scripts/40-review.py`, `scripts/40-reviewed.tsv` and `scripts/40-ansi-identity.mjs`. The driver checks the package name used in the import fixture. The new packet category cannot count as SBCL coverage.

### Technical details

These are the exact Gate requests used during this stage. The original registration-only request used the same temporary 62 configuration with the catalog argument. The committed definition exposes that option as `cl/identity-catalog`. The verification request was repeated after each change.

```sh
npm run -s gate -- link ttmp/2026/12/13/CTK-COVERAGE-001--measure-language-coverage-against-pinned-upstream-suites/gate/74-inventory.ts && npm run -s gate -- link ttmp/2026/12/15/CTK-CL-014B--common-lisp-symbols-packages-hash-tables-and-types/gate/62-ansi-identity.ts && CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base df8f90a --no-supersede --suites cl/ansi-identity; npm run -s gate -- unlink 62-ansi-identity.local.ts; npm run -s gate -- unlink 74-inventory.local.ts
python3 ttmp/2026/12/15/CTK-CL-014B--common-lisp-symbols-packages-hash-tables-and-types/scripts/40-review.py /home/manuel/.cache/ctk-gate/gated/local-jobs/09f1ee-j2/log && sha256sum ttmp/2026/12/15/CTK-CL-014B--common-lisp-symbols-packages-hash-tables-and-types/scripts/40-reviewed.tsv
npm run -s gate -- link ttmp/2026/12/15/CTK-CL-014A--common-lisp-arrays-and-sequences/gate/68-array-contract.ts && npm run -s gate -- link ttmp/2026/12/15/CTK-CL-014A--common-lisp-arrays-and-sequences/gate/69-array-integration.ts && npm run -s gate -- link ttmp/2026/12/15/CTK-CL-014B--common-lisp-symbols-packages-hash-tables-and-types/gate/63-identity.ts && npm run -s gate -- link ttmp/2026/12/15/CTK-CL-014B--common-lisp-symbols-packages-hash-tables-and-types/gate/67-integration.ts && CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base df8f90a --no-supersede --suites cl/array-reference,cl/array-integration,cl/identity,cl/identity-integration,typecheck/apps/common-lisp; npm run -s gate -- unlink 67-integration.local.ts; npm run -s gate -- unlink 63-identity.local.ts; npm run -s gate -- unlink 69-array-integration.local.ts; npm run -s gate -- unlink 68-array-contract.local.ts
```

## Step 4 — Share projection and comparison across set and sequence operations

After correcting fixtures and the type cohort, eleven remaining failures identified two language dependencies. I extended the design in `a515084` and implemented both in `730404f`. The archive now passes locally and on uu.

### Prompt Context

Continuing the request in Step 1.

### What I did

I factored callback invocation, keyword lookup and the projection rules into `selection.ts`, moved ADJOIN and the old two-argument searches into `list-sets.ts` and implemented the remaining searches and set operations. The compiler lowers PROG and PROG* through BLOCK, LET or LET* and TAGBODY. Five regression tests stress allocation, asymmetric tests, transfer, declaration scope and sharing. A cross-file example now resolves a DEFTYPE retrieved from a fresh hash table.

### Why

Nine bodies use list comparisons for such things as checking restart names. Two need a real NIL block. Adding archive-specific implementations would have left the interactive compiler unable to run the same programs.

### What worked

The corrected SBCL probe established (5 7) for parallel versus sequential bindings and (1 6) for directional exclusive-or. Local `46edc882b35d7eaf` passed 50 integration tests, type check and all 21 reference observations on both initialization paths. Local `059a659799f74635` matched all 1,954 reviewed packets including seven against upstream alone. Request `r7033` on `f454cd0868f3f41f` passed all 28 items in 36 seconds. The 1,947 paired identities included 51 counted before. The resulting distinct total is 7,652.

### What didn't work

On `f181d5-j2` nine errors were missing bindings such as `unbound function SET-DIFFERENCE`. The other two were `unknown block`. Sorting a possibly shared union changed the SBCL probe in `815737-j2` to `(NIL (1 2 4 6) (6 4 2) NIL (1))` instead of `(NIL (1 2 4 6) (4) (2 6) (1 2 6))`. COPY-LIST corrected the experiment. The VM reached `Error: <string>:28: expected a function name or lambda` on `98d5a8-j2` before PROG existed. Type checking on `aaa412-j2` found `src/world/sequences.ts(211,25): error TS2304: Cannot find name 'Get'.` I named the shared lookup type and imported it. `fdcd22-j2` showed LIST-ALL-PACKAGES.2 expected T and received NIL. Making the runner's REGRESSION-TEST package available in all worlds repaired that missing fixture. The first remote summary filter below exited 1 with no output. Gate renders each log line with a vertical bar prefix. The next filter retained the two summary lines from its displayed tail.

### What I learned

A destructive operation on a set result can affect a later observation even when the set operation itself is nondestructive. Check value and identity separately.

### What was tricky to build

SET-EXCLUSIVE-OR must compare each matching right operand in its original argument position. In the asymmetric case the same left element excludes several right elements. A backwards membership scan would reverse the predicate.

### What warrants a second pair of eyes

The new list installer intentionally uses the same implementation for the permissive N variants. Exclusive-or is quadratic in the worst case. It uses a set of right indices rather than a hash of projected values, since the predicate need not be an equivalence relation.

### What should be done in the future

Keep this shared projection rule when adding the remaining tree functions in CL-014D. During the retrospective, inspect whether any non-Lisp client has the same semantics before generalizing.

### Code review instructions

Start with `test/list-sets.test.ts`. In `selection.ts` trace the lifetime of the first projected value across allocation of the second. In `expand.ts` verify that the block starts before the LET initializers. Inspect `sources/40-integrated.jsonl` and the outcome ledgers.

### Technical details

The single-probe command ran twice and the three-item command ran twice. The identity replay repeated the Step 3 command.

```sh
npm run -s gate -- link ttmp/2026/12/15/CTK-CL-014B--common-lisp-symbols-packages-hash-tables-and-types/gate/63-identity.ts && CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base df8f90a --no-supersede --suites cl/identity; npm run -s gate -- unlink 63-identity.local.ts
npm run -s gate -- link ttmp/2026/12/15/CTK-CL-014B--common-lisp-symbols-packages-hash-tables-and-types/gate/63-identity.ts && npm run -s gate -- link ttmp/2026/12/15/CTK-CL-014B--common-lisp-symbols-packages-hash-tables-and-types/gate/67-integration.ts && CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base df8f90a --no-supersede --suites cl/identity,cl/identity-integration,typecheck/apps/common-lisp; npm run -s gate -- unlink 67-integration.local.ts; npm run -s gate -- unlink 63-identity.local.ts
python3 ttmp/2026/12/15/CTK-CL-014B--common-lisp-symbols-packages-hash-tables-and-types/scripts/40-results.py /home/manuel/.cache/ctk-gate/gated/local-jobs/bd51d8-j2/log
bash ttmp/2026/12/15/CTK-CL-014B--common-lisp-symbols-packages-hash-tables-and-types/scripts/05-replay.sh
ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate log r7033 cl/ansi-identity@x64 | grep -E '^(SUMMARY |REFERENCE |CONTROL |CHAPTER |UNAVAILABLE)'
ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate log r7033 cl/ansi-identity@x64 | sed 's/^    | //' | grep -E '^(SUMMARY |REFERENCE |CONTROL |CHAPTER |UNAVAILABLE)'
```

## Step 5 — Correct the dynamic reader fixture and publish the evidence

The operational boundary for this ticket is the complete application, Workbench and replay of all selected earlier bodies. I completed the checkpoint, revised the intern guide, refreshed the application README, uploaded the results and published the project report.

### Prompt Context

Continuing the request in Step 1.

### What I did

Commit `96eda10` made the numeric reader fixture resolve the particular special variable requested. I included that test file in the ticket’s integration request. Commit `e4fa969` records the full review ledgers. The separate timing work is in `fead6c2` and `723a8be`. The vault article is `Projects/2026/12/15/PROJECT REPORT - CTK-CL-014B - Symbol identity hash tables and proofs of type inclusion in Common Lisp.md` in `cf3f2ee` on origin/main.

### Why

A test callback returning a floating-format symbol for every lookup became incorrect once the reader could request a package or readtable. The right fix is in the caller. The reader should keep honoring all three bindings.

### What worked

`ab9f46-j3` passed 58 integration cases. `r7068` on `7b5ea67e8d861377` passed 186 items, 169 run and 17 already proved. Both modes passed 440 Common Lisp tests on each architecture and 56 Workbench tests on x86-64. The reference replay and timing also passed. Remarquee reported `OK: uploaded CTK-CL-014B Packages, hash tables and type proof - implementation and results.pdf -> /ai/2026/12/15/Compiler-Toolkit/Common-Lisp`. The vault push reported `95e45ac..cf3f2ee  main -> main`.

### What didn't work

Initial checkpoint `r7062` on `94465da5bfd0ee64` reported `checks-off/test/arithmetic.test.ts: fail: decimal literals round once at destination precision and observe active reader bindings: <string>:0: expected a readtable`. Both hosts failed one item in each mode. A narrow filter for assertion text in the raw command log returned no lines. I captured the exact errors in `sources/40-checkpoint-failure.txt` from the request summary instead.

### What I learned

A callback used to control one dynamic variable needs a name-sensitive fallback. The benchmark also shows a direct allocation saving can accompany overlapping wall-clock ranges.

### What was tricky to build

The listener for the earlier dashboard request remains loopback-only on port 8731. The same verified Tailscale route supports the remote gates. I checked HTTP 200 and two live hosts while reviewing evidence. No changes to Gate or persistent host settings were necessary for this ticket.

### What warrants a second pair of eyes

Three topics remain explicit limitations. A coarse hash for cyclic structures permits long chains. An undecidable condition choice does not trigger speculative retries through all constructors. Most standard-name archive checks exercise the package and plist, with a specialized auxiliary iteration.

### What should be done in the future

Use the completed type and table identities for streams and pathnames, then remove the auxiliary LOOP lowering during the source library work.

### Code review instructions

Read the reference document for the selected identities and first dependencies. Use the four implementation diaries for the individual changes and the scripts for reproduction. Check both the on-host summaries and the full application verdict.

### Technical details

```sh
ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate checkpoint --base df8f90a --no-supersede
ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate log r7062 test/apps/common-lisp@x64 | sed 's/^    | //' | grep -A36 '✖\|not ok\|AssertionError'
npm run -s gate -- link ttmp/2026/12/15/CTK-CL-014B--common-lisp-symbols-packages-hash-tables-and-types/gate/67-integration.ts && CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base df8f90a --no-supersede --suites cl/identity-integration,typecheck/apps/common-lisp; npm run -s gate -- unlink 67-integration.local.ts
ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate checkpoint --base df8f90a --no-supersede
remarquee upload bundle ttmp/2026/12/15/CTK-CL-014B--common-lisp-symbols-packages-hash-tables-and-types/design-doc/01-implementing-package-identity-hashing-and-type-relations.md --name "CTK-CL-014B Packages, hash tables and type proof - implementation and results" --remote-dir "/ai/2026/12/15/Compiler-Toolkit/Common-Lisp" --latex-header-file ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/03-wrapping.tex --toc-depth 2 --non-interactive
```
