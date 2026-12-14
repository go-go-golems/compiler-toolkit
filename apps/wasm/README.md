# WebAssembly to Mid and machine code

[Run a module](#running-it) · [Native code](#compiling-to-x86-64-and-running-natively) · [WASI](#running-a-program-as-a-wasi-command) · [RV32](#compiling-to-rv32-and-running-on-the-emulator) · [Source map](#the-pieces)

The frontend [decodes](src/binary.ts) and [validates](src/validate.ts) a WebAssembly binary, then [translates](src/translate.ts) each function to [Mid](../../packages/mid/README.md). The interpreter executes the Mid operations directly. A backend can turn the program into x86-64 or AArch64 assembly, an RV32 code image or another WebAssembly binary.

| Goal | Start here |
| --- | --- |
| Inspect a module or execute an export | [CLI](src/cli.ts) and [Mid runtime](../../packages/run/README.md) |
| Generate native code or round-trip through Mid | [`compileWasm` and `roundTrip`](src/compile.ts) |
| Build an RV32 image | [`compileRv32Image`](src/rv32/compile.ts) |
| Emit Wasm from a program you built yourself | [Backend example](../../packages/backend/README.md#run-a-generated-webassembly-function) |

**SIMD.** The interpreter implements vector operations in [Mid](../../packages/mid/src/simd.ts). The [x86-64 backend](../../packages/backend/src/x64/simd.ts) selects machine instructions. [RV32 legalization](../../packages/backend/src/rv32/legal/legalize.ts) splits a `v128` into four words and lowers vector operations to scalar operations.

**Exception handling** (CTK-032): the decoder, the validator, the interpreter and both native backends implement the
proposal as Wasm 3.0 standardized it (the tag section, tag imports and exports, `try_table` with its four catch
clauses, `throw`, `throw_ref`, a nullable `exnref`), the legacy instructions (`try`, `catch`, `catch_all`, `rethrow`,
`delegate`: what clang 18 emits for setjmp and longjmp), and the tail calls two of the proposal's scripts use. The
default features are `WASM3`; `WASM2` and `WASM1` keep their own rules (in 2.0 the bytes EH took were malformed). RV32
and the round trip through mid refuse a module that uses them (`UnsupportedError`). An interpreter embedder resolves a
tag import with `{ kind: 'tag', value: tag }` and sees an uncaught exception as a `WasmException`; a native one gets
`CTKW_UNCAUGHT` from `ctkw_call` (`packages/run/src/native/runtime.h`). How it works is below, under the native runtime.

## Running it

Run `npm ci` once at the repository root. You can create a module with the [Scheme compiler](../scheme/README.md#start-with-a-small-example) and feed it to the Wasm frontend without downloading the spec data. Run both commands from the root.

```sh
npm run -s scheme -w apps/scheme -- examples/03-hygiene.scm wasm > /tmp/hygiene.wasm
npm run -s wasm -w apps/wasm -- validate /tmp/hygiene.wasm
```

The validator prints the number of functions in the generated module. Replace `validate` with `decode` to see the imports and exports or `ir` to see the reconstructed Mid functions.

### Workspace commands

The commands below use `apps/wasm` as their working directory. For repository verification, [select tests through Gate](../../CONTRIBUTING.md#check-a-change).

```sh
npm run spec:fetch          # once: the spec suite's test data (a pinned download, below)
npm run spec:fetch-eh       # once: the exception-handling scripts (below), for `npm run spec -- eh`
npm test                    # type-check, unit tests and a representative part of the spec suite, twice (the second time with TK_CHECKS=1)
npm run spec                # the whole spec suite: v1 and v2, one line per script
npm run spec -- v2 bulk     # one suite, some scripts; -v prints every failure, --notes the refusals with another message
npm run spec -- --roundtrip # every valid module after Wasm → mid → Wasm (ctk-backend's wasm/), on any engine
npm run wasm -- decode  m.wasm
npm run wasm -- validate m.wasm [--v1]
npm run wasm -- ir      m.wasm [function]        # the IR of every function or of one (index, export or IR name)
npm run wasm -- run     m.wasm fac-iter 20      # call an export on the interpreter
```

The spec scripts are the official WebAssembly spec tests converted by wabt's `wast2json` (a JSON script and one
`.wasm` per module): v1 is the spec at its wg-1.0 tag, v2 the 2.0 draft of March 2024 with SIMD. `npm run spec:fetch`
takes them from wazero's source release v1.9.0, whose repository carries them, as a GitHub archive pinned by sha256,
and extracts only those two directories into `$CTK_THIRD_PARTY/wasm-spectest-wazero-1.9.0/{v1,v2}` (default third-party
directory: `_third_party` beside the repository; `CTK_SPEC_DIR` names another directory with `v1/` and `v2/`). Nothing
else of wazero is used, and nothing needs Go (`src/spec/data.ts`). v1 runs with the 1.0 features only, v2 with sign extension, the saturating float-to-int conversions,
multi-value, bulk memory, reference types and SIMD. The spec runner counts modules an engine cannot execute (`UnsupportedError`) and commands on their instances in a separate "unsupported" column. The frontend still checks invalid modules.

The `eh` suite (`npm run spec -- eh`, not part of the default v1 and v2) is the exception-handling proposal's own
scripts from the WebAssembly spec repository at one revision: the final form's `tag`, `throw`, `throw_ref` and
`try_table`, and the legacy form's four (`legacy_*`), each `.wast` pinned by sha256. `npm run spec:fetch-eh` converts
them with the pinned WASI builds of wasm-tools (the final form; wabt cannot parse `rec` or typed references) and wabt
(the legacy form, which wasm-tools no longer parses), run under `node:wasi` with only the conversion's directory
visible, into `$CTK_THIRD_PARTY/wasm-exceptions-…` (`CTK_EH_SPEC_DIR` names another; `src/spec/ehdata.ts`). It runs
with the `WASM3` features; 205 assertions pass on every engine that implements EH, and 9 are text-format modules.

## Compiling to x86-64 and running natively

The backend (packages/backend, `@go-go-golems/ctk-backend`) turns a module into GNU assembler text (Intel syntax) for
x86-64 Linux; `cc` links it against the runtime library `libctkwasm.so` into a shared object. Needs a C compiler (`cc`,
gcc or clang) and nothing else.

```sh
npm run wasm -- asm m.wasm -o m.s [--checked] [--stats]   # the assembler text; --checked adds a bounds check per access
npm run spec:native                    # the whole spec suite natively (v1, v2): every module compiled, linked, run
npm run spec:native -- v1 fac --checked   # some scripts, with explicit bounds checks
(cd ../.. && node --conditions=ctk-source tools/bench/bench.ts check)   # every build of the benchmarks against clang's checksums
# timed: tools/bench/uu.sh NAME LABEL (on uu's reserved CPU; tools/bench/README.md)
```

From TypeScript: `compileWasm(bytes, opts)` (`src/compile.ts`; from mid, ctk-backend's `compileMid`) returns the text
and uses no node APIs; `compileToSo(compile(bytes), so, libDir, opts)` and `buildRuntime(dir)` (`packages/run/src/native/build.ts`) run `cc`.
A host loads the `.so` with `dlopen`, finds `ctkw_module_desc`, and instantiates and calls it through the runtime's API
(`packages/run/src/native/runtime.h`; `packages/run/src/native/host.c` is the spec host). With `cExports` and `initSymbol` the object also has
SysV symbols for its exports and an `int init(void)`, which is how the benchmark driver calls `bench_run`. Native
outputs go to `out/` (ignored). The runtime ABI (context layout, function objects, traps, calling conventions, the
module descriptor, v128 values) is the ticket's reference document `reference/02-the-native-runtime-abi.md`. SIMD on
x86-64 (registers, the lowering of each instruction, what AVX would add) is CTK-009's `reference/01-simd-in-the-ir.md`,
section "x86-64 (S2)".

Linear memory is an 8 GiB reservation: the default build has no bounds checks and relies on faults, which the
runtime's signal handler turns into traps. The checked build inserts `mem.check` before every access (an op of
mid with an `eval`, so `npm run spec -- --legalize bounds` checks the pass on the interpreter); the RV32 backend
will rely on it.

**Exceptions** are control flow in mid, the same on every engine (`src/translate.ts`): a `throw` makes the exception
pending (`exn.raise`) and jumps to the innermost handler's dispatch block, which tests the catch clauses in order and
passes a miss outward; after a call that can throw (a `call_indirect`, or a call that can reach an import or a throw:
a walk of the call graph), the caller tests whether an exception is pending and jumps there too. A function with no
handler for it returns with the exception still pending. The interpreter turns a pending exception into a JavaScript
`WasmException` at a function's boundary. Natively the pending exception is a thread-local of the runtime; tags are
runtime objects compared by address (an imported tag is its exporter's); a payload is a heap record of 16-byte slots
that compiled code reads and writes; `ctkw_call` reports an uncaught exception as `CTKW_UNCAUGHT` and an exception out
of a start function fails the instantiation (`CTKW_EXCEPTION`). A record compiled code can keep (`catch_ref`, a legacy
catch whose arm can rethrow) is reclaimed by a collection that scans the runtime's roots and, during a call, the native
stack conservatively; references returned to the host stay for the process lifetime, and no collection runs while a
raw C export or an exnref table or global handed to C could hold one (`packages/run/src/native/runtime.c`, "exceptions"). A tail
call returns its target to a trampoline (`ctkw_tail_invoke`), which calls it once the caller's frame is gone.

**Imports that cannot throw.** The test after a call is a call into the runtime, and by default every import may throw,
so every call that can reach an import or a `call_indirect` is tested, in every module. An embedder that links only
functions that cannot throw says so when it compiles: `importsThrow: false` (`TranslateOptions`, `compileWasm`,
`compileToSo`). Calls are then tested only where the module's own `throw`, `throw_ref` or `rethrow` can reach, and a
`call_indirect` only when the module throws or a function reference can enter it from outside (a table or reference
global imported or exported, a reference result of an import, a reference parameter of an export); a module that throws
nothing has no test at all. The descriptor records the statement (`CTKW_F_NOTHROW_IMPORTS`), and `ctkw_instantiate`
then refuses any import that is not a host function: compiled code can throw, a host's C function cannot (it has no
instance to make an exception with). The native WASI host (below) links only its own functions, so apps/c compiles every Wasm
binary this way (the real-world ladder's reference builds, tools/bench's `ours`); the spec runners, the CLI and the
interpreter do not.

## Running a program as a WASI command

Translate a binary with `compile(bytes)`, then use [the shared execution package](../../packages/run/README.md).
It owns instantiation, the WASI host, profiling and native linking. Use `runWebAssembly` with bytes to run directly on
the host's WebAssembly engine. For the native WASI host alone, translate with `importsThrow: false` as described above.

## Compiling to RV32 and running on the emulator

The RV32 backend (for the ESP32-P4: RV32IMFC, ilp32f) turns a module into a `packages/rv32` code image: bounds checks
on every access, the RV32 legalization (packages/backend's `src/rv32/legal/`), selection, the shared allocator,
emission through `packages/rv32`'s assembler. Its `EmuRuntime` (`src/rv32/emu.ts`) instantiates and runs images on
`packages/rv32`'s emulator, with libgcc's and newlib's helper routines linked once by packages/backend's
`tools/rv32-helpers.ts` (which needs ESP-IDF's toolchain; its output `src/rv32/helpers-lib.ts` is checked in, so
nothing else does). `src/rv32/engine.ts` here runs legalized modules on the interpreter (`npm run spec:rv32`).

```sh
npm run spec:rv32-emu                  # the whole spec suite on the emulator (v1, v2), one machine per script
npm run spec:rv32-emu -- v2 bulk       # some scripts
```

From TypeScript: `compileRv32Image(bytes, opts)` (`src/rv32/compile.ts`, no node APIs; from mid, ctk-backend/rv32's
`compileRv32Mid`) and ctk-backend/rv32's `new EmuRuntime()` (`instantiate`, `call`). The runtime ABI is CTK-007's `reference/02-the-rv32-runtime-abi.md`.

## The pieces

| file | what it does |
|------|--------------|
| `src/binary.ts` | the decoder: every section, with the reference interpreter's checks and messages (`assert_malformed`) |
| `src/validate.ts` | the validator: the spec's algorithm with an operand-type stack and a control stack (`assert_invalid`) |
| `packages/mid` | the `wasm` IR (`ir.ts`: `tk.frag.edges` and one op per computing instruction, each with `eval`), its semantics (`numeric.ts`, `simd.ts`), the instruction set (`opcodes.ts`), the module description (`module.ts`), the SSA builder (`ssa.ts`), the bounds legalization (`legalize.ts`) and the IR passes (`opt/`): `@go-go-golems/ctk-mid`, shared with the other front ends |
| `src/translate.ts` | structured control flow to blocks with parameters; locals to SSA with mid's `SsaBuilder` (Braun et al. 2013) |
| `packages/run/src/runtime.ts` | instances: memory, tables, globals, segments, imports and exports, calls, linking; `Instance` is mid's `MidRuntime` |
| `src/spec/` | the spec runner over the spec suite's JSON scripts (`data.ts` fetches them), and the `spectest` host module |
| `src/compile.ts`, `src/rv32/compile.ts` | a Wasm binary through the front end into a backend: `compileWasm`, `roundTrip`, `compileRv32Image` |
| packages/backend `src/common/` | target-independent backend parts: register allocation (iterated register coalescing over classes and constraints given as data), edges (critical-edge splitting, parallel copies), block and frame layout |
| packages/backend `src/abi.ts` | the runtime ABI: context layout, function objects, tables, trap codes |
| packages/backend `src/x64/` | x86-64: machine ops (`ir.ts`), selection with `tk.lower` (`select.ts`), emission (`emit.ts`), module entries and descriptor (`module.ts`), the SIMD lowering table (`simd.ts`) |
| packages/backend `src/compile.ts` | the pipeline: mid to assembler text (`compileMid`) |
| packages/backend `src/wasm/encode.ts` | the encoder: a `WasmModule` to bytes, the decoder's inverse for all of Wasm 2.0 (tested on every spec module) |
| packages/backend `src/wasm/` | Wasm as a target of mid (CTK-015 phase 2): `pipeline.ts` (`emitFunction`, `emitModule`), irreducible control flow made reducible (`reducible.ts`: node splitting within a budget, else a dispatch), stack operands (`stackify.ts`), out of SSA with common/regalloc.ts's unlimited classes (`locals.ts`), Ramsey's "Beyond Relooper" structuring (`structure.ts`), wasm trees (`wtree.ts`, shared with ctk-c) and their emitter (`emit.ts`) |
| packages/backend `src/rv32/` | RV32: the legalization (`legal/`), machine ops (`ir.ts`), target (`target.ts`), selection (`select.ts`), emission (`emit.ts`), images (`module.ts`), the pipeline (`compile.ts`), the ABI (`abi.ts`), the emulator runtime (`emu.ts`), the helper library (`helpers-lib.ts`, generated) |
| `packages/run/src/native/` | the runtime library (`runtime.c`), the spec host (`host.c`), the WASI host (`wasi-host.c`), `cc` invocations (`build.ts`) |
| `packages/run/src/run/` | a program as a WASI command: the host, the interpreter's and the native engine, `-fprofile`'s counters (above) |
| `src/spec/native.ts` | the spec scripts on native code, one host process per script |
| `src/cli.ts` | the command line above |

Values in the IR: i32 is a signed JS number, i64 a signed BigInt, f32 and f64 their bit patterns (a u32 number, a
u64 BigInt), so neg, abs, copysign, reinterpret, loads, stores and moves keep NaN payloads bit for bit; arithmetic
that makes a NaN makes the canonical one. A v128 is a frozen array of its 16 bytes, little-endian lanes; the 236 SIMD
instructions are 18 op kinds with attributes (`shape`, `operation`, `lane`, …), listed in CTK-009's reference document
"SIMD in the IR". Traps are thrown `Trap` errors with the spec's messages.

## Choose Mid and native optimization independently

`compileWasm(bytes, { midPlan: mid.standard, opt: false, checked: true })` validates and translates the binary, opts into the [general Mid optimizer](../../packages/mid/README.md#edit-the-optimizer), and runs baseline native preparation with explicit bounds checks. The default `midPlan` is `mid.baseline`. The default native `opt` is on. Wasm grants no C memory permissions. `nativePreparation(options).steps()` in `@go-go-golems/ctk-backend` lists the resolved phases before instruction selection.
