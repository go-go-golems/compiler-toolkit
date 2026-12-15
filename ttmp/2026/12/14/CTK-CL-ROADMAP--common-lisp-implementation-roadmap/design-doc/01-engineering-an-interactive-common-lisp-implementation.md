---
Title: Engineering an interactive Common Lisp implementation
Ticket: CTK-CL-ROADMAP
Status: active
Topics:
    - frontend
    - testing
DocType: design-doc
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://apps/common-lisp/src/index.ts
      Note: Existing compiler and implementation entry point
    - Path: repo://apps/common-lisp/test/ANSI.md
      Note: Historical evidence domain
    - Path: repo://ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/01-priorities.py
      Note: Overlap measurement
ExternalSources: []
Summary: Engineering an interactive Common Lisp implementation
LastUpdated: 2026-12-14T23:20:23.187631396-05:00
WhatFor: Engineering an interactive Common Lisp implementation
WhenToUse: Read before planning or changing this subsystem.
---

# Engineering an interactive Common Lisp implementation

## What the project must demonstrate

An interactive Lisp implementation accepts a form, compiles and executes it, and keeps definitions available to later forms. A form is a Lisp object interpreted as source code. Its interpretation depends on the environment at the point where it is processed. A function may still be running when its name acquires a different definition. A list read yesterday in the same process can be an input to the compiler today. These facts determine the contracts between the reader, compiler, runtime and loader.

The first milestone is a synchronous, in-memory system for trusted source in the language domain described by 007 through 011. The project target is ANSI Common Lisp with documented implementation choices, a native compiler, interactive tools, separately compiled systems and evidence from sustained use. The target is not the current conformance claim. Each stage must state its supported domain and the missing operations. Track changes to the sequence in the [ticket index](../index.md) and completion in [tasks](../tasks.md).

```lisp
(defun make-counter (n)
  (lambda (&optional (step 1)) (incf n step)))
(defparameter *old* (make-counter 10))
(funcall *old*)                         ; 11
;; Collect, then process a new definition in this same world.
(defun make-counter (n)
  (lambda (&optional (step 1)) (decf n step)))
(values (funcall *old* 5)
        (funcall (make-counter 10) 5))   ; 16, 5
```

Explain this example before changing the compiler. The variable N has lexical scope and survives the return of MAKE-COUNTER because a function object captures it. Its location must be shared by reads and writes. The name MAKE-COUNTER has a global function binding. Replacing that binding changes future calls through the name. The variable *OLD* retains a reference to the original closure. Collection can reclaim objects only if no live reference can reach them. A compiler that inlines the first definition into all future callers has changed the example's meaning.

## Establish the starting point

Read [the application manual](../../../../../../apps/common-lisp/README.md), [the ABI tests](../../../../../../apps/common-lisp/test/ANSI.md) and [the toolkit guide](../../../../../../packages/toolkit/docs/guide.md). The starting revision is `6c90fb0`. In `apps/common-lisp/src/index.ts`, `compiler` and `resolvedCompiler` produce inspectable graphs. The output is a Mid program plus a decoder based on the same layout. Mid is an intermediate representation, a data structure that preserves the information needed for later transformations. It already has verification, memory operations, optimization passes and several consumers.

The existing lowering in `src/lower.ts` can compile closed examples to multiple targets. Its invocation layout fixes storage for results and transfer metadata. `src/atoms.ts` numbers symbols and stores literals per module. Persistent identities, captured lexical locations and separately loaded definitions require a longer lifetime. Preserving the generated-code tests is useful while developing the new execution model. Do not introduce a conversion layer between the two word spaces. Retire the closed path when the new native path covers its behavior on each target.

The independent census in [scripts/01-priorities.py](../scripts/01-priorities.py) reads the pinned CTK-CL-006 inventory. [Recorded output](../sources/priority.txt) separates original forms, harness support and language implementation.

| Observation at baseline | Registrations |
|---|---:|
| Total names in the inventory | 21,829 |
| Verified original cases | 408 |
| Verified with a helper | 27 |
| Compiled without a verified result | 1 |
| Blocked | 21,393 |
| Reader involved in blocker | 7,429 |
| Exact SIGNALS-ERROR helper mentioned | 2,801 |
| Both | 700 |

The union is 9,530. An earlier substring search counted related helper names too. Exact membership and a set intersection remove both sources of double counting. A case requiring reader support can also require conditions or a library function. The union measures exposure, not future passes. Integrate the original [ANSI suite](https://github.com/sbcl/ansi-test) by pinned revision and per-case outcome. Keep translated ABI tests separate. Record exclusions and disagreements using the original source identity.

## Architecture and ownership

```text
trusted source stream       compiled unit (future)
        |                         |
 read one occurrence       relocate names and data
        |                         |
        v                         |
 expand in lexical environment    |
        |                         |
 resolve -> Core -> capture plans |
              |                   |
              +--> bytecode ------+--> runtime calls
              |                          |
              +--> specialized IR        | values, transfers
                   -> Mid / native ------+
                                         |
         World <-------------------------+
         packages, cells, roots, heap, live closures
```

A direct tree evaluator would be the smallest way to exercise the reader. It would also inherit host call depth and hide the instruction boundary at which a debugger, collector or transfer mechanism can inspect a frame. Compile to bytecode first so these boundaries can be verified independently of a machine target. Compare with native code only after this execution contract has real users.

The reader returns both an object and an occurrence. Two occurrences of X may refer to one symbol but have different source ranges. The expander must be able to introduce objects without textual offsets. The resolver assigns lexical identities before lowering. Core retains multiple values, nonlocal exits, optional and keyword defaults, captures and dynamic bindings. A backend can implement these operations with explicit frames, or lower the subset whose assumptions it can justify to efficient native code.

Use `tk.graph(name).node(...)` for computations with declared dependencies. A graph can provide `stages().get(key).doc(...)` and `stages().describe()` for tools. Do not hide reading the next form, installing a definition or changing a readtable in a cached stage. A compiler graph should be scoped to one compilation with its assumptions explicit. Read [the graph implementation](../../../../../../packages/toolkit/src/stages.ts) before extending it. Resolution needs a lexical environment. Execution needs a dynamic environment. A stage graph does not substitute for either.

```text
process(stream, session):
    while occurrence = read_one(stream, session.world):
        with occurrence rooted:
            for unit in process_top_level(occurrence, phase):
                core = resolve_and_verify(unit, lexical_environment)
                executable = lower(core, selected_backend)
                perform_required_effects(executable, phase, session)
    release stream temporaries
```

The initial evaluator processes a single form per iteration. Later `process_top_level` handles top-level PROGN, EVAL-WHEN and macro expansion in their specified contexts. The [file compiler rules](https://www.lispworks.com/documentation/HyperSpec/Body/03_bca.htm) determine when the compiler must see a definition. Reading the entire input before execution fails when an earlier form changes how the next token is read.

### Interfaces for the first implementation

| Ticket | Implementation and invariant | Reproduction |
|---|---|---|
| 007 | `world/world.ts` gives each package mapping a stable symbol and each definition its own cell version | Export through two packages and replace one function while retaining its old value |
| 008 | `world/heap.ts` traces registered roots and strong fields through stable i64 handles | Move shared cyclic data, collect with weak references and check the verifier |
| 009 | `world/reader.ts`, `readtable.ts` and `printer.ts` preserve object identity, source ranges and programmable syntax | Read escaped symbols and cyclic objects, print, read again and check sharing |
| 010 | `world/resolve.ts`, `core.ts` and `analyze.ts` assign lexical IDs, demands for values and captures | Inspect a grandchild closure and reject an invalid capture plan |
| 011 | Bytecode, explicit frames and a session implement one persistent calling convention | Run the counter, exits across cleanup forms, defaults, recursion and collection |
| RET1 | `world/bytecode.ts` selects indirection from assignment, capture and recursive initialization | Compare direct, captured and escaped local functions with recursive definitions |
| RET2 | `world/numeric.ts` attaches an optional Mid graph to the same Core and checks dependencies at the call | Run a bounded polynomial on native and WebAssembly, change a primitive, then restore its function cell |

Paths in this table are relative to `apps/common-lisp/src`. The [ticket index](../index.md) links each implementation guide. Use `World.packages().describe()` for canonical membership and `World.package(name)` for nicknames. The public toolkit `Collection` constructor now serves this registry as well as definition views. `Heap.scope` limits temporary roots to a synchronous call. Use `World.retain` for a value kept by the host beyond it. A core program containing literal handles needs the original occurrence or another live owner until it has been materialized as executable data.

## First milestone observations

Run `npm run -s repl -w apps/common-lisp < apps/common-lisp/examples/counter.lisp` in the repository root. The CLI prints the name returned by each definition, the first result 11, the redefined function's name, then 16 and 5 on separate lines. In `apps/common-lisp/test/session.test.ts` the same computation includes explicit collection between submissions. The test also collects before allocations. The difference matters because an ordinary run can leave an object accessible accidentally until the heap fills.

### Three measurements with different denominators

| Question | Evidence | Interpretation |
|---|---|---|
| Can the reader recover the encoded graph? | 21,181 of 21,829 registered expressions read, printed and read back with matching identity relationships | The [reader study](../../CTK-CL-009--common-lisp-reader-and-printer/sources/registry.json) uses original source when established and an SBCL rendering otherwise. It does not run the bodies. |
| Can the VM reproduce the selected observations? | 766 of 800 reviewed expressions matched, including 34 matches using specialized helpers | The [execution study](../../CTK-CL-011--common-lisp-execution-and-interactive-evaluation/sources/vm-fixed-set.tsv) checks original forms against SBCL. The selection deliberately includes the 435 previous successes. |
| How does an alternate representation affect the work? | Direct, captured and escaped FLET each allocate one fewer cell. Only the escaping example changes movement, from eleven to nine words. | The [storage study](../../CTK-CL-RET1--review-lisp-runtime-and-compiler-boundaries/sources/after.txt) includes five controls with unchanged allocation counts. It measures no elapsed time. |

A regression is the loss of a particular previously verified observation. The first live VM comparison found that INCF and DECF read the old value too early when their delta expression itself updated the same variable. Commit `5241d02` fixed the ordering and added tests. Keep the per-name record even when the aggregate rises.

Twenty-four of the selected forms were refused during compilation. Twelve involve declarations, six require a symbol in the current implementation and six involve unsupported places. The ten remaining failures require MAPCAR, COPY-TREE, THE, SYMBOL-FUNCTION or ASSERT. Treat each label as the first obstacle encountered. A second missing feature can appear after the first becomes available. This evidence gives CL-012 concrete examples for expansion, declarations and places. Preserve CL-013 as a separate control-flow task. The larger registry has 2,801 exact SIGNALS-ERROR helper references.

### What stays shared

The ordered `Collection` API in the toolkit already supports named inspection of rules and operations. Exporting it allowed the world to present a package registry without implementing another selector. The scalar runner also has two Lisp clients. Both the closed ABI and the optional numeric backend use signed i64 packets. The host checks parameter and result signatures against the module and keeps i64 values as bigint. In contrast, Lisp keyword matching, guarded arithmetic and recursive closure initialization depend on the language or the bytecode convention. They remain local.

A first numerical experiment used `mid.baseline` and `mid.standard` on fresh programs. A repeated multiplication fell from four operations including return to three through `function/initial-gvn`. Explicit LET sharing produced three in either plan. The [held-out comparison](../../CTK-CL-RET2--review-lisp-optimization-and-toolkit-reuse/sources/ablation-summary.txt) shows why a client should test its chosen plan on different code. Keeping only the two leaf transformations observed to change the original 22 definitions left `(- (* x y) (* x y))` at 61 WebAssembly bytes. Adding a later simplification yielded 53 bytes. The bytecode VM and eight combinations of target and plan agreed with SBCL on 3,600 generated calls apiece. Keep pass observation configurable. The number of changed steps gives no estimate of compilation cost or execution time.

## Later implementation sequence and acceptance evidence

The following entries are work reservations. Each new design begins by reproducing the previous measurement, then records a decision, API, applicable domain and verification plan before code changes. Split or reorder entries when an experiment exposes a dependency.

### CL-012. Expansion and phases

Implement lexical macro environments, ordinary and destructuring macro lambda lists, backquote, symbol macros, declarations, generalized places and compiler macros. Execute macro functions in the same runtime used for user programs. Begin with a source macro that expands into a closure. Make its definition available to a subsequent top-level form and compare evaluation with compiling a file into a sequence of in-memory units and loading them in a new session. CL-017 owns the portable artifact and system loader. A fixed collection of syntax rewrites suffices for bootstrap constructs only. Add a trace with original and generated occurrences so a debugger can explain the expansion.

### CL-013. Conditions, restarts and inspection

A condition is an object describing a situation. A handler is a dynamically installed function. A restart is an available recovery operation. Reuse the dynamic control records tested by UNWIND-PROTECT. Demonstrate a handler that runs before the signaling frame is unwound and chooses a restart. A host exception that has already destroyed the frame cannot implement [handler invocation](https://www.lispworks.com/documentation/HyperSpec/Body/09_ad.htm). Add source-aware frames, an interactive debugger and noninteractive policy for batch runs. Reclassify SIGNALS-ERROR cases with actual conditions.

### CL-014. Data and standard library

Extend the numeric storage to arithmetic and coercion, rounding and complex results. Define array storage, displacement, fill pointers, strings, characters, hash tables, pathname semantics and stream protocols. Move library algorithms to Lisp where the bootstrap set permits. Inventory primitives still required by the runtime. Work from one protocol at a time and compare generated inputs with a reference implementation. Preserve identity and mutation across views of the same array. Isolate implementation-defined choices in the report.

### CL-015. Classes and generic functions

Model classes, effective slots, method specificity, method combinations and generic dispatch. Initialize instances, redefine a class and access an older instance. Check [instance updating](https://www.lispworks.com/documentation/HyperSpec/Body/04_cf.htm) before optimizing layout. Start with a direct method search, then measure whether a cache keyed by method and class revisions pays for itself. Separate the ANSI protocol from any additional metaobject protocol. Integrate conditions with the class representation.

### CL-016 and follow-up review. General native calls

Start from the same verified Core. Compare direct bytecode execution with lowering selected functions through a Lisp-specific representation to Mid. Represent checks, live references, possible effects and result counts explicitly. Inspect `packages/mid/src/opt/gcroots.ts` and `apps/scheme/src/heap.ts`. The Scheme collector updates generated roots. A host-held stable handle uses different indirection. Resolve this difference at the calling convention. The RET2 pilot proved the scalar interface in `packages/run/src/native/instance.ts`. Native functions accessing moving data will also need a convention for publishing roots and retrieving values after a collection.

For one workload, compile both general and guarded code. Mutate a function cell, take a guard failure and compare all resulting values and effects. Record compilation work, runtime and size alongside correctness. The follow-up review should compare the conventions required by Lisp and Scheme before proposing a shared implementation. An optimization with no effect on one program can matter on another. Keep the measurement per pass and per workload.

### CL-017 and CL-018. System loading and qualification

Design a versioned compiled file format with relocation, literal graph reconstruction, package resolution, load-time evaluation and stale dependency checks. A dump of heap addresses cannot reconstruct [compiled literals](https://www.lispworks.com/documentation/HyperSpec/Body/03_bd.htm) in another process. Exercise [ASDF](https://asdf.common-lisp.dev/asdf.html) on pinned systems and track the dependencies they introduce. Plan foreign calls, callbacks, root ownership, saved images and platform integration from concrete clients. Measure cold startup and repeated loads.

Qualify long-running workloads, debugger usability, resource exhaustion, supported platforms, reproducible builds and upgrades. Record security boundaries for source evaluation and loading. Include failure injection, long-lived process memory measurements, real application builds and every unresolved conformance difference. An industrial release needs a support matrix and a repeatable release process. Passing unit tests alone leaves those questions open.

## How to revise the roadmap

1. Record a counterexample or measured cost in a ticket's `sources/`. Keep its reproducer in `scripts/` and its test in the owning package.
2. Name the simplest implementation and the more ambitious alternative. Identify the data each needs and the behavior they must preserve. Change one variable per comparison.
3. Use Gate for correctness. Begin with `npm run -s gate -- plan test --base 6c90fb0`. Select reached suites for focused experiments, then request a checkpoint on both hosts. Use the timing service for performance claims. Log exact revisions, target, modes, counts and failures. Read `tools/gate/docs/user-guide.md` chapters 1 and 8.
4. Decide whether to keep, remove or move the mechanism. A concrete second client and matching semantics justify a toolkit abstraction. A single Lisp-specific policy stays with Lisp. Record the choice in the index with links to the superseding evidence.
5. Refresh the dependent design before starting the next ticket, deliver it to reMarkable, maintain the diary and publish a separate deep dive in go-go-parc after qualification.

## Later

- Concurrent execution awaits a decision on dynamic state, safepoints and synchronization of redefinition.
- Non-ANSI extensions require an explicit client, platform contract and their own qualification.
- Deployment of untrusted programs requires an isolation boundary independent of the Lisp runtime.
