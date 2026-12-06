# Tasks

## TODO

- [x] Design doc: C to WebAssembly on the toolkit (design-doc/01)
- [x] Vertical slice: `int main(void){return 42;}` preprocess, parse, check, generate, encode, decode, validate, interpret
- [x] Lexer and preprocessor (C11 6.10), with the standard's macro examples as tests
- [x] Parser and AST: declarations, declarators, statements, expressions
- [x] Sema: types, layouts, conversions, constant expressions, initializers
- [x] Codegen: expressions, statements, switch, goto (dispatch loop), calls, varargs, structs, function pointers
- [x] Static data, string literals, table, exports and imports
- [x] Encoder (round trip through apps/wasm's decoder)
- [x] Freestanding headers in apps/c/include
- [x] Test programs in apps/c/test/programs with expected outputs (structured and --goto-all)
- [x] The 13 benchmarks: interpreter checksums equal clang's
- [x] The 13 benchmarks natively (x86-64 backend), same checksums
- [x] Module size and hot-loop instruction counts vs clang
- [x] Differential test script (scripts/) against clang
- [x] c-testsuite: parse and type-check counts
- [x] README for apps/c, root README row, root npm test wiring (the workspaces glob runs apps/c's tests)

## C2: libc, WASI and conformance

- [x] Linker after sema (link.ts): several units, external symbols by name, statics per unit, tentative definitions, duplicate-definition errors, user definitions override the library
- [x] libc in C (apps/c/libc): string, ctype, stdlib, malloc, stdio, printf (exact floats), strtod (correctly rounded), math, time, errno
- [x] WASI command modules (crt1.c `_start` → main → exit) and the interpreter's WASI host (src/wasi.ts)
- [x] libc tests in apps/c/test (expected outputs from gcc+glibc, committed; no clang in CI)
- [x] Multi-file tests (linking rules, errors)
- [x] Native engine: WASI host in C (apps/c/native) on apps/wasm's x86-64 backend
- [x] wazero engine (apps/c/tools/wazero-run), offline build
- [x] c-testsuite on three engines (scripts/11-corpus.ts, 12-c-testsuite.ts): interp 216, native 217, wazero 217 of 220; the rest explained (VLA, label in a statement expression, _Generic on pointee qualifiers; 00040 too slow for the interpreter)
- [x] Wrong code from c-testsuite fixed: va_arg struct slots, va_arg of a struct rvalue's member, unsigned enums, falling off a non-void function; push/pop_macro; fopen (in-memory files); scanf
- [x] apps/wasm register allocator: a jump passing many spilled values (found by scanf natively; fixed with a test)
- [ ] gcc torture on the interpreter (and native), by category; cheap builtins
- [ ] Differential testing of programs with our libc against clang (wasm32) + our libc
- [ ] math accuracy measured against glibc; table in math.c and README
- [ ] README and design doc updated with results
