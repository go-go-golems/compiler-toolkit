---
Title: How much of Compiler Toolkit depends on Mid
Ticket: CTK-046
Status: active
Topics:
    - tooling
    - testing
DocType: design-doc
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://apps/js/src/whole.ts
      Note: Eligibility and handler selection
    - Path: repo://packages/backend/src/compile.ts
      Note: Target boundary
    - Path: repo://packages/mid/src/ir.ts
      Note: Definition factory and module metadata
    - Path: repo://packages/toolkit/src/lower.ts
      Note: Identity check
    - Path: repo://ttmp/2026/12/12/CTK-046--mid-responsibility-and-dependency-audit/scripts/01-audit.py
      Note: Source and revision scope
    - Path: repo://ttmp/2026/12/12/CTK-046--mid-responsibility-and-dependency-audit/scripts/02-load.mjs
      Note: Controlled source import and decode
ExternalSources: []
Summary: "A two-revision audit of shared compiler contracts, the Mid import graph and the TJS exception boundary."
LastUpdated: 2026-12-12T15:37:40.333235479-05:00
WhatFor: "Decide which compiler changes belong in a local IR, Mid, the toolkit or a backend."
WhenToUse: "Before adding an operation, rewriting protected control flow or splitting a compiler package."
---

# How much of Compiler Toolkit depends on Mid?

Consider two small changes to a compiler. The first lets a JavaScript function compare a tag with a sequence of string literals even though the function contains a `try` statement. The second makes a branch on signed addition overflow compile to an arithmetic instruction followed by a conditional jump. Both can improve the same application. They require very different knowledge.

The first decision depends on where JavaScript can throw, which values a handler must see, and whether an unexpected input can still execute every required effect exactly once. Those facts are available in the JavaScript compiler. The second decision needs a precise definition of signed overflow and an agreement about which forms each machine selector accepts. Those facts are useful across languages. Moving the first decision into the shared representation would force every consumer to encounter a JavaScript policy. Hiding the second in a JavaScript helper would deprive the backend of a useful choice.

This article examines where the compiler actually makes those decisions. **Mid is optional across Compiler Toolkit, central to the C, Wasm and JavaScript native pipelines, and unusually broad as a package.** The strongest evidence of avoidable coupling is in how clients obtain services, how modules are described twice, and how a private definition reaches a selector. The immediate restriction on JavaScript specialization is local. I would keep the shared executable operations, improve specific interfaces where these obligations recur, and try the next optimization in TJS.

## 1. What would excessive coupling look like?

An intermediate representation (IR) is a set of operations together with rules for combining them into a program. In this repository the word *Mid* can denote an IR definition, a program built from that definition, the TypeScript package exporting it, or the whole optimization phase between translation and machine code. An edit to an optimizer in the package can leave the definition unchanged. A new instance of the same definition can make a selector reject a program, even when every operation has a familiar name.

Calling this a “god class” suggests a testable concern. Does a change in one compiler force edits in a central abstraction, then in clients that have no use for that change? There are several distinct observations to make.

| Observation | What it establishes | What still needs inspection |
|---|---|---|
| A source file imports a Mid name | A direct dependency in source, possibly only a type | Whether execution loads the package or depends on that implementation indirectly |
| Node loads a source module | The module is reachable from an entry in this configuration | Whether a particular pass runs, how long it takes or how much memory it retains |
| One commit edits two workspaces | The changes were submitted together | Whether a shared contract required both edits |
| A consumer checks an identity, index or signature | A concrete agreement that a producer must preserve | Whether the agreement belongs at this layer |
| A legal graph changes program behavior | Some semantic obligation was missed | Which layer still has enough information to express it |

The audit counts the first three and traces the fourth through source. The last is a design test. For example, a graph can have valid uses and branches after an exception handler was accidentally bypassed. We should be able to say which verifier would detect that change, or which behavioral case we would use when none can.

### Population and revision boundaries

I used the compiler worktree at `4b8603434cbfa02351a63f1f342a8ad1f5750cf4` and the local `main` snapshot at `557aa514fae582417198c9b6750f09f52ef6523c`. The common ancestor is `82502c2`. Between that ancestor and this main snapshot there is no source diff under `packages/{toolkit,mid,backend}/src`. This worktree contains experiments absent from main, including the private Mid factory and the interpreter specializer. The two histories overlap. Their totals cannot be added or interpreted as successive releases.

The census includes tracked TypeScript in `apps/<name>/src`, `packages/<name>/src` and `apps/gb/compiler`. The history starts immediately after `a3b80b4`, the rename-only extraction of the Wasm IR and passes. It includes early construction work and excludes merge commits. A source commit here means a commit touching at least one matching file. Tests, ticket prototypes, runtime languages such as RTQ, and tools outside those roots do not enter the count. I refer to a few tests below as examples of contracts. File references refer to the worktree snapshot unless specified.

## 2. The toolkit, the definition and the program

The reusable library in `packages/toolkit` lets a project declare operations, build functions, run passes and lower one definition to another. The public object `tk` exposes these operations in `packages/toolkit/src/index.ts`. The toolkit has no dependency on the Mid package. In particular, using `tk.ir` does not imply a commitment to a Wasm-like execution model.

A **definition** specifies the names, operands, attributes and semantics of instructions. A **module** groups functions built with one definition. A **function** can contain basic blocks, straight-line sequences ending in a transfer of control. A block parameter receives a value from each incoming edge. In static single assignment form (SSA) a computed value has one definition. That definition must dominate its ordinary uses, meaning every path to a use has passed through the definition. A block parameter lets the successor use one locally defined value when predecessors supply different inputs.

```mermaid
flowchart TD
    TK["Toolkit definitions, edges, passes, lowering"] --> J["Imported JavaScript IR and TJS"]
    TK --> M["Mid definition and modules"]
    TK --> Q["Query logical and physical IR"]
    TK --> T["Tensor and kernel IR"]
    TK --> G["Game Boy HIR and typed compiler IRs"]
    J --> R["Optional local analysis or IR"]
    R --> J
    J --> M
    C["C lowering"] --> M
    W["Validated Wasm translation"] --> M
    M --> P["Selected shared passes"]
    P --> L["Legalization for a target"]
    L --> N["Native selection and emission"]
    L --> B["Wasm subset"]
```

The arrows describe construction and program transformations. The toolkit supplies APIs to several paths. The optional local IR in the JavaScript path returns a decision to the original program. There is no requirement for the other projects to pass through Mid.

Three lines of a reduced example separate definition, module and function. The real test supplies the surrounding metadata discussed in Section 6.

```ts
const definition = createMid()
const program = definition.module()
const answer = program.fn('answer', [], b => b.ret(b['i32.const'](42)))
```

A value in `answer` knows its definition. A pass may inspect its kind, type and effect. An evaluator can compute its result. A lowering can require the very definition that created it. These are separate interfaces even when an application obtains them through one import.

### What Mid adds

Mid uses Wasm's integer and floating-point operations, SIMD values, memory model, globals, tables, calls and exception primitives as a common vocabulary. It also represents pointers, explicit stack frames, symbolic addresses, overflow and high multiplication. Today `ptr` is a 32-bit linear-memory address, even when the host is x86-64. That is a real data-layout decision. A compiler requiring arbitrary host addresses would need to establish a different contract. A name change would not make these pointers wider.

An operation's evaluator makes the representation executable. Compiler facts can impose conditions stronger than ordinary wrapping arithmetic. The implementation uses **poison**, an internal value representing a violated assumption whose result is unsafe to observe. Many ordinary computations propagate it. An effectful operation consuming it invokes undefined-behavior checking. A branch cannot silently choose a direction from it. Passing a value as an edge argument differs from using it as a condition. The implementation takes special care with `select`, which only needs the chosen value. See `packages/mid/src/ir.ts:9–38,539–586,762–785` and `facts.ts`.

This is a substantial contract. It permits a pass to reason about a computation, an interpreter to exercise it, and a target to lower it under the same assumptions. An extension that only supplies a spelling and an operand count has not specified enough for those uses.

### A reading guide to the package

A direct count of `Mid.ops` in this worktree gives 241 entries. This counts registered names, including families of closely related arithmetic and SIMD operations. The worktree contains 38 source files and 11,855 physical lines under `packages/mid/src`. The corresponding main snapshot has 34 and 9,454. Blank lines and comments count. To avoid counting the same code twice, each file has one primary responsibility in the inventory. Some files, notably `ir.ts`, implement several.

| Primary responsibility | Lines on branch | Start reading under `packages/mid/src/` |
|---|---:|---|
| Definition, metadata and factory | 822 | `ir.ts` |
| Module description and opcode tables | 681 | `module.ts`, `opcodes.ts` |
| Numeric, vector, runtime and poison semantics | 1,097 | `numeric.ts`, `simd.ts`, `runtime.ts`, `facts.ts` |
| SSA construction, verification, serialization and value facts | 812 | `ssa.ts:42`, `verify.ts:50,159`, `serial.ts`, `values.ts` |
| Ordinary optimization passes and utilities | 5,367 | `opt/pipeline.ts:47–89`, `opt/ranges.ts`, `opt/vectorize.ts` |
| Garbage collection root handling | 650 | `opt/gcroots.ts:97,242–251` |
| Interpreter specialization and checking | 1,758 | `spec/specialize.ts:1251`, `spec/check.ts` |
| Legalization | 310 | `legalize.ts:141–215` |
| Instrumentation and profile reading | 294 | `instrument/profile.ts`, `instrument/read.ts` |
| Root exports | 64 | `index.ts:30–64` |

Only 822 lines are in the definition file. Conversely, the definition file alone understates the size of the semantic contract. A change to a trapping instruction can affect numeric evaluation, verification, folding and selection. Physical size is useful for orienting a reader. It is a poor substitute for identifying which obligations travel together.

`optimizeMid` names an ordinary pipeline including inlining, tail recursion elimination, simplification, global value numbering, loop-invariant code motion, idiom recognition, promotion, loop unswitching and strength reduction. Global value numbering searches for computations that can share a result. Loop-invariant motion moves computations outside loops where that preserves execution. An export from `index.ts` does not imply inclusion in this list. For example, the C driver explicitly invokes `specializeMid` for interpreter specialization in `apps/c/src/index.ts:190–203`. The native driver makes further choices at `packages/backend/src/compile.ts:76–129`.

## 3. Who uses Mid, and who changes it?

A consumer can import an IR type to describe a field, read a profile without compiling anything, instantiate a module, or take responsibility for a whole lowering. These are different levels of dependence. I counted files with explicit import or re-export declarations for the relevant package names. Type-only means all recognized references to Mid in that file use type-only syntax. The unit is a file, so ten names imported together count once.

| Worktree source | Files | Import toolkit | Import Mid | Of which Mid type only | Import backend |
|---|---:|---:|---:|---:|---:|
| C | 32 | 4 | 8 | 3 | 2 |
| Wasm | 24 | 5 | 19 | 2 | 8 |
| JavaScript | 66 | 41 | 22 | 7 | 3 |
| QuickJS | 7 | 1 | 1 | 1 | 0 |
| Workbench app | 11 | 2 | 3 | 1 | 2 |
| Game Boy | 30 | 11 | 0 | 0 | 0 |
| Query | 24 | 9 | 0 | 0 | 0 |
| Tensor | 14 | 8 | 0 | 0 | 0 |
| Typed | 35 | 16 | 0 | 0 | 0 |
| Backend package | 68 | 50 | 34 | 4 | 0 |
| Mid package | 38 | 29 | 0 | 0 | 0 |
| Toolkit package | 17 | 0 | 0 | 0 | 0 |

Entries count direct package names. Internal relative imports do not appear in the package's own column. This explains the zero for Mid importing Mid. The full tables also include imports from the Wasm application. On main, JavaScript has 14 Mid-importing files among 40 and the backend has 33 among 66. The QuickJS workspace is absent from that snapshot.

Four examples establish that the toolkit is usable without the shared instruction set.

- `apps/query/src/logical.ts:216` and `physical.ts:225` define separate logical and physical plans. The rules in `rules.ts` can reason about columns and predicates before `lower.ts` chooses executable operators.
- `apps/tensor/src/ir.ts:92` and `schedule.ts:103` define tensor expressions and kernels. A scheduler can retain tensor relationships while choosing a kernel structure.
- `apps/typed/src/backend/rv32.ts:230` constructs an RV32 definition from the toolkit's edge and machine fragments.
- `apps/gb/compiler/hir/hir.ts:62` constructs its own high-level IR with block edges and project operations.

There is an important counterexample to reading the table literally. `apps/qjs/src/build.ts:17–23,72` imports only a Mid report type directly, yet it compiles QuickJS with the C compiler and includes the Mid package in its build cache inputs. Changing Mid can invalidate its build. The workbench is the converse. `apps/workbench/src/runners.ts:12–13` imports a Mid profile reader through a deliberately small entry point. The following experiment measures what Node loads in that case.

### A controlled change to one import

The Wasm decoder in `apps/wasm/src/binary.ts:6–26,125` reads binary instructions into a module description. Its value imports are the opcode tables `OPS`, `FC_OPS`, `FD_OPS`, vector construction `v128`, the feature set `WASM3`, the diagnostic constructor `malformed` and the reference-type constructor `refType`. None requires an optimizer. Yet importing the decoder reaches the interpreter specializer and garbage collection passes.

I ran each entry in a fresh Node v24.18.0 process with `--conditions=ctk-source`. A synchronous module load hook records distinct source URLs under `packages/mid/src/`. In the final process only, the hook replaces the contents of the root export file in memory with three re-exports. The decoder itself, the package resolver, and the three implementations stay unchanged.

```ts
export * from './opcodes.ts'
export * from './module.ts'
export * from './simd.ts'
```

| Entry in a fresh process | Distinct Mid files loaded | Interpretation |
|---|---:|---|
| `@go-go-golems/ctk-mid` | 38 | Whole current source package |
| `@go-go-golems/ctk-mid/profile` | 1 | `instrument/read.ts` |
| Internal `packages/mid/src/ir.ts` | 6 | `ir`, `facts`, `numeric`, `opcodes`, `runtime`, `simd` |
| `packages/backend/src/compile.ts` | 38 | Full root reachable |
| Wasm binary decoder, current exports | 38 | Full root reachable |
| Same decoder, three re-exports | 5 | Entry file, `module`, `opcodes`, `simd` and `numeric` |

The decoder input contains a single function taking no arguments and returning the 32-bit integer 42. Both runs produced the same JSON representation of the module, including signature, function index and `i32.const` at byte offset 24. This check only compares the serialized fields. A JavaScript `Map` of names, for example, is not meaningfully tested by JSON serialization. The hook establishes that the decoder can link with the smaller entry and handle this input. It does not establish complete Wasm conformance.

**The difference is 33 loaded source files.** This measures neither startup time nor heap usage. A process that immediately goes on to optimize a module could still load them all. Bundlers and distribution builds may also produce a different graph. The direct internal import is diagnostic. Applications should continue using package exports.

The simplest response is to keep the root for complete compilers. If a decoder or reader runs independently, use the pattern already implemented by `./profile` in `packages/mid/package.json`. A focused format entry could re-export the needed types and values and serve the decoder and, after checking its transitive imports, the validator (`apps/wasm/src/validate.ts:6–27`). A separate package introduces release and dependency management without addressing a demonstrated problem beyond what an entry can solve. I would measure an actual standalone consumer before changing packaging for performance.

### How often did a shared edit occur?

For each workspace I counted commits touching its source and then the subset that also touched Mid or the file `packages/mid/src/ir.ts`. A single commit can appear in several workspace rows. The union rows deduplicate it. A commit that touches the definition automatically touches Mid.

| Population | Branch commits | With Mid | With `ir.ts` | Main commits | With Mid | With `ir.ts` |
|---|---:|---:|---:|---:|---:|---:|
| C | 53 | 21 | 4 | 51 | 19 | 3 |
| Wasm | 34 | 13 | 7 | 33 | 13 | 7 |
| JavaScript | 130 | 8 | 4 | 57 | 4 | 2 |
| Game Boy | 15 | 0 | 0 | 15 | 0 | 0 |
| Workbench app | 6 | 1 | 0 | 6 | 1 | 0 |
| All apps under `src` | 213 | 37 | 12 | 134 | 31 | 9 |
| All apps including Game Boy compiler | **228** | **37** | **12** | **149** | **31** | **9** |
| Backend package | 32 | 14 | 8 | 21 | 11 | 6 |
| Toolkit package | 6 | 1 | 1 | 3 | 1 | 1 |
| All source in scope | 284 | 71 | 15 | 184 | 53 | 10 |

The earlier 37 of 213 result is reproducible when only application `src` directories count. Including the Game Boy compiler gives 37 of 228, or **16.2%**, and 12 of 228, or **5.3%**, for the definition file. On the branch 31 of the 71 Mid commits touched no other source workspace in scope. On main the corresponding count is 20 of 53. Query, Tensor and Typed have no source commits in this interval. Their use of alternative IRs is evidence of architectural independence. It supplies no estimate of how frequently they would change together with Mid.

JavaScript is the busiest application in this history and has a particularly low joint-edit rate. Of its 130 source commits, 122 left Mid source unchanged. C and Wasm changed with Mid much more often. The extraction, early pointer work, Wasm exception handling and later interpreter specialization all occurred inside this window. It would be misleading to treat the rates as probabilities for future work or the difference between branches as evidence of an improving trend.

## 4. What the fifteen definition edits actually did

I read the changes to `ir.ts` for every matching branch commit. The grouping below separates creation, changes in meaning, policy experiments and construction APIs. Hashes identify individual diffs. Two rows can involve the same subsystem for quite different reasons.

| Commit | Change in the definition file | Why it matters |
|---|---|---|
| `e81da55` | Establish the shared runtime and definition after extraction | Initial migration brought C and Wasm consumers together |
| `fb54f9c` | Mid-specific values, pointers, frames and facts | Established the distinction between Mid and the target subset |
| `bc4a62c` | Track stack objects as the stack pointer moves | Correctness of facts about object lifetime, confined to Mid in scope |
| `5dfdc85` | Add Wasm exception operations and runtime behavior | Translation, evaluation and native unwinding have to agree |
| `f3eb051` | Remove `mayThrow` from module metadata | The location of a translation decision can change without adding an operation |
| `93d3dd9` | Route throwing calls through exception capture according to `eh` | The evaluator must preserve the calling convention |
| `4ccd46e` | Introduce tail-call forms | Actual frame replacement affects execution and exception propagation |
| `a9f96c6` | Record `importsThrow` in metadata | Suppressing a pending-exception check creates a host-linking obligation |
| `b57bd97` | Introduce `COLD` block hints | Common layout and inlining policy, advisory metadata |
| `d29a7b3` | Add signed overflow predicates | A portable question with target-specific implementations |
| `4c94c0a` | Add `HOT_CALL` | An inlining policy experiment changed the definition file |
| `b4861ff` | Add signed and unsigned high multiplication | Shared arithmetic enables lowering division by constants |
| `6a0f82d` | Remove `HOT_CALL` | Reverses the policy experiment without changing application source in scope |
| `ec274c3` | Add specialization markers and `refine` | A C-driven optional service added names to the shared definition |
| `d66fac1` | Factor construction into `createMid()` | A private project definition exposed selector identity assumptions |

Three observations follow. First, `ir.ts` is a conservative proxy for definition changes. Adding a hint or moving a field counts, and changing an evaluator in an imported file can escape the count. Second, all four JavaScript-associated edits to this file also touched the backend. They concerned cold layout, arithmetic predicates, high multiplication and definition identity. None introduced a React operation into the default instruction set. Third, the other four JavaScript and Mid edits concerned SSA construction (`721f18f`), tracing (`cc66ab8`) or garbage collection roots (`9b1f79f`, `4b15a13`).

There are concrete negative controls. A checked string dispatch tree (`fa83cb9`), a specialized character search (`39d5ea6`) and integration of opt-in local passes (`80ca679`) changed JavaScript without touching Mid source. The backend changed native emission (`41ccdd3`) and attribution of x64 calls (`ff03ae2`) without touching Mid. The historical claim that every change spreads through Mid is too strong. The focused question is what a shared consumer is required to understand.

## 5. A shared operation that earns its place

Suppose the JavaScript compiler specializes a numeric addition to signed 32-bit inputs. The sum of 2,147,483,647 and 1 cannot be represented as a signed 32-bit value. A wrapping machine add yields −2,147,483,648. Returning that value as the JavaScript Number result would be wrong. The application knows how to continue with general number semantics. Mid only needs to expose the predicate that tells the caller when the specialized result is unusable.

```text
sum = i32.add(x, y)
overflow = i32.add_overflow(x, y)
if overflow
    transfer to the caller's general-number path
else
    continue with sum
```

In `apps/js/src/lower.ts:77–85` the overflow check follows the arithmetic operation. The evaluator at `packages/mid/src/ir.ts:583` compares the mathematical sum with its signed 32-bit conversion. Addition of two signed 32-bit integers is exactly representable in the evaluator's number format. The predicate therefore has a target-independent meaning. A C frontend can use the same question for explicitly checked arithmetic without adopting JavaScript's continuation. This does not require the C compiler to give ordinary undefined signed overflow JavaScript semantics.

**Legalization** rewrites operations into forms a chosen target can implement. At `packages/backend/src/compile.ts:82–85` the native driver keeps branch-only overflow predicates for x64 when enabled. It chooses expansion for AArch64 in this revision. `packages/mid/src/legalize.ts:141,197–200,296` implements expansion and checks whether the uses qualify. The x64 selector can associate the arithmetic with a branch on the overflow flag. A value materialized for other users poses a different problem from a predicate consumed only by a branch.

The simplest alternative would emit portable sign tests in the JavaScript compiler immediately. That works but discards the arithmetic relation the selector wants. Reconstructing it would require recognizing a specific expansion and its uses. Keeping a precise operation with a portable expansion lets different targets choose at their own boundary. The analogous high-multiply operations allow `opt/divide.ts` and `opt/simplify.ts` to express division by constants without embedding a target's instruction sequence in an application.

### Shared analysis with explicitly different policies

A garbage collection **root** is a live reference from which the collector must be able to reach an object. A moving collector may change the address. It is insufficient merely to keep the old address in a register over a call.

`packages/mid/src/opt/gcroots.ts:97–111,251` already separates two policies. Conservative mode stores potential pointers in frame slots and does not reload them. Precise mode identifies tagged roots, places them on a root stack and reloads them after calls that may collect. The C driver chooses the former when requested (`apps/c/src/index.ts:203–222`). The JavaScript runtime compiler provides the collector, stack globals and overflow routine for the latter (`apps/js/src/rtq/gc.ts:233`). The shared pass can inspect real call edges and values live across them. The runtime still determines which values are references and how the collector works.

Duplicating the entire pass in each runtime would duplicate the analysis of values live across calls. Requiring every application to adopt a JavaScript root stack would make the C case incorrect as an interface. An optional shared pass with a concrete contract is the useful middle ground. This is also why `GC_ROOT` matters when a local pass replaces one call with another.

## 6. A stronger dependency than a shared opcode

A native consumer accepts two descriptions of the same program. The signature in `packages/backend/src/compile.ts:76` is approximately the following, omitting defaults.

```ts
compileMid(m: WasmModule, ir: ModuleOf<MidIR>, opts: CompileOptions,
           times: Record<string, number>): Compiled
```

`WasmModule` describes the external organization of a program. It includes imports, defined functions, types, globals, tables, memories, exports, element and data segments, start function and names. `ir` contains the SSA function bodies. Its `ModuleMeta` at `packages/mid/src/ir.ts:787–806` includes function names, resolved signatures, a type table, the import count, globals, tables and optional tag signatures, stack pointer and import-throw information. Individual functions have their own indices and signatures. The type table is indexed by type number. The array of function signatures is indexed by function number. Confusing these integers silently changes the meaning of a call.

Take the example in `packages/backend/test/local-mid.test.ts:7–19`. The function `answer` returns 42 and has no parameters. Even here the caller provides a Wasm description with a signature in `types[0]`, a function with type index zero, an export and numerous empty sections. The caller creates a private Mid module, installs the corresponding names and signatures and gives the function metadata index zero. The test selects both x64 and AArch64. It shows that native compilation currently uses this module description even for a program with no decoded Wasm body.

Two production clients prepare these views. `apps/js/src/rtq/lib.ts:172–202` computes a list of function names, interns signatures, creates resolved metadata, then constructs the Wasm shell. `apps/c/src/lower/program.ts:296–318` also installs metadata and builds a Wasm module. Neither compiler needs to serialize a Wasm binary to generate native code. They do have to honor its indexing conventions.

### Walk through a deletion

Consider one imported function at index 0, one dead definition at 1 and one exported live definition at 2. After deletion, the live definition must become function 1. The import stays at 0. The type numbers need not change. The slot occupied by the live definition in `module.funcs` moves from 1 to 0 because this array excludes imports.

```text
                          before                after
function index            0      1      2        0      1
meta.fnNames              host   dead   live     host   live
module.funcs              typeD  typeL           typeL
export target                           2               1
live function meta.index                2               1
```

`packages/mid/src/opt/dead.ts:40–58` computes one old-to-new mapping. It removes functions, rewrites references in surviving bodies, filters `meta.fnNames` and `meta.funcTypes`, updates the shell's functions and any code entries, and rewrites exports, constant expressions referring to functions, start and names. This is good use of a common implementation. It also demonstrates how easily a future transformation could update one view and miss another. Ordinary SSA verification has no reason to look at an external export table.

I would preserve the common algorithm and introduce a **focused consistency check** at this existing two-object boundary if we change it. The two real producers are C and JavaScript. Limit the first check to their completed modules with function imports first, direct function references and resolved function types. Apply the check before selection and after renumbering in checked builds. Reuse `funcTypes` and `importCount` in `packages/mid/src/module.ts:208–216`. Compare the signatures after converting internal pointer types to their linear-memory representation where the producer does so. The pseudocode expresses relationships, with signature comparison by meaning.

```text
n = importCount(shell, 'func')
resolved = funcTypes(shell)
require n == meta.imports
require len(meta.fnNames) == len(meta.funcTypes) == n + len(shell.funcs)
for each defined function f
    i = f.meta.index
    require its index is unique and is a definition index
    require meta.fnNames[i] == f.name
    require signature(f) agrees with meta.funcTypes[i]
    require resolved[i] agrees with meta.funcTypes[i]
for each reachable direct reference and function export
    require the referenced function index exists
```

For the example, retargeting the export to the wrong *existing* function could still pass an index-range check. A focused behavioral test should invoke the export and check the result. Collect a fixture from each producer and include an imported function, a dead definition and a surviving exported function. Mutate a signature and an index independently to establish what the check can catch. Reuse the existing Mid verifier for body-local constraints and keep the cross-object comparison where both inputs are available.

The simplest alternative is to document the dual representation and rely on the existing removal routine. That remains reasonable while there is only one mutator. A wholesale new module model would affect layout, linking and every emitter. It is premature. If another client needs to renumber or construct both views, factor out the specific derivation of signatures and names first. Keep the application in charge of exports, data initialization and runtime globals. This proposal is a consequence of reading the code, not a claim that an index bug occurred.

## 7. A private definition can still reach the backend

The four React enumeration experiments answer a more precise design question. If the decision is to replace one general enumeration operation with a guarded implementation, where should the operation live? A JavaScript `for…in` loop may see inherited enumerable keys. A fast path that lists only own keys needs evidence that the general traversal would yield the same result, including shadowing. The helper can perform the checks and use the ordinary traversal on a miss. All four experiments used the same helper.

| Representation | What the compiler changed | Six-render process instructions |
|---|---|---:|
| Original comparison build at `2e41a57` | Before addition of the helper | 475,000,948 |
| CTK-JS-031 | Operation in typed JavaScript IR | 432,446,269 |
| CTK-JS-032 | Temporary operation in a private Mid definition | 432,448,682 |
| CTK-JS-033 | Extract, rewrite and project a separate IR | 432,446,283 |
| CTK-JS-034 | Retarget an existing Mid call | 432,446,273 |

These are the earlier CTK-JS-030 `design-doc/04` Callgrind counts. All four variants selected 34 sites at 21 distinct caller and location pairs. Five callers reached the helper 18,396 times. All returned Node's `51078 891038458`. The three variants using the ordinary definition emitted identical assembly in that experiment. The private variant differed in stack-slot placement and cost 2,409 more process instructions than the direct call version. The comparison offers little reason to choose based on runtime. These counts measure neither compilation cost nor elapsed time. The pre-experiment build also predates the helper. Its difference from the other rows cannot be credited to any one way of representing the operation.

### Choose the representation by what needs proving

**A known call.** `apps/js/src/ssr-intrinsic.ts:7–26` finds `ForInEnumerate` and `SSREnumerate` by name, checks compatible unary signatures, then updates the target of eligible calls. There is no intermediate operation to remove. This is the simplest solution when the full decision is a call substitution. A type check alone cannot establish the helper's semantic equivalence. That is the helper's contract and must be exercised separately.

**A relation among operations.** `apps/js/src/ssr-ir.ts:7–39` defines two effectful operations, `chain_keys` and `guarded_own_keys`. It constructs a tiny function on a receiver, attaches the original site, applies a rule, then verifies both SSA and the exact one-call return shape. Only then does it update the builtin at the original site, retaining users and effect order. For this single call the extra machinery buys little. The value of the approach is clearer in `apps/js/src/ssr-indexed.ts:6–49`.

```text
name = next(object, position, keys)
value = read(object, name)

when the receiver relation holds
    keep the original next
    replace read with checked_read(object, name, position)
```

The position is a hint. A runtime check must still establish that it names the correct property now. The local verifier checks that the two receiver operands agree, the name is the original result, the position comes from that same enumeration, and the result reaches the return directly. An SSA verifier alone would accept a second call or another well-defined position. The separate IR makes the application-specific proof short while avoiding changes to the rest of the compiler.

**A temporary operation mixed with actual Mid values.** `apps/js/src/ssr-mid.ts:9–48` calls `createMid().op('ssr.enumerate', …)`. The operation is effectful, has a tagged result and explicitly invokes `strict` for poison handling. `createMid` has already wrapped the operations that existed at construction time. Later additions must supply their own handling. The code uses type assertions at the ordinary-module boundary, transfers locations and `GC_ROOT` explicitly, validates the temporary operation and replaces it with a normal call before the shared call graph and collector passes.

At this point all instructions can look ordinary while the module still belongs to the private definition. `packages/toolkit/src/lower.ts:49–53` compares `mod.ir` to `this.from` by object identity. Two independent definitions can assign different evaluators or control semantics to the same name. Removing that check would discard useful protection. Casting the TypeScript type cannot change the object.

Commit `d66fac1` fixed this particular crossing by giving the native selector factory the incoming `ir.ir` at `packages/backend/src/compile.ts:124`. The regression test constructs a private module containing only ordinary instructions. Even that is enough to exercise the boundary. It does not certify every possible extension, serializer or target.

The least expensive choice for a new project is therefore a direct call for a known substitution, a local rule or projection for a relationship, and a private definition only for transformations that actually need a new operation interspersed with Mid operations. A general extension registry would still have to enforce the same effect, poison, lifetime and selection obligations. The data does not justify one.

## 8. Which IR blocks the next JavaScript optimization?

The answer depends on which operation we follow. At the point where the compiler decides whether to replace a JavaScript equality comparison with a checked identity comparison, it is translating into **TJS**, its typed JavaScript IR. Mid receives the result of that choice. At the point where the compiler selects a branch on signed overflow, Mid carries exactly the information the backend needs.

### A worked example from the renderer

The earlier CTK-JS-035 study follows `renderElement#2ad511063387` in the bundled React server renderer. At bytecode offsets 1231–1374 it decides how to finish an HTML element by comparing its tag with 21 string literals. All comparisons use feedback slot 175, a location where the training run records operand categories. The slot saw strings. A static profile is evidence about previous executions and provides no guarantee about the next input.

A canonical, or internalized, string is represented by the unique stored string for its contents in the relevant runtime. If the literals and subject are canonical, comparing their tagged identities implements string equality. JavaScript also accepts a dynamically constructed string with the same contents and different storage. Merely proving that the subject is a string is insufficient.

The stage capture shows the same TJS value `%a3` on the left of all 21 tests. The first few comparisons have the following form, shortened from the earlier capture.

```text
b1231
    a = generic_compare strict_eq %a3, "title"
    branch a, b1381, b1239
b1239
    b = generic_compare strict_eq %a3, "style"
    branch b, b1381, b1246
b1246
    c = generic_compare strict_eq %a3, "script"
    ...
```

Six measured renders entered this chain 9,942 times and executed 208,764 generic comparisons at those sites. That is about 21 comparisons per entry. This is a count of executions attributable to the chain. It cannot be converted into a fraction of elapsed time without cost measurements. The sequence of decisions explaining the generic calls is visible in source.

1. `apps/js/src/translate.ts:394–425` reads the bytecode's protected ranges. For an operation marked as potentially throwing in such a range it creates a continuation and ends the current block with `catch_branch`. Edge 0 is the handler and edge 1 the continuation. The imported graph carries the exceptional path explicitly.
2. `apps/js/src/narrow.ts:115–124` skips a function containing a `catch_branch` when preparing profile-driven narrowing. `whole.ts:534` also excludes such a function from its speculative route. The captured renderer has 55 of these terminators. These count control transfers in the representation, not runtime exceptions or source-level catch clauses.
3. `whole.ts:802–825` requires a speculative region with live state, a slow path that can bail out and string-only strict-equality feedback. A **bailout** transfers execution from specialized code to a general implementation at an appropriate program point with the values it needs. The function-wide exclusion prevents this use of the profile.
4. `whole.ts:902–904` would emit `string_identity` on a checked subject. `checkedString` already reuses a dominating check. The missing ingredient at this site is permission to create the first check. A later pass cannot eliminate 20 redundant checks that were never created.
5. During lowering, `whole.ts:1751–1764` can reject an immediate integer, inspect the object's map (its runtime layout descriptor), and accept either internalized one-byte or two-byte string representation. A checked equality becomes a tagged comparison. The generic form calls a comparison builtin instead. `ssr-dispatch.ts:19–41` requires a checked subject, so rearranging the decision tree alone also misses this case.

An optimizer seeing an ordinary call in Mid would have to recover the meaning of the helper, the string convention, the earlier control flow and the correct fallback point to reverse this choice. That information is already available to the JavaScript compiler.

### What the V8 comparison does and does not establish

The earlier investigation captured two TurboFan compilations of the same function. The second graph contains 21 distinct checked subjects at typed lowering and still has them after loop peeling. In the recorded load-elimination graph there is one. In the later graph all 21 `Word64Equal` operations take checked node 1003 as their first input. The first compilation also shares one checked input, node 962. Graph counts refer to one compilation. The 208,764 figure above counts dynamic CTK calls. Comparing them directly as an instruction speedup would mix units.

A **failed speculation** and a **thrown exception** have different meanings. An input may fail a representation check while being a perfectly valid JavaScript value. Deoptimization can recover a general execution state for it. A thrown JavaScript exception has language-defined effects, including selecting the correct handler and executing required cleanup. A compiler must preserve that behavior whether or not it can deoptimize.

The observed eager V8 exit was at bytecode offset 1386 for insufficient feedback on a named property access. In the second compilation `insertionMode` uses a map check and a field load. Both versions retained the shared string check. The capture does not show a thrown exception causing that deoptimization or a failed string check causing recompilation. It establishes that this implementation can optimize the chain despite the surrounding control flow. The two graphs and their origin records are in CTK-JS-035 `sources/v8-switch.txt`. This audit reuses that capture.

### Why a blanket change would be unsafe

When lowering a TJS block, `whole.ts:1629–1636,1735,2096` recovers its handler from the terminating instruction. An operation that can throw checks for the pending exception and transfers to the handler, or propagates out of the function. On success lowering continues, eventually following the normal successor. The translator already separates protected throwing instructions. A subsequent transformation must preserve that partition or reconstruct its meaning.

Suppose a pass introduces a guard after a potentially throwing getter and moves the old terminator into the new suffix. In the prefix, lowering may now find an ordinary branch instead of the handler. All remaining SSA uses may still be well formed. The getter could propagate past its original catch. If the guard misses after a successful getter, resuming before the getter can run an observable side effect twice. There are two obligations here, preserving the exceptional destination and preserving the resume point.

```mermaid
flowchart TD
    A["Previously evaluated effect, such as a getter"] --> X{"Pending exception?"}
    X -->|yes| H["Original handler with values from the throw site"]
    X -->|no| G{"Canonical subject at the first test?"}
    G -->|yes| F["Identity tests in source order"]
    G -->|no| S["Original comparisons on the existing subject"]
    F --> E["Original matching exit or default"]
    S --> E
    E --> C["Continue with original cleanup obligations"]
```

The diagram describes the proposed local case. It preserves the preceding effect and its exception path. A miss reuses the existing subject. For the first experiment require a chain outside an active protected block, with a single subject, immutable canonical literal operands, distinct labels, private intermediate results, no side entrances, no intervening effects and reusable exits with their arguments. Verify that shape in the actual graph. The presence of the switch in the trace alone does not prove every precondition. If the site fails them, record which one failed and leave it alone.

```text
match the first comparison and verify the entire chain
preserve the original comparison chain as the generic successor
at the first test, after prior effects
    if the subject is not canonical, enter the generic successor
    compare the checked subject with each literal in order
    jump to the first original matching exit with its arguments
    if none match, jump to the original default with its arguments
```

A local returning fallback is simpler here than reconstructing an activation. Strict equality on already evaluated values does not invoke conversion hooks. The guard must avoid dereferencing an immediate value and account for both canonical representations, as the existing lowering does. Keep the old path out of the transform's own matching worklist. Preserve source locations for the tests. Measure how much code duplication costs. This is a proposal for CTK-JS-040. This audit changes no compiler behavior.

## 9. What can other frontends reuse?

### Structural control flow

`tk.frag.edges` provides block arguments and edge updates. In `packages/toolkit/src/frag.ts:237–261`, `setEdge` replaces the relevant operands, updates use records and predecessor multiplicity, and distinguishes a new target from a change only to arguments when recording a revision. `tk.std.verifySSA` in `packages/toolkit/src/std/passes.ts:39` checks block structure, use records and dominance. These are useful in every frontend using this graph convention.

The application still decides what the edge means. An inliner copying a callee into a protected call site has to connect the callee's uncaught exceptions to the caller's active handler. `apps/js/src/inline.ts:204,244` currently excludes important cases. A guard insertion and an inliner are two plausible consumers of a common block-edit operation. Before adding that operation, write both transformations in terms of the existing edge primitives and compare which updates are actually identical.

Wasm supplies a useful comparison. `apps/wasm/src/translate.ts:323–353` checks `exn.pending`, matches a tag, extracts typed payloads and clears pending state according to the catch behavior. `packages/mid/src/ir.ts:787–817` describes tag signatures, optional import-throw information and runtime exception capture. These are concrete execution semantics. A generic helper that assumes handler edge zero and JavaScript's pending value would encode the wrong convention for other clients. A helper moving a suffix, repairing uses and connecting caller-specified successors might serve both. The second use must be demonstrated before changing the toolkit.

### Effect and dataflow contracts

A dataflow analysis computes what is known at program points from incoming facts and the operations along the way. `apps/js/src/maps.ts:1–20` tracks receiver shapes and known values of named fields. A store invalidates facts for objects that might alias the receiver. A join keeps a known field only when incoming paths agree. A generic call can execute arbitrary JavaScript and discard that knowledge.

```js
const before = other.x
const value = props[key]
const after = other.x
```

Suppose the first read sees 1 and a getter for `key` writes 2 into `other.x`. A fast field read might prove that it executes no getter. What matters is which paths can reach the second read.

| Miss behavior | Incoming state at the next optimized read | Correct consequence |
|---|---|---|
| Leave optimized execution permanently at this point | Only the proved hit reaches that successor | A known value can be reused if no other write intervenes |
| Invoke a getter and return to the join | The getter can mutate `other`, even through an alias | Drop the old field fact on the miss and merge both predecessors |
| Throw while performing the getter | The normal join is not reached by that throw | Preserve the handler and its state, including writes already performed |

Selecting a returning helper after load elimination has already replaced `after` by `before` can leave an incorrect program. Marking the new helper as effectful or recomputing graph revisions will not recreate a deleted load. `apps/js/src/ssr-indexed.ts:22–27` avoids this particular change of contract by excluding a keyed load whose miss bails out. The distinction between a compiler's cached analysis being current and a program's heap remaining unchanged is essential.

Start with a conservative returning-call rule in the application, or preserve an existing terminal bailout where valid. Refine it only after observing what the conservative rule costs. A second case is array append, which can change the array's length and storage and may allocate. Neither a single “pure” annotation nor a universal JavaScript heap model in Mid is an adequate answer. Shared clients can already reuse the toolkit's dataflow iteration and graph revision machinery. The information that flows through them belongs to the analysis that can justify it.

## 10. Decisions and an implementation sequence

The recurring question is which representation still contains the facts needed to justify a rewrite. Late lowering is useful for arithmetic instructions whose machine form depends on the target. It is risky for a choice that needs the exact point at which an earlier JavaScript effect occurred. The smallest sufficient representation can differ even within one optimization.

| Decision | Simplest useful approach | When additional infrastructure is justified |
|---|---|---|
| Substitute one known service | Verify its signature and effects, retarget the call | Use a local representation if the proof relates several instructions |
| Express a relation between an enumeration position and a read | Extract a small graph, verify the relation and project to the original site | Extend a definition only if the transformation requires ordinary Mid values and temporary operations to coexist |
| Preserve a portable arithmetic fact through selection | Keep an executable Mid operation with a portable expansion | Teach a backend to consume it directly when the target benefits |
| Keep unrelated readers small | Use a focused package entry where loading matters | Split packages only for independently needed ownership, dependency or distribution boundaries |
| Keep two module views consistent | Continue using one renumbering routine, check their agreement at the shared boundary | Factor construction when the same derivation recurs across producers |
| Edit protected control flow | Define the language's exceptional and resume semantics locally | Share graph edits after guarded insertion and inlining demonstrate the same mechanics |
| Share facts across fast and slow paths | Make terminal and returning misses explicit to the owning analysis | Introduce a reusable contract only when a second analysis needs the same distinctions |

### The next experiment

**CTK-JS-040** is the first implementation I would authorize. Capture the eligible TJS shape and its original joins, implement one local canonical-string guard with the old comparisons as fallback, and keep linear case order. The simplest comparison is today's unchanged chain. A decision tree would change a second variable. A change to general exception handling would have a larger correctness surface.

Check an early match, a late match, default, a dynamically constructed equal string, a non-string, and an effectful case that must remain untouched. Exercise a throwing getter and a cleanup counter before the chain. Compare the result, thrown value and effect counts with Node. Verify SSA and check transformed source origins. Count calls specifically at offsets 1231–1374 on the same six-render input and measure emitted size. Compare elapsed execution with the combined CTK-JS-035 build under the same timing protocol if a run is authorized. If the site does not qualify, document why. If generic calls disappear with negligible elapsed benefit, stop using this switch to justify a general exception-handling rewrite.

### Later

- **CTK-048** should study protected splits if a valuable case actually crosses a throwing operation. Compare guard insertion with inlining before introducing a toolkit API.
- **CTK-049** should test the aliasing getter and an append before allowing a returning slow path to replace an existing bailout.
- **CTK-047** should examine composable definitions if another real client needs an operation mixed with Mid. Include the consumer identity check and the survival of roots and locations.
- **Module consistency** can be addressed at the next change to either producer or the shared renumbering routine. This audit found a maintenance obligation and no demonstrated wrong export.
- **Packaging** can use a format entry if standalone decoding matters. The load experiment gives a file count and leaves the cost to a user of that entry unmeasured.

No compiler code, target ABI, package exports, performance baselines or gate configuration changed in this audit. A fresh V8 trace, a benchmark run and a migration to another IR would not answer the source dependency question. The evidence supports improving the few boundaries that carry a real correctness obligation while leaving ordinary application experiments easy to build.

## 11. Reproducing and reviewing the evidence

The ticket lives at `ttmp/2026/12/12/CTK-046--mid-responsibility-and-dependency-audit` in the compiler worktree. Run from its repository root with the Git objects available. The first command reads pinned Git trees. The Node experiment reads the checked-out source, so use the compiler source at `4b86034` or an audit commit with the same compiler sources and workspace links. Node v24.18.0 was used for the synchronous hook.

```sh
A=ttmp/2026/12/12/CTK-046--mid-responsibility-and-dependency-audit
python3 "$A/scripts/01-audit.py"
node --conditions=ctk-source "$A/scripts/02-load.mjs"
node --conditions=ctk-source --input-type=module -e "import { Mid } from '@go-go-golems/ctk-mid'; console.log(Mid.ops.size)"
git diff --name-status 82502c2..557aa51 -- packages/mid/src packages/backend/src packages/toolkit/src
git show d66fac1 -- packages/mid/src/ir.ts packages/backend/src/compile.ts
git show d29a7b3 -- packages/mid/src/ir.ts packages/mid/src/legalize.ts
```

The history script reads `git ls-tree` and `git archive` for source contents and `git log --no-merges --name-only` for the edit populations. The import recognizer reads explicit literal package names in static imports and re-exports, including multiline named bindings. It records syntax. It does not resolve arbitrary aliasing, side-effect imports, dynamic imports, type erasure through the TypeScript checker or transitive use. The runtime probe has a different purpose and covers only the listed entries.

| Artifact under the ticket | Review use |
|---|---|
| `scripts/01-audit.py` | Exact revisions, file selection, import grammar and grouping |
| `sources/{branch,main}-imports.tsv` | File, line, package, syntax and imported name |
| `sources/{branch,main}-surface.tsv` | Direct file populations by workspace |
| `sources/{branch,main}-mid-files.tsv` | File classification and physical lines |
| `sources/{branch,main}-history.tsv` | Joint edit denominators for each view |
| `sources/{branch,main}-mid-edits.tsv` | Commit, other workspaces in scope, files, areas and subject |
| `scripts/02-load.mjs`, `sources/load.tsv` | Fresh-process module sets and the controlled export substitution |
| `log/01-diary.md` | Probe limitations, commands, failures, commits and publication |

For the earlier experiments, read CTK-JS-030 `design-doc/04-what-belongs-in-mid-after-four-experiments.md` and CTK-JS-035 `design-doc/03-can-a-native-javascript-compiler-catch-v8-on-react-ssr.md` under `ttmp/2026/12/12`. The latter identifies the native cost archive and both V8 compilations. The toolkit reference lives at `packages/toolkit/docs/guide.md` and the original design decisions at `packages/toolkit/docs/design.md`.

### Questions for a first code review

1. In the deletion example, why does the live definition move to slot 0 in `module.funcs` but remain at function index 1? Check whether an imported function occupies a slot in each array.
2. If a private module contains only `i32.const` and `ret`, why can a lowering still reject it? Compare the definition object in `Lowering.run` with the incoming module.
3. If a getter writes through an alias before returning, which incoming edge invalidates the known field? Draw the graph twice, once with a terminal bailout and once with a returning call.
4. If the renderer has 55 exceptional branches, how many of them are known to execute during the measured renders? The static graph alone cannot answer. This is why the audit separates structural evidence, dynamic counts and elapsed measurements.
