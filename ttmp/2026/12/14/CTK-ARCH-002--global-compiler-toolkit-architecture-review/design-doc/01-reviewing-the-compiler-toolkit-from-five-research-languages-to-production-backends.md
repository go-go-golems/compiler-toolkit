---
Title: Reviewing the compiler toolkit from five research languages to production backends
Ticket: CTK-ARCH-002
Status: active
Topics:
    - tooling
    - testing
DocType: design-doc
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://apps/typed/src/passes/pipelines.ts
      Note: Catalog and named pass policies
    - Path: repo://packages/backend/src/compile.ts
      Note: Native preparation and target options
    - Path: repo://packages/mid/src/opt/pipeline.ts
      Note: Mid optimization strategy
    - Path: repo://packages/toolkit/src/replay.ts
      Note: Prefix retention and pass identity
    - Path: repo://packages/toolkit/src/stages.ts
      Note: Stage invalidation and editable inputs
    - Path: repo://ttmp/2026/12/14/CTK-ARCH-002--global-compiler-toolkit-architecture-review/scripts/05-routes.mjs
      Note: Direct execution and two shared Mid outputs
ExternalSources: []
Summary: A code and experiment based review of ownership, invalidation and compiler architecture at 6e5cf36.
LastUpdated: 2026-12-14T10:23:48.896027165-05:00
WhatFor: Decide which compiler mechanisms to share and how to check their soundness.
WhenToUse: When onboarding, reviewing a compiler change or considering a toolkit extension.
---

# Reviewing the compiler toolkit from five research languages to production backends

**CTK-ARCH-002 · Architecture review · 14 December 2026**  
Source revision `6e5cf36`. All source paths start at the repository root. Paths beginning with `scripts/` or `sources/` belong to this ticket.

## 1. What this review decides

Consider an editor that lets a programmer change the cost model of a query. The SQL text, table definitions and logical rewrites remain valid. Which functions should run again? Who owns the previous logical plan? How can a reviewer establish that running fewer functions still returns the right rows?

These three questions recur across this repository. They concern **dependency, ownership and evidence**. A compiler architecture is useful when the author of a new compiler can answer them locally. The strongest design in this tree is a small set of mechanisms with different responsibilities. A stage describes what to compute. A pass describes how to change a representation. An analysis derives facts about one revision. A verifier checks a particular invariant. The application gives those operations meaning.

**Recommendation.** Keep the existing core. Make the inputs that people actually edit explicit in each application. Audit the loss of static types at instruction selection. Document the existing shared SSA builder. Add a small read-only graph description only if the Workbench needs to show declared dependencies in multiple compilers. The research results justify better use of the current abstractions before any new execution framework.

### Domain and evidence

This review covers the tracked npm workspaces at the stated revision. It examines valid programs in each application's implemented language, synchronous stage graphs with distinct node names and acyclic dependencies, and optimizations on stable inputs owned by one compilation. The executable examples use the exact finite fixtures in chapters 6 and 8. For recursive logic programs, the observable result can be a bounded prefix. The native examples refer to the repository's supported x86-64 and AArch64 paths. The review makes no claim of arbitrary Scheme, SQL, JavaScript, Halide or miniKanren compatibility.

Three kinds of evidence appear here.

- **Source inspection** establishes contracts and identifies places where an obligation falls on the caller. A type cast alone establishes no miscompilation.
- **New observations** count stage callbacks, executed passes and returned values. These are reproducible diagnostics, without timing or a new conformance verdict.
- **Prior measurements** come from named tickets and Gate runs. Their inputs, revisions and measurement boundaries matter. Proposed changes appear explicitly as proposals.

Read chapters 2 and 3 with the repository open. Then follow one production route in chapter 4 and one study in chapter 5. Chapter 6 can be reproduced without running a native program. Chapter 7 evaluates design changes. Chapter 8 shows how to start a compiler. Chapter 9 gives a review procedure.

## 2. Locate the parts of a compiler

An intermediate representation (IR) is a data model for a program at some point in compilation. A source parser might preserve spelling and locations. A logical query plan records which rows to select. A machine IR records operations and register constraints. Each makes certain transformations easy to state. Converting between representations is called *lowering* when the destination commits to more implementation detail.

A compiler in this repository can end in a scanner function, a search procedure, an executable query, an image kernel or machine code. The toolkit supports these routes independently.

```text
                      application
          parse, bind, define meaning, choose policy
                         |
             +-----------+------------+
             |                        |
     ordinary host data       IR, functions, values
     tables, trees, plans     blocks, uses, effects
             |                        |
       graph algorithms        passes and lowering
             |                        |
     scan / search / eval      +------+----------+
                               |                 |
                          app target        MidProgram
                          e.g. CUDA              |
                                      +----------+-------+
                                      |                  |
                                  native backend     JVM backend
                                      |
                                 host execution

 StageGraph can coordinate any of these paths.
 Instruments observe work. Workbench presents observations.
```

The diagram shows data flow. The package dependency arrows run in a different direction. For example, the runtime package imports the backend to compile a program, while the backend does not import the runtime.

### The seven packages

`scripts/01-map.py` read 25 direct child manifests and found 62 internal edges in their `dependencies` fields. All 18 apps declare the toolkit. Seven apps declare it as their only internal dependency. Declarations tell us what is available to a workspace. They cannot establish whether every dependency is used, whether a code path is hot or whether two clients implement the same concept.

| Under `packages/` | Responsibility and reading entry |
|---|---|
| `toolkit` | Public construction, transformation, analysis and instrumentation APIs in `src/index.ts`. Algorithms in `src/std/`. |
| `mid` | Shared typed operations, control flow, signatures and module layout. Begin at `src/program.ts` and `src/verify.ts`. |
| `backend` | Legalization, optimization and target selection. Start at `src/compile.ts`. See also the separate RV32 selector. |
| `run` | Host, linking and execution services. Follow `src/run/native.ts` into `src/native/build.ts`. |
| `rv32` | RISC-V instruction, image, decoding and emulation support. See `src/isa.ts` and `src/image.ts`. |
| `jvm` | Java class output from Mid. See `src/index.ts` and `src/classfile.ts`. |
| `workbench` | Compiler inspection protocol, snapshots and UI infrastructure. Start at `src/adapter.ts` and `src/experiment.ts`. |

The toolkit is the dependency-free, published package. Its source must also run in QuickJS. Host APIs, filesystem access, launching a process and browser objects belong above this boundary. The repository uses erasable TypeScript. Inside an app, import the toolkit through `@go-go-golems/compiler-toolkit`. The workspace source condition resolves the matching source revision.

### The eighteen applications

The following groups are reading routes. The inventory in `sources/workspaces.json` contains the precise direct edges.

- **Shared native paths.** `apps/c` compiles C and handles linking. `apps/wasm` decodes and validates binary modules before translating them to Mid. `apps/js` builds a specialized JavaScript pipeline. `apps/qjs` compiles QuickJS using the C compiler and specializes interpreter code. The two JavaScript routes start with different representations.
- **Other language frontends.** `apps/common-lisp` and `apps/scheme` constrain binding, calls and runtime representation. `apps/elixir` has a sequential Ex IR. `apps/jvm` imports a verified integer bytecode subset. `apps/scx` translates a scheduling policy through Mid and generated C to eBPF.
- **Independent targets and optimizers.** `apps/gb/compiler/compile.ts` translates a ROM region through high-level and machine IRs to RV32. `apps/typed` uses a configurable optimizer and its own RV32 path. `apps/tensor` schedules tensor expressions and emits CUDA. `apps/query` chooses physical plans and executes them.
- **Additional research implementations.** `apps/automata` produces finite-state scanners, `apps/minikanren` specializes relational search, `apps/halide` schedules image computation and `apps/egraph` searches equivalent expressions. The fifth research implementation is part of the existing Scheme compiler.
- **Interactive inspection.** `apps/workbench` integrates concrete compilers with the reusable Workbench package. Read `apps/workbench/src/worker.ts` alongside its `js/` and `typed/` directories.

A useful first design decision is whether the dominant operation is following control flow, traversing a syntax tree, looking up a table entry or rewriting a value. Use a toolkit IR when its operations and invariants help. An ordinary typed record plus a graph view is sufficient for many language-specific algorithms.

## 3. The shared contracts

### 3.1 Distinguish the graphs

| Graph | Meaning of an edge | Correct question |
|---|---|---|
| Stage dependencies | A calculation reads another result | Which calculations must run after an edit? |
| Control-flow graph (CFG) | A terminator can transfer execution to a block | Can execution reach this use without its definition? |
| Data dependencies | A value consumes another value | Which users must change when a definition is replaced? |
| Call graph | A procedure may call another | Which procedures participate in recursion? |
| Equivalence classes | A parent expression references classes of equivalent children | Which representative minimizes the chosen cost? |

`tk.graph(name)` builds the first kind. `tk.view.graph({nodes, entry, succ})` lets standard algorithms visit existing data. A recursive call graph can contain cycles even when every stage of the compiler that constructs it is acyclic. Applying a stage scheduler to the call graph would confuse compilation order with program behavior.

### 3.2 Demand, versions and ownership

Study `packages/toolkit/src/stages.ts`. Each `node` adds a name and result type to the graph's TypeScript type. A dependency tuple determines the callback's argument types in order. A call to `get` requests a result. A stage keeps its last value, a version, the dependency versions it observed and a count of completed computations.

```text
ensure(node):
    for parent in node.dependencies:
        ensure(parent)
    if node.hasAssignedValue: return
    versions = versionsOf(node.dependencies)
    if node.hasResult and versions == node.seen: return
    node.value = compute(valuesOf(node.dependencies))
    node.version += 1
    node.runs += 1
    node.seen = versions
```

This pseudocode omits instrumentation. The order matters. Even an assigned intermediate node has its dependencies visited first. A cache hit saves a calculation but may still involve walking dependency paths. `runs(name)` counts callback evaluations, so it cannot measure that traversal cost.

- `set(name, value)` supplies a fixed value and advances the version. The producer does not run for this assignment. Downstream recomputation happens on demand.
- `invalidate(name)` releases the assignment and cached result. The next demand invokes the original producer. If the producer closes over an initial option, that option is again relevant.
- `names` lists nodes and `stageNamed(name)` accesses documentation. The stored dependency arrays and version fields are implementation details.

The graph cannot detect an edit to an object through another reference. Treat a published stage result as borrowed. If a consumer applies a mutating pass, first make a private copy. A clone of an IR does not establish ownership of every mutable object in an application side table. Decide which tables need copying or recomputation.

### 3.3 Build and transform an IR

Read `packages/toolkit/src/ir.ts`, `function.ts`, `value.ts` and `frag.ts` together. `tk.ir(name)` declares an operation vocabulary. `.op` adds an operation with its operand and attribute contract. A fragment groups reusable operations or builder behavior. `ModuleOf<typeof IR>` and `ValueOf<typeof IR>` preserve the declared vocabulary in client type annotations.

A module contains functions. A function may have basic blocks. A block contains ordered operations and ends in a terminator that determines its successors. Operands connect definitions to uses. In single static assignment (SSA) form each value has one definition. A definition *dominates* an ordinary use when every entry path to that use passes through the definition first. An incoming value at a join must be available on its own incoming path.

```text
            entry
           /     \
     left          right
     x = 5         x = 8
       |             |
       +-- join(x) --+
               |
          return x + 1
```

The block parameter represents the selected incoming value. It is not an arbitrary choice between constants. A frontend using `tk.std.ssaBuilder(builder, policy)` supplies `initial` and `parameter`. It records definitions with `writeVar`, asks for the reaching definition with `readVar`, records outgoing edges with `edgesOut` and calls `seal` when the incoming edges are known. At a loop header a read can precede discovery of the back edge. The builder defers completing the parameter until sealing, and `resolve` follows a parameter eliminated as trivial.

The algorithm is in `packages/toolkit/src/std/ssa.ts`. Compare the register and accumulator policy in `apps/js/src/translate.ts` with `SsaBuilder` in `packages/mid/src/ssa.ts`. These two consumers share the algorithm while preserving their own initial values and types. This is the clearest existing example of a successful extraction.

### 3.4 Passes, analyses and correctness

A pass changes a program or inspects it at a defined point. `tk.rules(name, ir)` describes pattern-directed transformations. `tk.pass(name)` supports general code. `tk.pipeline` describes an ordered plan. `tk.seq`, `tk.when`, `tk.ifChanged` and `tk.fixpoint` express composition and iteration. A fixed point requires a reason for convergence. Two individually valid rewrites can alternate forever. A compiler author must choose an orientation, a decreasing measure or an explicit search budget.

`tk.analysis(name, compute, options)` and `fn.get(analysis)` cache facts for a function. The default revision tracks IR edits. `{on: 'cfg'}` uses the control-flow revision. Reachability may depend only on edges. Whether an addition overflows also depends on its operands. Replacing an arithmetic operand can leave every edge intact while invalidating the overflow fact. Reviewers should ask for the smallest change that invalidates each fact. Use supported mutation methods so use lists and revisions follow the change.

`tk.std.verifySSA` checks structure including terminator placement, relevant use links and dominance in functions. It skips expression graphs. `verifyMid` adds checks for Mid types, frames and facts. Neither can determine whether a transformation preserved the result of a user's program. A well-typed change from addition to subtraction illustrates the gap. Pair structural checks with a semantic comparison against a reference computation.

## 4. Follow three production routes

### 4.1 From a Wasm binary to a native program

Start in `apps/wasm/src/compile.ts`. The loader decodes a byte array, validates the module for the selected feature set and translates it to Mid. Validation is a real boundary because the input is external. Internal type annotations cannot validate binary data. The frontend must preserve the meaning of imports, control transfers, memory operations and traps.

```text
 bytes -> decode -> validate -> translate
                                   |
                         module + IR + features
                                   |
              +--------------------+-------------------+
              |                    |                   |
          roundTrip           compileMid          other consumer
          structure           legalize             owns its copy
          and encode          optimize
                              select target ops
                              allocate and emit
                                   |
                           native host and runtime
```

`MidProgram` pairs a module description with the actual IR and enabled features. It can also carry a profile layout. A caller constructing a new program can start with `mid.program(options)`. `ProgramBuilder` interns function signatures, numbers imports before local declarations and tracks table entries. The frontend still owns source symbols and its memory layout. `packages/mid/src/control.ts` supplies structured control helpers. A function index in the module and the corresponding function in the IR must continue to agree after linking.

There are two important ownership conventions.

1. `compileWasm(bytes, opts)` makes fresh IR and passes it into `compileMid(module, ir, opts, times)`. In `packages/backend/src/compile.ts` the backend applies transformations directly to that IR. For example, overflow predicates can survive to an x64 branch while AArch64 expands them. Target policy belongs here because the available instructions differ.
2. `compileNative(prog, so, dir)` in `packages/run/src/run/native.ts` clones the IR before compiling a shared object. `runNative(host, so, args, opts)` invokes a host. A session that needs two outputs from one program must preserve its shared input in the same way.

The simplest alternative is to let every consumer mutate the original. That works for a one-use batch compiler. It makes two target requests order-dependent when they share a graph result. Clone at the consuming boundary of each destructive path. Do not clone read-only inspections by default.

For review, select one operation and trace its types and effects through `packages/mid/src/ir.ts`, `packages/backend/src/x64/select.ts` and `packages/backend/src/a64/select.ts`. If the instruction can trap, check whether a proposed rewrite changes when it executes. Assembly can differ while observable behavior agrees.

### 4.2 JavaScript and Typed experiments

`apps/js/src/whole/session.ts` builds a graph with `jsCompilation(source, frontend, inspect)`. Ign represents the frontend result. A profile records information observed while training. The specialized plan contains representation choices, guards and paths for falling back when assumptions fail. The optimizer uses this plan to produce optimized typed JavaScript (TJS). Linking needs the original Ign as well as the optimized result.

```text
 source --> ign -------------------------------> linked
             |                                    ^
 training -->profile                              |
             |                                    |
 ign ------> specialized --> optimizer            |
                                |                 |
 settings ------------------> experiment --> optimized
```

A settings edit can reuse the specialized plan. A training edit can alter the plan even if the source text stays the same. Recording a profile executes trusted input. An inspection action that merely lists stages should never request training as a side effect. Code that edits the linked Mid IR needs a private copy. Read `apps/js/src/whole/optimize.ts` and `apps/js/src/lower.ts` to see how optimization and representation transfer are separated.

The Typed app makes an additional distinction. `apps/typed/src/compiler.ts` constructs `r0` from a project. The `optimizer` stage creates a function that owns replay state for that particular `r0`. The `optimized` stage calls the function with a pipeline. A pipeline edit reruns `optimized` even when the owner is reused.

```text
 project -> r0 -> optimizer owner ----+
                                      v
 pipeline -----------------------> optimized
                                      |
                          RV32 -> machine -> image
```

`tk.replay(input, options)` in `packages/toolkit/src/replay.ts` reuses work inside this last calculation. A pipeline can contain two passes named `fold`. A slot identifies which occurrence is meant. A pass object identifies the implementation being replayed. Matching the name alone would allow evidence from a different occurrence or configuration.

```text
prefix = longest initial sequence with
         same pass objects and same slots
start = latest eligible saved boundary in prefix
work = privateCopy(checkpoint(start) or input)
for each enabled step between start and stop:
    run once, collecting immutable observations
    if retention requests this boundary:
        save work
        work = privateCopy(work)
return work and the reused and executed counts
```

- `run(plan, {slots, stop, keep})` accepts stable distinct slot names. `stop` counts enabled steps. By default the toolkit retains the final boundary. A numeric `keep` selects a boundary. `'all'` keeps every boundary. Zero keeps no positive boundary.
- `copy` must include mutable side data when a normal module clone is insufficient. `capture` must call the supplied run operation once synchronously. Return durable facts, never references into the module being edited.
- `apps/typed/src/passes/pipelines.ts` chooses all boundaries for interactive use by default and zero for batch optimization. A pass whose closed-over settings change without its identity changing can invalidate the reuse argument. Reconstruct the configured pass or the owner when its effective inputs change.

The simplest batch solution is to run all steps. Retention has a cost in copying and memory. In the earlier CTK-ARCH-001 study, Gate `r4864` hit the existing 8 GiB heap limit on Acorn self-parse during the fresh sequence. The failing stage was unknown. Gate `r4892` used smaller React training input and avoided approximately eight seconds of frontend and profile work on an edit. Edited compilation plus Wasm execution still took 85.746 seconds. These runs support per-input reuse and precise workload descriptions. They establish no memory bound for a global cache.

### 4.3 Query, lowering and the limits of a common traversal

`apps/query/src/compile.ts` builds a logical module after parsing and binding. The binder resolves columns against the catalog. Rewrites normalize expressions, push selections, prune columns and remove redundant distinct operations. A private copy is used for the next transformation. The strategy chooses a plan and the physical lowering materializes operator choices and required sorts.

`tk.choose` compares alternatives. The Query optimizer can reorder joins and plan operators, preserve syntactic join order while planning operators, or use a naive nested-loop and sort strategy. The cost can be an estimate or counted work on a seeded sample database. The choice can be per function or for the module. A plan can score well on sample data and poorly on real data. Neither score is a proof that the rows are correct.

`tk.lower(from, to, name)` in `packages/toolkit/src/lower.ts` visits source operations with their already lowered arguments. A case receives the source value, target builder, lowered operands and block map. It can emit several operations and supply a resulting value for dependent users. The traversal records origins. See `apps/query/src/lower.ts` for a good fit.

Two cases explain why a universal lowering API would be premature.

- `apps/tensor/src/cuda.ts` emits a loop header before the body. A fused expression may appear at multiple emission sites. A traversal driven by already completed operands does not provide the needed surrounding loop context.
- `apps/js/src/lower.ts` and `apps/js/src/lower-ops.ts` handle checked operations, side exits and runtime calls. The compiler must know which values survive a failed speculation. A default map from a source value to a target value cannot decide that.

Use local control flow and `tk.stage` around bespoke emission. Consider a shared traversal only when another implementation needs the same order, result cardinality and origin rules.

### 4.4 What a human reviewer can observe

`tk.instrument` scopes observations. `tk.stage` gives a name to work outside a pass. The Workbench has a separate protocol for storing what happened. A `CompileTrace` contains aggregated `Stage` entries and per-function `FnStep` records. A changed function can carry an `IRSnapshot` with lines, block successors and value lineage. `ValueId` is meaningful across snapshots of one compile. It is unsuitable as a permanent identifier across independent compiles.

In `packages/workbench/src/experiment.ts`, `PassOccurrence` distinguishes executed, reused and disabled steps. `Decision` can name an occurrence, function, outcome, reason, values and scalar facts. A useful range-fold observation would say which range was proved, which operation changed and why the optimization was accepted or declined. The worker owns executable checkpoints. The page receives data it can display.

This supplies four distinct answers to “why did this result change?”

- Stage dependencies identify the declared inputs.
- Revision and replay rules identify the computations that could be reused.
- Origins and snapshots identify where a produced value came from.
- Domain facts and semantic comparisons justify replacing a computation. Origin history alone cannot establish equivalence.

## 5. What the five research implementations establish

### 5.1 Automata — the observable output defines equivalence

A regular expression here describes a language over a finite alphabet of token strings. A nondeterministic finite automaton (NFA) can follow several transitions, including transitions that consume no input. A deterministic automaton (DFA) records the set of active NFA states as one state. A lexer needs a further fact at each accepting state, the winning rule.

```text
ordered patterns -> NFA with one exit per rule
                         |
alphabet ------------> subsets -> DFA + winner per state
                                    |
                       partition by acceptance and winner
                                    |
                       refine by successor groups
                                    |
names -------------------------> scanner -> token spans
```

`apps/automata/src/regex.ts` constructs the alternatives. In `lexer.ts`, the first reachable rule exit in rule order wins a tie. The scanner continues after acceptance and remembers the most recent winner. This implements longest match, then rule priority. Spans use indexes into the token array with an exclusive end. The scanner requires consuming rules.

Suppose `a` returns a keyword and `b` an identifier. Both final states accept and can have identical outgoing transitions. A Boolean language minimizer could merge them and silently change token names. `minimize(dfa, outputs)` in `apps/automata/src/table.ts` seeds partitions with the observable output before refining by successors. This invariant belongs in the lexer and table code. A generic CFG simplifier has no rule-priority contract.

**Review exercise.** Use the input `a a a` and rules `a`, `aa`, `a`. Check both spans and both names, then rename the first rule. Chapter 6 measures the extra work caused by storing labels with patterns.

### 5.2 Scheme — verify each language boundary

A nanopass is a transformation small enough to state both the source and destination grammar. The Scheme experiment uses a shared Core syntax tree and a checked wrapper for each accepted subset. It does not require four separate implementations of the Scheme runtime.

```text
read -> expand -> L0 -> L1 -> L2 -> L3
                  |     |     |     |
                  +-----+-----+-----+
                            |
                   ordinary Core lowering
```

In `apps/scheme/src/nanopass/pipeline.ts` the stages are explicit. `languages.ts` checks canonical bindings, declaration ownership, scope and stage restrictions. `walk.ts` traverses the tree. `passes.ts` implements the transformations.

- **L0** checks the expanded Core, including initializers and procedure bodies.
- **L1** flattens nested sequences and collapses single-item sequences.
- **L2** names nonatomic conditional tests with fresh bindings.
- **L3** names operands while preserving the order in which values are read.

The hard case is a call where an earlier operand reads a variable and a later operand mutates it. Moving a simple read past the mutation changes the result. The implementation captures the operands in order in a nonrecursive binding group. The operator itself needs similar care. An immutable known callee can be read again, whereas a mutable operator must be captured before evaluating arguments. Introducing an unnecessary temporary for a stable target can also make a direct call appear to escape.

`apps/scheme/src/calls.ts` supplies `planCalls` to identify known targets. The CTK-REPRO-001 post-GC probe in `sources/integration-gc.json` of that ticket recorded 258 known targets, 49 omitted entries and 8,629 Mid values on each route. This is a diagnostic for one probe. Separately, that ticket records 1,240 unique passing events in the Chibi table from 1,106 enclosing forms. Counting forms as test events or treating equal IR sizes as a correctness verdict would each give the wrong interpretation.

**Decision.** Keep the grammar checks with Scheme. The simplest alternative is to rely on a TypeScript stage tag alone. A tag cannot prove binding identity or evaluation order. A shared tree framework would need another language with the same traversal and binding requirements.

### 5.3 miniKanren — apply general algorithms to a different machine

A logic variable can be unbound. Unification attempts to make two terms agree by extending a substitution. An occurs check prevents a variable from being bound to a term containing itself. A ground term contains no unresolved variables. A goal can combine equality, fresh variables, conjunction, disjunction and calls to relations.

`apps/minikanren/src/compile.ts` builds a call graph for reachable rules. Strongly connected components (SCCs) identify recursion, including a self-call in a singleton component. Recursive calls retain procedure boundaries. In `execute.ts` a state includes an instruction position, substitution and optional frame. A frame maps procedure-local slots to fresh variables and records how to return.

```text
while active states or suspended calls exist:
    if active is empty:
        resume suspended calls in encounter order
    pop one active state
    on choice: schedule its alternatives
    on recursive call: suspend callee with fresh frame
    on return: continue in caller with resulting bindings
    on answer: project requested variables and record it
```

Waves prevent a recursive branch from continually taking precedence over another branch in the same finite wave. This is about scheduling search, independent of the order in which compilation stages run. For a recursive program with infinitely many answers, compare like limits and prefixes. An answer limit and an execution-step budget answer different questions.

`ground.ts` uses `tk.view.graph` and `tk.std.dataflow` to compute a conservative fact. Let `Open(p)` contain every slot that might still be unbound at program point `p`. At a join take the union of incoming sets. A slot absent from that union is definitely ground. Intersection would erase uncertainty whenever just one branch fixed the variable.

```text
                      +--> caller continuation
 call instruction ----+
                      +--> call record --> callee entry
                           rename arguments into formals
```

The call record is a second graph vertex. It lets the existing node transfer express an edge-specific operation. The continuation conservatively retains the caller's open slots. The callee needs a different numbering of variables. A ground argument can justify indexed table lookup or a cheaper unification check. See `tables.ts` and `unify.ts` in the same directory.

**Prior evidence.** CTK-MK-002 reports Gate `r6011` on the ten-interchange itinerary query. All runs returned the same 4,092 ordered answers. Candidate rows fell from 245,480 to 8,183 and occurs checks from 16,366 to 4,091. Peak pending states moved only from 1,026 to 1,025. This optimization reduces work within branches. Bounding the frontier remains a separate problem.

**Decision.** Keep the transfer and scheduler local. The extra vertex already expresses the edge transformation. Consider adding edge transfer to the shared solver only if a second analysis needs the same distinction and the expanded graph has a measurable cost.

### 5.4 Halide-style scheduling — separate values from storage

A stage defines a pixel from samples of earlier stages at known offsets. The algorithm describes which values to compute. The schedule specifies when to compute them and where an intermediate result lives. The planner works on the supported image pipelines and rectangular regions in `apps/halide/src/algorithm.ts`.

```text
 kernel -> algorithm ------+
               |           |
 shape ----> domain -------+--> plan ----> Mid
                             ^   |
 schedule -------------------+   +--> execute(plan, pixels)
```

Start from the output rectangle and propagate the required sample coordinates back to producers. The extra rows needed beyond the output band form the vertical halo. `schedulePlan` in `plan.ts` computes slots and groups of fills. An inlined stage uses no scratch slot. A stored intermediate needs a band plus its halo. A rolling schedule computes the initial rows, preserves live rows and fills newly required ones. A strip schedule also accounts for the last partial strip.

For a stored intermediate, scratch bytes equal stored rows times region width times bytes per element. Add these products for the simultaneously allocated intermediate slots. The result excludes input, output and host memory. A legal ring index alone is insufficient. The previous row occupying that slot must have had its last use.

`apps/halide/src/index.ts` contains a plan executor. `mid.ts` lowers the same plan into loops and memory operations. `native.ts` and `io.ts` connect the native path. Input buffers belong to executions. Shape, algorithm and placement belong to compilation. Review signed results, coordinate origins, element widths and transfer sizes together.

**Prior evidence.** CTK-HALIDE-002 records 227 comparisons with fixtures produced by Halide 21. The native timing is a separate observation from `r6011`. For a 640 by 480 directional filter, root storage used 2,460,160 scratch bytes. Rolling just P used three rows of 640 unsigned 16-bit values, or 3,840 bytes. The two root runs took 12.25 and 15.35 ms. Rolling P took 15.93 and 18.43 ms. Each interval included host startup and copying. Both configurations returned all 307,200 expected pixels.

**Decision.** Keep scheduling in the app and reuse Mid for execution. Always materializing full images is simpler when memory permits. The measured reduction justifies offering rolling storage. It does not justify making it the universal fastest default or attributing the timing difference to a particular instruction.

### 5.5 E-graphs — preserve alternatives until extraction

`apps/egraph/src/expr.ts` defines a pure signed 32-bit expression language with addition, multiplication, doubling and shifting. The language fixes arithmetic behavior. For example, doubling and a left shift by one give the same low 32 bits. Applying a similar equation to an effectful expression that could be evaluated twice would require additional reasoning.

A greedy rewrite replaces a matched expression immediately. An e-graph stores alternative expressions in equivalence classes. A node identifies an operation, optional payload and child classes. Congruence requires equivalent children under the same operation to produce equivalent parents. The class implementation in `classes.ts` canonicalizes references after unions.

```text
import expression
repeat:
    collect equation matches on current classes
    respect the match budget
    build right sides and union equivalent classes
    rebuild congruence
until neither node count nor merge count grows

best(class) = minimum over its nodes of
              local weight + sum(best(child))
```

`saturate.ts` reuses the toolkit's parsed patterns. Variables in this matcher denote equivalence classes. In `extract.ts` finite costs propagate from available children until choices stabilize. Positive integral weights make cyclic self-expansion unprofitable. Deterministic keys break ties. The recurrence measures tree cost. The emitter can share a selected class across uses, so machine instructions and tree cost need not agree. The returned `classOf` map connects output value IDs to classes.

**Decision.** Keep the equality engine separate from `tk.rules`. A common pattern syntax already serves both approaches. A greedy rule operates on a concrete value. An equation adds a possibility to a class. Treating either mechanism as a special case of the other would hide the different termination and evidence requirements. Record whether search stopped at its limit before discussing optimality.

## 6. Reproduce the architecture experiments

These experiments ask a narrow question. When an input changes, which computations run again and what remains observable? The fixtures exercise specific distinctions. The SQL sample has two grouping keys with unequal counts, the lexer has both a longest match and a tie, and the Typed pipeline repeats a pass name. None is a sample of typical user throughput.

### 6.1 Run the probes

Use a workspace at `6e5cf36` with its dependencies installed and the ticket directory present. The recorded Node version was 24.18.0. From the repository root, set `T` to the ticket directory. The commands print JSON to standard output. The retained files allow review without reproducing the environment.

```sh
cd ttmp/2026/12/14
T=$(pwd)/CTK-ARCH-002--global-compiler-toolkit-architecture-review
cd ../../../..
python3 "$T/scripts/01-map.py"
node --conditions=ctk-source "$T/scripts/02-policy.mjs"
node --conditions=ctk-source "$T/scripts/03-prefix.mjs"
node --conditions=ctk-source "$T/scripts/04-lexer.mjs"
```

The first script reads Git objects. The other probes import the working tree. The initial loading probe returned `7` from a one-node graph and exposed Query's `compiler`, `strategy` and `execute` as functions. The local installation lacked an e-graph package link. The probe uses the app's source entry point and keeps the toolkit package import unchanged.

### 6.2 Query policy and e-graph weights

The stock Query compiler captures options when the graph is built. That is a reasonable batch interface. For the experiment, I appended a second path to the stock graph. It reuses the production strategy and lowerer. Only the new result is demanded. The stock `chosen` and `physical` callbacks therefore have zero runs in the extended graph. Each baseline result comes from a separate fresh stock graph.

```text
source -> syntax -> logical -> rewritten
                       |           |
                       +-----+-----+
                             v
policy ------------------> ranked -> selected

ranked(m, original, policy):
    return clone(m).apply(strategy(original, policy))
selected(ranked):
    return lower(ranked)
```

The single query groups four generated rows by `k`, counts them and orders by `k`. The same sample database feeds both executions. The sequence includes a first demand, a cost change, a return to a previous choice and a new assignment with the same effective choice.

| Cumulative callback counts | Estimate | Work | Estimate again | Set estimate again |
|---|---:|---:|---:|---:|
| Fresh graphs, each prefix stage | 1 | 2 | 3 | 4 |
| Shared graph, each prefix stage | 1 | 1 | 1 | 1 |
| Shared ranking | 1 | 2 | 3 | 4 |
| Shared physical lowering | 1 | 2 | 3 | 4 |

Here the prefix consists of source, syntax, logical and rewritten. Summed over those stages, 16 calls became four. The new policy producer ran once. Counting all graph callbacks gives 24 for four fresh graphs and 13 for the extended graph. This excludes fixture setup, execution and the work performed *inside* a callback. For example, ranking by work can itself lower and execute candidates.

Each pair returned the ordered groups `(1, 1)` and `(2, 3)` and counted ten units of final execution work. Inspect `sources/policy.json`. These are agreement observations on one fixture. They establish neither that a different candidate won nor that joins would behave identically. Returning to a previous policy retrieves no historical plan. An equivalent write also caused recomputation. An editor that knows the policy has not changed can omit the redundant write.

The same script requests only `result` from `experiment('(add (twice x) 0)')` in the e-graph app.

| Observation | Search runs | Extraction runs | Expression |
|---|---:|---:|---|
| First demand | 1 | 1 | `(shift x)` |
| Set the weight of `twice` to 2 | 1 | 2 | `(shift x)` |
| Set match budget to zero | 2 | 3 | `(add (twice x) 0)` |
| Read again without writing | 2 | 3 | `(add (twice x) 0)` |

The weight edit penalizes an operation the selected tree already avoided. The result stays the same even though extraction ran. The zero budget prevents the first match. The final read shows how a repeated demand differs from assigning an equivalent input. The independent greedy stages never ran.

### 6.3 Typed replay

`scripts/03-prefix.mjs` uses the edit in `apps/typed/test/replay.test.ts` on the `constants` project. The O1 sequence has two occurrences of fold. Disabling slot `4:fold` leaves the first four steps intact. Restoring O1 changes the same boundary in the opposite direction. The last operation loads the `strength` project to test owner lifetime.

| Operation | Executed, keep zero | Executed, keep all | Reused, keep all |
|---|---:|---:|---:|
| First O1 | 8 | 8 | 0 |
| Disable second fold | 7 | 3 | 4 |
| Restore O1 | 8 | 4 | 4 |
| Replace the project | 8 | 8 | 0 |
| Total | 31 | 23 | 8 |

For both policies, `optimized` ran four times. The `r0` and `optimizer` callbacks each ran twice. Replay explains the difference of eight pass executions. Saving every boundary also copies modules. This probe did not measure those copies, resident memory or elapsed time. It recorded slots and counters in `sources/prefix.json`. For semantic checks, read the existing test's independent comparisons of programs, images and the retained input. This probe did not run that suite.

### 6.4 Lexer labels

`scripts/04-lexer.mjs` compares a stock rule replacement with an experimental representation. It uses the same lexer, gives each pattern a stable ordinal encoded as a name, then resolves ordinals to labels in a separate display stage. The input and rule order stay fixed. The first token remains `pair [0,2)`. The second changes from `short [2,3)` to `single [2,3)` in both routes. The duplicate last rule never wins.

| Stage | Stock runs before / after | Split runs before / after |
|---|---:|---:|
| NFA | 1 / 2 | 1 / 1 |
| DFA | 1 / 2 | 1 / 1 |
| Minimized table | 1 / 2 | 1 / 1 |
| Scanner construction | 1 / 2 | 1 / 1 |
| Display construction | absent | 1 / 2 |

These counters measure construction. Both routes still scan the input. The prototype materializes results and maps the labels for inspection. A production version should instead pass labels to the existing scanner constructor and preserve its generator. Reordering rules can change priority and must affect the automaton input. A change of display spelling alone cannot. See `sources/lexer.json`.

## 7. Architecture decisions and design proposals

### 7.1 Which layer owns a feature?

| Location | Put it here when | Examples in this tree |
|---|---|---|
| Toolkit core | It describes general construction, ownership or execution of transformations | IR vocabulary, stages, pass composition, replay, observation |
| Toolkit standard algorithms | Its assumptions can be stated in terms of graph, lattice or SSA operations | SCCs, dominators, dataflow, sealed-block variables |
| Shared packages | It commits to an execution model, target, host or inspection protocol | Mid signatures, native selection, JVM emission, Workbench traces |
| Application | Correctness depends on source semantics or a workload decision | Binding order, rule priority, pixel lifetime, groundness, equations |

Before extracting code, write down the invariant, the editable inputs and two concrete clients. If only their outer loops match, leave them separate. If both clients can supply small policies over the same algorithm, put that algorithm at the lowest layer that already owns its assumptions. The SSA builder illustrates this criterion. The two different reasons to stop an e-graph search and a logic search illustrate its limit.

### 7.2 Recommended order of work

**First, correct the public description of SSA.** The status paragraph near line 600 of `packages/toolkit/README.md` lists construction from variables as missing. `packages/toolkit/src/index.ts` exports `tk.std.ssaBuilder` and the guide already describes it under “Construct and repair SSA variables”. Point the status paragraph at that section and its two clients. Adding another builder would duplicate a working mechanism. This review leaves the source files untouched.

**Next, change only the edit paths that need it.** The Query prototype is useful if an editor changes policy repeatedly. A production patch would retain the existing single `chosen` node, add a `policy` input for `cost` and `choice` and supply those fields to `strategy`. Keep `file` with the source location inputs to binding. Do not copy the experiment's extra output branch into the app. For a one-shot CLI, keep the simple fresh compilation. For an editable lexer, split ordered patterns from labels at construction and let `scan` depend on the minimized table and labels. An editor changing both must supply matching lists before requesting the result.

**Audit static typing at the selector boundary.** The constructors in `packages/backend/src/x64/select.ts`, `a64/select.ts` and `rv32/select.ts` each cast `tk.lower(...)` to `any`. This discards useful checks on operation names and callbacks at registration. The runtime source vocabulary check remains. The same cast in three targets is enough to investigate a common constraint. It does not establish that the constraint is identical.

Begin with a directly registered operation and a dynamically registered family in one selector. Remove the broad cast in a work branch and inspect the actual type diagnostics. Try the existing `Lowering.op` generic with a typed key first. If the trouble is a local table of dynamic keys, type that table locally. Change shared types only after reproducing the same limitation in another selector. Include a rejected invalid key and a valid typed builder case in `packages/toolkit/test/types.test.ts` for any shared fix. Compare target behavior under Gate. A global rewrite of instruction selection has no supporting evidence here.

### 7.3 Conditional proposal for read-only dependency inspection

A compile trace reports what actually ran. It cannot reveal the dependency edges of an unrequested branch. A graph can currently list names, run counts and authored help. A Workbench view explaining why a Typed pipeline edit preserves `r0` or why JS training invalidates specialization would benefit from the declared edges. Reading `_nodes` from a client would expose callbacks and cached compiler objects.

**Simplest alternative.** If the UI only presents executed work, retain `CompileTrace` unchanged. If it needs a dependency diagram for both Typed and JS, add one small query on `StageGraph`. The following is proposed TypeScript, absent at the reviewed revision.

```ts
type StageInfo = {
  readonly name: string
  readonly dependencies: readonly string[]
  readonly assigned: boolean
}

// proposed method on StageGraph<N>
describeStages(): readonly StageInfo[]
```

Return newly allocated records with copied dependency arrays in declaration order. Read the existing fixed flag for `assigned`. Do not call `get`, force a profile, copy IR or publish internal versions. Existing `runs` and `stageNamed` already answer the other questions. A declared dependency does not establish whether that dependency changed on the last request.

The core implementation would live in `packages/toolkit/src/stages.ts` with the type exported through `src/index.ts` and the contract recorded in `docs/guide.md` under the toolkit. If the feature proceeds, add the description as optional data on the Workbench compile summary in `packages/workbench/src/adapter.ts`. Populate it in the JS and Typed worker integrations and render it separately from the execution trace. Reuse `PassOccurrence` and `Decision` for pass observations. A second event system would duplicate those records.

Check a cold graph, the same graph after an assignment, and the graph after invalidation. Reading descriptions must leave run counts unchanged. Modifying a returned copy must leave subsequent graph reads intact. Confirm that an undemanded stage appears in the declared topology without showing up as an executed stage. These checks correspond to the three states the API must distinguish and to the ownership boundary. No new package, storage service or runtime dependency is needed.

### 7.4 Decisions to retain

- **Keep replay per stable input.** A process-wide result cache needs identities for inputs, mutable metadata, options and implementation versions. The current owner already solves the measured edit cases. Keep retention an explicit workload decision.
- **Keep proofs close to operations.** Use `tk.attr` for associated data such as Query operator choices. Use `tk.analysis` for recomputable facts tied to revisions. A free-form provenance string cannot replace either. Record the reason and premises of a decision where they are available.
- **Keep declarative lowering and direct emitters.** The order required by CUDA and the state required by JS exits differ from Query operator selection. A shared stage wrapper already permits observation without prescribing traversal.
- **Keep a small common interface for controls.** `tk.param` and documented help in `packages/toolkit/src/docs.ts` support named choices and simple controls. A UI can expose a policy through those controls. The app still owns the rule for which graph input to change.

## 8. A standard way to start a language

Use a standard set of questions and an executable declaration of the answers. This section proposes a development convention. The worked example uses the current public mechanisms. There is no new language framework to install.

### 8.1 Declare the choices separately from the route

Start with a small program and the observation that would convince you its result is right. Design the simplest runnable path for that observation. Then record the following decisions in the application's compiler entry point and guide.

1. **Frontend.** What is the input, what names are in scope and where do source positions survive? An input can be bytes, text or a structured query. Use a parser only where the input needs one.
2. **Representations.** Give each representation a type, an owner and a checkable invariant. Name the first place that can execute it or display it. Introduce a new IR when some operation becomes materially simpler or newly checkable there.
3. **Transformations.** Declare each allowed edge with the input it requires, the result it establishes, the facts it reads and whether it mutates. A same-IR optimization is a pass. A change of representation is a lowering or an ordinary typed function. A derived fact is an analysis.
4. **Strategies.** Give common routes names. Specify required steps and optional occurrences. Separate facts the compiler may rely on from choices a user can tune. A budget and a proof about memory mean different things.
5. **Outputs.** Each target takes the earliest representation that fully specifies its semantics. State the artifact type, how to run or inspect it, and who owns cleanup. Keep execution input separate from compilation input.
6. **Evidence.** Specify an oracle for each endpoint, a counterexample for each important assumption and an edit that should leave part of the computation untouched.

A catalog says *what is possible*. A strategy chooses *what to do for this request*. The stage graph describes *what data that choice reads*. A pass pipeline describes *the order of transformations inside one calculation*. These roles are independent. In particular, the set of legal transformations can contain cycles. Construct a finite route before asking the stage graph to execute it.

The Typed implementation already expresses much of this convention. Read `PASSES`, `PIPELINES` and `resolvePlan` in `apps/typed/src/passes/pipelines.ts`. The first is a vocabulary. The second contains named policies built by deriving and extending ordered pipelines. The last assigns occurrence IDs before filtering. This distinction lets two folds be edited independently.

### 8.2 Choose the primary decomposition

| Strategy | Use it when | First implementation | First extension |
|---|---|---|---|
| Checked stages | A rewrite removes a family of syntax | Scheme Core with explicit binding checks | Add one grammar restriction and verify it after the pass |
| Analysis and specialization | Repeated execution can use proved facts | A checked miniKanren plan and search machine | Specialize a scan with a known ground key |
| Algorithm and schedule | Many execution orders compute the same values | Pixel dependencies and a simple full-region schedule | Change storage while checking every output |
| Editable pipelines | Most transforms preserve one IR | Typed `r0` with an empty optimization plan | Derive named pipelines and preserve occurrence IDs |
| Search and extraction | Several competing legal results exist | A fixed Query strategy or greedy expression rewrite | Add alternatives, a budget and an explicit cost |
| Independent target routes | Consumers need different representations | One direct evaluator or backend | Fork at the last shared representation |

These strategies compose. A language can use checked syntax stages, then an editable optimization pipeline, then a choice of targets. Avoid adding a stage for every helper function. A useful boundary has an independently changeable input, a new invariant, a reusable result or a distinct observation.

### 8.3 Decide how much of Mid to adopt

Choose Mid when its types, memory model, control flow and runtime interfaces fit the result. Its value is access to common lowering, verification, optimization and backends. The cost is specifying how the language maps to those semantics. A suspended relational continuation or a set of equivalent terms has no automatic representation as a Mid function.

There are three separate decisions in a Mid route.

- **Semantic assumptions.** In `packages/mid/src/opt/util.ts`, `OptOptions.memoryUB` permits removal of an unused load in circumstances where invalid memory access is undefined. Wasm can expose a trap from the same load. `lowestObject` relies on actual layout. `wholeProgram` relies on knowing which addresses can escape. The C frontend in `apps/c/src/index.ts` supplies these assumptions from its own link and memory model. An optimization level cannot make them true.
- **Mid optimization.** `optimizeMid(ir, opts)` in `packages/mid/src/opt/pipeline.ts` mutates its input. It interleaves inlining and cleanup, computes whole-program escape information when justified, then uses conditional per-function sequences. For example, loop-invariant code motion that changes a function triggers value numbering again. `OPT_PASSES` lists observable pass names. It is insufficient to reconstruct the conditional ordering by iterating over that list.
- **Backend preparation.** `compileMid` takes target-specific options. Required legalization remains even with `opt: false`. This switch controls a backend optimization group. It cannot undo a previous call to `optimizeMid`. Make the two decisions separately visible in a strategy.

Start with a baseline without the optional Mid optimizer and a standard strategy that invokes it with justified assumptions only. Keep the normal backend configuration constant when comparing those strategies. Use scoped instruments to isolate a suspected pass. If two real clients need persistent edits to the common Mid sequence, expose its structured composition in `packages/mid/src/opt/pipeline.ts`. Derive both default execution and editing from that one definition, retaining module-level cleanup and fact recomputation. Copying the pass list into each frontend would leave those dependencies implicit.

A direct backend can just be a typed function from its own input to its artifact. In `apps/typed/src/backend/index.ts`, `select` consumes a Typed module, `emit` produces function records and `image` assembles them. The graph can expose each result without inventing a Mid translation. In miniKanren, `run(plan, options)` consumes a plan and returns ordered answers, work and a stopping reason. The general Workbench `CompilerAdapter` is useful only where a browser needs to compile and request outputs. It need not be the interface every backend implements.

### 8.4 Worked declaration with three real outputs

`scripts/05-routes.mjs` extends the existing Halide graph. The app already supplies its frontend, algorithm, domain, schedule, plan and Mid lowering. The experiment adds a direct output, one editable policy, a prepared program and two assembly outputs. It defines no new pass engine.

```text
  pipeline + shape + schedule
              |
             plan ------> direct executor <--- input pixels
              |
             mid
              |
  policy -> prepared
            /      \
       clone        clone
         |            |
      x64 text     a64 text
```

```text
direct(plan):
    return pixels => execute(plan, pixels).output

prepare(program, policy):
    work = clone(program.ir)
    if policy == standard: optimizeMid(work)
    check SSA and Mid invariants on work
    return program with ir = work

assembly(prepared, target):
    return compileMid(prepared.module,
                      clone(prepared.ir),
                      target options).asm
```

This graph needs independent output nodes. A single node with the direct result, x64 and AArch64 as dependencies would demand all three before choosing one. Asking for the named endpoint directly preserves laziness. The direct endpoint returns a callable, so a different frame does not require changing a compile-time stage.

Run `node --conditions=ctk-source "$T/scripts/05-routes.mjs"`. The fixture uses a 3 by 3 output and the default three-tap filter in both directions. The required 5 by 5 input is the output plus the two samples of extent in each direction. Bytes increase from zero through 24. The direct output starts at 54, the sum of the upper-left nine samples, and ends at 162. The program requests the following outputs in order. The table reports cumulative callback counts.

| Request | Plan | Raw Mid | Prepared | x64 | A64 |
|---|---:|---:|---:|---:|---:|
| Direct | 1 | 0 | 0 | 0 | 0 |
| Baseline x64 | 1 | 1 | 1 | 1 | 0 |
| Baseline A64 | 1 | 1 | 1 | 1 | 1 |
| Change policy, request A64 | 1 | 1 | 2 | 1 | 2 |
| Direct again | 1 | 1 | 2 | 1 | 2 |
| Standard x64 | 1 | 1 | 2 | 2 | 2 |

The prepared module went from 266 to 225 values with `optimizeMid`. The raw module retained 266 values. Both output requests used the same prepared result for each policy. `sources/routes.json` includes the assembly character counts solely as evidence of emission. No assembly was run. Neither text length nor a value count estimates native performance or establishes correctness. A shipping route needs a Gate comparison of compiled pixels against the independent fixtures on each host.

The prototype uses JavaScript and registers target names in a loop. In a typed entry point, chain literal `.node('x64', ...)` and `.node('a64', ...)` declarations and retain the returned graph type. Dynamic registration can discard compile-time knowledge of the added keys. Both cases can call the same target helper.

### 8.5 Starting points for three new compilers

- **miniKanren.** Start with terms, a checked procedure plan and one search machine. Make `checked` and `specialized` named results. Execute both through the same `run`. Keep answer limits outside compilation. Introduce a native lowering only after specifying how substitutions, suspended frames, answer order and search limits survive it.
- **Typed.** Start with project binding, an executable `r0` and direct target selection. Derive the first named strategy from an empty pipeline. Add an optimization with its proof, semantic checks and a counterexample. Introduce replay when a real editing loop needs it. The custom RV32 backend demonstrates that the app can opt into shared pass machinery independently of Mid.
- **Halide.** Start with typed pixel expressions and region propagation. Execute a root plan. Add placement decisions and measure live storage. Feed exactly that plan to the executor and Mid lowerer. Treat native code as another consumer of the plan. Exercise a partial last band, a signed result and a shared producer before generalizing the scheduling language.

The most useful first shared artifact would be an example compiler declaration like this one alongside the existing toolkit guide. Handwritten routes give each result its native TypeScript type. A universal registry would need a way to describe language-specific invariants, distinguish semantic permissions from preferences and select among competing paths. The current examples do not yet require that additional machinery.

## 9. Conduct a review

### Quick API reference

These are reading anchors for the revision, with arguments abbreviated. Start with `packages/toolkit/README.md`, then `packages/toolkit/docs/guide.md` for the public contracts and `packages/toolkit/docs/design.md` for the rationale. The public export surface is `packages/toolkit/src/index.ts`. File names below are relative to `packages/toolkit/src/`.

| Operation | Read | Ask |
|---|---|---|
| `tk.ir`, `tk.fragment`, `.use`, `.op` | `ir.ts`, `frag.ts` | What do attributes and effects mean? |
| `tk.std.ssaBuilder`, `tk.std.verifySSA` | `std/ssa.ts`, `std/passes.ts` | Are all incoming edges known at sealing? |
| `tk.graph`, `node`, `get`, `set`, `invalidate` | `stages.ts` | Which inputs are captured instead of declared? |
| `tk.view.graph`, `tk.std.scc`, `tk.std.dataflow` | `std/graph.ts`, `std/dataflow.ts` | What does an edge mean and how are facts joined? |
| `tk.analysis`, `fn.get`, `tk.attr` | `pass.ts`, `function.ts`, `data.ts` | Is a fact derived, attached or copied? |
| `tk.rules`, `tk.pass`, `tk.choose` | `rules.ts`, `pass.ts` | Which alternatives preserve meaning? |
| `tk.pipeline`, `derive`, `use`, `tk.replay` | `pass.ts`, `replay.ts` | Can an occurrence be confused with another? |
| `tk.lower`, `.op`, `.run` | `lower.ts` | Does the traversal fit the result and origin mapping? |
| `tk.instrument`, `tk.stage`, `tk.param` | `instrument.ts`, `docs.ts` | Can a human inspect an edit without executing unrelated stages? |

### Review procedure

1. **Specify the observation.** For a lexer compare names and token spans. For Scheme include mutations and evaluation order. For logic include multiplicity, ordering and the stop condition. For an image include the typed pixel array. For arithmetic include overflow behavior.
2. **Draw one route.** Mark which edges carry borrowed data and which produce private copies. Identify the first destructive operation. Request two outputs in opposite orders to expose aliasing between consumers.
3. **Perturb one fact.** Change a cost policy, a branch, a training profile or an equation budget. Predict the affected stages before reading counters. Compare a repeated demand, an explicit assignment and an independent fresh compilation.
4. **Try to invalidate a proof.** Join a branch where the lookup key remains open. Read a mutable callee before an argument writes it. Select a final partial image strip. Check that the transformation retains required work.
5. **Compare behavior independently.** A fresh run of the same implementation catches stale reuse. A separate oracle catches mistakes common to fresh and cached runs. A structural verifier catches a third kind of defect. Record all three separately.
6. **Check the evidence.** Include the commit, workload, host, changed options and measurement boundary. Report time and storage separately. Keep correctness independent of instruction order and binary identity.

For a future code change, use the repository's Gate workflow in `tools/gate/docs/user-guide.md` and `.gate.d/90-events.ts`. Plan against the actual branch base. Ask Gate for the test event during development and a checkpoint at a milestone. A toolkit change also needs coverage of both check modes, distribution declarations and QuickJS compatibility. Update the guide in the same change as an API addition. Keep timed comparisons on the reserved uu timing service. No compiler suite was requested for this documentation review.

### Two questions to answer before approval

**A change to an image frame reruns optimization. Where should you look?** Check whether pixels were made an input to the plan or to the compilation graph. For a fixed shape, the direct callable or native session can consume new pixels. A changed shape is different because it affects regions, storage and generated addresses.

**A reused pass says it removed a check, yet no relevant instruction ran on this edit. Is the trace wrong?** Check the occurrence slot, owner, prefix and captured evidence. Reuse can correctly display an earlier decision. The UI should mark it as reused. A different input or mutable proof that survived into the new owner would undermine that explanation.

### Evidence register

The ticket index links to the exact source files. Historical records start under `ttmp/2026/12/`.

- `13/CTK-ARCH-001--architecture-experiments`, design document 02, records the Acorn workload change and the existing choices about sessions and lowering.
- `13/CTK-REPRO-001--compiler-research-reproductions`, `index.md` and `sources/integration-gc.json`, records the Scheme comparison and cross-study integration results.
- `14/CTK-MK-002--fair-recursive-search-and-specialization-in-minikanren`, `index.md`, defines the ordered itinerary workload and search counters.
- `14/CTK-HALIDE-002--multi-stage-image-scheduling-and-native-mid-lowering`, `index.md` and `sources/depth-a6cc069.jsonl`, records the paired Gate run, image fixture scope and timing boundaries.
- CTK-ARCH-002, `scripts/01-map.py` through `scripts/05-routes.mjs` and the five JSON records under `sources/`, contains the new evidence. The diary records the loader issue and the scope of validation.

### Later

- **Implementation changes** belong in separate patches so the findings can be reviewed before altering public APIs or existing compiler routes.
- **Memory and speed measurements** require representative editor workloads and reserved hosts. Callback counts cannot supply them.
- **Automatic route selection** needs clients with comparable costs and expressible legality conditions. Explicit named routes currently suffice.
- **Generalized tree, scheduling and equality libraries** need another independent consumer with the same invariants before extraction.

