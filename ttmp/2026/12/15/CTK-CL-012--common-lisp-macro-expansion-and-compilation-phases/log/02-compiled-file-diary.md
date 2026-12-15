---
Title: Compiled file diary
Ticket: CTK-CL-012
Status: active
Topics:
    - frontend
    - testing
DocType: log
Intent: long-term
Owners: []
RelatedFiles:
    - Path: apps/common-lisp/src/world/unit.ts
      Note: "Builder and loader for in-memory verified Core."
    - Path: apps/common-lisp/test/unit.test.ts
      Note: "Identity, verification and collection regressions."
ExternalSources: []
Summary: "Capture verified Core and cyclic literals independently of the compiling world."
LastUpdated: 2026-12-15T06:43:00.640885262-05:00
WhatFor: "Track the design, implementation and validation of compiled Lisp file loading."
WhenToUse: "Read before changing relocation, symbol identity or root ownership."
---

# Compiled file diary

## Step 1 — Separate Core templates from the literal graph

The coordinator assigned the in-memory compiled-file builder and loader after reviewing and delivering the design in `ecb51dd`. The file has to remain useful after its compiler heap has been collected. A load can define a package that a later unit needs.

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

**Assistant interpretation** Implement the independent compiled-unit boundary under CTK-CL-012. The coordinator owns Session wiring, public exports, the full-system verdict and article.

**Inferred user intent** A compiled form should retain the decisions of its expansion and lexical analysis, while executable values and package identities belong to the loading runtime.

**Commit (code)** `4021221` — "feat(common-lisp): snapshot Core and relocate shared literals across independent worlds"

### What I did

- Read the reviewed guide, Core and verifier, the reader's occurrence model, package identity rules and the heap's allocation and rooting contracts.
- Added `UnitBuilder.add` to verify and capture each form immediately. The file owns its templates and graph. Fresh arrays at `finish` isolate completed snapshots from further compilation.
- Added `CompiledFile.instantiate` with a per-load slot cache, rooted until all visits return. Each visit links just its own reachable constants. Shell allocation precedes edge filling.
- Used the existing `Documented` help and settings mechanism for passive inspection. No new framework or package dependency is needed.

### Why

Core contains finite trees of records and arrays. A JavaScript bigint in this IR always denotes a Lisp word. The same traversal can rewrite a literal value, a keyword parameter, a binding name and a global assignment target while preserving numeric lexical IDs. A switch per expression tag would duplicate this property and require parallel updates. Saving source text would require executing expansion again. Saving heap addresses would couple the file to the original world.

### What worked

A minimal Node probe checked both the record traversal and the growing work queue before use.

```sh
node --input-type=module -e "const a={x:1n,y:1}; const b=Object.fromEntries(Object.entries(a).map(([key,x])=>[key,typeof x==='bigint'?3n:x]));const q=[1];for(const x of q)if(x<3)q.push(x+1);console.log(a,b,q)"
```

It printed `{ x: 1n, y: 1 } { x: 3n, y: 1 } [ 1, 2, 3 ]`. The input record and numeric ID stayed intact, and the loop visited all appended elements.

### What didn't work

An exploratory `head -80 apps/common-lisp/test/core.test.ts` reported `head: cannot open 'apps/common-lisp/test/core.test.ts' for reading: No such file or directory`. I used the verifier directly and the existing heap tests for the project's conventions.

### What I learned

The strong root set must include every slot materialized so far, even when an earlier unit's result has been discarded. Later units may refer directly to that same object. A fresh cache per load gives independent mutable constants while the package tables retain their ordinary semantics.

### What was tricky to build

`Heap.ratio` constructs its numerator and denominator internally. Separately reconstructing an exposed bignum would lose the identity of a shared component. The builder replaces a bignum slot with a reference to the component of its owning ratio. A file already finished keeps its previous entry. Immutable numeric dependencies are bounded. Cons and vector edges use an explicit worklist so cyclic and long lists never consume recursive stack space.

### What warrants a second pair of eyes

If Core ever introduces a bigint field that is not a Lisp word, update the relocation rule at the same time. Core is verified trusted in-memory data here. An external file parser needs its own validation.

### What should be done in the future

Exercise compiler and loader in independent sessions. CTK-CL-017 owns the persistent format and system dependency checks.

### Code review instructions

Follow `apps/common-lisp/src/world/unit.ts` from `add` into `capture`. Compare the numeric projections with `Heap.ratio`. In `instantiate` check the cache registration, shell completion before the visit, and unconditional root removal.

### Technical details

Slot indices are stored as bigint leaves inside private Core templates and as numbers in graph edges. No source symbol or handle is passed to the target heap. The public inspection result consists of the logical file name, unit count and literal slot count.


## Step 2 — Check relocation against real Core and deliberate graph aliases

I used two independent observations. Hand-built literals expose identity and heap ownership directly. Recompiling the same source in a fresh target world checks every field in the resolved Core tree, including metadata and nested expressions that the literal tests do not construct.

### Prompt Context

**User prompt (verbatim)** See Step 1.

**Assistant interpretation** Verify cross-world behavior independently of the Session driver.

**Inferred user intent** Loading an artifact should preserve program meaning and object identity under moving collection.

**Commit (code)** `4021221` — "feat(common-lisp): snapshot Core and relocate shared literals across independent worlds"

### What I did

- Added tests for shared conses, cycles through a vector, astral characters, bit vectors, mutable strings, NIL, T and zero. I changed the compiler's input and collected its heap before finishing the file.
- Loaded the same file twice in one target and once in a fresh one. Changed a string during an earlier visit and checked which later visits observed the write.
- Created a missing package in the first visit to test lazy linking. Used identically spelled fresh and interned symbols with distinct setter identities.
- Compared a numeric component that precedes its owning ratio in the file with the actual ratio field. Included negative zero, the smallest positive binary64 value and both exact and floating complex objects.
- Compared the loaded Core with target-side `compileForm` for five source forms, then invoked `compileBytecode`. The forms include control transfers, assignment to local and global variables, closures, keyword defaults and multiple values.

### Why

An execution result by itself can hide identity loss and stale metadata. These checks compare the underlying graph and metadata directly. No load rereads source. The target compiler invocation supplies an independent expected value only in the test.

### What worked

The four new tests passed twice each, with checks off and on, on x64 tree `1224cc09ee32c7bc`. See `sources/unit-first-diagnostics.txt` for the eight passing observations extracted from Gate job `4f45b5-j2`.

### What didn't work

The full scoped Gate invocation was

```sh
npm run -s gate -- test --here --base 8345863 --no-supersede --suites test/apps/common-lisp,typecheck/apps/common-lisp
```

The worktree was mid-migration. Gate reported `ledger: 39 required items: 14 passed, 0 known failures (suites that allow them), 25 fail; 0 recommended or diagnostic`. The first type error was `src/world/machine.ts(6,31): error TS2307: Cannot find module './place-primitives.ts' or its corresponding type declarations.` The same missing import failed twelve test files per mode. The other two TS2345 diagnostics involve stage graph type arguments in `session.ts` and `numeric.test.ts`. Exact compiler and loader lines are in `sources/unit-first-diagnostics.txt`. The verdict is in `sources/unit-first.txt`. I reported both integration issues to the coordinator and left the shared files with their owners.

### What I learned

On successful visits the host can mutate the Core handed to it. Cloning on each relocation prevents those writes from affecting the file or later loads. The same property applies to compiler-owned structures after `add`.

### What was tricky to build

Numeric words can be reached through two independent graph paths crossing unit boundaries. The prefix snapshot test saves just a bignum first, finishes a prefix file, appends its owning ratio and verifies both files independently. This checks that projecting the component into the larger graph leaves the prior snapshot intact.

### What warrants a second pair of eyes

The first verdict checks only local x64 and failed at the shared boundary. Re-run on the integrated tree before treating the package as green.

### What should be done in the future

Check release after failed loads, deep list structure and handling of unsupported machine-only literals.

### Code review instructions

Start in `apps/common-lisp/test/unit.test.ts` at the cycle test, then follow the comparison test into `resolve.ts` and `bytecode.ts`. Use the Gate command above.

### Technical details

Every small test uses a heap configured with `stress: true` and `verify: true`. This requests a collection at every allocation, making partial construction and registration order directly observable.


## Step 3 — Validate package identity and release partially loaded graphs

During review I found that `LispPackage.intern` can return a symbol inherited or imported from another package. A source form using a shadowed name would silently bind to the wrong symbol if the target lacked the same shadow. I confirmed the intended diagnostic with the coordinator and checked both cases. The broader package verdict is now green locally.

### Prompt Context

**User prompt (verbatim)** See Step 1.

**Assistant interpretation** Guard semantic identity while keeping ordinary package lookup in the existing World implementation.

**Inferred user intent** Independent loading should preserve distinct symbols and operate reliably under memory pressure.

**Commit (code)** `7322d0d` — "fix(common-lisp): diagnose mismatched literal symbol homes and test loader lifetimes"

### What I did

- Added a home-package check immediately after `intern`. A mismatched symbol produces `symbol home mismatch for COMMON-LISP-USER::CAR` in the test. Once the target shadows CAR, the same file links with the expected distinct identities.
- Forced allocation failure during construction of a pair whose car is a string. A three-word budget holds exactly the pair header and two fields. Allocation of the referenced string fails before the evaluator can observe the shell.
- Threw from a callback after forcing collection. Verified all temporary objects disappear after collection. A second successful callback uses `World.retain`, keeps both reachable objects alive and releases them on demand.
- Checked that the verifier rejects a stale analysis plan and that the literal walker rejects a closure nested inside a vector.
- Loaded a list covering every unsigned 16-bit value, which exercises slot IDs above the unsigned 16-bit limit as well as a deep list spine. Tested each integer and the terminal NIL. Used ordinary growing heaps for this case to keep traversal linear in the number of words.
- Repeated the Gate invocation from Step 2, saved the verdict and extracted the per-test lines. Ran `docmgr doctor --ticket CTK-CL-012 --stale-after 30`.

### Why

A silent link to a different package can change program meaning while still producing well-formed bytecode. A loader that creates extra shadowing definitions on its own would change the target's package environment. The check lets earlier load units establish the environment as required.

### What worked

Tree `eb98de5e6351bde4` passed all 41 selected x64 Gate items. Both checks-off and checks-on recorded 260 passing Common Lisp tests and typechecking passed. The list took exactly 131,073 slots for 65,536 pairs, 65,536 distinct fixnums and NIL. It loaded and released without recursive heap descent. The eight unit cases passed in both modes. Doctor reported `All checks passed`.

### What didn't work

No test failed on this run. While comparing two concurrent jobs, `tail -2 /home/manuel/.cache/ctk-gate/gated/local-jobs/{8082f3,4cc91b}-j3/log` reported `tail: option used in invalid context -- 2`. Using `tail -n 3` worked. The earlier module and type errors were gone after their respective owners completed the shared changes.

### What I learned

The input graph can be much deeper than Core's expression tree. The explicit worklists handle that case while the recursive visit remains limited to ordinary finite syntax and immutable component dependencies.

### What was tricky to build

All loaded slots remain registered across callback boundaries. Releasing those roots per visit would let the collector reclaim shared constants, even though later visits still need them. Failing to release roots on early exit would leak the entire partially loaded graph. The collector and explicit retention tests distinguish both mistakes.

### What warrants a second pair of eyes

Package links are resolved on first use and cached during one load. The target must provide a compatible package environment at that point. The coordinator's integration run covers both supported hosts. This scoped verdict covers x64 only.

### What should be done in the future

CTK-CL-017 should validate external references and dimensions before constructing any executable representation. Keep runtime-only closure, weak-reference, cell and private record layouts out of the portable literal vocabulary until a language-level serialization protocol exists.

### Code review instructions

Compare `world.ts` package lookup and `unit.ts` symbol linking. In `unit.test.ts` follow the two failure paths and the positive retention path. Reproduce with the Step 2 Gate invocation.

### Technical details

The Gate summary is in `sources/unit-stress.txt`. The selected test lines from `8082f3-j2` are in `sources/unit-stress-observations.txt`. Durations in the raw logs include scheduling and instrumentation and are unsuitable for performance comparisons. No timing claim is made.
