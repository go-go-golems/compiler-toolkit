# ctk-c: a C compiler to WebAssembly on the compiler toolkit

ctk-c compiles C11 to **wasm32 modules**: a preprocessor, a parser, a type checker, a linker and a code generator,
written in TypeScript on [`@go-go-golems/compiler-toolkit`](../../packages/toolkit), and a C library written in C that
ctk-c compiles itself. Its output is an ordinary WebAssembly binary: a WASI command (`_start` calls `main`) that runs
on four engines here: [`apps/wasm`](../wasm)'s reference interpreter, apps/wasm's x86-64 backend (with a WASI host in
C), [wazero](https://wazero.io), and apps/wasm's RV32 backend, on an emulator and on an ESP32-P4. Code generation
builds a tree of wasm instructions per C function with the toolkit's builders, so every instruction knows the C line
it came from, and the optimizations are toolkit passes and rewrite rules.

Ticket CTK-008 built it in three phases: C1, the language and the compiler; C2, the C library, linking several
files, WASI on three engines, and conformance runs (c-testsuite and GCC's torture tests; results below); C3, the RV32
path (an emulator engine, C programs on the board) and the quality of the modules against clang's, measured on the
P4's cycle model and on the board, with the passes that closed most of the gap.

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

C11, hosted (with the C library) or freestanding (`-nostdlib`), with the GNU extensions that real code leans on:

- **Types**: `_Bool`, `char` (signed), `short`, `int`, `long` (32 bits), `long long`, their unsigned forms, `float`,
  `double`; `long double` is `double` (a documented deviation). Pointers are 32 bits (ILP32), as in clang's wasm32.
- **Declarations**: structs and unions (nested, anonymous members, bitfields with the Itanium layout rules, flexible
  array members), enums, typedefs, arrays (multidimensional, incomplete with a size from the initializer), pointers
  to functions and to arrays, `static`/`extern`/`inline`, `const` (assigning a const object is an error;
  qualifiers of pointed-to types are not checked), `volatile` (accepted, not tracked: no pass removes a memory
  access, but four byte accesses of a little-endian word may become one), `_Alignas`, `_Alignof`, `_Static_assert`, `typeof`, `__attribute__((…))` (`aligned`, `packed`,
  `visibility`, `export_name`, `import_module`, `import_name`; the rest is parsed and ignored). `_Atomic`, as a
  qualifier or as the `_Atomic(T)` specifier, is dropped: a module has one thread, so every access is atomic, and
  `<stdatomic.h>`'s operations are the plain ones.
- **Initializers**: designated (`.x =`, `[3] =`, GNU ranges `[1 ... 4] =`), brace elision, string literals for char
  arrays, compound literals (static at file scope, in the frame inside functions), static initializers with address
  constants (`&a[2]`, `"abc" + 1`, function addresses) that become data segments and table entries.
- **Expressions**: all of C's operators with the usual arithmetic conversions and integer promotions, `sizeof`,
  `_Generic`, the comma operator, string concatenation, wide and UTF-8 literals, statement expressions, the GNU `?:`.
- **Statements**: everything, including `goto` (any jump, into or out of loops) and `switch` with case labels
  anywhere in its body (Duff's device).
- **Functions**: recursion, function pointers (`call_indirect`), structs passed and returned by value, variadic
  functions with `<stdarg.h>`, unprototyped calls with the default promotions, old-style (K&R) definitions (the
  promoted parameter types at the call, the declared ones in the body), C89's implicit `int`.
- **Builtins**: `__builtin_sqrt` and the other operations wasm has an instruction for (`fabs`, `floor`, `ceil`,
  `trunc`, `nearbyint`, `copysign`, `fmin`, `fmax`, `clz`, `ctz`, `popcount`), `bswap16/32/64`, `memcpy`/`memmove`/
  `memset` (to `memory.copy` and `memory.fill`), `expect`, `unreachable`, `trap`, `offsetof`, `va_*`, `constant_p`,
  `types_compatible_p`, `choose_expr`, `prefetch`, `ffs`, `parity`, `clrsb`, `signbit`, `isinf`, `isnan`,
  `alloca`, `{add,sub,mul}_overflow(_p)`, `frame_address(0)` (the shadow stack pointer), and the library builtins (`__builtin_memcmp`, `strlen`, `printf`, `abort`,
  …), which call the library.
- **The preprocessor**: all of C11 6.10 (Prosser's algorithm with hide sets, placemarkers for empty arguments, `#`,
  `##`, variadic macros, `#if` in 64-bit arithmetic, `#include` with `"…"` and `<…>`, `#line`, `_Pragma`), GNU's
  `, ## __VA_ARGS__`, `__COUNTER__`, `__has_include` and friends, and clang's predefined macros for wasm32
  (`__SIZE_TYPE__`, `__INT64_TYPE__`, `__FLT_MAX__`, …) so that headers written for clang work.

Out of scope, each with an error at its line and column: variable-length arrays (ctk-c defines
`__STDC_NO_VLA__`), `_Complex`, `_Thread_local`, inline assembly, computed `goto`, `goto` or labels
inside a statement expression, nested functions, local labels, and the GCC attributes that change what a program
means (`vector_size`, `mode` other than the integer modes QI/HI/SI/DI/byte/word/pointer on an integer type,
`scalar_storage_order`, `cleanup`, `constructor`, `destructor`, `transparent_union`).
`setjmp` is accepted where it is evaluated before the rest of its statement (C11 7.13.1.1's places, and
`x = setjmp(b)`, `f(setjmp(b))`, …), not after `&&`, `||`, a comma or in an arm of `?:`; see
[setjmp and longjmp](#setjmp-and-longjmp).

## The C library, linking, WASI

**The library** ([`libc/`](libc)) is C11 that ctk-c compiles itself (clang compiles it too, see below), about 3,700
lines, nothing copied from another libc:

| Header | What is in it |
|---|---|
| `string.h`, `strings.h` | the mem\*/str\* functions, `strerror`, `strtok`, `strdup`, `strndup` |
| `stdlib.h` | `malloc`/`free`/`calloc`/`realloc`/`aligned_alloc` (a boundary-tag allocator with segregated free lists that grows memory), `strtol` and family, `strtod`/`strtof` (correctly rounded, decimal and hex), `atoi`…, `qsort` (a merge sort; heapsort when there is no memory for it), `bsearch`, `rand`, `abs`/`div`…, `atexit`, `exit`, `_Exit`, `abort` (status 134), `getenv` |
| `stdio.h` | `printf` and every variant (all conversions, flags, `*` widths; floats exact, as glibc prints them), the `scanf` family, buffered streams on WASI's file descriptors: `fopen`/`fdopen`/`freopen`/`fseek(o)`/`ftell(o)`/`getline`/`remove`/`rename`/`tmpfile`/`tmpnam` through `path_open` and the fd calls, `perror` |
| `unistd.h`, `fcntl.h`, `sys/stat.h`, `sys/types.h` | `open`/`creat`/`read`/`write`/`pread`/`pwrite`/`lseek`/`close`, `unlink`/`rmdir`/`mkdir`/`rename`, `stat`/`fstat`/`lstat`/`access`, `ftruncate`/`truncate`/`fsync`, `fcntl` (F_GETFL…), `isatty`, `getcwd`/`chdir` (the root only), `getpid` and the ids, `sleep`/`usleep`, `sysconf`; paths resolve against WASI's preopened directories (Linux's flag values) |
| POSIX beyond files (for QuickJS's `std` and `os`) | `setenv`/`unsetenv`/`environ` (read from WASI at the first use), `realpath` (by names: the current directory is "/" and there are no symbolic links), `dirent.h` (`opendir`/`readdir` over `fd_readdir`), `sys/time.h` and `time.h`'s `clock_gettime`/`nanosleep`/`gmtime_r`/`localtime_r` (local time is UTC), `signal.h` (handlers within the program: `signal`, `raise`, `kill` of its own pid), `poll.h` (open descriptors are ready; a timeout is waited on the clock), `pthread.h` (one thread: no `pthread_create`; mutexes, once, keys), `fenv.h` (round to nearest only), `malloc.h`'s `malloc_usable_size`. What WASI cannot do fails as POSIX allows: `fork`/`exec*`/`pipe`/`dup`/`popen` with ENOSYS, `waitpid` with ECHILD, `dlopen` with a `dlerror`, `tcgetattr`/`ioctl` with ENOTTY |
| `math.h` | all of C11's double functions and their float forms; accuracy measured below |
| `ctype.h`, `errno.h` (WASI's 77 codes, glibc's messages), `assert.h`, `time.h` (`time`, `clock`, `gmtime`…), `inttypes.h`, `wchar.h` (types and a few functions), `alloca.h` | |
| `setjmp.h` | `setjmp`/`longjmp`, `_setjmp`/`_longjmp`, `sigsetjmp`/`siglongjmp` (the mask is ignored); `jmp_buf` is 16 bytes, aligned 4; see [setjmp and longjmp](#setjmp-and-longjmp) |

**Linking.** `ctk-c a.c b.c -o prog.wasm` compiles each file on its own (statics, tags and typedefs stay per file)
and links them as a static linker would ([`src/link.ts`](src/link.ts)): external names unify, two definitions are
an error, tentative definitions merge, a function and a variable of one name conflict (unless one is the program's
and the other the library's: Embench's statemate has a variable `time`), and a definition in the program overrides
the library's (an archive member is only used when needed). The library's analyzed units are
cached, so a process that compiles many programs analyzes it once. `-nostdlib` makes a freestanding module:
undefined functions become imports from `env` and `main` is exported.

**WASI.** A program with `main` is a WASI preview1 command: `crt1.c`'s `_start` gets the arguments, calls `main`
and passes its result to `exit` (atexit handlers, flushing, `proc_exit`). The module imports only the WASI
functions the program reaches. Four engines run it, with the same stdout, stderr and exit code (a trap prints
`wasm trap: …` and exits with 134 on all four):

| Engine | What runs the module | WASI host |
|---|---|---|
| `interp` | apps/wasm's reference interpreter | [`src/wasi.ts`](src/wasi.ts) |
| `native` | apps/wasm's x86-64 backend, linked with its runtime into a shared object | [`native/wasi-host.c`](native/wasi-host.c), built with cc |
| `wazero` | wazero v1.9.0's compiler | wazero's own; [`tools/wazero-run`](tools/wazero-run) (`npm run build:wazero`, offline) |
| `rv32emu` | apps/wasm's RV32 backend on packages/rv32's emulator ([`src/rv32emu.ts`](src/rv32emu.ts)) | `src/wasi.ts`, on the emulated memory |

**Files.** Each host preopens one directory as fd 3, named `/`, and the library resolves absolute and relative paths
(the working directory is `/`) against it: the interpreter and rv32emu an in-memory file system (`memFS` in
`src/wasi.ts`, loaded from and saved to a directory by `src/memdir.ts`), the native host a directory given with
`--dir`, confined by the kernel (`openat2` with `RESOLVE_BENEATH | RESOLVE_NO_SYMLINKS`: absolute paths, `..`
escapes and symbolic links are refused with ENOTCAPABLE), wazero its own `-dir` mount. `ctk-c --run --dir DIR`
runs a program on DIR (without it: an empty file system); `test/wasi-fs.test.ts` checks the refusals.

On the ESP32-P4 itself, the firmware's runtime has WASI host functions too (`apps/wasm/p4/firmware/main/wasmrt.c`,
`w wasi`; `apps/wasm/p4/host/wasi.ts`): the 14 library test programs, compiled by ctk-c and the RV32 backend, give
the expected output and exit code on the board (CTK-008 scripts/21-board-wasi.ts). The firmware has no file
calls yet: a program that reaches `fopen` imports `path_open` and does not link there.

### Math accuracy

The operations wasm has an instruction for (sqrt, fabs, floor, ceil, trunc, rint, nearbyint, fmin, fmax, copysign)
are exact or correctly rounded; fmod, remainder, frexp, ldexp, modf, scalbn and nextafter are exact. The rest was
measured by the ticket's `scripts/15-math-accuracy.ts`: 4000 arguments per function, spread over its domain, computed
by ctk-c's library (natively) and by glibc, both compared with x87 long double references. Errors are in units in
the last place of the double result; "correctly rounded" is the share of ctk-c's results equal to the reference
rounded to double.

| function | cases | ctk-c max ulp | ctk-c mean ulp | correctly rounded | glibc max ulp | glibc mean ulp |
|---|---|---|---|---|---|---|
| exp | 4000 | 0.534 | 0.2470 | 99.8% | 0.501 | 0.2469 |
| exp2 | 4000 | 0.510 | 0.2509 | 99.7% | 0.503 | 0.2509 |
| expm1 | 4000 | 0.565 | 0.2476 | 99.5% | 0.743 | 0.2589 |
| log | 4000 | 0.500 | 0.2515 | 100.0% | 0.503 | 0.2515 |
| log2 | 4000 | 0.500 | 0.1273 | 100.0% | 0.519 | 0.1274 |
| log10 | 4000 | 0.500 | 0.2495 | 100.0% | 1.501 | 0.3079 |
| log1p | 4000 | 1.497 | 0.3312 | 85.6% | 0.734 | 0.2575 |
| pow | 4000 | 0.518 | 0.2524 | 99.8% | 0.502 | 0.2524 |
| cbrt | 4000 | 0.500 | 0.2505 | 100.0% | 2.449 | 0.6392 |
| hypot | 4000 | 0.825 | 0.2480 | 89.0% | 0.512 | 0.2282 |
| sin | 4000 | 0.679 | 0.2486 | 98.7% | 0.504 | 0.2479 |
| cos | 4000 | 0.624 | 0.2516 | 98.1% | 0.508 | 0.2506 |
| tan | 4000 | 1.933 | 0.4021 | 68.1% | 0.515 | 0.2535 |
| asin | 4000 | 2.772 | 0.4849 | 62.1% | 0.501 | 0.2527 |
| acos | 4000 | 2.052 | 0.3287 | 81.2% | 0.505 | 0.2489 |
| atan | 4000 | 1.090 | 0.1825 | 99.2% | 0.500 | 0.1799 |
| atan2 | 4000 | 1.104 | 0.3216 | 83.0% | 0.503 | 0.2518 |
| sinh | 4000 | 1.317 | 0.2753 | 92.7% | 1.507 | 0.3050 |
| cosh | 4000 | 0.976 | 0.2757 | 92.0% | 0.976 | 0.2784 |
| tanh | 4000 | 1.359 | 0.2728 | 96.5% | 1.728 | 0.2660 |
| asinh | 4000 | 1.431 | 0.3127 | 81.9% | 0.983 | 0.3070 |
| acosh | 4000 | 2.124 | 0.3797 | 73.6% | 1.343 | 0.3283 |
| atanh | 4000 | 2.163 | 0.4011 | 72.3% | 1.375 | 0.3050 |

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

- linear memory: data from address 1024 (strings and globals, the smallest first: C3), then a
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
    br_table $B[0] $B[j1] $B[j2] … ($state)   ;; dispatch: only reached on entry (state 0) and by backward jumps
  end  code of block 0
  end  code of block 1
  …
  code of block n-1
end
```

A jump to the next block in the layout is free; a forward jump is a `br` out of the enclosing blocks to the start of
its target; a backward jump sets `$state` and branches to `$L`, where the `br_table` dispatches. So only backward
jumps pay for the dispatch. The dispatch lists only the blocks it can reach — block 0, the targets of backward jumps
and the blocks where a `setjmp` returns the second time — and `$state` is a block's position in that list: listing
every block made every block a successor of the loop's head, every local read before it is written live around the
whole loop, and the native backend's interference graph too large for SQLite's `sqlite3VdbeExec` (CTK-011). A dense
`switch` in such a function is one `br_table` to its case blocks when they all come after it (the structured switch's
density rule); otherwise a chain of `br_if`s. `--goto-all` compiles every function this way, and the test suite runs
every program both ways, so the scheme is checked by all of it, not only by the programs that use `goto`.

### setjmp and longjmp

WebAssembly 2.0 cannot save or restore its call stack, so a `longjmp` returns instead of jumping: it sets five
globals (the target activation's token, the setjmp site, the value, the stack pointer to restore; a counter hands out
tokens) and branches to its function's *pad*, which returns. Each call to a function that may unwind is followed by
`global.get $jtok; br_if $pad` (two RV32 instructions, `lw; bnez`), so every frame in between returns too. A function
containing `setjmp` takes a token in its prologue and is compiled in the basic-block scheme; its `setjmp` stores the
token, the site number and the stack pointer into the `jmp_buf` and ends a basic block, and its pad, when the token is
its own, restores the stack pointer, sets the value setjmp returns and the state to the site's entry in the dispatch, and
branches to the dispatch. In `_start` the pad reports a longjmp whose setjmp is no longer active (stderr, exit 134).

Which functions may unwind is decided on the whole program: those that call `longjmp`, call a function that may
unwind, or make an indirect call whose signature some address-taken function that may unwind has. Only their calls
are tested; a program that never reaches a `longjmp` gets no globals and no tests, and compiles to the module it
compiled to before. Non-volatile locals of the setjmp's function keep their latest values (C leaves them
indeterminate). Design, costs, limits and the optimizer passes:
[CTK-011's reference](../../ttmp/2026/12/06/CTK-011--apps-c-on-real-world-c-coremark-embench-cjson-zlib-sqlite-and-lua-with-setjmp-longjmp-and-a-larger-c-library/reference/01-setjmp-and-longjmp-in-ctk-c.md).

### Passes

`opt.ts` runs four toolkit passes to a fixpoint on each function's tree:

- **`fold`**, a `.each` pass: an op whose operands are all constants becomes the constant its `eval` computes
  (wrapping, i64, float bit patterns exactly as the engine would), unless the evaluation traps;
- **`peep`**, a `tk.rules` set: identities (`x + 0`, `x * 1`), reassociation of constant additions, multiplication,
  unsigned division and remainder by powers of two, inverted comparisons under `eqz`, rotates (`x << k | x >> (32 -
  k)` is `rotl`, exact for every `k` because wasm takes shift counts modulo the width), cheap conditional
  expressions to `select`, constants moved to the right of commutative operators (so `4 * i` meets the rules
  written `x * c`), masks dropped under byte and halfword stores, `p[0] | p[1] << 8 | p[2] << 16 | p[3] << 24` as
  one unaligned `i32.load` (wasm memory is little-endian), and address arithmetic folded into the offset of a load
  or store (`i32.load(i32.add(p, 8))` is `i32.load offset=8 (p)`) when the sum cannot wrap: wasm adds the offset
  without wrapping, so a constant of 1024 or more (a global's address) moves only when the rest is known not to be
  negative (`G[i + 1]` with i = -1 is `i + (G + 1)`; no object lies below address 1024);
- **`combine-stores`**, a `.each` pass over statement lists: four adjacent byte stores of `v`, `v >> 8`, `v >> 16`,
  `v >> 24` at consecutive offsets are one unaligned `i32.store`, when neither the address nor `v` reads memory (the
  stores could change what they read). Unlike the four stores, the one store writes nothing when the word straddles
  the end of memory; clang makes the same rewrite.

- **`reassoc`**, a `tk.rules` set (C3): constants move outward in i32 address arithmetic (`x - c` is `x + -c`,
  `(x + a) << k` is `(x << k) + (a << k)`, `(x + a) * c` is `x * c + a * c`, `x + (y + c)` is `(x + y) + c`), so
  `a[j + 1]` is `(a + (j << 2)) + 4`: it shares its base with `a[j]`, and the 4 moves into the offset.

Then `inline.ts` inlines small straight-line leaf functions (no calls, loops or frame; a few statements and `return
E`) into their callers, the passes run again on the callers, and functions nothing reaches any more are dropped.
This is for `static inline` helpers such as chacha20's `rotl` and `load32_le`, or the benchmarks' `mix32`: once
inlined, the rotate peephole sees `x << 16 | x >> 16` with a constant shift and makes it an `i32.rotl`.

Last come four passes written for what the engines do with the module (C3; each can be turned off with
`CompileOptions.passes`, for A/B measurements). apps/wasm turns locals into SSA values but has no common
subexpressions or loop-invariant code motion of its own, and its bounds-check passes recognize a check as redundant
only when the address is the same value (plus a constant):

- **`tre.ts`**, accumulator recursion elimination, as LLVM does it: in a function without a frame whose returns have
  the form `return X + f(args)` (f itself; constants added after the call count too), the call becomes a jump back to
  the start with new parameters, and X goes into an accumulator. `fib(k - 1) + fib(k - 2)` then makes one call per
  level, not two. Integer addition wraps, so it is associative, and the order of evaluation is kept. A small body's
  first iteration runs as a copy before the loop, where the accumulator is still 0, so the base case is tested before
  any call. The new arguments are computed before the other terms when they only compute on locals (`k - 2` before
  `fib(k - 1)`), so that k is dead at the call and needs no callee-saved register: then the backend's shrink-wrapping
  returns from the base case without a frame, as from clang's fib;
- **`licm.ts`**, loop-invariant code motion: in each loop, innermost first, sums are regrouped so that their
  invariant terms form one subtree (an offset too large for an RV32 immediate counts as one), then each maximal
  invariant subtree worth a register (`i * 768`, a table's address `0x4400`) is computed once into a local set just
  before the loop. Invariant means that it reads only locals the loop does not write and cannot trap, so computing it
  early changes nothing;
- **`sr.ts`**, strength reduction: in a loop that writes a local i only by `i = i + c` and reads it only there and in
  addresses `X + (i << k)` (X invariant), each such address becomes a pointer p, set before the loop and moved by
  `p = p + (c << k)` right after i's write: `do i++; while (v[i] < pivot);` walks a pointer, one add instead of a shift
  and an add. The pointer starts before the outermost loop around it where i has no other write, so quicksort's swap,
  in the loop around the scans, reads the pointers too. A loop whose condition reads i is left alone: apps/wasm's check
  passes bound such an index and drop its bounds checks, and would keep them for a pointer;
- **`cse.ts`**, common subexpressions: within a region (a function, block or loop body, or an `if` arm, walked in
  evaluation order), an integer expression of locals and constants, or a load from such an address, that occurs more
  than once with nothing it depends on changed in between (a local it reads written; for a load, any store, call or
  `memory.*` op) is computed once into a `local.tee` and read back afterwards. In rounds, so that `w + (i << 2)`
  inside `w + (i << 2) - 60` is shared too. The load and the store of `t = a[i]; a[i] = a[j]; a[j] = t` then use one
  address value, and apps/wasm drops the store's check.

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

Two oracles: clang for the compiler, gcc + glibc for the library. The programs and benchmarks below compare
ctk-c's modules with clang's (`--target=wasm32 -nostdlib`, linked by rust-lld), both run on apps/wasm's interpreter
or both compiled by apps/wasm's x86-64 backend; the library's tests compare with what gcc and glibc print; and two
outside corpora, c-testsuite and GCC's torture tests, check both.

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
each innermost loop. Nothing is timed. **Measured at d32383a (phase C1), before CTK-006 phase 3's IR optimizer was
merged into this branch and before C3's passes:** the counts of both columns differ today; the C3 section below
measures ctk-c against clang through the RV32 backend instead.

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

**On RV32, against clang (C3).** The same 13 benchmarks, at the ESP32-P4's sizes (`apps/wasm/bench/p4.ts`), compiled
by ctk-c and by clang -O2, and both modules compiled to RV32 by apps/wasm's backend: the comparison is of the two
producers of wasm, with the engine fixed. On packages/rv32's P4 cycle model, which counts instructions and cycles
without timing noise (at an eighth of the board's n, with the ROM's f64 costs; CTK-007 `scripts/81-model-bench.ts`,
CTK-008 `scripts/20-bench-images.ts` and `25-model-table.py`), ctk-c's code over clang's, as each C3 pass was added:

| benchmark | clang Mcycles | ctk-c before C3 | + CSE | + constants outward | + LICM | + TRE | + load CSE | + peeling | + SR | + small data first | + TRE args first | instructions, before → after |
|---|--:|--:|--:|--:|--:|--:|--:|--:|--:|--:|--:|--:|
| fib | 40.96 | 1.491 | 1.491 | 1.491 | 1.491 | 1.210 | 1.210 | 1.066 | 1.066 | 1.066 | 0.971 | 1.488 → 0.946 |
| sieve | 1375.04 | 1.036 | 1.036 | 1.036 | 1.036 | 1.036 | 1.036 | 1.036 | 1.036 | 1.036 | 1.036 | 1.285 → 1.285 |
| matmul | 170.86 | 1.094 | 1.088 | 1.109 | 1.037 | 1.037 | 1.037 | 1.037 | 1.037 | 1.037 | 1.037 | 1.890 → 1.345 |
| nbody | 39.07 | 0.992 | 0.992 | 0.992 | 0.992 | 0.992 | 0.993 | 0.993 | 0.993 | 0.993 | 0.993 | 0.969 → 0.972 |
| mandelbrot | 94.03 | 1.018 | 1.018 | 1.018 | 1.018 | 1.018 | 1.018 | 1.018 | 1.018 | 1.018 | 1.018 | 0.975 → 0.975 |
| fannkuch | 121.57 | 1.728 | 1.381 | 1.351 | 1.351 | 1.351 | 1.351 | 1.351 | 1.351 | 1.351 | 1.351 | 1.717 → 1.335 |
| sha256 | 42.18 | 1.444 | 1.283 | 1.131 | 1.131 | 1.131 | 1.051 | 1.051 | 1.051 | 1.051 | 1.051 | 1.448 → 1.062 |
| chacha20 | 54.63 | 0.935 | 0.900 | 0.893 | 0.880 | 0.880 | 0.871 | 0.871 | 0.871 | 0.871 | 0.871 | 0.987 → 0.923 |
| crc32 | 46.40 | 1.137 | 1.137 | 1.137 | 0.964 | 0.964 | 0.964 | 0.964 | 0.964 | 0.965 | 0.965 | 1.136 → 0.964 |
| quicksort | 52.65 | 1.365 | 1.294 | 1.241 | 1.241 | 1.241 | 1.241 | 1.241 | 1.106 | 1.106 | 1.106 | 1.397 → 1.077 |
| xorshift64 | 43.75 | 1.029 | 1.029 | 1.029 | 1.029 | 1.029 | 1.029 | 1.029 | 1.029 | 1.029 | 1.029 | 1.029 → 1.029 |
| jacobi2d | 57.19 | 1.067 | 1.042 | 1.033 | 1.012 | 1.012 | 1.012 | 1.012 | 1.012 | 1.012 | 1.012 | 1.669 → 1.105 |
| binary_trees | 725.96 | 1.279 | 1.262 | 1.269 | 1.269 | 1.178 | 1.095 | 1.087 | 1.087 | 1.004 | 1.004 | 1.400 → 1.030 |
| **geomean** | | **1.181** | **1.138** | **1.123** | **1.100** | **1.076** | **1.063** | **1.052** | **1.043** | **1.037** | **1.029** | **1.305 → 1.072** |

"Small data first" is not a pass: static data is laid out smallest first (`codegen.ts`), so that binary_trees'
`arena_top`, which came after its 8 MB `arena`, has an address that fits an RV32 immediate (one `lw` instead of
`lui; add; lw`, twice per node allocated). "TRE args first" computes the new arguments of an eliminated call before
the other terms (tre.ts, above), so that fib's base case runs without a frame. Every checksum equals clang's.

What is left: fannkuch's flip loop is 20 instructions against clang's 14 (the backend computes the check's bound,
`memory size - 1060`, again for each check and the host address again for the store after the load; SR does not apply,
as the loop's condition `i < j` reads both indexes), and quicksort's insertion sort loads `v[j]` twice an iteration
(clang reuses the load across the loop's back edge). matmul, jacobi2d and sieve execute up to a third more
instructions but spend their time in f64 arithmetic or in memory, so their cycles are within 4%.

On the board (the PicoCalc's ESP32-P4 at 360 MHz, mcycle, median of 5 calls at the full n, both modules through our
backend with bounds checks, every C3 pass on; `scripts/22-board-bench.ts` and `24-board-table.py`; native is gcc -O2
from R3's run; SR changed only quicksort's module, the data layout only binary_trees' and crc32's, and the order of
TRE's arguments only fib's, measured in later sessions next to clang's modules, which gave the same cycles again):

| benchmark | native Mcycles | clang→ours | ctk-c→ours | ctk-c / clang |
|---|--:|--:|--:|--:|
| fib | 365.5 | 306.7 | 297.6 | 0.970 |
| sieve | 1538.9 | 1566.6 | 1614.5 | 1.031 |
| matmul | 317.2 | 315.1 | 318.8 | 1.012 |
| nbody | 350.3 | 360.3 | 354.2 | 0.983 |
| mandelbrot | 391.0 | 373.5 | 393.9 | 1.054 |
| fannkuch | 392.3 | 489.6 | 674.9 | 1.379 |
| sha256 | 355.0 | 335.6 | 352.1 | 1.049 |
| chacha20 | 357.3 | 441.8 | 380.0 | 0.860 |
| crc32 | 352.9 | 371.0 | 357.0 | 0.962 |
| quicksort | 360.0 | 450.4 | 482.7 | 1.072 |
| xorshift64 | 361.3 | 351.3 | 361.3 | 1.029 |
| jacobi2d | 363.5 | 366.8 | 373.2 | 1.017 |
| binary_trees | 365.4 | 705.9 | 711.2 | 1.007 |
| **geomean**, over native | 1.00 | 1.089x | 1.119x | **1.027** |

The board's ratio was 1.178 before C3, 1.074 after the first four passes and 1.054 before SR; the model said 1.181,
1.076 and 1.052, and with SR, the data layout and TRE's argument order 1.043, 1.037 and 1.029 (the board 1.040
and 1.027). All checksums equal the host's. ctk-c's module is the faster one for fib, chacha20, crc32 and nbody. Per
benchmark the model and the board agree within about 5%, except for fib with the peeling but before the change of
argument order: 1.066 on the model, 1.132 on the board. With both, they agree again (0.971 and 0.970).

**The C library's tests** (`test/libc/*.c`, 14 programs: printf, scanf, strtod, string, stdlib, malloc, stdio,
files, math, exit status, builtins, regressions): their expected outputs are what the same program prints when gcc
compiles it against glibc (`scripts/10-libc-expected.ts`), committed, so the tests need neither gcc nor clang. Each
runs on all four engines (rv32emu since C3, `test/rv32emu.test.ts`); all agree with glibc byte for byte, including every `printf` of a double (one case is
skipped: glibc 2.39 prints `%#.3g` of 999.5 as `1.e+03`, where C11 asks for `1.00e+03`, which ctk-c prints).

**clang + our library** (`scripts/14-libc-clang.ts`): clang 18 compiles the library's sources and the same 14
programs for wasm32, rust-lld links them, and apps/wasm's interpreter runs them. 13 of the 14 give exactly what
ctk-c's build and glibc give; the 14th differs in one line, `fmax(-0.0, 0.0)`, which clang folds at compile time to
-0 (C allows either sign); with `-fno-builtin` (clang calls the library) all 14 agree.

**c-testsuite** (`scripts/12-c-testsuite.ts`; 220 programs, read in place and compiled by ctk-c, never copied; a
program passes when it exits with 0 and prints `N.c.expected`):

| engine | pass | the others |
|---|---:|---|
| interpreter | 216 | 00040 (an 8-queens search: over the 120 s limit on the interpreter), and the three below |
| native (x86-64) | 217 | 00207 declares a variable-length array; 00213 puts a label inside a statement expression; 00219 asks `_Generic` to tell `const int *` from `int *` (qualifiers are not part of ctk-c's types). All three are refused with an error. |
| wazero | 217 | the same three |
| rv32emu (RV32) | 217 | the same three |

**GCC's torture tests** (`scripts/13-gcc-torture.ts`; `gcc.c-torture/execute`, 1701 programs, read in place; a test
passes when it exits with 0, and reports a wrong value by calling `abort`). Each test's DejaGnu directives are
evaluated for wasm32-unknown-wasi: 57 do not apply (they require trampolines, label values, indirect jumps,
`__builtin_return_address`, untyped assembly, `__int128`, mmap or decimal floats).

| of the 1644 that apply | count |
|---|---:|
| pass on the interpreter | 1455 |
| pass natively (x86-64) | 1455 (the same tests) |
| pass on rv32emu (RV32, C3) | 1453: the same tests but 20021120-1 and pr55875, which make apps/wasm's RV32 backend throw (below) |
| wrong result (abort) or trap | 5, all explained below |
| refused, unsupported feature | 172: inline assembly 69, vector types 43, `_Complex` 21, VLAs 17, nested functions 12, `scalar_storage_order` 5, `alias` 3, `__label__` 1, `__builtin_va_arg_pack` 1 |
| other compile errors | 11: a header or file outside the directory (`signal.h`, `../../gcc.dg/…`) 6, VLA parameters 2, a cast to a union 1, `__alignof__` of a function 1, `__builtin_types_compatible_p` on pointee qualifiers 1 (refused since C3) |
| needs GCC's optimizer | 1 (medce-1 calls an undefined `link_error` that only dead code elimination removes) |

The five failures: 20021127-1 defines its own `llabs` that aborts and relies on GCC computing `llabs` as a builtin
anyway; bitfld-3, pr32244-1 and pr34971 compute with `unsigned long long : 40` bit-fields in 40 bits, as GCC does
(C leaves bit-field types other than int, unsigned and _Bool to the implementation; ctk-c computes in the declared
type); pr67037 calls a function through a pointer of another type, which wasm's `call_indirect` refuses (`wasm trap:
indirect call type mismatch`). The pass count stayed at 1455 with every C3 pass on.

On rv32emu two more tests fail, in the RV32 backend and not in ctk-c (they fail with every pass configuration,
-O0 included; CTK-008 `scripts/26-rv32-backend-failures.ts` reproduces them): 20021120-1's register pressure ends in
`no register left for a value that cannot be spilled` (regalloc.ts), and pr55875 makes the bounds-check loop
versioning throw (`versionOne` in opt/checks.ts: a hoisted check has no copy in the cloned loop).

Wrong code these corpora found in ctk-c, all fixed with a regression test: a register-allocation failure in apps/wasm's
backend on jumps that pass many spilled values, `va_arg` of structs, unsigned enums, falling off the end of a
non-void function, bit-field promotion, over-aligned structs through `...`, the order of `x |= f()` when f changes
x, `__builtin_constant_p` of an address, `return;` in a non-void function, `fclose` of a reopened `stdout`, raw
non-UTF-8 bytes in string literals, and a loop in the initializer code on `{ .m = 0 }` with a union member.

The C1 figures for c-testsuite (before the library: 158 of 220 compiled with the freestanding headers, 217 with a
shim of prototypes) are kept in the ticket's diary.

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
ctk-c a.c b.c … -o prog.wasm   compile and link with the C library: a WASI command when one file defines main
-nostdlib                      a freestanding module instead: undefined functions are imports from env, main is
                               exported

-E          the preprocessed text            --tokens   the tokens after preprocessing
--ast       the syntax tree (JSON)           --typed    the typed tree (JSON, abridged)
--wir       the wasm trees, after the passes --wat      the module as text
--trace     the module as text, each instruction with the C line it came from
--run       run the program on apps/wasm's interpreter (WASI, or with -nostdlib the test host: putchar, puts,
            print_*), print its output and exit with its exit code; arguments after -- go to the program
--engine E  what --run runs a WASI command on: interp (default), native (apps/wasm's x86-64 backend and the
            WASI host in native/, built with cc into out/native), or rv32emu (apps/wasm's RV32 backend on
            packages/rv32's emulator, with the interpreter's WASI host)
--dir DIR   the directory the program sees as / (native: confined to it; interp, rv32emu: loaded into memory and
            written back after the run)

-o FILE  -I DIR  -D NAME[=VALUE]  -U NAME  -O0 | -O1 (default)  --goto-all  --check  --stack-size N
```

wazero runs the same modules with `out/wazero-run [-dir DIR] [-env N=V] prog.wasm args…`, built from
`tools/wazero-run/` by `npm run build:wazero` from the Go module cache, offline.

**Real-world C** ([`realworld/`](realworld), CTK-011): `node --conditions=ctk-source --stack-size=4000
realworld/realworld.ts all` downloads the projects of `realworld/*/manifest.json` (pinned URLs and sha256) into
`$CTK_THIRD_PARTY` (default `_third_party` beside the repository), builds them with ctk-c and with clang (the
reference, run by the native engine), runs them on interp, native and rv32emu (wazero only with `--engines`), each
run in a fresh directory, and writes `out/realworld/report.md`.
`realworld.ts time` builds every program with a `workload` (CoreMark, Embench, zlib's zbench) with gcc -O2 and
clang -O2 natively, clang --target=wasm32 and ctk-c on the x86-64 backend, and reports median times against gcc; timed
runs only on uu's reserved CPU (CTK-011 `scripts/02-time-on-uu.sh`). Only the ladder's pinned releases are built
natively (the user's decision of 2026-12-06), in `$CTK_THIRD_PARTY/native/`.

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
| `src/tre.ts`, `src/licm.ts`, `src/sr.ts`, `src/cse.ts` | accumulator recursion elimination, loop-invariant code motion, strength reduction of addresses, common subexpressions (C3) |
| `src/emit.ts`, `src/encode.ts`, `src/wat.ts` | linearization with provenance, the binary, the text listing |
| `src/link.ts` | several translation units as one program: the static linker's rules |
| `src/index.ts` | the API: `compile(source, path, options)` and `compileProgram(files, options)` (node-free) |
| `src/host.ts`, `src/resolve.ts`, `src/cli.ts` | the test host, `#include` from files and the library's sources, the command line |
| `src/wasi.ts`, `src/memdir.ts` | WASI preview1 for apps/wasm's interpreter (`runWasi`), its in-memory file system (`memFS`), and loading/saving it from a directory |
| `realworld/` | the real-world harness: manifests and our port layers per project, fetch, build, run, report |
| `src/native.ts`, `native/wasi-host.c` | the native engine: apps/wasm's x86-64 backend, and the WASI host it links with |
| `src/wazero.ts`, `tools/wazero-run/` | the third engine: wazero v1.9.0 behind a small Go command |
| `src/rv32emu.ts` | the fourth engine: apps/wasm's RV32 backend on packages/rv32's emulator (optionally the P4 cycle model) |
| `include/` | the freestanding headers: `stddef.h`, `stdint.h`, `stdbool.h`, `stdarg.h`, `limits.h`, `float.h`, `stdalign.h`, `stdnoreturn.h`, `iso646.h` |
| `libc/include/`, `libc/src/` | the C library: its headers and its sources, compiled by ctk-c with every hosted program (and cached) |
| `test/` | the tests; `test/programs/` the C1 programs and their expected outputs (clang's); `test/libc/` the library's test programs and their expected outputs (gcc + glibc's); `test/sjlj/` the setjmp/longjmp programs (clang's outputs, or hand-checked where C leaves the result undefined) |

## Known gaps

Roughly in order of how much they limit what compiles:

1. Variable-length arrays are refused (c-testsuite's 00207, 17 torture tests); so are `_Complex` (21 torture
   tests), GCC's vector types (43) and nested functions (12), and inline assembly (69).
2. No signals, no threads; `longjmp` cannot unwind through a host function (none calls back); one preopened
   directory, no `dirent.h` yet (the hosts have `fd_readdir`), no `poll_oneoff`.
3. Qualifiers are not part of types: assigning a const object is an error, but converting `const T *` to `T *`
   passes silently. `_Generic` skips associations qualified at the top level (they never match), and refuses to
   select between pointer types when qualifiers below the top level could decide it (c-testsuite's 00219);
   `__builtin_types_compatible_p` refuses such types. `volatile` is not tracked, so the word load/store rewrites can
   merge byte accesses to a volatile object, and CSE can read a volatile object once where the program reads it
   twice (wasm has no memory-mapped devices or signals, so this matters only for code that relies on the access
   width).
4. `goto` and labels inside a statement expression are refused (c-testsuite's 00213).
5. `long double` is `double`; a struct of one scalar is passed by pointer, not as the scalar, and a struct passed
   through `...` is copied by value: not clang's ABI, so ctk-c and clang objects cannot be linked together.
6. Bit-fields of types wider than int compute in their declared type (`unsigned long long : 40` arithmetic is
   64-bit); GCC computes in the bit-field's width (three torture tests).
7. A call through a function pointer of another type traps (`call_indirect` checks the signature), where native
   code would often get away with it (torture's pr67037).
8. The optimizer is small: folding, peepholes, inlining of straight-line leaf functions, and (C3) common
   subexpressions, loop-invariant code motion, accumulator recursion elimination and strength reduction of addresses
   in loops whose condition does not read the index. No general induction-variable rewriting (fannkuch's flip loop),
   no loop rotation, no unrolling, no promotion of address-taken scalars to locals; the rest is left to the engine
   (apps/wasm's backend allocates registers).
9. Some math functions are 2-3 ulps off at worst (asin, acos, acosh, atanh; see the table above).
