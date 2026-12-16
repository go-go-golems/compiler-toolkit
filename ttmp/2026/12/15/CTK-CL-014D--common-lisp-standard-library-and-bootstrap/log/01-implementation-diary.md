---
Title: Implementation diary
Ticket: CTK-CL-014D
Status: active
Topics:
    - frontend
    - testing
DocType: log
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: "Complete the library layer with Lisp source, iteration and binding macros, list and tree algorithms and a reproducible bootstrap."
LastUpdated: 2026-12-15T10:04:48.733289752-05:00
WhatFor: "Complete the library layer with Lisp source, iteration and binding macros, list and tree algorithms and a reproducible bootstrap."
WhenToUse: "Read before planning or changing this subsystem."
---

# Implementation diary

## Step 1 — Measure the public roles and prove the bootstrap order before implementation

Started on the completed CTK-CL-014C tree `6ee5053`. The paired registry has 8,812 distinct observations of 21,829 names. The next implementation changes startup, so I measured what a session actually exposes before selecting the library's responsibilities. Three independent reviews examined current list and control operations, LOOP, and structures.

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

Wrote the reference host probe, the cell inventory for all 978 external names and a two-module compilation experiment. Revised the guide with those findings, actual file boundaries, load-time phases and acceptance criteria. Rechecked the CLHS entries for COMPILE, LOAD-TIME-VALUE, the LOOP grammar, BOA lambda lists and DEFSTRUCT. Ran docmgr doctor. Uploaded the 7,799-word revised guide to the requested device folder before changing production code.

### Why

The initial design predates the library built during CL-014A/B/C. Several planned functions are already provided. A deliberate division of the missing work avoids duplicate implementations.

### What worked

Tree `66d94945d07d8fe0` observed 554 of 636 reference function cells, 60 of 91 macro cells and 25 special operator names. SBCL reported the two distinct DO swap results and the expected LOAD-TIME-VALUE identity and packet. The two-module probe on `044658d2c608229e` retained 17 extra words after collecting either world. Redefinition produced the result change 6 to 4 independently. The registrar outputs are in sources/01-before.tsv and the module measurements in sources/02-module.txt. Remarquee returned `OK: uploaded CTK-CL-014D Library, structures, LOOP and bootstrap - revised implementation guide.pdf -> /ai/2026/12/15/Compiler-Toolkit/Common-Lisp`.

### What didn't work

The initial module test failed in job `941689-j2` with `Error: helpers.lisp:20: unbound function DEFUN`. It used `(in-package #:ctk)`. The existing package does not use COMMON-LISP. I added `(defpackage #:ctk.library (:use #:cl))` and selected that package. The second run used the same command. A first role catalog omitted the derived COMPILED-FUNCTION type. I added it and recorded context-dependent names separately.

### What I learned

AND executed correctly even though both FBOUNDP and MACRO-FUNCTION returned NIL. SPECIAL-OPERATOR-P returned T for LOAD-TIME-VALUE even though the resolver still needs its phase boundary. Installation, recognition and correct execution are different measurements.

### What was tricky to build

An ordinary function in a file is available to the following compilation only after loading the file or asking for compile-time execution. An expansion helper must refer to the intended package in the compiler and in each target.

### What warrants a second pair of eyes

The counts include host choices for setters and locally available macros. Review those before interpreting a gap as missing standard semantics.

### What should be done in the future

Implement the library layer, load-time operations and the separate LOOP, structure and algorithm work. Replay earlier comparisons before attributing new progress.

### Code review instructions

Start at the new design review in the guide. Match scripts/01-roles.lisp to the cell rows and inspect the namespace transition in scripts/02-module.mjs.

### Technical details

Both iterations of each probe used the same suite command. These are the data extraction and publication commands.

```sh
npm run -s gate -- link ttmp/2026/12/15/CTK-CL-014D--common-lisp-standard-library-and-bootstrap/gate/51-library.ts && CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base 6ee5053 --no-supersede --suites cl/library-roles; npm run -s gate -- unlink 51-library.local.ts
npm run -s gate -- link ttmp/2026/12/15/CTK-CL-014D--common-lisp-standard-library-and-bootstrap/gate/51-library.ts && CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base 6ee5053 --no-supersede --suites cl/module-probe; npm run -s gate -- unlink 51-library.local.ts
```

```sh
printf 'name\trole\tstate\tinstalled\n' > ttmp/2026/12/15/CTK-CL-014D--common-lisp-standard-library-and-bootstrap/sources/01-before.tsv; grep '^CELL' /home/manuel/.cache/ctk-gate/gated/local-jobs/a99c0e-j2/log |cut -f2- >> ttmp/2026/12/15/CTK-CL-014D--common-lisp-standard-library-and-bootstrap/sources/01-before.tsv; grep -E '^(REFERENCE|COMPILE|DO|DO[*]|LOOP|ROLES|ABSENT|PROBE) ' /home/manuel/.cache/ctk-gate/gated/local-jobs/a99c0e-j2/log > ttmp/2026/12/15/CTK-CL-014D--common-lisp-standard-library-and-bootstrap/sources/01-before.txt; grep -E '^(SOURCE|UNIT|LINK) ' /home/manuel/.cache/ctk-gate/gated/local-jobs/04172d-j2/log > ttmp/2026/12/15/CTK-CL-014D--common-lisp-standard-library-and-bootstrap/sources/02-module.txt
remarquee upload bundle ttmp/2026/12/15/CTK-CL-014D--common-lisp-standard-library-and-bootstrap/design-doc/01-building-a-common-lisp-library-in-the-language-it-serves.md --name "CTK-CL-014D Library, structures, LOOP and bootstrap - revised implementation guide" --remote-dir "/ai/2026/12/15/Compiler-Toolkit/Common-Lisp" --latex-header-file ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/03-wrapping.tex --toc-depth 2 --non-interactive
```

## Step 2 — Distinguish live evaluation from a result slot in a portable unit

Implementation `57b2a8c` follows guide snapshot `2a9c0c6`. When a form is required in both phases, its initializer can now produce two different objects in two separate worlds while the compiler still resolves the syntax just once.

### Prompt Context

Continuing the request in Step 1.

### What I did

Added an optional initializer operation to the expansion context, a resolver case, a result slot in UnitBuilder and a callback returning the evaluated packet for the literal loader. Carried the prior meanings of ordinary callbacks over to the test that had implicitly returned Array.push's count. A file stores code for each initializer followed by its consumer. For simultaneous compile-time execution, transient substitution maps the private keys to the current world's values.

### Why

Serializing a result would run the initializer too early and fail on closures. Putting an instruction inside a function would evaluate it too often. The pre-existing slot table already owns earlier results across collection and retains their identities.

### What worked

The combined test on `29deb391cf249fe1` passed 19 tests and typechecking. Cases covered no values, primary selection, mutable lists across file loads, two independently collected target sessions, nested operations in both EVAL-WHEN phases, a fresh lexical environment with a retained closure and an unsatisfied initializer callback.

### What didn't work

The first run on job `bd7720-j3` passed 18 of 19. The test source for the fresh lexical scope was missing a closing parenthesis. The reader correctly reported `LispFault [Error]: <string>:260: missing )`. I fixed the input and repeated the same command.

### What I learned

The ordinary compiler graph can be inspected for resolved Core without executing the consumer. In immediate evaluation the resolver's initializer callback must still run during this inspection to create the literal value. Session compilation is effectful.

### What was tricky to build

Allocating a replacement key before capturing its initializer would allow a cyclic dependency. The builder reserves the result after recording dependencies. The slot must be populated before the consumer is linked.

### What warrants a second pair of eyes

Check the map used for dual-phase execution and the behavior of compiled file visitors that return no packet. The normal unit visitor can ignore results only when there is no initializer destination.

### What should be done in the future

The persistent file representation in CL-017 needs the slot tag and read-only metadata. A native adapter should see ordinary live literal values after linking.

### Code review instructions

Compare session.ts process and load with unit.ts add and instantiate. Run test/load-time.test.ts through the following Gate suite.

### Technical details

Both attempts used the same request.

```sh
npm run -s gate -- link ttmp/2026/12/15/CTK-CL-014D--common-lisp-standard-library-and-bootstrap/gate/51-library.ts && CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base 6ee5053 --no-supersede --suites cl/load-time,typecheck/apps/common-lisp; npm run -s gate -- unlink 51-library.local.ts
```

## Step 3 — Prepare Lisp modules through ordinary compilation and load them in fresh worlds

The Lisp sources in `5486666` expose 17 public definitions and five private helpers. The bootstrap in `e810e58` loads the package and both modules using the same loader as user programs. This is the first implementation evaluated by the startup experiment.

### Prompt Context

Continuing the request in Step 1.

### What I did

Separated the internal KernelSession from the public Session and built a process-local array of CompiledFile objects. The build input is exact UTF-8 source text, logical filename, a declared module order and SHA-256. An application test regenerates the table in memory. It also verifies that an earlier macro and helper compile a later module, all declared cells exist, and a redefinition in one world leaves another unchanged. Wired the structure service. Changed two pool lifetime tests to subtract their own collected baseline.

### Why

The previous assumption that a fresh Session has no retained bytecode programs was incorrect for an application with installed Lisp definitions. The correct invariant is the number of additional programs kept alive by a test's references. No special exemption from garbage collection is needed for a library.

### What worked

The build command wrote the expected TypeScript table and Node loaded it directly. All three runtime suites passed in the first list-only integration. The combined modules, lifetime tests, role inventory and typecheck passed on `90b67b5da55e97ea`. There were 26 passing tests in the library group. The inventory saw 572 bound functions with COPY-STRUCTURE included.

### What didn't work

On the first typecheck, `aae611-j2` reported `src/world/structure-macros.ts(93,56): error TS2339: Property 'structures' does not exist on type 'World'.` and `TS7031` for the destructured fields. The structure author was adding that service concurrently. The second check included the actual dependency and its installation.

### What I learned

One load per target avoids copying live mutable state between sessions. A source compiler only needs the earlier modules and kernel bindings. The dependency probe shows why linking an earlier helper is necessary before compiling a macro client.

### What was tricky to build

The library's package affects how all later tokens are read. The embedded data has to preserve relative order and source text, and each file must restore the user's namespace. The test changes CTK.LIBRARY::SPLIT-TAIL in only one Session.

### What warrants a second pair of eyes

Check module reachability under forced collection and the cost of linking every definition even if it is never called.

### What should be done in the future

Quantify the eager loading cost. Re-run both lifetime tests after any change to the startup path.

### Code review instructions

Start at lib/manifest.json, scripts/embed-library.ts, src/world/library.ts and src/world/session.ts. The wire-up is in the constructor, before accepting user forms.

### Technical details

Generation and tests from the repository root follow.

```sh
npm run -s embed-library -w apps/common-lisp
npm run -s gate -- link ttmp/2026/12/15/CTK-CL-014D--common-lisp-standard-library-and-bootstrap/gate/51-library.ts && CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base 6ee5053 --no-supersede --suites cl/library-roles,cl/module-probe,cl/load-time,typecheck/apps/common-lisp; npm run -s gate -- unlink 51-library.local.ts
npm run -s gate -- link ttmp/2026/12/15/CTK-CL-014D--common-lisp-standard-library-and-bootstrap/gate/51-library.ts && CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base 6ee5053 --no-supersede --suites cl/library,cl/library-roles,typecheck/apps/common-lisp; npm run -s gate -- unlink 51-library.local.ts
```

## Step 4 — Separate preparation, first call and the live heap

The standard library increased retained live data. I measured startup and the first actual use of three library functions on uu, then separated relocation work from collection pressure. The controls were a bare kernel and the same sources compiled and loaded in each kernel. All library callers check three ordered results.

### Prompt Context

Continuing the request in Step 1.

### What I did

- Added the Gate correctness probe and the identical program for the timing queue. Alternating order follows the earlier array and stream measurements. The CSV reports medians, extrema and counters from separate inspections.
- Changed the plain-data relocator to assign keys directly. Added capacity and collection counters around the first application call.
- Tested growing the arena when an allocation-triggered collection leaves less than a live set free. Doubling then amortizes the next trace over a full live set, subject to the explicit word ceiling. A new heap test covers a fixed budget, a partial doubling and a full doubling.

### Why

A small startup time can leave expensive work to the first call. The collector originally grew only if the next individual request no longer fit. With 1,940 live words out of 2,048, several calls quickly consumed what remained.

### What worked

- r7170 measured 40.053 ms to rebuild versus 15.879 ms to load an already prepared library. Both retained 1,928 words. The very first public session, including preparation, took 146.615 ms.
- The comparison with the same later 1,940-word live set was r7172 versus r7174. First use went from two allocation-triggered collections to one, from a median 13.396 to 1.409 ms. Inclusive medians were 28.928 and 22.658 ms. The local untimed inspections in `startup-before.jsonl` and `startup-after.jsonl` reproduced the change. Gate on `196359711875920a` passed startup, load-time tests including the collector, and typecheck.

### What didn't work

The simpler object copy alone failed to establish a speedup. r7172 showed a 15.531 ms startup median, with a wide range and a larger definition set than r7170. On r7174 the startup-only median actually rose to 21.526 ms. The source control also grew to 8,192 arena words. No timing verdict was inferred from four observations.

### What I learned

The live size was invariant for a given definition set, while the capacity and when a collection happened changed. The inspection carries one explicit collection of its own, distinct from the timing observations.

### What was tricky to build

After compacting, pending arguments still have to be traced until the allocation completes. I kept that path, the stress mode and the maximum word check in place.

### What warrants a second pair of eyes

Check the growth tradeoff for large bounded sessions. The extra space saves rescans of live data and a useful first result is faster here, but it costs reserve capacity.

### What should be done in the future

Measure how much work can be moved from each load into the reusable compiled artifact. Keep both ordinary and specialized backends able to inspect Core.

### Code review instructions

Compare `Heap.make`, `relocate` and `test/heap.test.ts`. Inspect the three CSV files, JSONL rows and executor states. Run the Gate probe before the timing program.

### Technical details

Commands for the probes and timings follow.

```sh
npm run -s gate -- link ttmp/2026/12/15/CTK-CL-014D--common-lisp-standard-library-and-bootstrap/gate/51-library.ts && CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base 6ee5053 --no-supersede --suites cl/startup,typecheck/apps/common-lisp; npm run -s gate -- unlink 51-library.local.ts
npm run -s gate -- link ttmp/2026/12/15/CTK-CL-014D--common-lisp-standard-library-and-bootstrap/gate/94-startup-timing.ts && PATH="/home/manuel/code/wesen/go-go-golems/compiler-toolkit/ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet:$(dirname "$(command -v node)"):/usr/local/bin:/usr/bin:/bin" OUT=/home/manuel/code/wesen/go-go-golems/compiler-toolkit/ttmp/2026/12/15/CTK-CL-014D--common-lisp-standard-library-and-bootstrap/sources tools/bench/uu.sh cl-library-eager; npm run -s gate -- unlink 94-startup-timing.local.ts
npm run -s gate -- link ttmp/2026/12/15/CTK-CL-014D--common-lisp-standard-library-and-bootstrap/gate/94-startup-timing.ts && PATH="/home/manuel/code/wesen/go-go-golems/compiler-toolkit/ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet:$(dirname "$(command -v node)"):/usr/local/bin:/usr/bin:/bin" OUT=/home/manuel/code/wesen/go-go-golems/compiler-toolkit/ttmp/2026/12/15/CTK-CL-014D--common-lisp-standard-library-and-bootstrap/sources tools/bench/uu.sh cl-library-copy; npm run -s gate -- unlink 94-startup-timing.local.ts
npm run -s gate -- link ttmp/2026/12/15/CTK-CL-014D--common-lisp-standard-library-and-bootstrap/gate/51-library.ts && CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base 6ee5053 --no-supersede --suites cl/startup; npm run -s gate -- unlink 51-library.local.ts
npm run -s gate -- link ttmp/2026/12/15/CTK-CL-014D--common-lisp-standard-library-and-bootstrap/gate/51-library.ts && CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base 6ee5053 --no-supersede --suites cl/startup,cl/load-time,typecheck/apps/common-lisp; npm run -s gate -- unlink 51-library.local.ts
npm run -s gate -- link ttmp/2026/12/15/CTK-CL-014D--common-lisp-standard-library-and-bootstrap/gate/94-startup-timing.ts && PATH="/home/manuel/code/wesen/go-go-golems/compiler-toolkit/ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet:$(dirname "$(command -v node)"):/usr/local/bin:/usr/bin:/bin" OUT=/home/manuel/code/wesen/go-go-golems/compiler-toolkit/ttmp/2026/12/15/CTK-CL-014D--common-lisp-standard-library-and-bootstrap/sources tools/bench/uu.sh cl-library-growth; npm run -s gate -- unlink 94-startup-timing.local.ts
```

## Step 5 — Expose Lisp compiler operations and route control macros through expansion

Lisp programs can now compile already-read syntax using the lexical resolver, change a named definition and inspect compiled functions. I used the differential runner to find where a VM instruction or a name in the standard package had obscured a missing public binding.

### Prompt Context

Continuing the request in Step 1.

### What I did

- Saved the startup study in `d54e237`. In `5517d3a` I kept string documentation with the resolved function and its compiled code, passed macro docs through the generated lambda, pruned per-closure overrides when their pool dies, and checked bootstrap function arity.
- In `eaa43c1` I implemented COMPILE and FUNCTION-LAMBDA-EXPRESSION. Live lambda evaluation retains the input literals. The existing condition dispatcher counts warnings, including muffled ones and nested compilation. The existing indexed storage bound supplies the three packet limits. The public session now installs iteration forms.
- Made AND, OR, COND, LAMBDA, PROG1, PROG2, DEFUN, DEFVAR, DEFPARAMETER and MULTIPLE-VALUE-BIND actual macro functions. Removed the parallel conditional compiler. Four intrinsic forms use the CTK package for their lowered syntax.
- Checked DECLARATION collisions in both directions and symbol macros declared SPECIAL in their defining scope. Separated a label reference's source occurrence from its use as code.

### Why

The file compiler is allowed to relocate objects. COMPILE must leave literal identity intact. DEFMACRO and the ordinary compiler use the same code objects, so documentation survives loading without a global registry of source text. A standard macro must also be visible to MACRO-FUNCTION and the expansion hook.

### What worked

- `de090f-j3` passed seven tests after fixing the documentation fixture. `b281fd9c856cb280` passed compiler calls and typecheck. `a3d58f9eb013f6d0` passed 43 compiler tests, the load-time and role probes and typecheck.
- `402ccf29417953bf` passed the expanded 69-test suite and typecheck. It checks shared operand tails and lambda lists, alias token ranges, closure identity, warning accounting, live definition docs and macro expansion in session-backed and standalone compilation.

### What didn't work

- `0e6ee3-j3` reported `Error: <string>:152: destructuring expected another element`. My test redefined a function from one to zero arguments but left its one-parameter compiler macro installed. I explicitly removed that independent expansion before making the zero-argument call.
- `bde22b-j5` reported `'all' !== 'one'` at `world-compiler.test.ts:218`. PROG2 now saves a single-element VALUES form. I moved the check to its operand and asserted cardinality and context together.
- `r7176` ran 237 items. Both native hosts in both checks modes failed `reader.test.ts:134` with `1 !== 0`. A previous change eagerly turned each repeated list label into list syntax. A reference token has no children in the source. Restoring that fact and using `asSyntax` when entering a code or binding position preserved both contracts.

### What I learned

A program can see a declaration and a type definition in either order. A check only on registration of a type misses the later PROCLAIM. The name conflict belongs to the world, while a lexical SPECIAL conflict belongs to a particular binding.

### What was tricky to build

The compiler macro is allowed to invoke the compiler. The status of the inner compilation must not leak to a later caller. The condition dispatcher uses a scoped status collector restored in a finally block. Functions do not retain original source forms, so FUNCTION-LAMBDA-EXPRESSION returns NIL for its first result.

### What warrants a second pair of eyes

Review the lifetime of the closure annotations and how SETF names round-trip through the accessor symbol. In the reader, inspect both sides of the syntax boundary. Never recursively follow a cycle merely to read a quoted datum.

### What should be done in the future

Replay the full archive with the new macro and occurrence rules, then rerun the app on both native hosts. Revisit shared names when the object system registers its classes.

### Code review instructions

Start with `test/compiler-interface.test.ts`. Trace a definition through `expand.ts`, `resolve.ts`, `bytecode.ts`, `machine.ts` and `packages.ts`. Read `environment.ts` with `types.ts` for declaration effects.

### Technical details

The compiler jobs were submitted as follows. The second command also ran the independent I/O replay described below.

```sh
npm run -s gate -- link ttmp/2026/12/15/CTK-CL-014D--common-lisp-standard-library-and-bootstrap/gate/51-library.ts && CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base 6ee5053 --no-supersede --suites cl/compiler-calls,typecheck/apps/common-lisp; npm run -s gate -- unlink 51-library.local.ts
npm run -s gate -- link ttmp/2026/12/13/CTK-COVERAGE-001--measure-language-coverage-against-pinned-upstream-suites/gate/74-inventory.ts && npm run -s gate -- link ttmp/2026/12/15/CTK-CL-014D--common-lisp-standard-library-and-bootstrap/gate/61-library-ansi.ts && npm run -s gate -- link ttmp/2026/12/15/CTK-CL-014D--common-lisp-standard-library-and-bootstrap/gate/51-library.ts && CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base 6ee5053 --no-supersede --suites cl/compiler-calls,cl/ansi-io-loop,typecheck/apps/common-lisp; npm run -s gate -- unlink 51-library.local.ts; npm run -s gate -- unlink 61-library-ansi.local.ts; npm run -s gate -- unlink 74-inventory.local.ts
npm run -s gate -- link ttmp/2026/12/15/CTK-CL-014D--common-lisp-standard-library-and-bootstrap/gate/51-library.ts && CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base 6ee5053 --no-supersede --suites cl/compiler-calls,typecheck/apps/common-lisp; npm run -s gate -- unlink 51-library.local.ts
npm run -s gate -- link ttmp/2026/12/15/CTK-CL-014D--common-lisp-standard-library-and-bootstrap/gate/51-library.ts && CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base 6ee5053 --no-supersede --suites cl/compiler-calls,cl/load-time,cl/library,typecheck/apps/common-lisp; npm run -s gate -- unlink 51-library.local.ts
npm run -s gate -- link ttmp/2026/12/15/CTK-CL-014D--common-lisp-standard-library-and-bootstrap/gate/51-library.ts && CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base 6ee5053 --no-supersede --suites cl/compiler-calls,cl/library-roles,cl/load-time,typecheck/apps/common-lisp; npm run -s gate -- unlink 51-library.local.ts
ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate test --base 6ee5053 --no-supersede --suites test/apps/common-lisp,typecheck/apps/common-lisp
npm run -s gate -- link ttmp/2026/12/15/CTK-CL-014D--common-lisp-standard-library-and-bootstrap/gate/51-library.ts && CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base 6ee5053 --no-supersede --suites cl/compiler-calls,typecheck/apps/common-lisp; npm run -s gate -- unlink 51-library.local.ts
```

## Step 6 — Reconcile eleven ANSI chapters with immutable inputs

The compiler boundary work landed in `5321c7c`. In parallel with those changes I reviewed an inert catalog, layered the four owners' fixture definitions on the same registrar and ran SBCL and our VM on the original test expressions. The registration list and the decisions are data in the ticket. The pinned sources remain in the third-party archive.

### Prompt Context

Continuing the request in Step 1.

### What I did

- Registered 10,551 names across eleven chapters, recreated a deterministic review table with `41-select.mjs`, and bound execution to its digest. The child scripts specify additional source inputs and ordered declarations. I added the evaluation, control and compiler definitions, then integrated LOOP, structure, I/O, generalized assignment, symbol sets, lists and strings.
- Fed actual registration bodies to fresh sessions, using the injected file tree for streams and paths. Each result records the fixture names, phase of failure, ordered packet and prior evidence. The earlier CL-004 registrar now includes SBCL's observed packet on an expectation mismatch.
- Reconciled three separate cohorts in `42-evidence.py`. Generated structures retain their own provenance in `21-results.tsv`. The union uses registry names, so a previously qualified expression never inflates the result.

### Why

The six earlier ledgers exercise a different set of forms. A names-only assertion misses missing expander functions. A count of passing jobs cannot distinguish a repeat from a new identity or distinguish an implementation difference from a missing prerequisite.

### What worked

- `5e81e7-j5` confirmed all 113 selected original structure expressions. The agent verified 1,186 generated expressions. Of 1,394 structures cases, the remaining 95 need the full universe.
- The last combined local run `bedd8a-j2` on `43fb183c3008d580` took 2:22. It ran 6,227 originals. All 6,165 with an independent confirming reference passed. Of 62 without it, 54 matched the original expected packet, seven matched SBCL's actual alternative packet, and one encountered the same structure printing assertion. These 62 add zero to the paired metric.
- The total rose by 4,001 original and 1,186 generated matches, from 8,812 to 13,999 of 21,829. The remaining 7,830 include generated workloads, condition and object protocols and code outside these eleven chapters. Cumulative Gate request r7180 passed all 53 items on `cb2e036c49dffaae`.

### What didn't work

- The first two named diagnostic suites produced `nothing to submit`. The event definition included only the combined suite. Joining the individual suites made the requested names selectable. We always list explicit suites in replay to avoid submitting the same work twice.
- `b7285e-j2` reported `AssertionError [ERR_ASSERTION]: Expected values to be strictly deep-equal:`. Thirteen cases lacked SYMBOL<, and four remained genuine arithmetic terminal-index differences from the archive. `b7285e-j3` reported `AssertionError [ERR_ASSERTION]: STRING.8`. All 2,080 expressions met the archive expectations but 33 depend on empty NIL-element vectors being strings. I reviewed these separately and excluded them from the paired count.
- `50ed6c-j3` matched 1,467/1,666. An example actual failure was `Cannot convert undefined to a BigInt` from malformed macro calls. The 1,662-name revised selection excludes three full macro inventories and one class case. It progressed from 1,535 matches to 1,626 to 1,661. `5faed6-j2` recorded `*characters*:636: missing )` because the source range omitted line 180. I included that line.
- The 360 I/O expressions without a prior match went from 288 to 353 to 356 archive matches. One failure was `Maximum call stack size exceeded` in observation of a very long list of unknown characters. Correcting character names removed that list. Unescaped structure syntax and three numeric formatting differences remain visible.
- `6474ad-j2` reported `AssertionError [ERR_ASSERTION]: MAKE-STRING-OUTPUT-STREAM.11`, actual `#S` against `#N0`. I compared the new SBCL packet to the prior reference column instead of the VM column. Empty vector content equivalence remains explicit at the VM boundary.

### What I learned

The registrar's former mismatch message discarded a useful observation. Retaining it permits checking the four LOOP packets and three formatting packets against the live implementation every time. The single failing assertion still has a specific reviewed cause.

### What was tricky to build

The runtime can execute the original upstream pathname LOOP now. The earlier MAPCAN reconstruction was useful in CL-014C and is unnecessary here. Similarly the symbol list probes must include names without an installed implementation or the namespace check becomes circular.

### What warrants a second pair of eyes

Review the source selectors and diagnostics before crediting new identities. Inspect `40-coverage.tsv` and `40-results.tsv` for repeats and upstream-only cases. The 978 symbol presence checks are real registrations with much narrower scope than execution tests.

### What should be done in the future

Use the unmodified name set in CL-015. Revisit the missing *UNIVERSE* fixtures once generic functions, methods, random states and full classes have host representations.

### Code review instructions

Start from the registry script's `ctk-observe` and the ticket's `40-language.mjs`. Trace one new name and one repeat through `40-ansi-standard.mjs`. Check the digest, subset selection, live oracle, VM row and identity union in that order.

### Technical details

Exact commands follow. The independent second I/O attempt used the combined `ops2` command in Step 5.

```sh
npm run -s gate -- link ttmp/2026/12/13/CTK-COVERAGE-001--measure-language-coverage-against-pinned-upstream-suites/gate/74-inventory.ts && npm run -s gate -- link ttmp/2026/12/15/CTK-CL-014D--common-lisp-standard-library-and-bootstrap/gate/61-library-ansi.ts && CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base 6ee5053 --no-supersede --suites cl/standard-catalog; npm run -s gate -- unlink 61-library-ansi.local.ts; npm run -s gate -- unlink 74-inventory.local.ts
npm run -s gate -- link ttmp/2026/12/13/CTK-COVERAGE-001--measure-language-coverage-against-pinned-upstream-suites/gate/74-inventory.ts && npm run -s gate -- link ttmp/2026/12/15/CTK-CL-014D--common-lisp-standard-library-and-bootstrap/gate/61-library-ansi.ts && CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base 6ee5053 --no-supersede --suites cl/ansi-iteration,cl/ansi-cons; npm run -s gate -- unlink 61-library-ansi.local.ts; npm run -s gate -- unlink 74-inventory.local.ts
npm run -s gate -- link ttmp/2026/12/13/CTK-COVERAGE-001--measure-language-coverage-against-pinned-upstream-suites/gate/74-inventory.ts && npm run -s gate -- link ttmp/2026/12/15/CTK-CL-014D--common-lisp-standard-library-and-bootstrap/gate/61-library-ansi.ts && CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base 6ee5053 --no-supersede --suites cl/ansi-iteration,cl/ansi-cons; npm run -s gate -- unlink 61-library-ansi.local.ts; npm run -s gate -- unlink 74-inventory.local.ts
npm run -s gate -- link ttmp/2026/12/13/CTK-COVERAGE-001--measure-language-coverage-against-pinned-upstream-suites/gate/74-inventory.ts && npm run -s gate -- link ttmp/2026/12/15/CTK-CL-014D--common-lisp-standard-library-and-bootstrap/gate/61-library-ansi.ts && CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base 6ee5053 --no-supersede --suites cl/ansi-control,cl/ansi-io-loop,cl/ansi-iteration; npm run -s gate -- unlink 61-library-ansi.local.ts; npm run -s gate -- unlink 74-inventory.local.ts
npm run -s gate -- link ttmp/2026/12/13/CTK-COVERAGE-001--measure-language-coverage-against-pinned-upstream-suites/gate/74-inventory.ts && npm run -s gate -- link ttmp/2026/12/15/CTK-CL-014D--common-lisp-standard-library-and-bootstrap/gate/61-library-ansi.ts && npm run -s gate -- link ttmp/2026/12/15/CTK-CL-014D--common-lisp-standard-library-and-bootstrap/gate/53-structures.ts && CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base 6ee5053 --no-supersede --suites cl/ansi-more,cl/struct,cl/struct-generated,typecheck/apps/common-lisp; npm run -s gate -- unlink 53-structures.local.ts; npm run -s gate -- unlink 61-library-ansi.local.ts; npm run -s gate -- unlink 74-inventory.local.ts
npm run -s gate -- link ttmp/2026/12/13/CTK-COVERAGE-001--measure-language-coverage-against-pinned-upstream-suites/gate/74-inventory.ts && npm run -s gate -- link ttmp/2026/12/15/CTK-CL-014D--common-lisp-standard-library-and-bootstrap/gate/61-library-ansi.ts && CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base 6ee5053 --no-supersede --suites cl/ansi-control; npm run -s gate -- unlink 61-library-ansi.local.ts; npm run -s gate -- unlink 74-inventory.local.ts
npm run -s gate -- link ttmp/2026/12/13/CTK-COVERAGE-001--measure-language-coverage-against-pinned-upstream-suites/gate/74-inventory.ts && npm run -s gate -- link ttmp/2026/12/15/CTK-CL-014D--common-lisp-standard-library-and-bootstrap/gate/61-library-ansi.ts && CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base 6ee5053 --no-supersede --suites cl/ansi-control; npm run -s gate -- unlink 61-library-ansi.local.ts; npm run -s gate -- unlink 74-inventory.local.ts
npm run -s gate -- link ttmp/2026/12/13/CTK-COVERAGE-001--measure-language-coverage-against-pinned-upstream-suites/gate/74-inventory.ts && npm run -s gate -- link ttmp/2026/12/15/CTK-CL-014D--common-lisp-standard-library-and-bootstrap/gate/61-library-ansi.ts && CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base 6ee5053 --no-supersede --suites cl/ansi-control; npm run -s gate -- unlink 61-library-ansi.local.ts; npm run -s gate -- unlink 74-inventory.local.ts
npm run -s gate -- link ttmp/2026/12/13/CTK-COVERAGE-001--measure-language-coverage-against-pinned-upstream-suites/gate/74-inventory.ts && npm run -s gate -- link ttmp/2026/12/15/CTK-CL-014D--common-lisp-standard-library-and-bootstrap/gate/61-library-ansi.ts && CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base 6ee5053 --no-supersede --suites cl/ansi-io-loop; npm run -s gate -- unlink 61-library-ansi.local.ts; npm run -s gate -- unlink 74-inventory.local.ts
npm run -s gate -- link ttmp/2026/12/13/CTK-COVERAGE-001--measure-language-coverage-against-pinned-upstream-suites/gate/74-inventory.ts && npm run -s gate -- link ttmp/2026/12/15/CTK-CL-014D--common-lisp-standard-library-and-bootstrap/gate/61-library-ansi.ts && CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base 6ee5053 --no-supersede --suites cl/ansi-standard; npm run -s gate -- unlink 61-library-ansi.local.ts; npm run -s gate -- unlink 74-inventory.local.ts
npm run -s gate -- link ttmp/2026/12/13/CTK-COVERAGE-001--measure-language-coverage-against-pinned-upstream-suites/gate/74-inventory.ts && npm run -s gate -- link ttmp/2026/12/15/CTK-CL-014D--common-lisp-standard-library-and-bootstrap/gate/61-library-ansi.ts && CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base 6ee5053 --no-supersede --suites cl/ansi-standard; npm run -s gate -- unlink 61-library-ansi.local.ts; npm run -s gate -- unlink 74-inventory.local.ts
bash ttmp/2026/12/15/CTK-CL-014D--common-lisp-standard-library-and-bootstrap/scripts/05-replay.sh
```

```sh
node ttmp/2026/12/15/CTK-CL-014D--common-lisp-standard-library-and-bootstrap/scripts/41-select.mjs /home/manuel/.cache/ctk-gate/gated/local-jobs/b3d8e5-j2/log
python3 ttmp/2026/12/15/CTK-CL-014D--common-lisp-standard-library-and-bootstrap/scripts/42-evidence.py /home/manuel/.cache/ctk-gate/gated/local-jobs/bedd8a-j2/log /home/manuel/.cache/ctk-gate/gated/local-jobs/b0b4b4-j3/log
```

## Step 7 — Relocate a verified stage graph once per load

The archive work is `5d51c6c`. I then investigated the eager Core-only artifact. Reconstructing resolved syntax on each load and repeatedly lowering the same functions consumed a sizeable part of startup. The final artifact contains Core and bytecode over one literal slot namespace.

### Prompt Context

Continuing the request in Step 1.

### What I did

- Probed `StageGraph.set` and `invalidate`. Gate confirmed that reading the supplied bytecode stage does not run its producer and that explicit invalidation causes one recomputation.
- Measured the Core artifact in r7234, implemented and measured a preliminary pair of portable stages in r7236, then made `UnitBuilder.add` take a graph and `CompiledFile.instantiate` give its visitor a graph. The same `snapshot` and `link` functions now support the dual-phase case.
- Updated the file, pathname and initializer callers, and made the library example from the README executable as a regression. Documented the changed callback contract and the available evidence.

### Why

The simplest option was to save just Core. That made every session repeat control verification and lowering. The next experiment retained both forms but passed separate positional arguments around. A supplied stage on the existing graph retains the tools for inspection and a single dependency model. It also lets compilation and immediate execution share the exact bytecode stage.

### What worked

- Gate confirmed the stage behavior in `bf85ed27c5a86647` and passed the linked pair in `c12b4cae9f26d52a`. The finished graph passed five local demands in `52b16c799571c964`.
- Timed startup medians in ms went from 21.876 to 8.349 in the first pair experiment and to 9.402 after graph integration. Median times through the first result were 22.794, 15.757 and 17.064. Each case used 849 Lisp allocations and retained 1,964 Lisp arena words. Recompiling the sources every time on the last run retained the same words but used 2,745 allocations and took 34.527 ms through the first result.

### What didn't work

Elapsed timings have substantial variation. The control-only kernel also varied across requests. The state files report other cores executing tests during two measurements. The common timer and ordered packets permit a descriptive comparison only. The first public session still paid a one-off 125.090 ms and the two templates require more JavaScript storage than Core alone. The Lisp word count does not measure that host overhead.

### What I learned

The graph already has an operation for supplying a verified stage. It keeps its value until explicitly invalidated. The correct scope for a supplied bytecode stage is one linked graph per unit in one destination world.

### What was tricky to build

The bytecode compiler can introduce literal words. Lowering a Core that has already been encoded using slot numbers would mix the two domains. Both source stages must be observed in the live world before either is mapped into the file.

### What warrants a second pair of eyes

Verify that changing a visitor's instructions, Core body or mutable string cannot alter the template or a second load. Confirm that the numeric backend still reads the relocated Core. Clients replacing Core must invalidate the assigned bytecode to recompute it.

### What should be done in the future

CL-017 must validate serialized input before treating any saved stage as trusted. For the in-process boundary the compiler retains the artifacts privately and passes fresh copies to callers.

### Code review instructions

Review `unit.ts`, then `session.ts`. In `test/unit.test.ts` compare the linked binding references with a fresh resolution and inspect the explicit bytecode verification. See the new graph callback example in the README.

### Technical details

The temporary replay configuration supplied the 51-library link during the two overlapping checks.

```sh
npm run -s gate -- link ttmp/2026/12/15/CTK-CL-014D--common-lisp-standard-library-and-bootstrap/gate/94-startup-timing.ts && PATH="/home/manuel/code/wesen/go-go-golems/compiler-toolkit/ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet:$(dirname "$(command -v node)"):/usr/local/bin:/usr/bin:/bin" OUT=/home/manuel/code/wesen/go-go-golems/compiler-toolkit/ttmp/2026/12/15/CTK-CL-014D--common-lisp-standard-library-and-bootstrap/sources tools/bench/uu.sh cl-library-core; npm run -s gate -- unlink 94-startup-timing.local.ts
CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base 6ee5053 --no-supersede --suites cl/load-time;
CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base 6ee5053 --no-supersede --suites cl/library,cl/startup,cl/load-time,cl/compiler-calls,typecheck/apps/common-lisp;
npm run -s gate -- link ttmp/2026/12/15/CTK-CL-014D--common-lisp-standard-library-and-bootstrap/gate/94-startup-timing.ts && PATH="/home/manuel/code/wesen/go-go-golems/compiler-toolkit/ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet:$(dirname "$(command -v node)"):/usr/local/bin:/usr/bin:/bin" OUT=/home/manuel/code/wesen/go-go-golems/compiler-toolkit/ttmp/2026/12/15/CTK-CL-014D--common-lisp-standard-library-and-bootstrap/sources tools/bench/uu.sh cl-library-linked; npm run -s gate -- unlink 94-startup-timing.local.ts
npm run -s gate -- link ttmp/2026/12/15/CTK-CL-014D--common-lisp-standard-library-and-bootstrap/gate/51-library.ts && CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base 6ee5053 --no-supersede --suites cl/library,cl/startup,cl/load-time,cl/compiler-calls,typecheck/apps/common-lisp; npm run -s gate -- unlink 51-library.local.ts
npm run -s gate -- link ttmp/2026/12/15/CTK-CL-014D--common-lisp-standard-library-and-bootstrap/gate/94-startup-timing.ts && PATH="/home/manuel/code/wesen/go-go-golems/compiler-toolkit/ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet:$(dirname "$(command -v node)"):/usr/local/bin:/usr/bin:/bin" OUT=/home/manuel/code/wesen/go-go-golems/compiler-toolkit/ttmp/2026/12/15/CTK-CL-014D--common-lisp-standard-library-and-bootstrap/sources tools/bench/uu.sh cl-library-graph; npm run -s gate -- unlink 94-startup-timing.local.ts
```

## Step 8 — Verify the integrated library and publish the evidence

The selection and reconciliation landed in `5d51c6c` and the two-stage file linker in `995fe07`. I qualified that tree and documented which results the next implementation can assume. The final article is in go-go-parc at `f9c239d`.

### Prompt Context

Continuing the request in Step 1.

### What I did

I submitted the two-host checkpoint and repeated all owned historical suites with their ticket links. I joined the reviewed original and generated observations, corrected the public constructor and visitor signatures in the reading guide and added direct source links. I sent the final edition to reMarkable and published `Projects/2026/12/15/PROJECT REPORT - CTK-CL-014D - Bootstrapping a Common Lisp Library with Relocatable Compiler Stages.md`.

### Why

The startup optimization changed the stage supplied to every load. Focused tests alone could miss a change in semantics in an older fixture. The per-chapter joins also prevent repeated registrations from inflating the total.

### What worked

Checkpoint r7240 on tree `59b5016233f94ebd` completed in 3:14 with all 283 items passing. Both native architectures passed 562 app tests in each mode. The Gate tool tests reported five skips. Request r7247 on tree `d4e391b519bf9761` completed in 3:45 with all 53 items passing. The linked graph observations retain 1,964 arena words for both complete library variants. The reviewed union is 13,999 of 21,829 names.

### What didn't work

The client running `bash ttmp/2026/12/15/CTK-CL-014D--common-lisp-standard-library-and-bootstrap/scripts/05-replay.sh` reported `gate: the connection closed`. The run had already been accepted. I retrieved its authoritative result by ID. During a separate read-only check an unnecessary suffix expanded an object rather than its path and produced `zsh:1: bad pattern: [object`. The intended reading used the ticket path directly.

### What I learned

Results for the eight archival differences or failed assertions belong in the ledger even though none counts as an eligible pair. A status of PASS for the campaign asserts that the observed outcomes satisfy its explicit classifications.

### What was tricky to build

The printed expectation, observed SBCL value, source identity and VM packet are related but distinct. I kept the original bodies and the generated definitions in separate files before checking for overlap. Neither a lost client connection nor a change of checks mode should change the count.

### What warrants a second pair of eyes

Inspect the distinction between a trusted bytecode template and an external file. Reassess whether the growth rule is appropriate when running many sessions under a tight per-world budget.

### What should be done in the future

CL-015 takes the existing nominal class and generic callable requirements. CL-017 needs to validate externally loaded stages and preserve the identity and order properties of the in-process loader.

### Code review instructions

Open [the final guide](../design-doc/01-building-a-common-lisp-library-in-the-language-it-serves.md) and [the joined counts](../sources/40-coverage.tsv). Compare [the checkpoint](../sources/d14-checkpoint.txt) and [the retrieved replay](../sources/d14-all-wait.txt) with the exact commands below. Inspect the article at go-go-parc `f9c239d`. The earlier two reading editions were retained to avoid deleting any annotations.

### Technical details

The timing and differential commands are in Steps 4 through 7. Publication used a scoped commit and push to the requested vault.

```sh
ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate checkpoint --base 6ee5053 --no-supersede
bash ttmp/2026/12/15/CTK-CL-014D--common-lisp-standard-library-and-bootstrap/scripts/05-replay.sh
ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate wait r7247
```

```sh
remarquee upload bundle ttmp/2026/12/15/CTK-CL-014D--common-lisp-standard-library-and-bootstrap/design-doc/01-building-a-common-lisp-library-in-the-language-it-serves.md --name "CTK-CL-014D Library and bootstrap - implementation and findings" --remote-dir "/ai/2026/12/15/Compiler-Toolkit/Common-Lisp" --latex-header-file ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/03-wrapping.tex --toc-depth 2 --non-interactive
remarquee upload bundle ttmp/2026/12/15/CTK-CL-014D--common-lisp-standard-library-and-bootstrap/design-doc/01-building-a-common-lisp-library-in-the-language-it-serves.md --name "CTK-CL-014D Final guide with linked stages and qualification" --remote-dir "/ai/2026/12/15/Compiler-Toolkit/Common-Lisp" --latex-header-file ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/03-wrapping.tex --toc-depth 2 --non-interactive
mkdir -p ../go-go-parc/Projects/2026/12/15 && test ! -e '../go-go-parc/Projects/2026/12/15/PROJECT REPORT - CTK-CL-014D - Bootstrapping a Common Lisp Library with Relocatable Compiler Stages.md' && mv -n 'ttmp/2026/12/15/CTK-CL-014D--common-lisp-standard-library-and-bootstrap/sources/article.md' '../go-go-parc/Projects/2026/12/15/PROJECT REPORT - CTK-CL-014D - Bootstrapping a Common Lisp Library with Relocatable Compiler Stages.md' && git -C ../go-go-parc add -- 'Projects/2026/12/15/PROJECT REPORT - CTK-CL-014D - Bootstrapping a Common Lisp Library with Relocatable Compiler Stages.md' && git -C ../go-go-parc diff --check --cached -- 'Projects/2026/12/15/PROJECT REPORT - CTK-CL-014D - Bootstrapping a Common Lisp Library with Relocatable Compiler Stages.md' && git -C ../go-go-parc diff --stat --cached -- 'Projects/2026/12/15/PROJECT REPORT - CTK-CL-014D - Bootstrapping a Common Lisp Library with Relocatable Compiler Stages.md' && git -C ../go-go-parc commit -m 'Explain Lisp library construction, stage relocation and the cost of first use' -- 'Projects/2026/12/15/PROJECT REPORT - CTK-CL-014D - Bootstrapping a Common Lisp Library with Relocatable Compiler Stages.md' && git -C ../go-go-parc push origin main && git -C ../go-go-parc status --short --branch
```
