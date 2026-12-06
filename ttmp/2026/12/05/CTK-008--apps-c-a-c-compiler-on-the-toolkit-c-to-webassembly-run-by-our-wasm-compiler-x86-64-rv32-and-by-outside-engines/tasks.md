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
- [x] gcc torture on the interpreter and natively (scripts/13-gcc-torture.ts): 1455 of 1644 pass on both; 6 failures explained (not ctk-c bugs), 172 unsupported, 10 other compile errors, 1 GCC-only; builtins, K&R definitions, implicit int, mode, C23 attributes added; 8 wrong-code bugs fixed (C2 Step 7; the register-allocator fix came from the library tests)
- [x] Differential testing (scripts/14-libc-clang.ts): libc compiled by clang 18 for wasm32 too; test/libc programs agree on ctk-c + libc, clang + libc, gcc + glibc (13/14; 14/14 with -fno-builtin; the one difference is clang folding fmax(-0.0, 0.0)); fixed crt1 and fmin/fmax for clang
- [x] math accuracy measured (scripts/15-math-accuracy.ts) against long double references, with glibc beside; figures in math.c and README; expm1 (3.7 ulp) and sinh (3.2 ulp) improved
- [x] README and design doc updated with results (apps/c/README.md: library, WASI, engines, conformance, math table, known gaps; design doc: section "Phase C2")

## C3: the RV32 path and module quality

- [x] Merge ctk-007/rv32-r4 (the RV32 backend R2-R4 with phase 3) into ctk-008/c; all gates green (c6cac21); C2's regalloc fix kept
- [x] rv32emu: a fourth engine (apps/c/src/rv32emu.ts): WASI commands on apps/wasm's RV32 backend and packages/rv32's emulator, optionally on the P4 cycle model; libc tests 14/14 on it; c-testsuite 217/220 on it
- [x] Firmware WASI host functions (wasmrt.c `w wasi`, `w wasi-in`; p4/host/wasi.ts); the 14 libc test programs on the ESP32-P4: 14/14, the same as the emulator (board sessions 1 and 2)
- [x] The 13 benchmarks compiled by ctk-c, through our RV32 backend, on the board: every checksum equals clang's and the host's
- [x] Model table (scripts/25-model-table.py, various/c3-model) and board table (scripts/24-board-table.py, various/c3-board): ctk-c against clang -O2, both through our backend
- [x] Pass: CSE of local arithmetic, in rounds (cse.ts)
- [x] Pass: constants outward in address arithmetic (opt.ts `reassoc`)
- [x] Pass: loop-invariant code motion (licm.ts)
- [x] Pass: accumulator recursion elimination (tre.ts)
- [x] Pass: CSE of loads between stores and calls (cse.ts)
- [x] c-testsuite 00219 refused instead of a wrong answer (_Generic and __builtin_types_compatible_p with qualifiers below the top level)
- [ ] Qualifiers in CType (would make _Generic exact)
- [x] Peel the first iteration of an accumulator loop (tre.ts; fib 1.21 -> 1.07 of clang on the model)
- [ ] Load reuse across a loop's back edge (quicksort's insertion sort loads v[j] twice an iteration)
- [x] Pass: strength reduction of addresses (sr.ts) in loops whose condition does not read the index; quicksort 1.241 -> 1.106 of clang on the model
- [ ] fannkuch's flip loop (20 instructions against clang's 14): the condition reads both indexes, so SR leaves it; the rest is the backend's (the check bound and the host address computed again per access)
- [x] GCC torture on rv32emu: 1453 pass (natively 1455); 20021120-1 and pr55875 make apps/wasm's RV32 backend throw at every ctk-c configuration, -O0 included (scripts/26-rv32-backend-failures.ts)
- [x] apps/wasm RV32 backend: regalloc "no register left for a value that cannot be spilled" (torture 20021120-1) — for the backend's owner (passes on rv32emu since: torture 1455 on all three engines, CTK-016's gates)
- [x] apps/wasm opt/checks.ts versionOne: a hoisted check missing from the cloned loop (torture pr55875) — for the backend's owner (passes on rv32emu since: torture 1455 on all three engines, CTK-016's gates)
- [x] Board session 3: the final modules (every pass) on the board, 1.054 of clang's cycles (geomean of the 13; 1.178 before C3)
- [x] Board session 4: quicksort with SR 1.072 of clang (1.187); the board geomean with every pass 1.046
- [x] Static data smallest first (codegen.ts): binary_trees 1.087 -> 1.004 of clang on the model, 1.092 -> 1.007 on the board (session 5); the board geomean 1.040
- [x] TRE: the new arguments before the other terms when pure (fib's base case without a frame): fib 0.971 of clang on the model, 0.970 on the board (session 6); the board geomean 1.027, the model 1.029
