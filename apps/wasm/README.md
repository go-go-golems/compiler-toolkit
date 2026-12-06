# apps/wasm: a WebAssembly compiler on the toolkit

The plan (ticket CTK-006) is a compiler from WebAssembly to native code, first x86-64 and later RV32, built on
`@go-go-golems/compiler-toolkit` and measured against wazero. This is **phase 1, the front end**: binary modules are
decoded, validated and translated to an SSA IR in which every op has an `eval` with exact Wasm semantics. The toolkit's
interpreter runs that IR, so the front end is also the reference interpreter that every later stage is checked
against. Phase 1 passes the spec suite as wazero ships it: all of Wasm 1.0, and Wasm 2.0 without SIMD.

## Running it

From this directory, or from the repository root (`npm test` there runs every workspace):

```sh
npm test                    # type-check, unit tests and a representative part of the spec suite, twice (the second time with TK_CHECKS=1)
npm run spec                # the whole spec suite: v1 and v2, one line per script
npm run spec -- v2 bulk     # one suite, some scripts; -v prints every failure, --notes the refusals with another message
npm run wasm -- decode  m.wasm
npm run wasm -- validate m.wasm [--v1]
npm run wasm -- ir      m.wasm [function]        # the IR of every function or of one (index, export or IR name)
npm run wasm -- run     m.wasm fac-iter 20      # call an export on the interpreter
```

The spec scripts are read in place from Go's module cache:
`$(go env GOMODCACHE)/github.com/tetratelabs/wazero@v1.9.0/internal/integration_test/spectest/{v1,v2}/testdata`
(`go mod download github.com/tetratelabs/wazero@v1.9.0` puts them there; `GOMODCACHE` in the environment is used
first). v1 runs with the 1.0 features only, v2 with sign extension, the saturating float-to-int conversions,
multi-value, bulk memory and reference types. The 57 `simd_*` scripts of v2 are reported as out of scope by name.

## The pieces

| file | what it does |
|------|--------------|
| `src/binary.ts` | the decoder: every section, with the reference interpreter's checks and messages (`assert_malformed`) |
| `src/validate.ts` | the validator: the spec's algorithm with an operand-type stack and a control stack (`assert_invalid`) |
| `src/ir.ts` | the `wasm` IR: `tk.frag.edges` (blocks with parameters) and one op per computing instruction, each with `eval` |
| `src/numeric.ts` | the numeric semantics: i64 as BigInt, floats as bit patterns, traps |
| `src/translate.ts` | structured control flow to blocks with parameters; locals to SSA (Braun et al. 2013) |
| `src/runtime.ts` | instances: memory, tables, globals, segments, imports and exports, calls, linking |
| `src/spec/` | the spec runner over wazero's JSON scripts, and the `spectest` host module |
| `src/cli.ts` | the command line above |

Values in the IR: i32 is a signed JS number, i64 a signed BigInt, f32 and f64 their bit patterns (a u32 number, a
u64 BigInt), so neg, abs, copysign, reinterpret, loads, stores and moves keep NaN payloads bit for bit; arithmetic
that makes a NaN makes the canonical one. Traps are thrown `Trap` errors with the spec's messages.
