# compiler-toolkit

A compiler toolkit, and compilers built on it.

The goal is a toolkit that supports many kinds of compiler, not only the traditional arrangement of language front
ends and machine-code backends, and that makes it easy to iterate: to try a new optimization, a different
intermediate representation, or a new architecture for a whole compiler, and to measure what it changes. The toolkit
itself ([`packages/toolkit`](packages/toolkit)) is a small library for that: an IR is a set of operations, each of
which can carry its meaning as an `eval`, so every stage of a compilation can be run; passes, rewrite rules and
lowerings change the IR; and every change is recorded, so any output can be traced back to the source.

For new or revised compiler APIs, follow the [JavaScript API design guide](packages/toolkit/docs/api-design.md).
It covers composition, callback timing, documentation, inspection and the role of Mid.

The rest of this repository is the toolkit in use, each part a test of how far it carries:

- **Front ends** for several kinds of language: C ([`apps/c`](apps/c)), WebAssembly ([`apps/wasm`](apps/wasm)),
  JavaScript through V8's bytecode ([engine](apps/js/README.md) and [UI language roadmap](apps/js/ROADMAP.md)),
  a small typed language ([`apps/typed`](apps/typed)), a SQL subset ([`apps/query`](apps/query)), a tensor notation ([`apps/tensor`](apps/tensor)), and Game Boy machine code
  ([`apps/gb`](apps/gb)).
- **A shared IR**, mid ([`packages/mid`](packages/mid)), with one optimizer: C and WebAssembly lower to it today, so an
  optimization written once serves both.
- **Backends** for mid ([`packages/backend`](packages/backend)): WebAssembly, x86-64, AArch64 and RV32. Other
  compilers here target what their domain needs instead: CUDA (Tix), physical query plans (Q1), RV32 code images of
  their own (Typed, the Game Boy compiler).
- **Tools for iterating:** a gate that runs every suite on every host from one command ([`tools/gate`](tools/gate)),
  and a benchmark runner that times the builds against clang and gcc ([`tools/bench`](tools/bench)).

| Path | What it is |
|---|---|
| [`packages/toolkit`](packages/toolkit) | [`@go-go-golems/compiler-toolkit`](https://www.npmjs.com/package/@go-go-golems/compiler-toolkit): IRs, passes, rewrite rules, lowerings, a standard library of compiler algorithms, and provenance from every output back to the source. Start with its [README](packages/toolkit/README.md) and [guide](packages/toolkit/docs/guide.md). |
| [`apps/`](apps) | Real compilers written with the toolkit, each its own package. |
| [`apps/c`](apps/c) | ctk-c, a C11 compiler: preprocessor, parser and type checker, lowered to mid with provenance to C lines, then through mid's optimizer and packages/backend to WebAssembly, x86-64, AArch64 and RV32; wasi-libc as its C library; it builds SQLite, Lua, QuickJS, Doom and other real programs. |
| [`apps/elixir`](apps/elixir) | Compile sequential Elixir into executable Ex IR with ordered patterns, guards and self tail calls. Start with the [demo](apps/elixir/examples/demo.ex) or its saved syntax tree. |
| [`apps/js`](apps/js) | ctk-js, a JavaScript engine in V8's shape: node 22's Ignition bytecode imported and checked, ign (an SSA IR with one op per JavaScript operation, whose evals are the interpreter, tested against node's output on a corpus), tjs (typed, speculated int32 with checks and check elimination), lowered to mid and run as Wasm and native code; rtq, a runtime language for its builtins. |
| [`apps/gb`](apps/gb) | gb-riscv32: a binary translator. Game Boy (SM83) games compiled to RV32 on the host (discovery from training runs, regions, an SSA IR with an O2 pipeline, linear-scan allocation, a byte-exact encoder) into code images that the ESP32-P4 of a PicoCalc loads from its SD card, beside an interpreter; the ROMs stay outside git. |
| [`apps/query`](apps/query) | Q1, a SQL subset: parsed, optimized (rewrite rules, DPccp join ordering, a cost model), lowered to physical plans and executed. |
| [`apps/tensor`](apps/tensor) | Tix, tensor index notation (`y[i,j] = sum(k) a[i,k] * b[k,j]`) compiled to CUDA: kernels and their tiled variants, chosen at run time by problem size, that compute the language's meaning bit for bit. |
| [`apps/typed`](apps/typed) | Typed, a small statically typed language with TypeScript's syntax, compiled to RV32IMF images and run on an emulator. |
| [`apps/wasm`](apps/wasm) | A WebAssembly compiler: a validating front end using the shared interpreter, translating to mid and compiling through packages/backend; the spec runner on every engine, the native runtime, the P4 firmware. |
| [`apps/workbench`](apps/workbench) | Build standalone pages for C, JavaScript, Typed and a five-language laboratory. Inspect stage graphs, compare passes and run examples offline. |
| [`packages/workbench`](packages/workbench) | Shared browser shell, project persistence, compiler worker protocol and the trace printer used by C, JS and Elixir. |
| [`packages/run`](packages/run) | Instantiate a Mid program, run WASI commands on the interpreter or WebAssembly, and link and run native code. |
| [`packages/mid`](packages/mid) | `@go-go-golems/ctk-mid` (private): mid, the SSA IR on blocks with parameters that front ends lower into (WebAssembly through apps/wasm's translator, C through apps/c's lowering; Typed still has its own IR): Wasm's operations with an exact eval each, pointers, frames and symbols, facts checked by the interpreter (poison, `UBError`), a verifier, the module description, an SSA builder, the legalization to the Wasm subset, and the optimizer (`mid.standard.run`) with the target-independent passes the backends run. |
| [`packages/backend`](packages/backend) | `@go-go-golems/ctk-backend` (private): the backends of mid: x86-64 (register allocation over block parameters, a guard-region runtime, SIMD) and AArch64 assembler text, RV32 code images (its legalization, an emulator runtime; they also run on an ESP32-P4), and Wasm (the structurizer and the encoder). |
| [`packages/rv32`](packages/rv32) | `@go-go-golems/rv32`: RV32IMFC for the ESP32-P4: an encoder whose bytes equal GNU `as` + `ld`, a disassembler, an emulator, code images and a P4 cycle model. |
| [`tools/bench`](tools/bench) | The benchmark runner: workloads (apps/wasm's kernels, apps/c's real-world workloads) × builds (clang, gcc, our backend, ctk-c, SIMD) × engines (this machine, the P4 cycle model), in rounds, into one results format, timed on uu. |
| [`tools/gate`](tools/gate) | The gate: does this tree pass? Every suite (each workspace's tests, the spec suites on every engine, the C corpora, the benchmarks' checksums, the real-world ladder; native engines by default, the interpreter and the RV32 emulator on request) on the laptop, uu (x86-64) and bling (AArch64), from one command, with counts as data. |
| [`tools/uu`](tools/uu) | The shared machine for gates and timed runs: setup and the timing protocol (`timed.sh`). |

The repository is an npm-workspaces monorepo. The applications depend on the toolkit through the workspace link, so
a change to the toolkit and the application that needs it are built and tested together.

```sh
npm install                        # once, at the root
npm run spec:fetch -w apps/wasm    # once: the WebAssembly spec suite's test data (a pinned download)
npm test                           # every workspace's tests
```

The gates (the spec suites on every engine, the C corpora, the benchmarks' checksums) run on the shared machines, uu
and bling, from any worktree: `npm run gate -- full` ([`tools/gate`](tools/gate)); `npm run gate` alone is the quick
check on the laptop. Timed runs happen only on uu, through [`tools/bench`](tools/bench)'s `uu.sh`.

Everything here is TypeScript, run directly by node (type stripping) in development: node 22.18 or later. The toolkit's
package is built to JavaScript with declarations, and needs node 22 or later.

## License

MIT; see [LICENSE](LICENSE).
