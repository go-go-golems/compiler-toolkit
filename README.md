# compiler-toolkit

A composable compiler toolkit, and compilers built on it.

| Path | What it is |
|---|---|
| [`packages/toolkit`](packages/toolkit) | [`@go-go-golems/compiler-toolkit`](https://www.npmjs.com/package/@go-go-golems/compiler-toolkit): IRs, passes, rewrite rules, lowerings, a standard library of compiler algorithms, and provenance from every output back to the source. Start with its [README](packages/toolkit/README.md) and [guide](packages/toolkit/docs/guide.md). |
| [`apps/`](apps) | Real compilers written with the toolkit, each its own package. |
| [`apps/c`](apps/c) | ctk-c, a C11 compiler (preprocessor, parser, type checker) to wasm32 modules, built as wasm trees on the toolkit with provenance to C lines; its output runs on apps/wasm's interpreter and, through apps/wasm's backend, natively, and agrees with clang on the benchmarks. |
| [`apps/gb`](apps/gb) | gb-riscv32: Game Boy (SM83) games compiled to RV32 on the host (discovery from training runs, regions, an SSA IR with an O2 pipeline, linear-scan allocation, a byte-exact encoder) into code images that the ESP32-P4 of a PicoCalc loads from its SD card, beside an interpreter; the ROMs stay outside git. |
| [`apps/query`](apps/query) | Q1, a SQL subset: parsed, optimized (rewrite rules, DPccp join ordering, a cost model), lowered to physical plans and executed. |
| [`apps/tensor`](apps/tensor) | Tix, tensor index notation (`y[i,j] = sum(k) a[i,k] * b[k,j]`) compiled to CUDA: kernels and their tiled variants, chosen at run time by problem size, that compute the language's meaning bit for bit. |
| [`apps/typed`](apps/typed) | Typed, a small statically typed language with TypeScript's syntax, compiled to RV32IMF images and run on an emulator. |
| [`apps/wasm`](apps/wasm) | A WebAssembly compiler: a validating front end that is also the reference interpreter, translating to mid and compiling through packages/backend; the spec runner on every engine, the native runtime, the P4 firmware. |
| [`packages/mid`](packages/mid) | `@go-go-golems/ctk-mid` (private): mid, the SSA IR on blocks with parameters that front ends lower into (Wasm through apps/wasm's translator today; C and Typed in CTK-015's later phases): Wasm's operations with an exact eval each, pointers, frames and symbols, facts checked by the interpreter (poison, `UBError`), a verifier, the module description, an SSA builder, the legalization to the Wasm subset, and the target-independent passes the backends run. |
| [`packages/backend`](packages/backend) | `@go-go-golems/ctk-backend` (private): the backends of mid: x86-64 (register allocation over block parameters, a guard-region runtime, SIMD) and AArch64 assembler text, RV32 code images for the ESP32-P4 (its legalization, an emulator runtime), and Wasm (the structurizer and the encoder). |
| [`packages/rv32`](packages/rv32) | `@go-go-golems/rv32`: RV32IMFC for the ESP32-P4: an encoder whose bytes equal GNU `as` + `ld`, a disassembler, an emulator, code images and a P4 cycle model. |
| [`tools/bench`](tools/bench) | The benchmark runner: workloads (apps/wasm's kernels, apps/c's real-world workloads) × builds (clang, gcc, our backend, ctk-c, SIMD) × engines (this machine, the P4 cycle model), in rounds, into one results format. |
| [`tools/gate`](tools/gate) | The gate: does this tree pass? Every suite (each workspace's tests, the spec suites on every engine, the C corpora, the benchmarks' checksums, the real-world ladder on request) on the laptop, uu (x86-64) and bling (AArch64), from one command, with counts as data. |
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
