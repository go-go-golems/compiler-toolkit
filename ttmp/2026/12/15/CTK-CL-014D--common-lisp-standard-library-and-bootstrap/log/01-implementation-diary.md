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
