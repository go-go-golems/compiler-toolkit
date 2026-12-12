# apps/qjs — a JavaScript compiler from QuickJS

`@go-go-golems/ctk-qjs` (private) builds QuickJS 2026-06-04 with ctk-c, the toolkit's C compiler, and runs it natively
through apps/wasm's WASI host. Its goal is a JavaScript compiler made by the first Futamura projection: QuickJS's
interpreter, compiled to mid, specialized on each function's bytecode by CTK-045's pass. The design, the phases and the
testing policy are CTK-JS-020's guide, `ttmp/2026/12/11/CTK-JS-020--…/design-doc/01-intern-guide-quickjs-futamura.md`.

What exists (phase A): QuickJS on ctk-c as the engine `interp`, QuickJS's own compiler used at build time (a program's
bytecode), the bytecode read back in a fresh runtime and dumped, a decoder that replicates QuickJS's stack-depth walk,
and two suites: apps/js's corpus and test262's language tests. The specialized engine `spec` needs CTK-045's pass
(the guide's §5.7 and §11.2).

## Use

```sh
npm run qjs -- fetch                        # QuickJS's release, checked and patched into $CTK_THIRD_PARTY
npm run qjs -- build                        # QuickJS on ctk-c, a native shared object (cached; about 35 s)
npm run qjs -- run ../js/corpus/fib.js --check ../js/corpus/fib.stdout
npm run qjs -- run prog.js --bytecode       # compiled by QuickJS first, run from its bytecode
npm run qjs -- bytecode prog.js [FUNCTION]  # each function's instructions, stack depth, catch position, leaders
npm run qjs -- walk-check prog.js …         # the decoder's depth walk against QuickJS's stack_size
node --conditions=ctk-source tools/corpus.ts [--jobs N]            # the qjs/corpus suite
node --conditions=ctk-source tools/test262.ts fetch                # test262 at the pinned commit
node --conditions=ctk-source tools/test262.ts [DIR …] [--engines interp,node] [--jobs N] [--walk-check]
```

## Layout

| path | what |
|---|---|
| `quickjs/manifest.json` | the release, its sha256, the patch, the sources (apps/c's manifest format; `ctk-c:P` is a path in apps/c) |
| `quickjs/ctk-qjs.patch` | the patch of `quickjs.c`: includes `c/ctk-qjs.h` (phase A: nothing else) |
| `quickjs/quickjs-qjs.c` | `quickjs.c` in its wasm32 configuration (a switch interpreter), then `c/ctk-qjs-dump.c` in the same unit |
| `c/ctk-qjs.h` | the specialization annotations, empty unless `CTK_QJS_SPECIALIZE` under ctk-c |
| `c/ctk-qjs-dump.c` | `--dump`: every function's header and relocated bytecode, one JSON object per line |
| `c/qjs-main.c` | the program's `main`: run a script, `--compile`, `--run-bytecode`, `--dump` |
| `src/build.ts` | QuickJS built by ctk-c and the native backend, cached by the hash of its inputs |
| `src/run.ts` | running the build natively |
| `src/bytecode.ts` | the opcode table from `quickjs-opcode.h`, the decoder, the depth and catch walk, the leaders |
| `tools/corpus.ts`, `tools/test262.ts`, `tools/test262-pin.ts`, `tools/node-script.ts`, `tools/fetch.ts` | the suites' runners, the test262 pin, node's reference column, the gate's fetch |

## Tests

`npm test` type-checks and runs `test/*.test.ts` once, checks off only (the guide's §10.4: the one expensive file builds
QuickJS). `test/bytecode.test.ts` needs only the extracted source; `test/qjs.test.ts` builds QuickJS.
