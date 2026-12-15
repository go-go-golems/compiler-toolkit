# Execute a Mid program

`@go-go-golems/ctk-run` is a private workspace. It accepts the [Mid program](../mid/README.md) produced by a frontend. It has no dependency on a language frontend. The `/native` and `/instance` entries require Node and a system C compiler.

## Instance lifetime

```ts
import { instantiate } from '@go-go-golems/ctk-run';
const instance = instantiate(program);
const [result] = instance.invoke('twice', [21]);
```

An instance retains its globals, memory and tables between calls. A second instantiation allocates fresh state for module-defined objects. Supply a resolver to share imports deliberately. The Wasm frontend's `compile(bytes, features, options)` performs binary decoding, validation and translation before instantiation.

## Calling a compiled export

The [Elixir](../../apps/elixir/README.md), JavaScript and [Common Lisp](../../apps/common-lisp/README.md) frontends share a persistent native host. The Linux x86-64 or AArch64 process keeps memory and globals between calls. Supply the exported function's parameter and result types and close the instance after the last call.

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
