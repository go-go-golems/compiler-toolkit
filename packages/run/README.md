# Execute a Mid program

`@go-go-golems/ctk-run` is a private workspace. It accepts the [Mid program](../mid/README.md) produced by a frontend. It has no dependency on a language frontend. Only the `/native` entry requires Node and a system C compiler.

## Instance lifetime

```ts
import { instantiate } from '@go-go-golems/ctk-run';
const instance = instantiate(program);
const [result] = instance.invoke('twice', [21]);
```

An instance retains its globals, memory and tables between calls. A second instantiation allocates fresh state for module-defined objects. Supply a resolver to share imports deliberately. The Wasm frontend's `compile(bytes, features, options)` performs binary decoding, validation and translation before instantiation.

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

The frontend chooses when to run `optimizeMid`. JS uses `prepareWhole` to optimize a finished whole program once. C can prepare the artifact during compilation. Both `compileNative` and `wasmBinary` clone the functions before running target passes. For a compiler that already owns a private mutable copy, `compileToSo` consumes the supplied IR.

For a Wasm binary linked exclusively to the native WASI host's nonthrowing C imports, use `compile(bytes, features, { importsThrow: false })` in the Wasm frontend. General Wasm linking retains the default exception handling. Native sources live in `src/native`. Default native command builds go to `packages/run/out/wasi`.
