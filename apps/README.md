# Compilers and experiments

[Repository](../README.md) · [Shared packages](../packages/README.md) · [Browser Workbench](workbench/README.md) · [Testing and benchmarks](../tools/README.md)

Each directory is a private npm workspace. Run `npm ci` once at the repository root with Node.js 22.18 or newer. The commands below run from that root. With `npm run … -w apps/name -- file`, the program resolves `file` inside its workspace.

## Eight experiments you can run immediately

Each one prints the intermediate decisions. Open the source next to the output to see which parts of the compiler the example builds.

| Command | What to look for | Source |
| --- | --- | --- |
| `npm run -s example -w apps/automata` | A recognizer shrinks from 12 nondeterministic states to four deterministic states and then three. The equivalence check finds no distinguishing word. | [Token expression](automata/src/example.ts) |
| `npm run -s demo -w apps/egraph` | Compare `strengthFirst` and `cleanupFirst`. Shifting twice costs more in this model than shifting the sum once. | [Cost experiment](egraph/examples/cost.ts) |
| `npm run -s example -w apps/halide` | Inline, root and strip schedules produce the same nine pixels. Compare producer evaluations and scratch space. | [Image schedules](halide/src/example.ts) |
| `npm run -s example -w apps/minikanren` | Compare the checked and specialized query plans. A known ground argument can save a check during unification. | [Relational queries](minikanren/examples/queries.ts) |
| `npm run -s example -w apps/hm` | Follow calls to a polymorphic function through unification, specialization and execution. | [Function instances](hm/src/example.ts) · [Optimize the bytecode with match and Datalog](hm/README.md#reuse-local-slots-with-two-other-compilers) |
| `npm run -s example -w apps/datalog` | Close a cycle in a graph and remove it. The number of reachable pairs goes from six to sixteen and back. | [Path maintenance](datalog/examples/paths.ts) |
| `npm run -s example -w apps/match` | Compare the number of discriminant tests under two column choices on every Boolean input. | [Clause selection](match/src/example.ts) |
| `npm run -s example -w apps/ask` | A SQL query with slow functions stops after twelve answers, is written to a file, and finishes in a second process. | [Saved query](ask/examples/reviews.ts) |

For an interactive version of the image and relational experiments, [build the Workbench](workbench/README.md). Its language laboratory includes Halide and miniKanren alongside Scheme, Common Lisp and Elixir. The JavaScript, Typed and C pages have their own examples.

## Languages and runtimes

| Guide | What it compiles | Where to start |
| --- | --- | --- |
| [C](c/README.md) | C11 and GNU extensions through Mid to several targets | [Frontend, linking and lowering](c/src/) |
| [Common Lisp](common-lisp/README.md) | A live Lisp world with closures, multiple values, object dispatch, verified bytecode and [resumable native code](common-lisp/README.md#selecting-a-second-backend) | [Live counter](common-lisp/examples/counter.lisp) |
| [Datalog](datalog/README.md) | Recursive rules with negation and best values, and incremental materialization | [Distances](datalog/examples/distances.ts) · [Allocation, store and load analysis](datalog/test/analysis.test.ts) |
| [Hindley–Milner](hm/README.md) | Rank-one polymorphism, specialization and lexical closures | [Runtime tests](hm/test/runtime.test.ts) |
| [Pattern matching](match/README.md) | Ordered, guarded clauses over products and recursive variants | [Recursive patterns](match/test/recursive.test.ts) |
| [Prolog](prolog/README.md) | An experiment: clauses to Mid, compared with the [logic textbook's](../logic/textbook/README.md) engines | [Append, run backwards](prolog/examples/splits.mjs) · [The shape of the code](prolog/README.md#the-shape-of-the-code) |
| [Elixir](elixir/README.md) | Sequential modules through pattern decisions, Ex IR and Mid | [Source](elixir/examples/demo.ex) or [saved parser output](elixir/examples/demo.json) without an Elixir install |
| [JavaScript](js/README.md) | JavaScript source and bytecode, with an interpreter and optimizing compiler | [Guided programs](workbench/projects/js/README.md) · [Language coverage and roadmap](js/ROADMAP.md) |
| [QuickJS](qjs/README.md) | The QuickJS C interpreter and versions specialized for individual functions | [Specialization code](qjs/src/) |
| [Scheme](scheme/README.md) | Closed programs, including hygienic macros and closures, to Mid | [Macro hygiene](scheme/examples/03-hygiene.scm) · [SICP compiler](scheme/README.md#run-the-sicp-compiler) |
| [Typed](typed/README.md) | A statically typed language with TypeScript syntax, its own optimizer and RV32 output | [Euclid's algorithm](typed/corpus/gcd/main.typed) |

## Bytecode, binaries and systems

| Guide | Input and output | Where to start |
| --- | --- | --- |
| [Compute shaders](shader/README.md) | SPIR-V or u32 maps to WGSL, Vulkan SPIR-V and Intel Xe-LP | [Shader example](shader/examples/map.comp) · [Compilation stages](shader/src/index.ts) |
| [EVM](evm/README.md) | Strict Yul blocks and objects to Cancun EVM bytecode | [CLI](evm/src/cli.ts) · [Change a pass and inspect the listing](evm/README.md#drive-the-compiler) |
| [Game Boy](gb/README.md) | SM83 binary translation to RV32 code images for the ESP32-P4 | [Design notes](gb/docs/) · ROMs are external |
| [JVM](jvm/README.md) | A verified Java 21 class using the supported integer bytecode subset to Mid | [Separate class file emitter](../packages/jvm/README.md) |
| [sched_ext](scx/README.md) | Restricted JavaScript scheduling policies through Mid to BPF C and eBPF objects | [Weighted policy](scx/examples/weighted.js) · try the interpreter before building an object |
| [SQLite](sqlite/README.md) | Datalog rules and SQLite's own plans to bytecode for its virtual machine, or to WebAssembly that the bytecode calls | [One question at every level](sqlite/examples/reach.ts) · SQLite's source is a pinned download |
| [WebAssembly](wasm/README.md) | Binary modules through decoding, validation and translation to Mid | [Frontend entry points](wasm/src/compile.ts) · [Wasm output](../packages/backend/README.md#run-a-generated-webassembly-function) |

## Domain-specific compilers

| Guide | Compiler question |
| --- | --- |
| [Automata](automata/README.md) | Can two recognizers be distinguished by any input word? |
| [Circuits and audio kernels](circuit/README.md) | How often can each value of a [simulated circuit](circuit/src/example.ts) change, and what is left to compute for every sample? |
| [Equality saturation](egraph/README.md) | Which equivalent expression should the compiler extract under a given cost model? |
| [Halide](halide/README.md) | How much temporary storage does a schedule trade for less recomputation? |
| [miniKanren](minikanren/README.md) | Which checks are necessary for a bounded search to produce the same answers? |
| [Ask](ask/README.md) | How can SQL with functions that take seconds ask as little as possible, and [stop half way](ask/examples/reviews.ts)? |
| [Q1 SQL](query/README.md) | How do statistics and join order change the physical plan for [these queries](query/examples/tour.sql)? |
| [Tix tensors](tensor/README.md) | How does [matrix multiplication](tensor/corpus/matmul.tix) in index notation become a CUDA kernel? |
| [Inference](infer/textbook/chapters/00-preface.md) | Which kernel for each step, and which choices together, let a [trained network](infer/src/example.ts) answer fastest? The guide is a textbook in 20 chapters. |

For a new language, choose a [representation and execution route](../packages/README.md) and read the [API design examples](../packages/toolkit/docs/api-design.md).
