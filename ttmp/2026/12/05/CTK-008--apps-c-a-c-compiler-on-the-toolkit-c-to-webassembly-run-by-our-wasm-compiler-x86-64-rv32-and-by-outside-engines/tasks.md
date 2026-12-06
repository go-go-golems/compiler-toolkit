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
