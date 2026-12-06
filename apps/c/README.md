# ctk-c: a C compiler to WebAssembly on the compiler toolkit

ctk-c compiles C11 to **wasm32 modules**: a preprocessor, a parser, a type checker and a code generator, written in
TypeScript on [`@go-go-golems/compiler-toolkit`](../../packages/toolkit). Its output is an ordinary WebAssembly
binary. This repository's own WebAssembly compiler, [`apps/wasm`](../wasm), decodes and validates it, runs it on its
reference interpreter, and compiles it to x86-64 (other engines were not tried in this phase). Code generation
builds a tree of wasm instructions per C function with the toolkit's builders, so every instruction knows the C line
it came from, and the optimizations are toolkit passes and rewrite rules.

This is phase C1 of ticket CTK-008: the language and the compiler. The C library (`printf`, `malloc`, WASI) is
phase C2; until then a program gets the freestanding headers in [`include/`](include) and imports whatever else it
calls from the host.

Here is Euclid's algorithm and what it becomes:

```c
__attribute__((export_name("gcd")))
int gcd(int a, int b) {
  while (b) {
    int t = a % b;
    a = b;
    b = t;
  }
  return a;
}
```

```text
$ ctk-c gcd.c --trace          # the function; the module around it (memory, globals, exports) is left out
  (func $gcd (;0;) (param $0 i32) (param $1 i32) (result i32)
    (local i32)
    block                                          ;; gcd.c:3:3  while (b) {
      local.get 1                                  ;; gcd.c:3:10  while (b) {
      i32.eqz                                      ;; gcd.c:3:3  while (b) {
      br_if 0
      loop
        local.get 0                                ;; gcd.c:4:13  int t = a % b;
        local.get 1                                ;; gcd.c:4:17  int t = a % b;
        i32.rem_s                                  ;; gcd.c:4:15  int t = a % b;
        local.set 2                                ;; gcd.c:4:9  int t = a % b;
        local.get 1                                ;; gcd.c:5:9  a = b;
        local.set 0                                ;; gcd.c:5:7  a = b;
        local.get 2                                ;; gcd.c:6:9  b = t;
        local.set 1                                ;; gcd.c:6:7  b = t;
        local.get 1                                ;; gcd.c:3:10  while (b) {
        br_if 0                                    ;; gcd.c:3:3  while (b) {
      end
    end
    local.get 0                                    ;; gcd.c:8:10  return a;
    return                                         ;; gcd.c:8:3  return a;
  )
```

`a`, `b` and `t` are wasm locals, since nothing takes their address. The `while` is rotated: the test is a `br_if`
at the bottom of the loop, and a copy of it guards the entry. The column on the right is provenance: each
instruction carries the position of the C expression or statement that produced it, recorded with the toolkit's
`b.loc` while the tree was built and kept by every pass that rewrote it.

## What it compiles

C11 as a compiler for a freestanding target sees it, with the GNU extensions that real code leans on:

- **Types**: `_Bool`, `char` (signed), `short`, `int`, `long` (32 bits), `long long`, their unsigned forms, `float`,
  `double`; `long double` is `double` (a documented deviation). Pointers are 32 bits (ILP32), as in clang's wasm32.
- **Declarations**: structs and unions (nested, anonymous members, bitfields with the Itanium layout rules, flexible
  array members), enums, typedefs, arrays (multidimensional, incomplete with a size from the initializer), pointers
  to functions and to arrays, `static`/`extern`/`inline`, `const` (assigning a const object is an error;
  qualifiers of pointed-to types are not checked), `volatile` (accepted, not tracked: no pass removes a memory
  access, but four byte accesses of a little-endian word may become one), `_Alignas`, `_Alignof`, `_Static_assert`, `typeof`, `__attribute__((…))` (`aligned`, `packed`,
  `visibility`, `export_name`, `import_module`, `import_name`; the rest is parsed and ignored).
- **Initializers**: designated (`.x =`, `[3] =`, GNU ranges `[1 ... 4] =`), brace elision, string literals for char
  arrays, compound literals (static at file scope, in the frame inside functions), static initializers with address
  constants (`&a[2]`, `"abc" + 1`, function addresses) that become data segments and table entries.
- **Expressions**: all of C's operators with the usual arithmetic conversions and integer promotions, `sizeof`,
  `_Generic`, the comma operator, string concatenation, wide and UTF-8 literals, statement expressions, the GNU `?:`.
- **Statements**: everything, including `goto` (any jump, into or out of loops) and `switch` with case labels
  anywhere in its body (Duff's device).
- **Functions**: recursion, function pointers (`call_indirect`), structs passed and returned by value, variadic
  functions with `<stdarg.h>`, unprototyped calls with the default promotions.
- **Builtins**: `__builtin_sqrt` and the other operations wasm has an instruction for (`fabs`, `floor`, `ceil`,
  `trunc`, `nearbyint`, `copysign`, `fmin`, `fmax`, `clz`, `ctz`, `popcount`), `bswap16/32/64`, `memcpy`/`memmove`/
  `memset` (to `memory.copy` and `memory.fill`), `expect`, `unreachable`, `trap`, `offsetof`, `va_*`, `constant_p`.
- **The preprocessor**: all of C11 6.10 (Prosser's algorithm with hide sets, placemarkers for empty arguments, `#`,
  `##`, variadic macros, `#if` in 64-bit arithmetic, `#include` with `"…"` and `<…>`, `#line`, `_Pragma`), GNU's
  `, ## __VA_ARGS__`, `__COUNTER__`, `__has_include` and friends, and clang's predefined macros for wasm32
  (`__SIZE_TYPE__`, `__INT64_TYPE__`, `__FLT_MAX__`, …) so that headers written for clang work.

Out of scope, each with an error at its line and column: variable-length arrays, `_Complex`, `_Atomic`,
`_Thread_local`, K&R function definitions, inline assembly, computed `goto`, and `goto` or labels inside a statement
expression.

## How the compiler works

```text
 C text ──pp.ts──▶ tokens ──parse.ts──▶ AST ──sema.ts──▶ typed AST ──codegen.ts──▶ wasm trees (toolkit)
                                                                                      │ opt.ts, inline.ts
 bytes ◀──encode.ts── WasmModule ◀──emit.ts── instruction lists + provenance ◀────────┘
```

| Stage | File | Print it with |
|---|---|---|
| lexing, preprocessing | `lex.ts`, `pp.ts` | `--tokens`, `-E` |
| parsing | `parse.ts` → `ast.ts` | `--ast` |
| types, layouts, conversions, initializers | `types.ts`, `sema.ts` → `tast.ts` | `--typed` |
| code generation | `codegen.ts` → `wir.ts` trees | `--wir -O0` |
| folding, peepholes, inlining | `opt.ts`, `inline.ts` | `--wir` |
| linearization | `emit.ts` | `--wat`, `--trace` |
| the binary | `encode.ts` | `-o file.wasm` |

### The front end

The **preprocessor** works on tokens from the start. Each token carries its hide set, the names of the macros whose
expansion produced it, and a macro is not expanded inside its own expansion (Prosser's formulation of 6.10.3.4).
Arguments are expanded in isolation before substitution, except next to `#` and `##`; an empty argument next to
`##` is a placemarker. `#if` evaluates in 64-bit integers, signed or unsigned by the usual rules, and does not
report division by zero in a branch that is not evaluated. The test suite checks the standard's own examples
(6.10.3.5, examples 3, 4, 5 and 7) token for token.

The **parser** is recursive descent with precedence climbing for binary operators. The only context it needs is
which identifiers are typedef names, which it tracks in a scope stack (`T * x;` is a declaration when `T` is a
typedef, a multiplication otherwise). Declarators are kept as written: a name and a list of parts from the name
outward (`int (*f[3])(void)`: array of 3, pointer, function), which sema folds into a type.

**Sema** gives every expression a C type and makes every implicit conversion explicit (a `cast` node), every
lvalue-to-rvalue conversion explicit (`rval`), and array and function decay explicit (`decay`). It lays out structs
(including bitfields: a field goes into the current storage unit of its type if it fits, as the Itanium ABI says),
evaluates constant expressions, and flattens every initializer into a list of (offset, type, value) items, which is
what both the data segments and the code for local initializers are made from. Functions that contain `goto`, or a
`switch` with case labels below its top level, are marked for the basic-block scheme below.

### Memory and the calling convention

The layout and the calling convention follow clang's wasm32 ABI where that costs nothing:

- linear memory: data from address 1024 (strings, then initialized globals, then zero-initialized ones), then a
  64 KiB stack growing down from `__stack_pointer` (global 0), whose initial value is also where a heap would start;
- a scalar local whose address is never taken is a wasm local; everything else (arrays, structs, locals whose address
  is taken, compound literals, the buffers below) lives in the function's frame, which the prologue cuts from the
  stack and every return gives back;
- scalars are passed as wasm parameters; a struct argument is passed as a pointer to a copy in the caller's frame;
  a struct result is written through a hidden first parameter (sret); variadic arguments are stored in a buffer in
  the caller's frame, each at its own alignment, and its address is the last parameter;
- a function pointer is an index into the module's table; slot 0 is null;
- `main` and every function with `__attribute__((visibility("default")))` or `export_name` are exported; functions
  that are called but not defined become imports from `env` (or `import_module`/`import_name`).

Two differences from clang: a struct of one scalar is passed by pointer like any other struct (clang passes the
scalar), and float-to-int conversions use the saturating instructions (`trunc_sat`) where clang, without that
feature enabled, emits a range check.

### Code generation: wasm trees on the toolkit

`wir.ts` defines a toolkit IR whose ops are wasm instructions (`i32.add`, `f64.load`, `call`, `br_if`, …), each
numeric op with an `eval` that is apps/wasm's own semantics (`numeric.ts`: i64 as BigInt, floats as bit patterns,
traps as exceptions). The IR has no blocks: a function is one free expression whose root is a `seq` of statements,
and structured control (`blk`, `loop`, `if`, `br`, `br_if`, `br_table`, `return`) is part of the tree, with branch
targets named by label ids. Before each C expression or statement is generated, `codegen.ts` calls
`b.loc(file:line:col, source line)`, so every node records where it came from.

Expressions are generated bottom-up into trees. An lvalue is described, not generated, until it is used: a wasm
local, or memory as a base node plus a constant offset (and a bitfield position), so that `p->a.b[3]` becomes one
load with an offset when the index is constant. Stores into bitfields are read-modify-write; values of 8 and 16-bit
types are kept normalized (sign- or zero-extended) in their i32, so conversions between them are often free.

Structured statements map onto wasm's structured control. Loops are rotated: `while (c) body` becomes
`block { br_if (!c) exit; loop { body; br_if c loop } }`. A `switch` whose case values are dense becomes one
`br_table` into a nest of blocks, one per case label, in which falling through from one case to the next is just
reaching the end of a block; a sparse one becomes a chain of `br_if`s.

**`goto`** uses a general scheme, the reason for which is that wasm has no `goto`. A function that needs it is
lowered to basic blocks (`lower` in `codegen.ts`), laid out in source order inside one loop:

```text
loop $L
  block $B[n-1] … block $B[1] block $B[0]
    br_table $B[0] $B[1] … ($state)      ;; dispatch: only reached on entry (state 0) and by backward jumps
  end  code of block 0
  end  code of block 1
  …
  code of block n-1
end
```

A jump to the next block in the layout is free; a forward jump is a `br` out of the enclosing blocks to the start of
its target; a backward jump sets `$state` and branches to `$L`, where the `br_table` dispatches. So only backward
jumps pay for the dispatch. `--goto-all` compiles every function this way, and the test suite runs every program
both ways, so the scheme is checked by all of it, not only by the programs that use `goto`.

### Passes

`opt.ts` runs three toolkit passes to a fixpoint on each function's tree:

- **`fold`**, a `.each` pass: an op whose operands are all constants becomes the constant its `eval` computes
  (wrapping, i64, float bit patterns exactly as the engine would), unless the evaluation traps;
- **`peep`**, a `tk.rules` set: identities (`x + 0`, `x * 1`), reassociation of constant additions, multiplication,
  unsigned division and remainder by powers of two, inverted comparisons under `eqz`, rotates (`x << k | x >> (32 -
  k)` is `rotl`, exact for every `k` because wasm takes shift counts modulo the width), cheap conditional
  expressions to `select`, constants moved to the right of commutative operators (so `4 * i` meets the rules
  written `x * c`), masks dropped under byte and halfword stores, `p[0] | p[1] << 8 | p[2] << 16 | p[3] << 24` as
  one unaligned `i32.load` (wasm memory is little-endian), and address arithmetic folded into the offset of a load
  or store (`i32.load(i32.add(p, 8))` is `i32.load offset=8 (p)`);
- **`combine-stores`**, a `.each` pass over statement lists: four adjacent byte stores of `v`, `v >> 8`, `v >> 16`,
  `v >> 24` at consecutive offsets are one unaligned `i32.store`, when neither the address nor `v` reads memory (the
  stores could change what they read). Unlike the four stores, the one store writes nothing when the word straddles
  the end of memory; clang makes the same rewrite.

Then `inline.ts` inlines small straight-line leaf functions (no calls, loops or frame; a few statements and `return
E`) into their callers, the passes run again on the callers, and functions nothing reaches any more are dropped.
This is for `static inline` helpers such as chacha20's `rotl` and `load32_le`, or the benchmarks' `mix32`: once
inlined, the rotate peephole sees `x << 16 | x >> 16` with a constant shift and makes it an `i32.rotl`.

### Emission and the binary

`emit.ts` walks each tree in postorder, opening structured ops before their children, and turns label ids into
branch depths on a stack of open labels. Each instruction keeps its node's source position. A `return` in a function
with a frame gives the frame back first. Last, a `local.set x` directly followed by `local.get x` becomes `local.tee
x`. `encode.ts` writes the binary: the opcode and immediate kind of each
mnemonic come from apps/wasm's own opcode table, so the encoder and the decoder cannot disagree, and the test suite
checks that decoding the bytes gives the module back. A custom `name` section carries the C names.

## The toolkit in this compiler

| Toolkit feature | Where ctk-c uses it |
|---|---|
| `tk.ir`, `.op` with `eval` and `effect` | `src/wir.ts`: the wasm tree IR, numeric ops evaluated with apps/wasm's semantics |
| builders of free expressions (`IR.builder()`), `b.loc` | `src/codegen.ts`: one tree per function, a source position per node |
| `v.apply(pass)`, `tk.seq`, `tk.fixpoint` | `src/opt.ts` `optimize` |
| `tk.pass(…).each` | `src/opt.ts` `fold`, `combineStores`, the `--check` passes |
| `tk.rules` (patterns, `x@`, `const c`, `.when`, `.to`), `.rules` passes | `src/opt.ts` `peepRules` |
| `replaceWith`, `setAttr`, `pure`, provenance through origins | `src/inline.ts`; `src/emit.ts` `locOf` |
| `TK_CHECKS=1` | the second run of `npm test` |

### Where the toolkit did not fit

**Constant folding.** `tk.std.fold` assumes one constant op with one attribute. Wasm has four typed constants, two of
them holding bit patterns, so folding is a dozen-line `.each` pass of its own that calls each op's `eval` and builds
the constant of the result's type.

**Emission.** `tk.lower` lowers one value at a time, operands first. Wasm's structured control must be written from
the outside in (`block` before its body, `end` after it), and branch depths depend on the labels open around the
branch, so emission is a plain walk over the tree.

**Module-level passes over trees.** The trees are separate expression graphs, one per function, with no toolkit
module around them, so inlining across functions and dropping unreachable functions are plain code over the trees
rather than `.module` passes.

**Rules that compare subtrees.** A pattern variable used twice must bind the same value. In a tree, the two `x` of
`x << k | x >> (32 - k)` are two equal subtrees, not one value, so the rotate rule matches the shape and checks the
equality in `.when`.

**Rules over statement lists.** A pattern is one op with a fixed list of operands. Four adjacent statements inside
a `seq` of any length are not such a pattern, so combining byte stores is an `.each` pass over `seq` nodes.

**The front end** (preprocessor, parser, sema) is plain code: the toolkit has no parsing layer.

**Naming.** The builder's own `block` method makes CFG blocks, so wasm's `block` is the op `blk` in the tree IR.

## Checking the output

clang is the oracle. Everything below compares ctk-c's modules with clang's (`--target=wasm32 -nostdlib`, linked by
rust-lld), both run on apps/wasm's interpreter or both compiled by apps/wasm's x86-64 backend.

**Test programs** (`test/programs/*.c`): 12 programs that print through a small host (`putchar`, `print_int`,
`print_double`, …, in `src/host.ts`), covering arithmetic and conversions, control flow (with goto and Duff's
device), pointers, structs, unions and bitfields, function pointers and varargs, initializers, the preprocessor,
floats, the struct-passing and varargs ABI, a small printf written in C, GNU extensions (statement expressions,
`typeof`, `__builtin_*`, case ranges), and a few algorithms. Their expected outputs are clang's (written by the ticket's
`scripts/02-expected-from-clang.ts`), so the tests need no clang. Each runs twice: structured and `--goto-all`.
`scripts/01-diff-clang.ts` compares directly against clang (also with `--goto-all` and `-O0`).

**The 13 benchmarks** of `apps/wasm/bench` (sources unchanged) compile. On the interpreter, at a tenth of the
interpreter's n, every checksum equals clang's (`scripts/03-bench-checksums.ts --div 10`):

| benchmark | n | checksum (ctk-c = clang) | bytes, ctk-c / clang | functions, ctk-c / clang | wasm instructions, ctk-c / clang |
|---|---:|---:|---:|---:|---:|
| fib | 1 | -1683132 | 227 / 363 | 2 / 2 | 59 / 64 |
| sieve | 1 | -394840924 | 405 / 799 | 2 / 2 | 148 / 277 |
| matmul | 1 | 415240712 | 882 / 1091 | 4 / 2 | 355 / 409 |
| nbody | 10000 | -303195390 | 1488 / 2570 | 5 / 2 | 510 / 792 |
| mandelbrot | 1 | -279844440 | 499 / 666 | 2 / 1 | 160 / 183 |
| fannkuch | 1 | -1848756947 | 700 / 1714 | 2 / 1 | 302 / 526 |
| sha256 | 6 | -2133467754 | 1856 / 2134 | 3 / 2 | 759 / 712 |
| chacha20 | 15 | -358120679 | 1830 / 1471 | 3 / 1 | 881 / 602 |
| crc32 | 40 | 1986810826 | 489 / 685 | 3 / 1 | 174 / 224 |
| quicksort | 1 | -2044088641 | 978 / 1181 | 3 / 2 | 444 / 457 |
| xorshift64 | 400000 | -4816292966412671411 | 216 / 470 | 1 / 1 | 53 / 120 |
| jacobi2d | 1 | -283490003 | 967 / 1045 | 2 / 1 | 429 / 373 |
| binary_trees | 1 | 1452034711 | 589 / 1493 | 4 / 3 | 208 / 456 |

The functions and instructions are counted in the decoded modules. The byte counts include two custom sections
only clang's linker writes (`producers` and `target_features`, 74 bytes of contents). clang inlines more (fewer
functions in 10 of the 13) and still emits more wasm instructions in 10 of the 13; ctk-c emits more in sha256,
chacha20 and jacobi2d.

Compiled to x86-64 by apps/wasm's backend and run at the benchmark's full n, every checksum equals clang's
(`scripts/05-bench-native.ts`). The instruction counts are static, from the assembler text: the whole module, and
each innermost loop. Nothing is timed.

| benchmark | n | checksum (ctk-c = clang) | .s instructions, ctk-c / clang | innermost loops, ctk-c | innermost loops, clang |
|---|---:|---:|---:|---|---|
| fib | 1000 | 1642422317 | 64 / 68 | 12 | 6 12 |
| sieve | 32 | -1497151962 | 93 / 161 | 5 5 5 13 | 5 6 7 15 19 |
| matmul | 140 | 1578386146 | 203 / 242 | 9 11 17 28 35 | 5 17 17 19 36 |
| nbody | 11000000 | -2062284931 | 284 / 498 | 5 10 20 25 25 62 | 7 19 26 26 69 |
| mandelbrot | 96 | -794660384 | 101 / 110 | 10 20 | 38 |
| fannkuch | 30 | -56875715 | 176 / 359 | 6 6 9 9 16 17 | 12 |
| sha256 | 7500 | 1366162767 | 431 / 471 | 7 7 9 15 15 15 26 28 42 55 | 6 19 25 32 51 |
| chacha20 | 22000 | 215418840 | 544 / 405 | 5 8 8 10 13 13 16 21 160 | 19 25 31 157 |
| crc32 | 17000 | 2088482682 | 116 / 146 | 7 13 13 15 | 21 25 62 |
| quicksort | 34 | 215715050 | 260 / 262 | 5 5 11 13 17 17 | 5 5 11 21 25 31 |
| xorshift64 | 200000000 | -8960482794687498568 | 48 / 88 | 18 | 33 |
| jacobi2d | 2250 | -1001537197 | 224 / 197 | 11 16 25 40 40 | 17 18 19 19 33 |
| binary_trees | 10 | 1133944041 | 166 / 405 | 9 10 | 7 10 10 10 13 13 13 |

How to read it. The counts are static: they say how much code there is, not how fast it runs (nothing here is
timed). ctk-c's module is the smaller one in 11 of the 13; the exceptions are chacha20 and jacobi2d. A loop is a
natural loop of a function's control-flow graph, rebuilt from the `.s` (blocks, dominators, back edges), so a loop
closed through a jump block placed elsewhere is counted whole and exit paths are not. chacha20's round loop is 160
instructions in ctk-c's code, 46 of them stack accesses, and 157 in clang's, 39 of them stack accesses (counted by
hand in the kept `.s`).
Where the lists differ in length, the two compilers shaped the loops differently (fannkuch: six small innermost
loops in ctk-c's code, one in clang's).

**c-testsuite** (`scripts/04-c-testsuite.ts`, read in place, never run, never copied): 220 programs. With ctk-c's
freestanding headers alone, 158 preprocess and parse, 158 type-check, and 157 compile to a module that apps/wasm's validator
accepts; the others include `stdio.h`, `stdlib.h` or `string.h`, which belong to the C library (phase C2). With a
shim of hosted-header prototypes (the ticket's `scripts/04-shim/`), 220 parse, 219 type-check and 217 compile. The
three that fail: 00207 declares a variable-length array (not supported); 00189 uses `stdout`, which the shim declares
`extern` and nothing defines; 00213 puts a label inside a statement expression (not supported: such a label would
need the function's goto lowering inside an expression).

`test/bench.test.ts` compiles all 13 benchmarks and checks six of them against clang's checksum at a small n.

## Running it

```sh
npm install                                  # at the repository root
cd apps/c
npm run ctk-c -- file.c -o file.wasm         # or ./bin/ctk-c.mjs
npm run ctk-c -- file.c --run                # compile and run main on apps/wasm's interpreter
npm test                                     # type check, the tests, and again with TK_CHECKS=1
```

```text
-E          the preprocessed text            --tokens   the tokens after preprocessing
--ast       the syntax tree (JSON)           --typed    the typed tree (JSON, abridged)
--wir       the wasm trees, after the passes --wat      the module as text
--trace     the module as text, each instruction with the C line it came from
--run       run main on apps/wasm's interpreter (the test host: putchar, puts, print_*), print its output and
            exit with its return value

-o FILE  -I DIR  -D NAME[=VALUE]  -U NAME  -O0 | -O1 (default)  --goto-all  --check  --stack-size N
```

## Source layout

| File | What it holds |
|---|---|
| `src/diag.ts` | positions, `CError` (`file:line:col: error: …`) |
| `src/lex.ts` | tokens (with physical positions across line splices), pp-numbers, literals, punctuators |
| `src/pp.ts` | the preprocessor, the predefined macros, `#if` evaluation, character and string escapes |
| `src/ast.ts`, `src/parse.ts` | the syntax tree and the parser |
| `src/types.ts` | C types, sizes, alignments, struct layout, conversions |
| `src/tast.ts`, `src/sema.ts` | the typed tree and the type checker, constant evaluation, initializers |
| `src/wir.ts` | the wasm tree IR on the toolkit |
| `src/codegen.ts` | code generation: storage, expressions, statements, switch, goto, calls, data, table |
| `src/opt.ts`, `src/inline.ts` | folding, peepholes, inlining, pruning |
| `src/emit.ts`, `src/encode.ts`, `src/wat.ts` | linearization with provenance, the binary, the text listing |
| `src/index.ts` | the API: `compile(source, path, options)` (node-free) |
| `src/host.ts`, `src/resolve.ts`, `src/cli.ts` | the test host, `#include` from files, the command line |
| `include/` | the freestanding headers: `stddef.h`, `stdint.h`, `stdbool.h`, `stdarg.h`, `limits.h`, `float.h`, `stdalign.h`, `stdnoreturn.h`, `iso646.h` |
| `test/` | the tests; `test/programs/` the C programs and their expected outputs |

## Known gaps

Roughly in order of how much they limit what compiles:

1. No C library yet (phase C2): `printf`, `malloc`, strings, files. Programs import such functions from the host
   (undefined functions become `env` imports).
2. Variable-length arrays are refused (c-testsuite's one type-check failure).
3. Extern variables must be defined in the translation unit: there is no linker.
4. Qualifiers are not part of types: assigning a const object is an error, but converting `const T *` to `T *`
   passes silently, and `const int a[3]; a[0] = 1;` is accepted. `volatile` is not tracked, so the word load/store
   rewrites can merge byte accesses to a volatile object (wasm has no memory-mapped devices, so this matters only
   for code that relies on the access width).
5. `goto` and labels inside a statement expression are refused.
6. `long double` is `double`; a struct of one scalar is passed by pointer, not as the scalar (not clang's ABI, so
   ctk-c and clang objects cannot be linked together; nothing links them today).
7. The optimizer is small: folding, peepholes, inlining of straight-line leaf functions. No common subexpressions,
   no loop-invariant code motion, no unrolling, no promotion of address-taken scalars to locals; the rest is left to
   the engine (apps/wasm's backend allocates registers).
