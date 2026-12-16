# Execute a Mid program

`@go-go-golems/ctk-run` is a private workspace. It accepts the [Mid program](../mid/README.md) produced by a frontend. It has no dependency on a language frontend. The `/native`, `/window` and `/instance` entries require Node and a system C compiler.

## Instance lifetime

```ts
import { instantiate } from '@go-go-golems/ctk-run';
const instance = instantiate(program);
const [result] = instance.invoke('twice', [21]);
```

An instance retains its globals, memory and tables between calls. A second instantiation allocates fresh state for module-defined objects. Supply a resolver to share imports deliberately. The Wasm frontend's `compile(bytes, features, options)` performs binary decoding, validation and translation before instantiation.

## Calling a compiled export

The [Elixir](../../apps/elixir/README.md), JavaScript and [Scheme](../../apps/scheme/README.md) frontends can call a persistent native host. The Linux x86-64 or AArch64 process keeps memory and globals between calls. Supply the exported function's parameter and result types and close the instance after the last call.

```ts
import { nativeInstance } from '@go-go-golems/ctk-run/instance';
const native = nativeInstance(program);
try {
  const [value] = native.invoke('twice', [21], { params: ['i32'], results: ['i32'] });
  // A module exporting a mixed result can preserve every bit of a signed word.
  const packet: [number, bigint] = native.invoke('countAndWord', [(1n << 53n) + 1n],
    { params: ['i64'], results: ['i32', 'i64'] });
} finally {
  native.close();
}
```

`NativeInstance.invoke` maps each i64 to a signed `bigint` in the range −2⁶³ through 2⁶³−1. The other scalar types use `number`. An i32 result is signed, an f32 argument rounds to single precision and an f64 uses double precision. A literal signature infers the argument and result tuples. A dynamic signature from `funcTypes(program.module)[exportIndex]` produces a `(number | bigint)[]` packet.

The runner checks the signature against the compiled function and verifies the reply count before decoding. The current host accepts at most 510 scalar arguments, 512 scalar results and a 2,047-byte UTF-8 export name. These bounds follow from the parser and slot array in [host.c](src/native/host.c). A compiled trap raises `NativeTrap`. Closing an instance releases its pipes and private work directory. Calling `close()` again is safe.

Use `instantiateWeb(bytes, imports)` from `@go-go-golems/ctk-run/web` to create a WebAssembly instance with the host engine. Imports default to an empty object. Use `runWebAssembly` for complete WASI commands.

### Reading a result from exported memory

`native.snapshot(offset, length)` copies an explicit byte range of the instance's exported wasm32 memory. The arguments are nonnegative integer byte counts. A memory can have any export name. The return value is a fresh `DataView`. Byte zero of that view corresponds to `offset`. For example, `native.snapshot(32, 8).getBigInt64(0, true)` reads a little-endian word at address 32.

A decoder that follows absolute addresses needs a prefix beginning at zero. This example uses Scheme's two compiler routes. Inspect the graph without starting a host, then demand one result. The arithmetic fixture fits the module's initial memory.

```ts
import { PAGE } from '@go-go-golems/ctk-run';
import { nativeInstance } from '@go-go-golems/ctk-run/instance';
import { compiler, decode } from '@go-go-golems/ctk-scheme';

const graph = compiler('(list (/ 2 6) (expt 2 -70) (+ 1 3/2))');
const stages = graph.stages().describe();
const { program } = graph.get('checked'); // 'direct' also produces Mid
const bytes = program.module.mems[0].limits.min * PAGE;
const vm = nativeInstance(program);
try {
  const [word] = vm.invoke('main', [], { params: [], results: ['i64'] });
  const result = decode(word, vm.snapshot(0, bytes));
  // (1/3 1/1180591620717411303424 5/2)
} finally {
  vm.close();
}
```

A snapshot is synchronous. Later guest writes, memory growth and closing the host leave the copy intact. Mutating the copy affects only the copy. The process checks the requested range against the current byte size, so callers can read a new page after a successful `memory.grow`. A zero-length read is valid through the end of exported memory. Large reads use one request per WebAssembly page of payload. Prefer a bounded result area when its layout is known.

## Calling a fixed-memory leaf inside Node

Use `nativeWindow(program, words)` for trusted, synchronous compiler output on Linux x86-64 or AArch64. It needs the system C compiler, dynamic loader and Node development headers (`node_api.h` under the Node installation, `/usr/include/node` or `/usr/local/include/node`). Compilation runs on demand. The first call in a Node environment builds the shared Node-API loader.

```ts
import { mid } from '@go-go-golems/ctk-mid';
import { nativeWindow } from '@go-go-golems/ctk-run/window';

const builder = mid.program({ mems: [{ limits: { min: 1 } }] });
const next = builder.declare('next', [], []);
builder.define(next, b => {
  const base = b['i32.const'](0), lane = { offset: 0, align: 3 };
  const x = b['i64.load'](base, lane);
  b['i64.store'](base, b['i64.add'](x, b['i64.const'](1n)), lane);
  b.ret();
});
builder.exportFunction('next', next);
const program = builder.finish();
const code = nativeWindow(program, [1]);
try {
  const size = code.bytes;                 // ELF size, no execution
  const frame = BigInt64Array.of(41n);
  code.invoke(next, frame);                // frame[0] is now 42n
} finally {
  code.close();
}
```

Declare further functions on the same builder and pass each required lane count at its defined function index. Export order and definition order can differ. A caller can allocate one scratch array of the maximum width and reuse it, including a subarray with a nonzero byte offset. Each call borrows only the declared prefix of an attached, non-shared `BigInt64Array`. `close()` releases this image and can be repeated.

The [window checker](src/native/window-image.ts) validates a private copy before target preparation and again before linking. Inspect the original Mid through `program.ir.fns` before or after compilation. Run a chosen Mid plan before passing the program to Run. The supported subset has the following properties.

- One wasm32 memory, optional memory export, one or more exported `() -> ()` functions and no other runtime state. Each declared prefix fits the initial memory.
- Each `i64.load` and `i64.store` has a constant `i32` base or an `i32.and` base with a constant mask. The nonnegative byte offset must address a complete aligned lane for every possible base, with `align: 3`. For a variable base, both the mask and offset must be multiples of eight and the unsigned mask plus offset plus eight must fit in the declared prefix. This proves the memory extent. Callers must still implement the logical range checks appropriate to their data.
- Integer constants, comparisons, arithmetic without traps, shifts, rotations, signed and unsigned high products, overflow predicates, integer conversions and `select` are supported. Control uses typed block arguments, jumps, branches, dense zero-based switches and returns.
- Calls, imports, traps, global state, data and element segments, tables, tags, memory growth and unrestricted dynamic addresses are excluded.

To link a program with independent lifetimes for different function ranges, pass
the linker and one list of frame widths per owner. For example, given a program
with three defined functions, the following owners address functions 0–1
and 2 respectively.

```ts
import { linkWindows } from '@go-go-golems/ctk-run';
import { nativeWindow } from '@go-go-golems/ctk-run/window';

const [a, b] = linkWindows(nativeWindow, program, [[1, 2], [3]]);
a.close();
try {
  b.invoke(0, new BigInt64Array(3));
} finally {
  b.close();
}
```

Each owner uses local indices starting at zero. A range checks an index before
translating it. The existing window still checks the backing buffer and width.
An owner cannot use its handle after closing it. The underlying window stays
open until the last close. Each handle reports the full linked image size in
`bytes`, so account once per group. The link callback runs once and takes the
same program and flat width arguments as `nativeWindow`.

Use `tk.instrument` to observe `window.target`, `window.assemble`, the first `window.loader` build in a process, and `window.open` for each acquired image. A failed observer releases a newly opened image before propagating the failure.

The [loader](src/native/window.c) calls the generated ABI array entry without installing guest signal handlers. It clears the borrowed address before returning to JavaScript. Native code runs with the privileges and stack of the Node process. The frontend is responsible for termination and practical stack usage. Use the separate host for programs requiring guest traps or persistent state.

## Building a reviewed Node-API module

Use `buildNodeAddon(output, args)` from `@go-go-golems/ctk-run/native` to
compile C sources into a host addon on Linux x86-64 or AArch64. It finds the
same Node headers as the native window, passes each argument directly to the
C compiler and atomically publishes the result. Inputs are trusted host code
and compiler arguments. Keep them outside guest control.

```ts
const file = buildNodeAddon(join(privateDirectory, 'bridge.node'), [
  join(sources, 'bridge.c'), '-I', includeDirectory, '-lm',
])
const bridge = createRequire(import.meta.url)(file)
```

The caller owns the private directory, chooses a unique module path, and loads
and cleans up the module. The fixed-memory window and Common Lisp bindings
share this build step and each defines its own calling convention.

## Commands

Programs with a WASI preview 1 entry point export `_start` and memory. Each command invocation creates a new instance or process. The host supports byte input, arguments, environment entries, and the file system specified by the caller.

```ts
import { runWasi } from '@go-go-golems/ctk-run/interp';
import { runWebAssembly } from '@go-go-golems/ctk-run/web';
import { outputText } from '@go-go-golems/ctk-run/wasi';
import { wasmBinary } from '@go-go-golems/ctk-backend/wasm';

const result = runWasi(program, { args: ['hello'], profile: program.profile });
const web = runWebAssembly(wasmBinary(program), { args: ['hello'], profile: program.profile });
const { stdout, stderr } = outputText(result, 'utf8');
```

`stdout` and `stderr` are byte arrays. Supplying `write(fd, bytes)` to the JS host streams the bytes and leaves the collected arrays empty. Decode after joining writes because a single UTF-8 character can span multiple buffers. Choose `'latin1'` for a one-to-one mapping from bytes to code points. A browser worker can bind the standalone `/wasi` host directly. `/profile` provides the clock and counter reader.

## Native code

```ts
import { buildWasiHost, compileNative, runNative } from '@go-go-golems/ctk-run/native';
const host = buildWasiHost(dir);
compileNative(program, so, dir);
const result = runNative(host, so, ['hello']);
```

The frontend chooses when to run `mid.standard.run`. JS uses `prepareWhole` to optimize a finished whole program once. C can prepare the artifact during compilation. Both `compileNative` and `wasmBinary` clone the functions before running target passes. For a compiler that already owns a private mutable copy, `compileToSo` consumes the supplied IR.

For a Wasm binary linked exclusively to the native WASI host's nonthrowing C imports, use `compile(bytes, features, { importsThrow: false })` in the Wasm frontend. General Wasm linking retains the default exception handling. Native sources live in `src/native`. Default native command builds go to `packages/run/out/wasi`.

### Reusing a native window between processes

`windowStore` is an opt-in linker for the same checked window subset, with serializable standard Mid and a private Linux deployment directory on a host with procfs. For the one-function `program` above, a first call can publish the verified machine code and a new process can reuse it.

```ts
import { windowStore } from '@go-go-golems/ctk-run/window';

const store = windowStore(privateDirectory, deploymentBuildId, byteBudget);
const code = store.link(program, [1]);
try {
  const counts = store.describe();
  code.invoke(0, BigInt64Array.of(41n));
} finally {
  code.close();
}
```

Pass `store.link` to `linkWindows` for grouped installation. Every link first clones and checks the input. A hit skips target compilation and assembly. It still builds the process loader on first use and opens a private copy with the existing descriptor checks. Each image is independent. The store never owns an invocation frame or requires a shutdown call. Programs with different frame widths, exports, feature flags, instructions, target, loader ABI or deployment revisions use separate products. Two plans producing the same checked target input may reuse a product.

- Supply an **existing, dedicated, absolute directory** owned by the current effective user, with no group or other access. The deployment must control ancestors, mounts, staging and writers. Keep this directory outside the guest filesystem. Every publisher must be trusted to supply executable code. An integrity digest does not grant that trust. Never derive the directory or build ID from an untrusted artifact.
- Supply a build ID covering the compiler revision, target toolchain, application ABI, layout and runtime conventions. Change it when any of those change. The product format also binds the Run loader and descriptor definitions. Use `nativeWindow` directly if the trust or build identity requirements cannot be met.
- Supply a positive byte budget for all published records, including each SHA-256 digest. When the product would exceed the budget or a publisher is active, the new link still uses its freshly assembled code. `store.evict()` removes completed products across builds in this directory and returns bytes removed, or `undefined` while a writer is active. Existing handles remain valid. A killed publisher can leave `.window.pending`. With all publishers stopped the owner can remove this staging file. Creation and eviction use one exclusive staging name. Readers never consume a partial generation.
- `store.describe()` reports settings and per-owner hit, absent, invalid, published and skipped counts without I/O. Use `store.doc(({ params }) => ({ summary: String(params.hits) }))` for custom help. `tk.instrument` exposes `window.key`, `window.lookup` and `window.publish` alongside the existing loader stages. Corrupt records are rebuilt from checked inputs. Published bytes are separate from staging files, temporary compiler files, live linked images and process memory.
