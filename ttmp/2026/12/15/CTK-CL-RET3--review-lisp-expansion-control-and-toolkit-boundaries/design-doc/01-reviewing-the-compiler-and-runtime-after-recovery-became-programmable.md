---
Title: Reviewing the compiler and runtime after recovery became programmable
Ticket: CTK-CL-RET3
Status: active
Topics:
    - frontend
    - testing
DocType: design-doc
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://apps/common-lisp/src/world/expand.ts
      Note: Expansion attempts and temporary handles
    - Path: repo://apps/common-lisp/src/world/heap.ts
      Note: Mark and compact an arena
    - Path: repo://apps/common-lisp/src/world/resolve.ts
      Note: Low level graph producers
    - Path: repo://apps/common-lisp/src/world/world.ts
      Note: Symbol ownership and package roots
    - Path: repo://apps/common-lisp/test/ownership.test.ts
      Note: Root transitions and cached-stage lifetime assertions
    - Path: repo://apps/scheme/src/expand.ts
      Note: Independent Scheme expansion lifetimes
    - Path: repo://packages/toolkit/src/stages.ts
      Note: Passive graph inspection and revision counters
    - Path: repo://ttmp/2026/12/15/CTK-CL-013--common-lisp-conditions-restarts-and-debugger/sources/terminal-and-retention.txt
      Note: Baseline retention of a single compilation
    - Path: repo://ttmp/2026/12/15/CTK-CL-RET3--review-lisp-expansion-control-and-toolkit-boundaries/scripts/01-owners.mjs
      Note: Paired session experiments
    - Path: repo://ttmp/2026/12/15/CTK-CL-RET3--review-lisp-expansion-control-and-toolkit-boundaries/scripts/03-scan-counts.py
      Note: Controlled field and callback counts
ExternalSources: []
Summary: Reviewing the compiler and runtime after recovery became programmable
LastUpdated: 2026-12-15T10:03:55.419820281-05:00
WhatFor: Reviewing the compiler and runtime after recovery became programmable
WhenToUse: Read before planning or changing this subsystem.
---

# Reviewing the compiler and runtime after recovery became programmable

## The question for this review

CTK-CL-013 made recovery programmable. A handler, a restart, a macro or a debugger callback can call the evaluator while another evaluation is still active. A resource that appears to be a temporary in a host function can become part of the next compiled function, a literal, a global value or the state of an interrupted operation. We need to know which of these resources the system retains and which component decides their lifetime.

This review asks three questions.

- Can an interactive client repeatedly submit equivalent programs without accumulating compiler-generated names, dormant bytecode or callback registrations?
- When the compiler declines an optimization or a runtime transfer interrupts compilation, do the next program and the debugger observe the correct live bindings and source positions?
- Which mechanisms can another compiler reuse today? Where do the meanings of a Common Lisp identifier and a Scheme identifier impose different requirements?

The aim is to ship a smaller, better tested implementation of any boundary shown to be unsound. Do not close the ticket with a review checklist alone. The two consumer programs, a before and after ledger, and a regression that fails on the starting implementation are deliverables.

### Supported domain

Use one trusted, synchronous client of a live `World` with a single `Session`. Evaluate forms, compile and load files, invoke user macros and handlers, and suspend at a debugger stop. The supporting application already defines these operations. A program is free to keep references in an imported name, a cell, data graph, compiled closure, active control record or retained result. Immediate integers, characters and symbols use the current 64-bit word encoding. Exercise legal proper lists and quoted circular data. The Scheme comparison uses closed programs accepted by the existing expander, including hygienic macro expansion. Do not assume either compiler shares declarations with the other.

A `Word` returned by a session is borrowed until the next submission. A result retained via `world.retain(word)` remains a root until its owner releases it. Reader occurrences are borrowed until the next top-level read or close. Compiled files own relocatable syntax and literal data independent of the source world. Passive debugger descriptions contain detached text. A handle that can execute a restart has a shorter lifetime than its description. These are the contracts to preserve.

## What the last measurement established

Read the [terminal and retention log](../../CTK-CL-013--common-lisp-conditions-restarts-and-debugger/sources/terminal-and-retention.txt) together with the preceding ticket's [probe](../../CTK-CL-013--common-lisp-conditions-restarts-and-debugger/scripts/02-probe.mjs). The script defines each workload once. It executes two rounds, with one iteration per initially live Lisp object. A leak of one Lisp object per iteration would double the initial live count after the first round. We can distinguish the lifetime of a single compilation from the costs of executing that compilation repeatedly.

| Program | Calls to the operation in each round | New Lisp allocations in a round | Live objects after each collection | Retained pool count |
|---|---:|---:|---:|---:|
| Ordinary protected result | 393 | 4 | 393 | 1 |
| Handler declines | 394 | 1,975 | 394 | 1 |
| Returning restart | 393 | 1,577 | 393 | 1 |
| Restart selected by a handler | 394 | 5,521 | 394 | 1 |
| Warning suppressed by a handler | 394 | 3,945 | 394 | 1 |

Allocations include submission overhead. The returning action and the escaping action use different Lisp forms. Subtracting one number from the other would not isolate the cost of unwind. The table does establish that, for an already compiled workload, the currently measured objects and program pools return to the same levels. It says nothing about a fresh macro expansion per iteration. It also leaves out the maps recording symbol names and lexical environments on the host.

To find that omission, follow `Syntax.fresh` in `apps/common-lisp/src/world/syntax.ts` to `World.uninterned` and `World.fresh` in `world.ts`. Each call gives a new symbol a word and stores the object in a JavaScript map. The collector in `heap.ts` traces heap handles and moves live payloads in the word arena. A symbol has a different tag. An immediate symbol word can reach a cons through its value cell even though the word itself occupies no payload in the arena. The global set of bound cells also makes every such cell a root. This arrangement suggests two possible retention paths. We must measure both.

## Trace an example through the system

Consider this Common Lisp definition. The generated symbol represents the same lexical variable in the binding and its two uses. Constructing two expansions should create two distinct symbols. A user can see them by calling MACROEXPAND-1. A compiler may finish using its own local temporary before the application releases a retained expansion.

```lisp
(defmacro twice-once (form)
  (let ((name (gensym "SINGLE")))
    `(let ((,name ,form)) (+ ,name ,name))))

(defun corrected (x)
  (handler-bind ((type-error (lambda (c) (store-value 21 c))))
    (check-type x integer)
    (twice-once x)))
```

Read the files below in order. Paths through `world/` are relative to `apps/common-lisp/src/`.

| Stage and entry point | What it receives | How to see its lifetime |
|---|---|---|
| `world/reader.ts`, `Reader.read` | Source text, input position and a readtable | Look at the array of held words and its release routine. |
| `world/session.ts`, `Session.process` | One occurrence and the expansion environment | The compilation scope retains objects needed across allocations. A file builder snapshots Core before the scope ends. |
| `world/expand.ts`, `MacroRuntime.invoke` and `Expansion.expand` | The operator identity, live environment and source range | A temporary environment handle is removed in a finally clause. A compiler macro can return the original form. |
| `world/resolve.ts`, `compiler` and `world/analyze.ts` | Expanded forms, binding identities and parameter lists | A binding's owner identifies a lambda. Captures preserve shared mutation. Name words remain in metadata for debugging. |
| `world/bytecode.ts`, `compileBytecode` | Verified Core | Inspect instruction operands, keyword names, captured binding IDs, literal words, function names and spans. |
| `world/machine.ts`, `run`, `drive` and `prune` | Verified code and a literal pool | A frame or closure keeps the pool alive. Linked units can own native resources and release them on pruning. |
| `world/unit.ts`, `UnitBuilder.add` and `CompiledFile.instantiate` | Host-independent graphs of literal slots | A literal is copied on first encounter. A target world reconstructs the symbol graph. |
| `world/conditions.ts` and `world/debugger.ts` | Suspended frames and a condition | Root the offered restart and any evaluation results for exactly the callback's lifetime. |

```text
          reachability during one suspended evaluation

      session result     active frames       retained values
             |            |          |             |
             |       locals      pending exit      |
             |            |          |             |
             +------------+----------+-------------+
                          |
                     Lisp word graph
                      /            \
              closure               symbol
                 |                    |
           literal pool         symbol metadata
                 |                    |
        bytecode metadata       bound definitions
                 |                    |
        binding name words       user values
```

The arrows stand for ownership. The TypeScript object graph is different. In particular, the existence of a map entry in the world means the host can locate the symbol. That alone does not establish that a Lisp program can still name it.

## First experiment, separate expansion from execution

Put the driver in this ticket's `scripts/` folder and declare a Gate suite under `gate/`. Use the same source program on both sides of a change. Record symbol and definition counts in addition to the existing heap and program counters. Count the actual objects still present in each index. Avoid inferring an object count from the monotonically increasing symbol number. A collector is allowed to retire a word permanently. No test should require an identity to be reused.

1. Start an independent session for each workload. Register hooks before measuring. Run a complete trial to install persistent definitions and intern input names, reset the visible result to a scalar, collect and record the starting counters.
2. Measure a direct call, repeated expansion with generated lexical variables, a compiler macro which returns its input, a form interrupted by a handler or unhandled error, a successful restart transfer, and repeated compilation and loading of the same in-memory file. Observe the same terminal values and dynamic binding restoration under both heap policies.
3. Retain one expansion across a collection and another evaluation. Check its symbol names and repeated references with EQ. Release it, remove deliberate global references and check that growth returns to the expected level. Include a cycle from a symbol through its own property list and a SETF writer tied to an uninterned accessor.
4. Run an ordinary collection after the same number of additional submissions. Count exact differences between the two equivalent rounds. Choose the number of submissions from the size of the initial live workload or the actual expansion corpus and report it. A single retained object in a closed test with no new global definitions needs explanation.
5. For a prototype, record exact emitted packets, the number of actual compiler macro invocations and accepted rewrites, the points at which cleanup runs, and the retained counts. Record unexpected regressions as well as wins.

```text
measure(program, session)
    install definitions and publications
    execute one round for initialization
    results = []
    for each measured round
        run the same submissions
        verify packets, callback order, declarations and source locations
        discard the borrowed result
        collect and verify the heap
        record scalar counts after program metadata has been pruned
    return results
```

A process memory measurement would combine the allocator, TypeScript modules, compiled code, the garbage collector and Gate's test isolation. Use it only if the counts fail to explain the result. The primary comparison needs observable owners and a reproducible graph, not a sampling interval.

## An implementation to evaluate

The simplest change is to clear the temporary name map when a top-level form returns. It fails for a generated symbol embedded in a returned list or saved in a global value. A second alternative is to allocate every symbol in the linear arena. This would make the lifetime visible to the collector, but would change the immediate encoding used by the current compiler and require a heap allocation for creating every internal name. The experiment should first preserve the word protocol and supply the missing edges to the existing collector.

A useful primitive at the application heap boundary is metadata reachable through a Lisp word. There are two distinct owners. A symbol has definitions held by the host. A live code pool has instruction and binding metadata held by the host. Both are meaningful only while their owner is live. The existing `Heap.roots` registration gives a permanent root until the caller releases it. It cannot express an edge that should be followed only if the owner has already become reachable. A weak-key table of host objects cannot use a bigint as its object identity. Introduce the smallest extension which lets the existing mark pass follow conditional edges. Keep all changes in Common Lisp unless another application's collector uses the same contract.

```text
visit(word)
    if word is an arena handle or a registered metadata owner
        enqueue once

for each root and each allocation in flight
    visit(root)
for each owner on the work list
    visit its strong arena fields when it has an arena representation
    visit the words exposed by its live metadata
after the work list is exhausted
    clear weak references to dead owners
    retire unreachable metadata
    compact the arena as before
```

The order of traversal matters. A live function can refer to a symbol whose function cell contains a second closure in a different code pool. That second pool can refer to another symbol. Iterating the one work list to exhaustion preserves this transitive reachability. A cycle with no root never enters the list. GC must not invoke an arbitrary Lisp function or compile new code while scanning. Preserve the current policy of closing external executable resources outside the mark loop.

Audit the owners explicitly.

- A package keeps every present symbol, including imports and reexports. An alias does not introduce a new identity. Removing a home package entry need not remove a second package's reference.
- The symbol keeps its definition cells, property list and accessor or writer identity. The names associated with built-in procedures and internal sentinels have explicit service or package owners. Test self-values and intentionally unbound cells separately.
- A loaded function owns the pool that resolves its constants. Preserve names in live instruction, parameter and debugger metadata even when a binding's runtime value has become dead. Check the lexical variable in an old closure after its defining global function has been replaced.
- A frame's dynamic bindings contain names and possibly values. A PROGV variable with no value still has a name. A pending cleanup can contain a packet. Both can be the last live reference.
- Expansion environments hold temporary words until the enclosing expansion finishes. Source-level macro code can allocate while constructing a result. Check every use of `Syntax.fresh` and every callback returning a new word.
- `ConditionClasses`, `Types`, active restarts and debugger evaluations can refer to generated names. Class definitions have an explicit lifetime independent of any one instance.
- A saved file owns its own graph. The instantiator roots partially loaded slots and values while linking. Separate loads should preserve internal sharing but create independent uninterned identities.

Start with a single mark policy. If the measured cost of scanning the 978 permanent COMMON-LISP exports is significant, measure a second representation which only enrolls collectable names and retains package indices directly. Evaluate it on the same programs. A special case for each built-in name would make new types harder to integrate. Keep the simplest representation satisfying the observations.

## Compiler composition and a second client

The Common Lisp compiler already has a stages API. Read `packages/toolkit/src/stages.ts`, `apps/common-lisp/src/world/resolve.ts` and `apps/scheme/src/index.ts`. Asking for a description should not run an expansion. Asking for a dependent stage should invoke its producers only when needed. Test this through the public toolkit collections rather than inventing special inspection methods for Lisp.

```ts
const input = reader(world, '(let ((x 3)) (+ x x))');
try {
  const graph = bytecodeCompiler(world, input.read()!);
  const descriptions = graph.stages().describe();
  const first = graph.get('core');
  const code = graph.get('bytecode');
  const second = graph.get('core');
  inspect(descriptions, first.bindings, second.bindings, code.functions);
} finally {
  input.close();
}
```

`inspect` in the example denotes the ticket's own recorder. For Scheme, build a graph with `compiler(source)` and inspect `forms` and `expanded`. Compare a macro introducing a temporary under a same-named caller binding with Common Lisp's explicitly generated temporary. Scheme's `apps/scheme/src/expand.ts` allocates the scope, origin map, introduced names and generation counter inside each call of `expand`. `apps/scheme/src/syntax.ts` associates template identifiers with their definition context. Common Lisp can return an introduced symbol as observable data. The two applications can reuse stage descriptions, graph caching, source examples and a common evidence format. The name resolution algorithms have different obligations. Do not extract a generic symbol table solely because both have maps.

```text
    toolkit stages and their inspection API
             /                      \
 Common Lisp graph                Scheme graph
 syntax -> resolved -> core       forms -> expanded
                         |                  |      \
                     bytecode             direct    L3 -> checked
                         |
               live session and its roots
```

There is another phase boundary worth checking. `Expansion.expand` records a compiler macro only when its returned form differs from the input by identity. The absent event does not prove that the macro was never called. Use a compiler macro that increments a special and returns its `&whole` input. Check both the explicit counter and the existing observer. A pass that legitimately declined must not be called again as a consequence of asking the graph for another stage. Inspect `graph.runs('resolved')` and `graph.runs('core')` before and after `get('bytecode')`. For the Scheme client use `graph.runs('expanded')`. A second read of an unchanged node should reuse its value. Compare this with `graph.invalidate('resolved')` followed by a read. This time a new resolution is required. Use passive forms when requesting explicit recomputation so that the measurement itself does not duplicate a user side effect. An explicit trace of attempted operations is justified if those two observations cannot be recovered through the current contracts. Keep the ordinary observer's semantics clear.

### A lifetime case specific to stage graphs

When the caller asks `bytecodeCompiler` for a graph and supplies only a reader occurrence, resolution builds fresh expansion syntax under a temporary `heap.scope`. Inspect what survives once the graph caches `resolved`. The original occurrence belongs to the reader. Generated names and generated literal objects may only appear in the cached result. A TypeScript reference to a result does not inform the Lisp collector about bigint words inside it. Keep the reader open, force a collection between `get('resolved')` and `get('bytecode')`, and inspect the names and literal values of a macro-generated binding afterwards. Use the same test after an explicit invalidation. The full session path retains its compilation scope for the complete submission. Make the low-level consumer's obligation equally explicit.

The simplest owner for generated data is the active occurrence when the reader supplies it. Another possible owner is a root registration tied to the graph. That alternative needs a release point for passively inspected graphs and risks keeping a world alive through a forgotten subscription. Prefer an existing bounded lifetime when it matches the user's contract. Keep generic stages independent of tagged Lisp words. A portable file should continue to snapshot the graph before its owner releases the live roots.

## Qualification, decisions and follow-up

Keep the reviewed CL-011 and CL-013 cohorts separate. They contain 800 and 866 distinct original registrations. Replay both, including the negative controls that verify the condition helper. Also run the CTK-CL-012 file and expansion comparisons, the CL-013 terminal experiment, and the application tests with checks off and on. An experiment touching Scheme should exercise its actual compiler. Changes to shared code require that client's own conformance suites. Use `npm run gate -- plan checkpoint --base BASE` to see all reached dependencies. The [local checkpoint](../../CTK-CL-013--common-lisp-conditions-restarts-and-debugger/sources/cl013-full.txt) now includes both typechecks and 56 Workbench tests per mode in addition to the 311 Common Lisp tests per mode. The local Workbench suite also needs three pinned data directories. CTK-CL-013 records its provisioner in `scripts/04-workbench-data.mjs`.

At the end of the review append the measured table, chosen representation, counterexamples, scope decision for each shared component and any unaddressed ownership questions. Include exact command lines, input populations, code commits and the full failed experiment where applicable. A successful comparison of counts is evidence for these workloads only. Timing needs the repository's timing service.

### Later

- CL-014 through CL-014D add user-visible numeric, array, table, package, stream and library obligations. New roots must follow the same lifetime model.
- CL-015 supplies general method dispatch and revised class layouts. Review the lifetime of method caches in RET4.
- CL-016 and RET5 cover native frames, stack maps and machine-code resource ownership.
- CL-017 and CL-018 add external file boundaries, full system loading and long-running qualification.

## Review outcome after implementation

The probes separated retention by names from retention by program pools. `ef1c9da` added the world counter and the baseline. `172573b` introduced conditional edges for symbols, program metadata and the reader's generated values. `c5658f8` indexed bound package definitions. The [stage experiment](../reference/01-observing-expansion-and-demand-across-two-compiler-clients.md) is in `8e927df` and `15fbd12`.

### Which objects were retained

Each row is a separate session with ten distinct input values, the number of behavioral families in the probe. A round performs one submission per input. A file submission includes separate compilation and loading. After a warm-up round the script measures two rounds, each followed by a scalar submission, a complete collection and an arena consistency check. A successful run with no change to a persistent definition should have no change to the reachable records. This is an exact invariant for these programs, independent of how many temporary objects they allocate.

| Workload | Additional symbols per round before | Additional arena objects before | Additional symbols and objects after |
|---|---:|---:|---:|
| Direct and declining macro, each | 0 | 0 | 0 |
| Generated variable and built-in place expansion, each | 10 | 0 | 0 |
| Handler | 30 | 0 | 0 |
| Restart | 40 | 0 | 0 |
| Interrupted cleanup | 20 | 0 | 0 |
| Symbol pointing to a list containing itself | 10 | 10 | 0 |
| Symbol property pointing to a list containing itself | 40 | 30 | 0 |
| Separate compilation and loading | 20 | 0 | 0 |

Both rounds agreed under ordinary allocation and forced collection before every allocation. The underlying data are in [before.txt](../sources/before.txt) and [index-counted.txt](../sources/index-counted.txt). These are counts of live records after collection. An ever-increasing identifier counter, JavaScript memory, committed arena capacity and a name intentionally kept by a global definition are different quantities. The test does not bound them.

### One mark traversal, two ways to own a name

Inside `world.ts` the private `SymbolIndex` has three entries. The heap owns collection, the records map resolves a word to a symbol and the live set enumerates bound definition cells of names with owners. A cell can be bound to NIL, so it has a separate test for boundness. Changing a cell's visibility in `Cell.publish` does not advance its version. Mutating its value does.

```text
package present map --acquire once--> LispSymbol
                                         |  first owner publishes
heap.roots  <-----------------------  bound definition cells
    |
    v
ordinary word  --------> arena payload or detached name
                               |              |
                               |              +--> conditional cell values
                               +--> pool metadata --> live bytecode names
```

A symbol can have two present entries and no home after removing its first entry. Counting home pointers would release the surviving import. `LispPackage.install` acquires only on first presence in that package. An export of an already present entry changes visibility alone. `remove` releases one owner. NIL and T each have a permanent additional owner. A name with no entry enrolls in `Heap.attach(owner, edges, retire)`. A subsequent import detaches that registration. Retirement removes its record only if the tracing phase finds no path to the word.

The heap's existing set iteration visits newly added work. Both the arena fields and an attached edge provider can add words. A potential cycle never enters that set without an initial path. Once the mark set is complete, weak slots can inspect metadata membership before unreachable registrations are deleted. The `retire` callback must perform only host bookkeeping. Code resource cleanup remains outside collection.

```text
for root in roots and arguments in flight
    if root denotes an arena object or has attached metadata, enqueue it
for word in work set, including newly appended entries
    enqueue each field in the attached metadata
    enqueue each strong word in the arena layout, when present
compact live arena objects and clear dead weak targets
unregister unreachable metadata and remove retired symbol records
```

The first attempt failed between resolution and bytecode generation. A low-level caller had kept the reader open. The generated NEW variable had belonged to the temporary resolution scope and was gone after collection. The [failure transcript](../sources/graph-failure.txt) shows the lookup. `reader.ts` now gives each occurrence a private reference to its read's set of held words. `resolve.ts` retains newly generated syntax for that same lifetime. The next top-level read or close releases the set. Callers of `Session` already have an enclosing compilation scope. No graph finalizer or manual release of each stage is necessary. `test/ownership.test.ts` covers a forced collection, advancement to a new form, a saved function using an uninterned global, stale weak references, reexports, SETF identities and unchanged definition versions.

### Cost and alternatives

Registering every symbol with the heap is the simpler tracing implementation. It also revisits every external COMMON-LISP name and every unused imported name at each collection. The second version maintains a set of bound cells for present names, adding work when a name first enters or finally leaves a package. The [matched counts](../sources/scans.csv) include both fields yielded from root providers and those yielded from conditional metadata providers. The explicit verifier also consumes the root providers. The runs had equal allocations and collections in corresponding rounds.

| Stressed first round | Collections | Provider words, all names | Provider words, bound index |
|---|---:|---:|---:|
| Direct | 55 | 99,370 | 40,940 |
| Generated | 145 | 261,730 | 108,710 |
| Handler | 655 | 1,186,172 | 494,520 |
| Restart | 1,295 | 2,370,045 | 998,010 |
| Property cycle | 585 | 1,058,226 | 442,180 |

We kept the index because it reduces the amount of data visited, including root scanning, in every measured combination. The counts exclude raw arena scanning, JavaScript allocation and publication cost. They cannot establish a wall-clock speedup. A saved closure still owns the complete pool, including all names of its compiled unit. A large unit whose only surviving function is small could retain unrelated data. A finer granularity deserves an experiment with actual compiled systems in CL-017.

### What belongs in the toolkit

- A stage graph models dependency and caching. In both Lisp and Scheme, describing the graph and rereading completed nodes performed no work. Invalidating resolved Lisp code recomputed resolution and downstream stages on demand. Scheme could invalidate an intermediate stage of its checked route and still use an unaffected direct route. Existing `stages()`, `get` and `invalidate` suffice.
- Compiler-macro attempts are live Lisp calls. For five inputs a hook recorded five attempts, with two accepted rewrites seen by `Session.observe`. A lexical NOTINLINE declaration suppressed the final attempt. Hook behavior and event meaning remain in the application. A generic stage-completed event could not reconstruct the attempts.
- Assignment, type names and dynamic control refer to live language values. The Scheme expansion experiment uses scope and origin metadata. Its introduced identifiers need different rules. A shared symbol registry or a single name-lifetime interface has no demonstrated second use. Keep the toolkit free of Lisp word tags.
- Conditional host edges have two current clients inside the application, symbols and bytecode pools. Reuse the heap registration for a future hash table or method cache whose children live in host storage. Prefer a normal traced vector when all data already fit the arena.

### Reproduction

Run [the driver](../scripts/01-owners.mjs) through the ticket's `88-owners.ts` suite. Use `89-stages.ts` for the two compiler clients. The [diary](../log/01-implementation-diary.md) records the exact Gate requests including link and unlink commands and [the eight-suite verdict](../sources/r3-oracle.txt). To compare the historical implementations, use a detached worktree at `172573b` with only the final driver copied into the ticket. Run the same request in the indexed checkout. Save the SERIES, GRAPH and RETAINED lines from each job as `whole-counted.txt` and `index-counted.txt` in the ticket's sources folder. Running `python3 scripts/03-scan-counts.py` from this ticket reconstructs the table without running the compiler.

The focused x64 replay matched 800 execution cases and 866 additional condition and typed-failure cases. [The counts](../sources/oracle-counts.txt) also record the compile-and-load comparison. The name resolution failure in [the remote request](../sources/r3-remote.txt) initially prevented ARM qualification. See the two-host repeat below. No test duration is used as a benchmark.

The [final local checkpoint](../sources/r3-local.txt) covered the implementation at `c5658f8`. Gate tree `f6283f6ad8348d28` passed all 72 items on x64. Each check mode ran 319 Lisp and 56 Workbench tests. Both packages passed typechecking.

### Two-host repeat and scheduled execution cost

The [two-host checkpoint](../sources/r3-tailnet.txt) for CL-012 through this review used `--base 8345863`. Request `r6952` on `7a7da5722113cc4c` passed all 126 items. Both uu (x64) and bling (AArch64) ran 319 Common Lisp tests in each mode. Workbench ran 56 tests per mode on uu and both packages passed typechecking there. The deployed scheduler identified itself as `b24aba9e4bbc` and the client's Gate source as `f00d4eacdefd`. The [roadmap's transport command](../../../14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/01-usage.md) reached the existing server without changing its installation. Reference replay with SBCL used local Gate.

The [timing experiment](../scripts/04-measure.mjs) measured the two correct representations using Gate's timing slot on uu. Each batch used the number of external COMMON-LISP names at bootstrap, 978, as its trip count. The driver first executes an untimed pass for each case, checks the result on every batch, then visits the cases in forward and reverse order twice, following CTK-LANG-001. It reports every observation. The two versions ran in separate jobs. Both used CPU 15 with zero other scheduled cores at job start and end.

| Batch of 978 | All names, median ms | Bound index, median ms | Relative change |
|---|---:|---:|---:|
| Construct, inspect and close a session | 5,515.78 | 2,308.98 | −58.1% |
| Evaluate one increment | 58.55 | 47.11 | −19.5% |
| Compile and execute one restart transfer per input | 809.05 | 690.82 | −14.6% |
| Evaluate one increment and explicitly collect | 496.43 | 172.09 | −65.3% |

The direct-call ranges overlap. Its four samples are insufficient to establish a speed improvement. The intervals for bootstrap, restarts and explicit collection are separated in this run. Bootstrap includes many collections while installing initial procedures. The representation also changes the work done when creating symbols. Neither factor was independently timed. Avoid generalizing these ratios to programs with different definition or allocation patterns.

Read [timing.csv](../sources/timing.csv) for the ranges. The [first collector](../sources/r3-time-all.txt) ran in `r6950` and the [index](../sources/r3-time-index.txt) ran in `r6948`. The driver and Gate timing configuration were identical. Use `scripts/05-timing-report.py` to check the result sums, table size and collection counts and reconstruct the report.
