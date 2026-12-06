---
Title: C to WebAssembly on the toolkit
Ticket: CTK-008
Status: active
Topics:
    - compiler
    - c
    - wasm
DocType: design-doc
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: "ctk-c (apps/c): C11 to wasm32 modules on the compiler toolkit. The pipeline, the AST and types, the ABI and memory layout, code generation per construct, the goto scheme, and testing (C1); the C library, linking, WASI on three engines, and the conformance runs (C2)."
LastUpdated: 2026-12-06T12:00:00-05:00
WhatFor: "The reference for how ctk-c is built and why; kept current as the code changes."
WhenToUse: "Before changing any stage of apps/c, or when planning C2 (libc, WASI) and C3 (optimization, RV32)."
---

# C to WebAssembly on the toolkit

## Executive summary

`ctk-c` compiles C11 programs to WebAssembly modules: in phase C1 one freestanding translation unit, and since phase
C2 several translation units linked with a C library written in C (`apps/c/libc/`) into a WASI command, which three
engines run (section "Phase C2" below). Everything downstream of a
module already exists in this repository: apps/wasm decodes and validates it, interprets it (the reference
interpreter), and compiles it to x86-64 (and, later, RV32). So the C compiler stops at a well-defined, checkable
interface, and every module it produces can be checked by three independent things: apps/wasm's validator, apps/wasm's
interpreter, and clang compiling the same source (a differential oracle).

The target is wasm32 with the ILP32 data model, and the ABI and memory layout follow clang's wasm32 conventions where
that is cheap, so the same source behaves the same under both compilers.

The toolkit carries the code-generation stage: each C function becomes an expression tree in a toolkit IR whose ops
are WebAssembly instructions (each numeric op with an `eval` taken from apps/wasm's exact semantics). Constant folding
and peepholes are toolkit passes and rule sets on those trees, and every wasm instruction the encoder writes traces
back, through the toolkit's provenance, to the C source line that produced it.

## Problem statement

The user asked for a C compiler on the toolkit as an overnight stretch goal. Phase C1 (this document) is the front end
and code generation: the 13 freestanding benchmarks of apps/wasm (`apps/wasm/bench/src/*.c`, with `bench.h`) must
compile unchanged and give clang's checksums in the interpreter and natively; a suite of C programs covers each
construct; c-testsuite serves as a parse and type-check corpus. A libc, WASI and running c-testsuite are phase C2;
optimization, timings and RV32 are C3.

## The pipeline

```
source text ──▶ lexer ──▶ preprocessor ──▶ parser ──▶ AST ──▶ sema ──▶ typed AST
   (src/lex.ts)  (src/pp.ts)          (src/parse.ts)  (src/ast.ts) (src/sema.ts)
typed AST ──▶ codegen ──▶ wasm tree IR (toolkit) ──▶ passes (fold, peephole) ──▶ emit ──▶ WasmModule ──▶ encode ──▶ bytes
              (src/codegen.ts)  (src/wir.ts)          (src/opt.ts)            (src/emit.ts)          (src/encode.ts)
```

| Stage | Input | Output | Printed by |
|---|---|---|---|
| lexer | text, file name | pp-tokens with positions and spacing flags | `--tokens` |
| preprocessor | pp-tokens, an include resolver | tokens after macro expansion and directives | `-E` |
| parser | tokens | AST (declarations, statements, expressions; syntactic types) | `--ast` |
| sema | AST | typed AST: every expression has a C type, implicit conversions are explicit `cast` nodes, identifiers are resolved to symbols, constant expressions are evaluated, initializers are flattened to (offset, type, expression) lists, struct layouts are computed | `--typed` |
| codegen | typed AST | one wasm tree per function (toolkit values), the module's globals, data and table | `--wir` |
| passes | wasm trees | the same, folded and simplified | `--wir` after `-O` |
| emit | wasm trees | a `WasmModule` (apps/wasm's type): flat instruction lists | `--wat` |
| encode | `WasmModule` | the binary, which round-trips through apps/wasm's decoder | `-o file.wasm` |

The compiler core (`src/index.ts` and everything it imports) uses no node APIs: files reach it through an include
resolver the host passes in, so it can run under QuickJS later. The CLI (`src/cli.ts`) and the tests use node.

### Lexing and preprocessing

The lexer makes pp-tokens (C11 6.4): identifiers, pp-numbers, character constants, string literals (with `L`, `u`,
`U`, `u8` prefixes), punctuators, and "other" characters. Each token records its file, line and column, whether
whitespace precedes it, and whether it starts a line. Line splices (`\` newline) and comments are removed in the
lexer; trigraphs are not supported (C23 removed them).

The preprocessor is the standard one (C11 6.10):
- object-like and function-like macros, `#` (stringizing), `##` (pasting), `__VA_ARGS__`, empty arguments;
- rescanning with hide sets (Prosser's algorithm, as in the C standard's reference description): a token carries the
  set of macro names that produced it, so self-reference does not expand again and the standard's examples come out
  right;
- `#if`/`#ifdef`/`#ifndef`/`#elif`/`#else`/`#endif`, with `defined X` and `defined(X)`, evaluated in `intmax_t`
  (64-bit, signed or unsigned per the usual rules) with an expression evaluator of its own;
- `#include "…"` (the including file's directory first, then the include paths) and `#include <…>` (the include
  paths: `apps/c/include` first), computed includes, `#pragma once`;
- `#define`, `#undef`, `#line`, `#error`, `#warning`, `#pragma` (ignored, except `once`), `_Pragma` (removed);
- predefined macros: `__STDC__`, `__STDC_VERSION__` (201112L), `__STDC_HOSTED__` (0), `__FILE__`, `__LINE__`,
  `__DATE__`, `__TIME__`, `__COUNTER__`, `__wasm__`, `__wasm32__`, `__ILP32__`, `__ORDER_LITTLE_ENDIAN__`,
  `__BYTE_ORDER__`, `__CHAR_BIT__`, `__SIZEOF_*__`, `__INT_MAX__` and friends, and the type macros
  (`__SIZE_TYPE__`, `__PTRDIFF_TYPE__`, `__INTPTR_TYPE__`, `__UINTPTR_TYPE__`, `__INT8_TYPE__` … `__UINT64_TYPE__`,
  `__INTMAX_TYPE__`, `__WCHAR_TYPE__`, …) with clang's wasm32 values, so that `bench.h` and the shipped headers work.

### The AST and the types

The parser is recursive descent. Expressions use precedence climbing. Declarations follow C11's grammar: declaration
specifiers (storage class, type specifiers and qualifiers, function specifiers, `_Alignas`, `__attribute__((…))`),
then declarators, which nest (`int (*fp[3])(int)`). The one context-sensitive point of C's grammar, whether an
identifier is a typedef name, is decided by a scope stack in the parser that records, for each ordinary identifier
declared, whether it is a typedef.

AST nodes are plain objects with a `kind` and a source position (`file`, `line`, `col`). The parser's types are
syntactic (specifiers plus declarator chains). Sema turns them into semantic types:

| Type | Size, alignment (wasm32, ILP32) | wasm value type |
|---|---|---|
| `_Bool`, `char` (signed), `signed char`, `unsigned char` | 1, 1 | i32 (kept normalized: sign- or zero-extended) |
| `short`, `unsigned short` | 2, 2 | i32 (normalized) |
| `int`, `unsigned`, `long`, `unsigned long`, enums | 4, 4 | i32 |
| `long long`, `unsigned long long` | 8, 8 | i64 |
| `float` | 4, 4 | f32 |
| `double`, `long double` | 8, 8 | f64 (`long double` is `double`: a documented deviation; clang's is 128-bit) |
| pointers, function pointers | 4, 4 | i32 (function pointers are table indices) |
| arrays, structs, unions | by layout | none: they live in memory and are handled by address |

A semantic type is an object (`{ kind: 'int' | 'float' | 'ptr' | 'array' | 'func' | 'struct' | 'void' | …, … }`).
Qualifiers are not part of it (implementation note: the parser records them, sema drops them); the one place
constness survives is a symbol's `readonly` flag (the declared object itself is const: `const int c`, `int *const
p`, a const typedef, a const parameter), which makes assigning to it, or to a member of it reached with `.`, an
error. Conversions between pointers to differently qualified types are not checked, and `volatile` is not tracked
(the word load/store rewrites in `opt.ts` can merge byte accesses to a volatile object). Struct and union layout follows the SysV/Itanium rules that clang uses on wasm32,
including bitfields (a bitfield is placed at the current bit offset unless it would straddle a boundary of its
declared type's size; a zero-width bitfield aligns to its type; unnamed bitfields do not affect the alignment of the
struct) and flexible array members.

### Semantic analysis

Sema walks the AST once, in order, with a scope stack (ordinary identifiers; tags; labels per function). It:
- resolves each identifier to a symbol (a global, a local, a parameter, an enum constant, a function);
- computes each expression's type, inserts implicit conversions as `cast` nodes (integer promotions, the usual
  arithmetic conversions, assignment conversions, array-to-pointer and function-to-pointer decay, `_Bool`
  conversion), and checks constraints with errors that carry the position (`file:line:col: error: …`);
- evaluates integer constant expressions (array sizes, case labels, enum values, bitfield widths, `_Static_assert`,
  `_Alignas`) and address constants (for static initializers);
- flattens each initializer (braces, designators, string literals for char arrays, brace elision) into a list of
  `(byte offset, scalar type or bitfield, expression)` items, with zeroing of what is not mentioned;
- marks local variables whose address is taken (`&x`, or an array/aggregate type), which decides their storage;
- records, per function, whether it contains `goto` (or a `switch` whose `case` labels are not at the top level of its
  body), which decides the control-flow scheme.

## ABI and memory layout

Following clang's wasm32 ABI where it is cheap (probed with clang 18 + rust-lld, see the diary):
- **Memory:** one memory, exported as `memory`. Addresses 0..1023 are unused (so that a null pointer access reads
  zeros, as with clang); static data starts at 1024 (read-only and writable data together: the string literals
  the program reaches first, then the initialized globals, then the zero-initialized ones, each aligned to its type;
  since C3 the smallest objects first, in that order among equal sizes, so that scalars get addresses below 2048, one
  RV32 immediate;
  `codegen.ts`, "static data"); zero-initialized data is not written into data segments (memory starts zeroed). After
  the data, aligned to 16, comes the stack, 64 KiB, growing down; its top is the initial value of `__stack_pointer`
  and is `__heap_base` (exported as a global, as wasm-ld does). The memory's minimum size covers all of this.
- **`__stack_pointer`:** a mutable i32 global (global 0). A function with a frame subtracts its frame size (rounded
  to 16) on entry and restores the old value on every exit.
- **Scalars** are wasm parameters and results: integer types up to 32 bits and pointers as i32, `long long` as i64,
  `float` as f32, `double` as f64.
- **Structs and unions** are passed by pointer to a copy the caller makes in its own frame, and returned through a
  pointer the caller passes as the first parameter (sret); such a function returns nothing. (Clang passes a struct
  with a single scalar member as that scalar; we do not: a documented deviation, which matters only when linking
  objects from both compilers, which we never do.)
- **Variadic functions** take one extra i32 parameter, last: a pointer to a buffer in the caller's frame where the
  caller stores the variadic arguments after the default argument promotions, each at the next offset aligned to its
  alignment. `va_list` is a `char *`; `va_start` sets it to that pointer, `va_arg(ap, T)` aligns it up to
  `_Alignof(T)`, loads a `T` and advances it by `sizeof(T)`.
- **Function pointers** are indices into the module's one `funcref` table. Index 0 is null; every function whose
  address is taken gets an index from 1 in order, set by an active element segment. An indirect call is
  `call_indirect` with the type index of the pointer's function type.
- **Exports:** `memory`, `__heap_base`, `main` if defined, every function with `__attribute__((visibility("default")))`,
  and every function with `__attribute__((export_name("x")))` (exported as `x`).
- **Imports:** a function that is declared, used and not defined is imported from module `env` under its own name
  (as `wasm-ld --allow-undefined` does), or from the module and name given by `__attribute__((import_module("m"),
  import_name("n")))`. This is the seam for C2: WASI calls are declared that way in libc's headers.
- **`main`** is exported as is, with its own C signature (clang instead wraps `int main(void)` as `__original_main`
  plus a `main(argc, argv)`; the differential script calls either). C2 adds a `_start` that calls `main` and passes the
  result to WASI's `proc_exit`.

## Code generation

### The wasm tree IR (`src/wir.ts`)

A toolkit IR without blocks ("free expressions"): one op per wasm instruction, named as wasm names it (`i32.add`,
`f64.load`, `local.tee`), with immediates as attributes (`value`, `local`, `offset`, `align`, `func`, `type`, `label`).
Numeric ops have `eval` lambdas taken from apps/wasm's `numeric.ts` (the same tables the reference interpreter uses),
so folding is exact. Ops that are not pure (memory, locals, globals, calls, control) carry an `effect`.

Structured control is part of the tree: `seq(...)` is a statement list; `blk(label, ...)` (wasm's `block`: the
toolkit's builders already have a `block` method, for CFG blocks), `loop(label, ...)`,
`if(cond, then, else)` with an optional result type; `br`, `br_if(cond)`, `br_table(index)` and `return(value?)` name
their target by a label id, not a depth (emission computes depths). A function is one tree: its root is a `seq`.

Every value is built after `b.loc('file.c:12:5', '<source line>')` for the statement or expression it comes from, so
`v.trace()` of any value ends at the C source.

### Passes (`src/opt.ts`)

- `fold`: a toolkit pass (`tk.pass('fold').each(…)`) that evaluates a pure numeric op whose arguments are typed
  constants with the op's `eval`, and replaces it with the constant of the result type (the toolkit's `tk.std.fold`
  assumes a single constant op with one attribute; wasm has four typed constants, so this is our own pass, a few
  lines). Trapping ops (division by zero) are left alone.
- `peep`: a `tk.rules` set: `x + 0`, `x * 1`, `x | 0`, reassociation of constant additions, multiplication and
  unsigned division/remainder by powers of two, `eqz` of a comparison inverted, `eqz(eqz(c))` and `c != 0` of a
  comparison, `x != 0` in a branch condition, rotates (`x << k | x >> (32 - k)` → `rotl`), cheap `?:` → `select`,
  `drop` of a pure value, constants to the right of commutative operators, masks under byte/halfword stores,
  little-endian byte assembly (`p[0] | p[1] << 8 | …`) as one unaligned `i32.load`, and address arithmetic folded
  into the offset of loads and stores.
- `combine-stores`: a `.each` pass over `seq`s: four adjacent byte stores of a little-endian word are one unaligned
  `i32.store` (address and value must read no memory; the single store writes nothing when it straddles the end of
  memory, where the four would write the bytes before the trap).
- `inline` (`src/inline.ts`, plain code across the trees): a straight-line leaf function (no frame, no calls, no
  loops or branches but `if`, no global writes; a few statements then `return E`, at most 60 nodes) is inlined into
  its callers: arguments go to fresh caller locals (constants are substituted for parameters the body never
  assigns), the callee's locals become fresh caller locals; the passes run again on the callers; functions nothing
  reaches any more are dropped and the rest renumbered.
- All run with `-O1` (the default); `-O0` skips them. With `--check`, each function's tree is checked after codegen
  and after each pass (every branch names an open label, an `if` has two `seq` arms, no value is used twice), and
  the module is validated with apps/wasm's validator.

### Storage of variables

- Parameters and locals of scalar type whose address is never taken are wasm locals (apps/wasm's translator turns
  them into SSA registers).
- Everything else (arrays, structs, unions, address-taken scalars) lives in the function's frame in linear memory, at
  a fixed offset from a local `$fp` that holds the frame base. Aggregate parameters arrive as pointers and are used in
  place (the caller already made a copy). An address-taken scalar parameter is copied into the frame on entry.
- Globals and `static` locals live in the data area at fixed addresses.

### Expressions

- **Lvalues** are either a wasm local, a memory address (an i32 tree, plus a constant offset folded into the access),
  or a bitfield (an address, a bit offset and a width). Reading converts: `i32.load8_s` for `signed char`,
  `i32.load16_u` for `unsigned short`, and so on, so narrow values in i32 are always normalized.
- **Conversions:** integer narrowing is `i32.extend8_s`/`i32.extend16_s` or `i32.and` with a mask; widening to 64
  bits is `i64.extend_i32_s/u`; float to integer is the saturating `trunc_sat` (C leaves out-of-range values
  undefined; saturating never traps); integer to float `convert`; `_Bool` is `x != 0`.
- **Arithmetic** on the promoted types maps to the wasm op of the operand type and signedness (`div_s`/`div_u`,
  `shr_s`/`shr_u`, `lt_s`/`lt_u`); results of 8/16-bit types are renormalized only when converted back.
- **Pointer arithmetic** scales by the element size; `p - q` divides by it.
- **`&&`, `||`, `?:`** are `if` with a result type (or without, for void).
- **Assignment** in a void context is a plain store or `local.set`; when its value is used, the value goes through
  `local.tee` into a temporary. Compound assignment and `++`/`--` evaluate the address once, into a temporary when
  it is not a constant or a local.
- **Calls:** direct `call` by function index, or `call_indirect`; struct arguments are copied into the caller's frame
  first; an sret call passes a frame slot's address; varargs are stored into a frame buffer.
- **Struct copies** (assignment, initialization, argument copies) are `memory.copy` (bulk memory); zeroing is
  `memory.fill`.
- **Comma**, **sizeof**, **_Alignof**, **_Generic** (resolved in sema), **compound literals** (a frame slot, or a
  static object at file scope), **string literals** (static data, deduplicated).

### Statements (structured functions)

- `if` → `if`; loops are rotated: `while (c) body` → `block $brk (br_if $brk (eqz c)) (loop $top body (br_if $top
  c))`; `for` alike with the step before the test; `do` without the entry test. An inner `block $cont` around the
  body exists only when the body uses `continue`, and the outer block only when something branches to it.
- `switch` whose `case` labels are all at the top level of its compound body: the controlling value goes into a
  local; then one block per case label, nested, with a dispatch at the innermost: a `br_table` when the controlling
  value is an i32, there are at least 4 cases, and they are dense (the range of case values is at most 4096 and at
  most 3 × the number of case values + 4; a GNU case range counts each of its values), else a chain of
  `br_if (i32.eq …)`. Each case's code follows the
  end of its block, so fallthrough is free; `break` leaves the outer block.
- `return` is wasm's `return`; in a function with a frame, emission puts the epilogue (restore `__stack_pointer`
  from the local that saved it) before each `return`, after the result is computed; a void function also restores
  it at its end. (Implemented this way rather than as a branch to an outer block: no extra local, no extra block.)

### The goto scheme (functions that contain `goto`)

A function that contains a `goto` (or a `switch` whose case labels are nested inside other statements, such as
Duff's device) is lowered to basic blocks first: statements become blocks of expression trees ending in a jump, a
conditional jump, a table jump (switch) or a return. The blocks are then laid out in source order inside a dispatch
loop with one local, `$state`:

```
loop $dispatch
  block $B[n-1] … block $B1 block $B0
        local.get $state ; br_table $B0 $B1 … $B[n-1]      ;; enter at block $state
      end $B0 ;; code of basic block 0
    end $B1   ;; code of basic block 1
  …
end
```

Leaving `block $B[k]` lands at the start of basic block k, so a jump forward from block i to block j > i is a
direct `br` to `$B[j]` (no dispatch), and falling through to the next block costs nothing. Only backward jumps
(j ≤ i, which includes every loop's back edge) set `$state = j` and `br $dispatch`, which re-enters through the
`br_table`. The scheme handles any control flow, including irreducible graphs and jumps into loop bodies, and costs
one indirect branch per backward jump. `--goto-all` compiles every function this way, which lets the whole test
suite check the scheme.

### Static initializers

A global's initializer, flattened by sema, becomes bytes in the data area: integer and float constants are written
in little-endian; address constants (`&g + k`, `"str"`, `&f`) are resolved after layout, when every global's address
and every address-taken function's table index are known. Data is written as one segment per contiguous run of
non-zero bytes (runs of zeros longer than 16 bytes are skipped).

### Emission and encoding (`src/emit.ts`, `src/encode.ts`)

Emission walks each tree in postorder (structured ops in prefix: `block`, children, `end`), producing apps/wasm's
`Instr[]`, and records for each instruction the C position of the tree value it came from (`locOf`: the value's
own `b.loc` stamp, or, for a value a pass created, the stamp of the value it replaced, through the toolkit's origin
links): `--trace` prints every instruction with its C source line. Emission also puts the frame epilogue before each
`return` (see Statements), and turns `local.set x` directly followed by `local.get x` into `local.tee x`. The encoder writes the binary format (type, import, function, table, memory,
global, export, element, data count, code, data sections, and a `name` section with the C function names); its output
must decode with apps/wasm's decoder to the same module, and every module is validated.

## Testing

- `apps/c/test/programs/*.c`: C programs, each with an expected result in `*.expected` (the value `main` returns,
  and the text it prints through the test host's `putchar`, which the test harness provides as an `env` import).
  Each is compiled, decoded, validated and run in apps/wasm's interpreter, in CI without clang. Each runs twice: with
  the structured scheme, and with `--goto-all`.
- Unit tests: the preprocessor (the C11 standard's macro examples), the encoder's round trip through apps/wasm's
  decoder, diagnostics with their positions, provenance, folding with wasm semantics, const objects, the word
  load/store rewrites. Layouts, conversions and the ABI are covered by the programs (`structs.c`, `abi.c`, …).
- The benchmarks: compiled by ctk-c and run in the interpreter at small n, against clang's checksums at the same n
  (the expected checksums are committed); natively through apps/wasm's x86-64 backend by a script.
- A differential script in the ticket's `scripts/`: compiles a C file with ctk-c and with clang
  (`--target=wasm32 -nostdlib`, rust-lld with `--allow-undefined`), runs both in the interpreter with the same host,
  and compares the results and the printed text.
- c-testsuite (220 programs, read in place, never executed, never copied): how many preprocess, parse and type-check
  (most need `printf`, which is C2, so the script also tries a shim of hosted-header prototypes).

Status at the end of C1: 52 tests pass (12 programs, each structured and `--goto-all`; pp, compile and bench tests);
the differential script finds the 12 programs the same as clang in all three modes; all 13 benchmarks give clang's
checksums on the interpreter and natively; c-testsuite: 220 parse, 219 type-check, 217 compile with the shim.

## Seams for C2 and C3

As planned at the end of C1, and what C2 made of them (details in the next section):

- **libc** in `apps/c/libc/` as C sources compiled by ctk-c, linked into the same module. Done; its headers are in
  `apps/c/libc/include/` (the freestanding ones stay in `apps/c/include/`), and a linker (`src/link.ts`) merges the
  units after type checking, statics per file.
- **WASI** functions declared with `import_module("wasi_snapshot_preview1")` and `import_name(…)`. Done, in
  `libc/src/__libc.h`; the module imports only what the program reaches.
- **`main`** driven by a `_start` in libc. Done: `libc/src/crt1.c`.
- **Optimization (C3)** belongs in `src/opt.ts` as passes on the trees, or on apps/wasm's SSA IR after translation.

## Phase C2: the C library, linking, WASI, conformance

### The C library

About 3,700 lines of C11 in `apps/c/libc/src/` (and 500 lines of headers in `apps/c/libc/include/`), written for this compiler and nothing copied: the string and memory
functions, ctype, errno and strerror, stdlib (conversions, qsort, bsearch, rand, div, atexit, exit, getenv), malloc,
stdio (streams, printf, scanf, files), strtod, math, time, and the overflow helper behind GCC's
`__builtin_*_overflow`. setjmp.h is an `#error`: wasm cannot save or unwind its own call stack without the exception
handling proposal, which neither ctk-c nor apps/wasm implements.

Four parts carry most of the weight:

- **printf** (`printf.c`): one formatter writes through a callback for every member of the family. Floating-point
  conversions are exact: a double is m * 2^e, so its decimal expansion is m * 2^e or m * 5^-e followed by -e
  places, computed with multi-word integers in base 10^9 and rounded to the precision with ties to even. No
  floating-point arithmetic is involved, so `%f`, `%e`, `%g` and `%a` print what glibc prints for every double
  (tested on boundary cases, subnormals and 10^±308 in `test/libc/printf.c`).
- **strtod** (`strtod.c`): correctly rounded decimal and hexadecimal input; a 64-bit first guess, then an exact
  comparison with the halfway points in multi-word integers.
- **malloc** (`malloc.c`): boundary tags, 160 segregated free lists, coalescing on free, and a top chunk that grows
  with `memory.grow`. The heap starts at `__heap_base`, after the data and the stack.
- **math** (`math.c`): the operations wasm has (sqrt, floor, …) are its instructions; the rest uses double-double
  arithmetic where the last bits matter (exp and log cores, pow, Payne-Hanek reduction with 1280 bits of 2/pi).
  Measured against x87 long double references on 4000 arguments per function (the ticket's
  `scripts/15-math-accuracy.ts`): exp, exp2, expm1, log, log2, log10, pow, cbrt, sin and cos under 0.7 ulp and
  98-100% correctly rounded; tan 1.9, atan and atan2 1.1, sinh 1.3, tanh 1.4, asinh 1.4, log1p 1.5, acos 2.1, acosh
  2.1, atanh 2.2, asin 2.8 ulps. The full table, with glibc's figures, is in apps/c/README.md.

Files: the WASI hosts here give a program no preopened directories, so `fopen` works on an in-memory file system
that lives as long as the program (write a file, read it back, seek, rename, remove); the standard streams are WASI
descriptors 0-2.

The library is plain C11. Clang 18 compiles it for wasm32 too (`scripts/14-libc-clang.ts`, with rust-lld), which
found two things only another compiler could: clang renames `main` on wasm (`__main_argc_argv`, `__main_void`), and
it turns `__builtin_fmax` back into a call of `fmax` (infinite recursion inside fmax). Both are handled in the
library under `#ifdef __clang__` / `#ifndef __ctk_c__`.

### Linking

`compileProgram(files)` analyzes each unit on its own, then `link()` unifies the external symbols by name with a
static linker's rules: one definition per name, tentative definitions merged (as `-fcommon`), a function and a
variable of one name are an error, conflicting wasm signatures are an error, and a definition in the program
replaces the library's (whatever its type: the library's declarations of that name no longer count, as an archive
member that is never pulled in). Codegen then generates the whole program at once, with each unit's string literals
and statics, and only the functions reachable from `_start` (or from the exports). The library's analyzed units are
cached between compilations in one process, which makes a corpus run of 1,700 programs affordable.

### WASI and the three engines

A program with `main` becomes a WASI preview1 command: `crt1.c`'s `_start` fetches the arguments, calls `main`, and
passes its result to `exit` (atexit handlers, stream flushing, `proc_exit`). It runs on

| Engine | Runs the module with | WASI from |
|---|---|---|
| interp | apps/wasm's reference interpreter | `src/wasi.ts` (node-free; output to callbacks) |
| native | apps/wasm's x86-64 backend, as a shared object | `native/wasi-host.c`, built with `cc` |
| wazero | wazero v1.9.0 (its compiler) | wazero's own, through `tools/wazero-run` |

The three agree on stdout, stderr and exit code for every libc test program and every c-testsuite program they all
run. A trap prints `wasm trap: <message>` and exits with 134 on all three; `abort()` exits with 134 without a message
(`__wasi_proc_exit(134)`), so a harness can tell a failed assertion from a trap.

### Conformance runs

Both corpora are read in place and compiled by ctk-c; only the modules ctk-c produces are executed, and no test is
copied into the repository.

- **c-testsuite** (`scripts/12-c-testsuite.ts`, 220 programs; a program passes when it exits with 0 and its output
  equals `N.c.expected`): 216 pass on the interpreter, 217 natively and 217 under wazero. The three
  that fail everywhere: 00207 (a VLA) and 00213 (a label inside a statement expression) are refused; 00219 asks
  `_Generic` to tell `const int *` from `int *`, and qualifiers are not part of ctk-c's types. 00040 (an 8-queens
  search) exceeds the interpreter's 120-second limit.
- **GCC's torture execution tests** (`scripts/13-gcc-torture.ts`, `gcc.c-torture/execute`, 1701 programs; pass =
  exit 0, `abort()` = a wrong value): each test's DejaGnu directives are evaluated for wasm32-unknown-wasi; 57 do not apply. Of the 1644 that do,
  1461 compile and 1455 pass, on the interpreter and natively alike. Refused as unsupported: 172 (inline assembly 69,
  vector types 43, `_Complex` 21, VLAs 17, nested functions 12, others 10); other compile errors 10 (files outside
  the directory 6, VLA parameters 2, a cast to a union, `__alignof__` of a function); one needs GCC's dead code
  elimination (medce-1). The six that fail are not ctk-c bugs: three compute with `unsigned long long : 40`
  bit-fields in 40 bits as GCC does (implementation-defined), one relies on GCC treating `llabs` as a builtin despite
  the test's own definition, one needs qualifiers in types (`__builtin_types_compatible_p`), and one calls a function
  through a pointer of another type, which `call_indirect` refuses with a trap.

Wrong code found by the two corpora and fixed (each with a regression test): a register-allocation failure in
apps/wasm's backend on edge arguments (a real bug outside apps/c, fixed with its own test), bit-field promotion,
over-aligned variadic structs, the evaluation order of `x op= f()` where f changes x, `__builtin_constant_p` of an
address, `return;` in a non-void function, `fclose` of a reopened standard stream, raw non-UTF-8 bytes in string
literals, and a sema loop on `{ .m = 0 }` with a union member. GCC attributes that change a program's meaning and
that ctk-c had been ignoring (`vector_size`, `scalar_storage_order`, `cleanup`, `constructor`, `destructor`,
`transparent_union`, `alias`) are now errors, so such tests count as unsupported instead of passing or failing by
accident.

## Deviations from clang (documented)

- `long double` is `double` (`__LDBL_*__` say so).
- A struct passed through `...` is copied into the variadic buffer by value (clang's wasm32 ABI passes a pointer
  to a copy). Within ctk-c, caller and callee agree; objects of the two compilers cannot be mixed.
- `main` keeps its name (clang renames it to `__main_argc_argv` or defines `__main_void`).
- Single-scalar structs are passed and returned in memory (clang: as the scalar).
- Float-to-integer conversion saturates (clang guards the conversion and produces `INT_MIN` for out-of-range values).
- Struct copies use `memory.copy`/`memory.fill` (bulk memory), where clang (generic CPU) calls `memcpy`/`memset`.

## Alternatives considered

- **C to the SSA IR directly**, skipping wasm: every stage downstream of a wasm module exists and is tested by the spec
  suite, the validator and outside engines check our output, and wasm32 is ILP32 as RV32 is. Rejected.
- **A CFG plus a general structurizer (Relooper/stackifier) for every function:** more machinery than C needs; C's
  statements are already structured. Kept only as the dispatch-loop scheme for functions with `goto`.
- **Codegen straight to `Instr[]` without the tree IR:** simpler, but loses folding with exact semantics, rule-based
  peepholes, and provenance to the source. The tree IR costs one linearization pass.

## Open questions

- Whether apps/wasm's RV32 path accepts `memory.copy`/`memory.fill` and the saturating truncations (C3).
- A struct-copy threshold below which loads and stores beat `memory.copy` (C3, measured).
