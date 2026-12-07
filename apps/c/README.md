# ctk-c: a C compiler on the compiler toolkit, to mid, WebAssembly and native code

ctk-c compiles C11 to **mid**, the SSA IR that CTK-015 shares between this repository's front ends and targets
([`packages/mid`](../../packages/mid)): a preprocessor, a parser, a type checker, a linker and a lowering, written in
TypeScript on [`@go-go-golems/compiler-toolkit`](../../packages/toolkit); its C library is
[wasi-libc](#the-c-library-linking-wasi) (musl with a WASI system layer), which ctk-c compiles itself from a pinned
release. From mid a program goes on to:

- a **WebAssembly binary** (`-o prog.wasm`): a WASI command (`_start` calls `main`), or a freestanding module, written
  by [`apps/wasm`](../wasm)'s Wasm emitter, which legalizes mid to the Wasm subset and structures its control flow;
- **mid's interpreter** (`--run`), which also checks the facts the lowering states (signed arithmetic does not
  overflow, pointer arithmetic stays inside its object) and reports undefined behaviour as a `UBError`;
- **native code** from apps/wasm's backends, straight from mid: x86-64 (`--engine native`, with a WASI host in C),
  RV32 (`--engine rv32emu`, on packages/rv32's emulator, and on an ESP32-P4) and AArch64.

The lowering builds each C function as mid blocks with the toolkit's builders and mid's `SsaBuilder`, so every value
knows the C line it came from. Ticket CTK-008 built ctk-c (C1: the language; C2: the C library, linking, WASI, the
conformance corpora; C3: the RV32 path and the quality of its code), CTK-011 took it to real-world programs (SQLite,
Lua, QuickJS, zlib, …) with setjmp and longjmp, CTK-015 phase 3 replaced its code generator, which wrote Wasm
trees, with the lowering to mid, and CTK-018 replaced the C library CTK-008 and CTK-011 had written (about 6,500 lines
of C) with wasi-libc.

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
$ ctk-c gcd.c -nostdlib --mid        # the function; the module around it (memory, globals, exports) is left out
fn gcd(%0, %1) {
  entry:
    br %1, loop1(%0, %1), exit3(%0)
  loop1:
    %5 = arg
    %6 = arg
    %7 = i32.rem_s %5, %6
    jump cont2()
  cont2:
    br %7, loop1(%6, %7), exit3(%6)
  exit3:
    %8 = arg
    ret %8
}

$ ctk-c gcd.c -nostdlib --trace      # each value with the C it came from
gcd  br %1, loop1(%0, %1), exit3(%0)                  ;; gcd.c:3:10  while (b) {
gcd  %7 = i32.rem_s %5, %6                            ;; gcd.c:4:15  int t = a % b;
gcd  jump cont2()                                     ;; gcd.c:3:3  while (b) {
gcd  br %7, loop1(%6, %7), exit3(%6)                  ;; gcd.c:3:10  while (b) {
gcd  ret %8                                           ;; gcd.c:8:3  return a;
```

`a`, `b` and `t` are SSA values, since nothing takes their address: `a` and `b` are the parameters of the loop's
block (`%5`, `%6`), and `t` is the value `%7`, passed as the next `b`. The `while` is rotated: the test is a `br` at
the bottom of the loop, and a copy of it guards the entry. (`cont2`, where a `continue` would go, is an empty block
the optimizer is left to remove.) The column on the right is provenance: each value carries the position of the C
expression or statement that produced it, recorded with the toolkit's `b.loc` while the function was built.

## What it compiles

C11, hosted (with the C library) or freestanding (`-nostdlib`), with the GNU extensions that real code leans on:

- **Types**: `_Bool`, `char` (signed), `short`, `int`, `long` (32 bits), `long long`, their unsigned forms, `float`,
  `double`; `long double` is `double` (a documented deviation). Pointers are 32 bits (ILP32), as in clang's wasm32.
  `float _Complex`, `double _Complex` and `long double _Complex` (laid out, passed and returned as a struct of the two
  parts; Annex G's multiplication and division in the library's `__mulsc3`/`__muldc3`/`__divsc3`/`__divdc3`; GNU's
  imaginary constants `2.0i` and `~z` for the conjugate). Variable length arrays (on the stack, freed at the end of
  their block), pointers to them and `sizeof` of them at run time.
- **Declarations**: structs and unions (nested, anonymous members, bitfields with the Itanium layout rules, flexible
  array members), enums, typedefs, arrays (multidimensional, incomplete with a size from the initializer), pointers
  to functions and to arrays, `static`/`extern`/`inline`, `const` (assigning a const object is an error;
  qualifiers of pointed-to types are not checked), `volatile` (part of the type: every access of a volatile object is
  a load or store with mid's `volatile` fact), `restrict` (part of the type: a restrict pointer parameter gets
  `noalias`), `_Alignas`, `_Alignof`, `_Static_assert`, `typeof`, `__attribute__((…))` (`aligned`, `packed`,
  `visibility`, `export_name`, `import_module`, `import_name`, `weak`, `alias`, `constructor` (with a priority, run by the
  `__wasm_call_ctors` the linker synthesizes); the rest is parsed and ignored), `_Thread_local` (an ordinary object:
  one thread), `#pragma pack` (N,
  `push`, `pop`, also through `_Pragma`). `_Atomic`, as a
  qualifier or as the `_Atomic(T)` specifier, is dropped: a module has one thread, so every access is atomic, and
  `<stdatomic.h>`'s operations are the plain ones.
- **Initializers**: designated (`.x =`, `[3] =`, GNU ranges `[1 ... 4] =`), brace elision, string literals for char
  arrays, compound literals (static at file scope, in the frame inside functions), static initializers with address
  constants (`&a[2]`, `"abc" + 1`, function addresses) that become data segments and table entries.
- **Expressions**: all of C's operators with the usual arithmetic conversions and integer promotions, `sizeof`,
  `_Generic`, the comma operator, string concatenation, wide and UTF-8 literals, statement expressions, the GNU `?:`.
- **Statements**: everything, including `goto` (any jump, into or out of loops: a jump in mid) and `switch` with case
  labels anywhere in its body (Duff's device).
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

Out of scope, each with an error at its line and column: complex integer types, inline assembly (except an empty
template, a compiler barrier, and wasi-libc's read of `__stack_pointer`), computed `goto`, nested functions, local
labels, and the GCC attributes that change what a program means (`vector_size`, `mode` other than the integer modes
QI/HI/SI/DI/byte/word/pointer on an integer type, `scalar_storage_order`, `cleanup`, `destructor`,
`transparent_union`).
`setjmp` is accepted where it is evaluated before the rest of its statement (C11 7.13.1.1's places, and
`x = setjmp(b)`, `f(setjmp(b))`, …), not after `&&`, `||`, a comma or in an arm of `?:`; see
[setjmp and longjmp](#setjmp-and-longjmp).

## The C library, linking, WASI

**The library** is [wasi-libc](https://github.com/WebAssembly/wasi-libc) as wasi-sdk-34 tagged it: musl with a WASI
system layer where Linux's system calls were, and dlmalloc. ctk-c compiles it itself from the pinned release
(`libc/fetch.ts`: its sha256, downloaded once into `$CTK_THIRD_PARTY`, never run); no file of wasi-libc or musl is
changed. [`libc/members.json`](libc/members.json) lists the objects wasi-libc's CMake build makes for wasm32-wasip1,
each with its definitions and include path; ctk-c compiles 884 of the 886 (two excluded with their reasons in
`libc/members.ts`: an empty file, and the runtime of LLVM's setjmp lowering, which ctk-c does not use). What ctk-c adds
is a small overlay, [`libc/overlay`](libc/overlay), searched first: `setjmp.h` and `setjmp.c` (ctk-c's longjmp, see
[setjmp and longjmp](#setjmp-and-longjmp)), `overflow.c` (`__builtin_*_overflow`'s helper), `complex.c` (Annex G's
`__mulsc3`, `__muldc3`, `__divsc3`, `__divdc3`) and `tgmath.h` (musl's needs `__GNUC__`, which ctk-c does not define;
the overlay defines it for that header only).

```sh
npm run libc:fetch -w apps/c    # download (once), check and extract wasi-libc, libc-test and compiler-rt
npm run libc:check -w apps/c    # compile every member; names used and defined by none; symbols against the release's
npm run libc:test -w apps/c     # wasi-libc's own test list, compiled by ctk-c, run natively
```

`libc:check` compiles 884 of 884 members, 0 refused, in about 13 s; every name a member uses is defined; and the
symbols the members define are the release's `expected/wasm32-wasip1/defined-symbols.txt` (1399), less 10 internals
of musl's long double functions that it compiles only where `long double` is wider than `double` (listed in
`members.ts`).

**An archive.** A program links the library as wasm-ld links a static archive (`src/archive.ts`,
`libc/library.ts`): an index records what each member defines, strongly or weakly, and what it uses; a program takes
the members its undefined names need, transitively, each from the first member in archive order that defines it, and
weak references take nothing. A hello world with `printf` takes 44 of the 879 archive members; `return 3`, 9. The
archives are linked in this order: the overlay, `c-printscan-long-double`, `c`, then wasi-libc's four emulation
libraries (`wasi-emulated-signal`, `-process-clocks`, `-getpid`, `-mman`) with their `_WASI_EMULATED_*` macros defined
for every program, as if it were built with wasi-sdk's `-D_WASI_EMULATED_SIGNAL … -lwasi-emulated-signal …` (so
`<signal.h>`, `clock`, `getpid` and `mmap` work); `libdl` and the reactor start file are not linked. The index, the
front end of every member, takes some seconds; it is kept on disk with the sysroot's headers, in a directory
`ctk-c-libc-<key>/`, where the key is a hash of everything it depends on (the pinned release, the member list, the
overlay and ctk-c's front end, by their paths relative to the package). A member's front end is kept for the life of
the process.

**Shipped in the package** (the user's decision 2 of CTK-018). `npm pack` runs `libc/pack.ts` first (`prepack`, or
`npm run libc:pack -w apps/c`), which writes `libc/dist/` (not in git): the 1168 files of the pinned wasi-libc the
library is made from (every member's source, every file their preprocessing reads, the files the sysroot is laid out
from, and wasi-libc's licence files: MIT, Apache-2.0 with the LLVM exception, musl's MIT `COPYRIGHT`, cloudlibc's
BSD-2, musl-fts's BSD-3), 2.67 MB, and the headers and index built from that copy, 0.51 MB. It checks that this index
equals the one built from the whole extraction, and that a hello world compiles in a fresh process with an empty
`$CTK_THIRD_PARTY`. ctk-c looks for wasi-libc's sources in `$CTK_WASI_LIBC_DIR`, then `libc/dist/`, then
`$CTK_THIRD_PARTY`, and for the index in `libc/dist/` when its key matches, else in `$CTK_THIRD_PARTY` (built there on
first use). `npm pack --dry-run`: 1423 files, 1.05 MB packed, 3.89 MB unpacked. The package stays `"private": true`:
publishing is the user's step.

**What it costs** (CTK-018, on uu's reserved CPU: `tools/bench/uu.sh` and the ticket's scripts/12, against the old
library at b6ffacb):

| | old library | wasi-libc |
|---|---:|---:|
| hello world with `printf`: build, fresh process (same process again) | 0.78 s (0.22 s) | 2.22 s (0.60 s) |
| its module: bytes, functions | 12,644, 44 | 34,902, 96 |
| the index, built once (an empty `$CTK_THIRD_PARTY`) | – | about 12 s more |
| SQLite's speedtest1: build, bytes | 12.5 s, 239,978 | 16.0 s, 248,964 |

musl's printf brings more code than the old one did. The real-world workloads (CoreMark, Embench, zlib) run in ctk-c's
build as before, within 2 %, except:
- cubic is 68 % faster: its work is `acos`, `cos` and `pow`, now musl's.
- nettle-sha256 is 16 % slower (a noisy cell) and huffbench 5 %. musl's `memcpy` copies short blocks with a C loop,
  where the old library always used `memory.copy`; a hypothesis, not profiled.

The system include path is the overlay's headers, then the sysroot's (`libc/sysroot.ts` lays wasi-libc's headers out
as its build installs them, with one difference: `bits/float.h` is musl's own for an ABI where `long double` is
`double`, arch/arm's, not wasm32's binary128 one), then ctk-c's freestanding headers ([`include/`](include)). With `long double` as `double`, musl's long double functions are
its double ones, `printf`'s `%Lf` and `strtold` work at double precision, and one hexadecimal `strtod` input rounds
differently (musl rounds hexfloats with `LDBL_MANT_DIG` digits; `test/libc/strtod.c` marks it).

What wasi-libc leaves out, programs cannot use: `fork`, `exec*`, `pipe`, `wait` (`sys/wait.h`), `termios.h`, `tmpfile`,
`kill` and signal sets (the emulated signals are `signal` and `raise` within the program), threads (wasip1), and
`dlopen` (`libdl` is not linked). `abort` traps (`wasm trap: unreachable`, exit status 134).

**Linking.** `ctk-c a.c b.c -o prog.wasm` compiles each file on its own (statics, tags and typedefs stay per file)
and links them as a static linker would ([`src/link.ts`](src/link.ts)): external names unify, two definitions are
an error, tentative definitions merge, a function and a variable of one name conflict (unless one is the program's
and the other the library's: Embench's statemate has a variable `time`), and a definition in the program overrides
the library's, even in a member taken for another name (wasm-ld would report a duplicate there). `-nostdlib` makes a
freestanding module: undefined functions become imports from `env` and `main` is exported.

**WASI.** A program with `main` is a WASI preview1 command: wasi-libc's `crt1-command` has `_start`, which runs the
constructors, calls `main` (linked as `__main_void` or `__main_argc_argv`, as clang names it on wasm32), and passes its
result to `exit` (atexit handlers, flushing, `proc_exit`). The module imports only the WASI functions the program
reaches: a program that prints imports `fd_write`, `fd_fdstat_get`, `fd_seek`, `fd_close` (musl's stdio) and
`proc_exit`. Three engines run it, with the same stdout, stderr and exit code (a trap prints `wasm trap: …` and exits
with 134 on all three):

| Engine | What runs the module | WASI host |
|---|---|---|
| `interp` | mid's interpreter | [`src/wasi.ts`](src/wasi.ts) |
| `native` | apps/wasm's x86-64 backend, linked with its runtime into a shared object | [`native/wasi-host.c`](native/wasi-host.c), built with cc |
| `rv32emu` | apps/wasm's RV32 backend on packages/rv32's emulator ([`src/rv32emu.ts`](src/rv32emu.ts)) | `src/wasi.ts`, on the emulated memory |

The two hosts implement the preview1 calls wasi-libc uses, and where wasi-libc depends on a host's answers they give
wasmtime's: the rights `fd_fdstat_get` reports, `fd_fdstat_set_flags` on files only, `fd_renumber` of any two open
descriptors (musl's `freopen` of `stdout`), `poll_oneoff` on clocks and descriptors, `EILSEQ` for a path that is not
UTF-8, `ENOTSUP` from `fd_allocate`. `test/wasi-libc.test.ts` runs a program of these calls through wasi-libc on both.

**Files.** Each host preopens one directory as fd 3, named `/`, and wasi-libc resolves absolute and relative paths
(the working directory is `/`) against it: the interpreter and rv32emu an in-memory file system (`memFS` in
`src/wasi.ts`, loaded from and saved to a directory by `src/memdir.ts`; it has no symbolic links), the native host a
directory given with `--dir`, confined by the kernel (`openat2` with `RESOLVE_BENEATH | RESOLVE_NO_MAGICLINKS`:
absolute paths and `..` escapes are refused with ENOTCAPABLE, and a symbolic link is followed only while what it names
stays inside, as wasmtime does; a link the program makes may not name an absolute path). `ctk-c --run --dir DIR` runs
a program on DIR (without it: an empty file system); `test/wasi-fs.test.ts` checks the refusals.

On the ESP32-P4 itself, the firmware's runtime has WASI host functions too (`apps/wasm/p4/firmware/main/wasmrt.c`,
`w wasi`; `apps/wasm/p4/host/wasi.ts`): CTK-008 ran the old library's 14 test programs there, compiled by ctk-c and
the RV32 backend (CTK-008 scripts/21-board-wasi.ts). The firmware has no file calls, and with wasi-libc a program that
prints also imports `fd_fdstat_get`, `fd_seek` and `fd_close`, which it does not have yet: until it does (they can
answer as a terminal would), ctk-c's hosted programs do not link there.

### Math accuracy

The math functions are musl's (most of them FreeBSD's). The operations wasm has an instruction for (sqrt, fabs,
floor, ceil, trunc, rint, nearbyint, fmin, fmax, copysign) are exact or correctly rounded. The rest was measured by
CTK-018's `scripts/08-math-accuracy.ts` (with CTK-008's program): 4000 arguments per function, spread over its
domain, computed by ctk-c's build (natively) and by glibc, both compared with x87 long double references. Errors are
in units in the last place of the double result; "correctly rounded" is the share of ctk-c's results equal to the
reference rounded to double. All 92,000 results of ctk-c's build equal those of clang's build of the same wasi-libc.

| function | cases | ctk-c max ulp | ctk-c mean ulp | correctly rounded | glibc max ulp | glibc mean ulp |
|---|---|---|---|---|---|---|
| exp | 4000 | 0.501 | 0.2469 | 100.0% | 0.501 | 0.2469 |
| exp2 | 4000 | 0.503 | 0.2509 | 99.9% | 0.503 | 0.2509 |
| expm1 | 4000 | 0.743 | 0.2589 | 91.5% | 0.743 | 0.2589 |
| log | 4000 | 0.503 | 0.2515 | 99.9% | 0.503 | 0.2515 |
| log2 | 4000 | 0.519 | 0.1274 | 99.8% | 0.519 | 0.1274 |
| log10 | 4000 | 0.602 | 0.2499 | 99.1% | 1.501 | 0.3079 |
| log1p | 4000 | 0.734 | 0.2575 | 96.1% | 0.734 | 0.2575 |
| pow | 4000 | 0.503 | 0.2524 | 99.9% | 0.502 | 0.2524 |
| cbrt | 4000 | 0.665 | 0.2596 | 92.1% | 2.449 | 0.6398 |
| hypot | 4000 | 0.814 | 0.2497 | 88.5% | 0.512 | 0.2282 |
| sin | 4000 | 0.708 | 0.2496 | 97.2% | 0.504 | 0.2479 |
| cos | 4000 | 0.689 | 0.2538 | 96.2% | 0.508 | 0.2507 |
| tan | 4000 | 0.712 | 0.2574 | 96.2% | 0.515 | 0.2535 |
| asin | 4000 | 0.748 | 0.2594 | 94.7% | 0.501 | 0.2527 |
| acos | 4000 | 0.742 | 0.2590 | 92.2% | 0.505 | 0.2489 |
| atan | 4000 | 0.606 | 0.1803 | 99.5% | 0.500 | 0.1800 |
| atan2 | 4000 | 1.104 | 0.3181 | 83.7% | 0.503 | 0.2517 |
| sinh | 4000 | 1.507 | 0.3104 | 82.1% | 1.507 | 0.3050 |
| cosh | 4000 | 0.976 | 0.2770 | 91.5% | 0.976 | 0.2784 |
| tanh | 4000 | 1.264 | 0.2620 | 97.8% | 1.728 | 0.2660 |
| asinh | 4000 | 0.983 | 0.3075 | 82.4% | 0.983 | 0.3070 |
| acosh | 4000 | 1.343 | 0.3283 | 79.3% | 1.343 | 0.3283 |
| atanh | 4000 | 1.375 | 0.3049 | 82.2% | 1.375 | 0.3050 |

## How the compiler works

```text
 C text ──pp.ts──▶ tokens ──parse.ts──▶ AST ──sema.ts──▶ typed AST ──lower.ts──▶ mid (SSA, with facts)
                                                                                   │
        ┌──────────────────────────────────────────────────────────────────────────┤
        ▼                                     ▼                                    ▼
 mid's interpreter (--run)    apps/wasm: legalize ─▶ structure ─▶ encode    apps/wasm: legalize ─▶ x86-64,
 (UBError on a broken fact)   (-o prog.wasm)                                RV32, AArch64 (--engine)
```

| Stage | File | Print it with |
|---|---|---|
| lexing, preprocessing | `lex.ts`, `pp.ts` | `--tokens`, `-E` |
| parsing | `parse.ts` → `ast.ts` | `--ast` |
| types, layouts, conversions, initializers | `types.ts`, `sema.ts` → `tast.ts` | `--typed` |
| several translation units as one program | `link.ts` | |
| lowering to mid, the module around it | `lower.ts` | `--mid`, `--trace` |
| the Wasm binary | apps/wasm's `backend/wasm/` (legalization, structurizer, tree emitter) and `encode.ts` | `-o file.wasm` |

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
what both the data segments and the code for local initializers are made from. Types carry `volatile` and
`restrict` (`types.ts` `qualify`, interned, so that two equal qualified types are one object); an rvalue's type has
none, and `compatible` ignores them at the top level.

### Memory and the calling convention

The layout and the calling convention follow clang's wasm32 ABI where that costs nothing:

- linear memory: data from address 1024 (strings and globals, the smallest first, a byte apart), then a 64 KiB stack
  growing down from `__stack_pointer` (global 0), then the heap (`__heap_base`, 16 bytes above the stack's top);
- a scalar local whose address is never taken, and that is not `volatile`, is an SSA variable; everything else
  (arrays, structs, locals whose address is taken, volatile locals, compound literals, the buffers below) is a
  `stack.slot` of the function's frame (`frame.enter` … `frame.leave`), which mid's legalization lays out on the
  stack;
- scalars are passed as parameters; a struct argument is passed as a pointer to a copy in the caller's frame;
  a struct result is written through a hidden first parameter (sret); variadic arguments are stored in a buffer in
  the caller's frame, each at its own alignment, and its address is the last parameter;
- a function pointer is an index into the module's table (`func.addr`); slot 0 is null;
- `main` and every function with `__attribute__((visibility("default")))` or `export_name` are exported; functions
  that are called but not defined become imports from `env` (or `import_module`/`import_name`).

The ABI is the front end's: mid sees only the parameters and frames it makes. Two differences from clang: a struct of
one scalar is passed by pointer like any other struct (clang passes the scalar), and float-to-int conversions use the
saturating instructions (`trunc_sat`) where clang, without that feature enabled, emits a range check.

### Lowering to mid

`lower.ts` walks the typed tree of each reachable function and builds it with the toolkit's builder and mid's
`SsaBuilder` (Braun et al.'s construction: a variable read in a block whose predecessors are not all known yet gets a
block parameter, trivial ones are removed). A declaration without an initializer defines its SSA variable as zero
(C makes the value indeterminate each time the declaration is reached), so a variable assigned on some paths of a
loop body is not carried around the loop. Before each C expression or statement it calls `b.loc(file:line:col,
source line)`, so every value records where it came from.

**Values.** Every value has the mid type of its C type: `i32`, `i64`, `f32`, `f64`, or `ptr` for a pointer (and for
what is handled by its address: an array, a struct, a function). Pointer arithmetic is `ptr.add`; a pointer used as
a number (compared, subtracted, masked, stored) goes through `ptr.toint`, a number used as a pointer through
`ptr.fromint`. A static object's address is `global.addr` with its symbol, address and size, so the interpreter knows
the object. Values of 8- and 16-bit types are kept normalized (sign- or zero-extended) in their i32.

**Lvalues** are described, not generated, until they are used: an SSA variable, or memory as a base plus a constant
offset (and a bitfield position), so that `p->a.b[3]` is one load with an offset when the index is constant. Stores
into bitfields are read-modify-write.

**Control flow** is blocks and jumps. `if`, loops, `switch`, `break`, `continue`, `&&`, `||` and `?:` are branches;
where two arms meet, the value is a parameter of the joining block. Loops are rotated (the test at the bottom, a
copy guarding the entry). A dense `switch` is a mid `switch`, a jump table; a sparse one a chain of compares. **A label
is a block, so a `goto` is a jump**, any jump, into or out of loops, with no dispatch: the structurizer, not the front
end, deals with what Wasm cannot express (an irreducible loop is made reducible by node splitting or a dispatch
block there). The blocks of a function are put in reverse postorder at the end, unreachable ones dropped.

### Facts

Where C makes something undefined, the lowering says so on the IR (CTK-015's design, §4.3), so that an optimizer may
rely on it and the interpreter can check it:

- `nsw` on signed `+`, `-`, `*`, unary minus and `++`/`--`: signed overflow is undefined. Not with `-fwrapv`, which
  makes it wrap as in GCC and clang. Not on `<<`: GCC documents that it does not treat signed left shifts beyond C90's
  rules as undefined, and gcc is the reference of the tests;
- `inbounds` on pointer arithmetic and on the address of a member or element: the result stays within the object (or
  one past its end). Not on `va_arg`'s pointer, which walks a buffer of the caller's; not at all with GCC's
  `-fwrapv-pointer`, which makes pointer arithmetic wrap;
- `exact` on the division of a pointer difference by the element size;
- `volatile` on every load and store of a volatile object (and volatile locals live in memory, so each access is one);
- `noalias` (the function's `meta.paramFacts`) on a `restrict` pointer parameter.

mid's interpreter turns a value that breaks its fact into poison, and poison that reaches a branch, a memory access, a
call or a return into a `UBError` naming the op. A `UBError` on a program without undefined behaviour is a bug in
ctk-c (a wrong fact) or in mid; on Csmith's programs (which have none) there must be none. Its object model knows
the static objects named by `global.addr`, the live stack slots, and nothing else: a heap block or a static object
only data points to is unknown, and `inbounds` is not checked inside it. Because an address one past the end of a
known object could also be the start of an unknown one, the layout keeps a gap after every static object, between
the stack and the heap, and around an `alloca` block.

### setjmp and longjmp

WebAssembly 2.0 cannot save or restore its call stack, so a `longjmp` returns instead of jumping: it sets five
globals (the target activation's token, the setjmp site, the value, the stack pointer to restore; a counter hands out
tokens) and branches to its function's *pad*, which returns. Each call to a function that may unwind is followed by
`br $jtok, pad, cont` (two RV32 instructions, `lw; bnez`), so every frame in between returns too, giving its frame
back. A function containing `setjmp` takes a token on entry; its `setjmp` stores the token, the site number and the
stack pointer into the `jmp_buf`, and the rest of the setjmp's statement is a block that takes the setjmp's value as a
parameter. Its pad, when the token is its own, restores the stack pointer and switches on the site to that block with
the value. In `_start` the pad reports a longjmp whose setjmp is no longer active (a message on stderr, then
`abort`, which in wasi-libc traps: `wasm trap: unreachable`, exit 134).

Which functions may unwind is decided on the whole program: those that call `longjmp`, call a function that may
unwind, or make an indirect call whose signature some address-taken function that may unwind has. Only their calls
are tested; a program that never reaches a `longjmp` gets no globals and no tests. Non-volatile locals of the
setjmp's function keep their latest values (C leaves them indeterminate). Design, costs and limits:
[CTK-011's reference](../../ttmp/2026/12/06/CTK-011--apps-c-on-real-world-c-coremark-embench-cjson-zlib-sqlite-and-lua-with-setjmp-longjmp-and-a-larger-c-library/reference/01-setjmp-and-longjmp-in-ctk-c.md)
and CTK-015's design doc, §4.6.

### After the lowering

ctk-c runs no optimization passes of its own (CTK-015 phase 3 removed its tree passes: folding, peepholes, inlining,
CSE, LICM, strength reduction, tail-recursion elimination); optimization is mid's, shared with every front end. The
targets each begin with `legalizeMid`: `ptr` becomes `i32`, symbols become constants, frames are laid out on the
shadow stack. Then:

- **Wasm** (`wasmBinary` in `index.ts`, apps/wasm's `backend/wasm/pipeline.ts`): irreducible regions made reducible,
  values stackified, locals assigned by the register allocator, control flow structured (Ramsey's "Beyond
  Relooper"), the trees emitted and the module encoded, with a `name` section of the C names;
- **native**: apps/wasm's `compileMid` (x86-64, AArch64) and `compileRv32Mid`, which run mid's optimizer passes
  (constant hoisting, vectorization, unrolling; inlining on RV32) before instruction selection.

## The toolkit in this compiler

| Toolkit feature | Where ctk-c uses it |
|---|---|
| `tk.ir` (mid's), blocks with parameters, the builder, `b.loc` | `src/lower.ts`: one mid function per C function, a source position per value |
| mid's `SsaBuilder` | `src/lower.ts`: scalar locals as SSA values |
| `fn.orderBlocks`, `removeBlocks` | `src/lower.ts`: reverse postorder, unreachable blocks dropped |
| `tk.std.verifySSA`, mid's `verifyMid` | `--check`, every test program |
| `TK_CHECKS=1` | the second run of `npm test` |

The front end (preprocessor, parser, sema) is plain code: the toolkit has no parsing layer.

## Checking the output

One oracle, clang. The programs and benchmarks below compare ctk-c's modules with clang's (`--target=wasm32
-nostdlib`, linked by rust-lld), both run on apps/wasm's interpreter or both compiled by apps/wasm's x86-64 backend;
the library's tests and the real-world programs compare with clang compiling the same programs against the same
wasi-libc (the clang reference, `libc/reference.ts`: the pinned wasi-libc built by clang with its own CMake build, and
compiler-rt 18.1.8's builtins, since clang's `long double` on wasm32 is binary128 in software); wasi-libc's own test
list checks the library; and two outside corpora, c-testsuite and GCC's torture tests, check both.

**Test programs** (`test/programs/*.c`): 12 programs that print through a small host (`putchar`, `print_int`,
`print_double`, …, in `src/host.ts`), covering arithmetic and conversions, control flow (with goto and Duff's
device), pointers, structs, unions and bitfields, function pointers and varargs, initializers, the preprocessor,
floats, the struct-passing and varargs ABI, a small printf written in C, GNU extensions (statement expressions,
`typeof`, `__builtin_*`, case ranges), and a few algorithms. Their expected outputs are clang's (written by the ticket's
`scripts/02-expected-from-clang.ts`), so the tests need no clang. Each runs on mid's interpreter (with `--check`'s
verifiers), then as a Wasm binary (`wasmBinary`), which apps/wasm's validator must accept and Node's own WebAssembly
engine runs to the same output.

**The figures of this section up to the C library's tests were measured with the code generator CTK-015 phase 3
replaced** (Wasm trees and ctk-c's own passes, which are gone); they are kept as the record of CTK-008. The same
programs through mid are measured by [`tools/bench`](../../tools/bench) (`ctkc` builds), and CTK-015's diary
compares the two.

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

**The C library's tests** (`test/libc/*.c`, 17 programs: printf, scanf, strtod, string, stdlib, malloc, stdio,
files, math, time and locale, POSIX calls, exit status, builtins, regressions): their expected outputs are what the
same program prints when clang compiles it against the same wasi-libc (the clang reference, `-O1 -fno-builtin`) and it
runs natively (CTK-018's `scripts/07-libc-expected-wasi.ts`), committed, so the tests need neither gcc nor clang. Each
runs on the three engines, and all agree with clang's build byte for byte but for one line, on purpose: the hexfloat
`strtod` input above, where ctk-c's `long double` is `double` (the script writes ctk-c's line and says why). Until
CTK-018 the expectations were gcc + glibc's (CTK-008's `scripts/10`); what changed with musl (`%a` of subnormals,
`rand`'s sequence, ERANGE on underflow, error texts, `%5%`, `setlocale` of an unknown name, year 1's `%Y`) is recorded
in CTK-018's `various/07-libc-expected-wasi.txt`.

**wasi-libc's own tests** (`libc/test.ts`, `npm run libc:test -w apps/c`; the gate's `libc-test/native`): the 120
tests wasi-libc's CI builds and runs for wasm32-wasip1 (`libc/tests.json`: libc-test's functional tests and wasi-libc's
own), compiled by ctk-c with wasi-libc and run natively; a test passes, as in that CI, when it exits with 0 and prints
what it must. All 120 pass, as they do with clang.

**c-testsuite** (`corpus/c-testsuite.ts`; 220 programs, read in place and compiled by ctk-c, never copied; a
program passes when it exits with 0 and prints `N.c.expected`):

| engine | pass | the others |
|---|---:|---|
| interpreter | 217 | 00040 (an 8-queens search: over the 120 s limit on the interpreter), and the two below (before CTK-018; not run since: the slow engines run when asked for) |
| native (x86-64) | 219 | 00219 asks `_Generic` to tell `const int *` from `int *` (`const` is not part of ctk-c's types), refused with an error. (00213, a label inside a statement expression, passes since CTK-015 phase 3; 00207, a variable length array, since CTK-018.) |
| rv32emu (RV32) | 218 | 00207 and 00219 (before CTK-018; not run since) |

**GCC's torture tests** (`corpus/gcc-torture.ts`; `gcc.c-torture/execute`, 1701 programs, read in place; a test
passes when it exits with 0, and reports a wrong value by calling `abort`). Each test's DejaGnu directives are
evaluated for wasm32-unknown-wasi: 57 do not apply (they require trampolines, label values, indirect jumps,
`__builtin_return_address`, untyped assembly, `__int128`, mmap or decimal floats).

| of the 1644 that apply | count |
|---|---:|
| pass natively (x86-64) | 1518 (1455 before CTK-018, whose front end compiles variable length arrays, `_Complex` and the `asm` forms that need no assembler) |
| pass on the interpreter | 1448 and 7 that stop with a `UBError` (below), before CTK-018; not run since (the slow engines run when asked for) |
| pass on rv32emu (RV32, C3) | 1455, before CTK-018; not run since |
| wrong result (abort) or trap, natively | 7, all explained below |
| refused, unsupported feature | 97: vector types 43, inline assembly with instructions 21, nested functions 12, structs with variable length array members 8 (clang refuses them too), `scalar_storage_order` 5, complex integer types 6, `__label__` 1, `__builtin_va_arg_pack` 1 |
| other compile errors | 21: GNU's `__real__` and `__imag__` operators 6, a file outside the directory (`../../gcc.dg/…`) 5, variable length array parameters 4, `tmpnam` 3 (fprintf-2, printf-2 and user-printf: wasi-libc declares it and does not define it, as WASI has no temporary directory; they passed with ctk-c's old library), a cast to a union 1, `__alignof__` of a function 1, `__builtin_types_compatible_p` on pointee qualifiers 1 (refused since C3) |
| needs GCC's optimizer | 1 (medce-1 calls an undefined `link_error` that only dead code elimination removes) |

The table's native counts are CTK-018's (`corpus/gcc-torture.ts --compile-only` for the refusals); a wrong result now
ends with `wasm trap: unreachable`, which is wasi-libc's `abort`, and the runner counts it as an abort.

The seven failures: 20021127-1 defines its own `llabs` that aborts and relies on GCC computing `llabs` as a builtin
anyway; 20101011-1 divides by zero and expects the `SIGFPE` handler it installs to run, where wasm traps (`wasm trap:
integer divide by zero`; C leaves the division undefined): it compiles since ctk-c's library has `signal.h` (CTK-011; wasi-libc's emulated signals since CTK-018); bitfld-3, bitfld-5 (which compiles since CTK-018 accepts its empty `asm`), pr32244-1 and pr34971 compute with `unsigned long long : 40` bit-fields in 40 bits, as GCC does
(C leaves bit-field types other than int, unsigned and _Bool to the implementation; ctk-c computes in the declared
type); pr67037 calls a function through a pointer of another type, which wasm's `call_indirect` refuses (`wasm trap:
indirect call type mismatch`). clang computes the bit-fields as ctk-c does. The pass count stayed at 1455 with every C3
pass on.

Since CTK-015 phase 3 ctk-c states C's facts (signed arithmetic does not overflow, pointer arithmetic stays in its
object), and mid's interpreter checks them. The tests whose DejaGnu options ask for `-fwrapv` or
`-fno-strict-overflow` are compiled with `-fwrapv`. Seven tests have undefined behaviour and stop with a `UBError` on
the interpreter (the harness's outcome "undefined behaviour"), where native code still computes what GCC's does:
arith-rand and arith-rand-ll negate INT_MIN and loop-3b computes `1073741820 * 4` in int (gcc's
`-fsanitize=undefined` reports all three); 20030316-1 adds `0x40000000 + 0x40000000` in `long`, which has 32 bits on
wasm32 (UBSan reports the same sum in 32 bits); 920922-1, ptr-arith-1 and return-addr form pointers outside their
objects (C11 6.5.6p8; return-addr's own comment says so), which UBSan does not check. The runner lists the seven with
their evidence (`KNOWN_UB` in `corpus/gcc-torture.ts`): on the interpreter a listed test counts when it stops
with a UBError, and one that does not any more is reported as stale, so the gate's 1455 on the interpreter is 1448
passes and the seven, and its record `interp/known-ub` must count all seven (a stale entry fails it).

rv32emu passes the same tests. The two that C3 found failing there, in the RV32 backend and not in ctk-c (20021120-1's
register pressure ended in `no register left for a value that cannot be spilled`; pr55875 made the bounds-check loop
versioning throw; CTK-008 `scripts/26-rv32-backend-failures.ts` reproduces them on the old code), pass since. The
counts here are the gate's (`tools/gate/suites.ts`; `npm run gate -- full`).

**Csmith** (CTK-011's `scripts/40-csmith.ts`): random programs without undefined behaviour, compiled by ctk-c and by
gcc; ctk-c's build runs on interp and native (and rv32emu every tenth seed), and a run counts as a difference when its
checksums differ from gcc's, and as `ub` when the interpreter reports a `UBError` (a wrong fact: the programs have no
undefined behaviour). At CTK-015 phase 3's end, seeds 30000-30649: 650 generated, 536 compared, 0 differences, 0
`UBError`s (114 discarded: gcc's build too slow, a sanitizer finding, ILP32). The one difference on the way was
`#pragma pack`, which ctk-c ignored before. With wasi-libc (CTK-018, natively only, the user's default), seeds
40000-40399: 400 generated, 341 compared, 0 differences, none refused or crashed (59 discarded: 42 slow, 16 sanitizer,
1 ILP32).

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
npm run ctk-c -- file.c --run                # compile and run main on mid's interpreter
npm test                                     # type check, the tests, and again with TK_CHECKS=1
```

```text
ctk-c a.c b.c … -o prog.wasm   compile and link with the C library (wasi-libc): a WASI command when one file defines main
-nostdlib                      a freestanding module instead: undefined functions are imports from env, main is
                               exported

-E          the preprocessed text            --tokens   the tokens after preprocessing
--ast       the syntax tree (JSON)           --typed    the typed tree (JSON, abridged)
--mid       the program in mid, each function as the toolkit prints it
--trace     the same, each value with the C line it came from
--run       run the program on mid's interpreter (WASI, or with -nostdlib the test host: putchar, puts,
            print_*), print its output and exit with its exit code; arguments after -- go to the program
--engine E  what --run runs a WASI command on: interp (default), native (apps/wasm's x86-64 backend from mid and
            the WASI host in native/, built with cc into out/native), or rv32emu (apps/wasm's RV32 backend from mid
            on packages/rv32's emulator, with the interpreter's WASI host)
--dir DIR   the directory the program sees as / (native: confined to it; interp, rv32emu: loaded into memory and
            written back after the run)
otherwise   the program as a Wasm binary, to -o FILE (default: the first file's name with .wasm)

-o FILE  -I DIR  -D NAME[=VALUE]  -U NAME  -fwrapv  -fwrapv-pointer  --check  --stack-size N  (-O0, -O1, -O2: accepted, ignored)
```

**Real-world C** ([`realworld/`](realworld), CTK-011): `node --conditions=ctk-source --stack-size=4000
realworld/realworld.ts all` downloads the projects of `realworld/*/manifest.json` (pinned URLs and sha256) into
`$CTK_THIRD_PARTY` (default `_third_party` beside the repository), builds them with ctk-c and with clang against the
same wasi-libc (the clang reference, `libc/reference.ts`; its programs run by the native engine), runs them on the native engine (`--engines interp,native,rv32emu` adds the
interpreter and the RV32 emulator, the slow engines: native only by default, the user's decision of 2026-12-07), each
run in a fresh directory, and writes `out/realworld/report.md`. `--roundtrip` runs each program emitted as Wasm
(`ctkc.rt.wasm`, through the structurizer) instead of its mid. On the interpreter a run that breaks one of ctk-c's
facts stops with a UBError, failure class `undefined behaviour`. Three projects break them as their authors intend,
so their manifests compile them that way (`flags`, with the evidence in their workarounds): Embench with `-fwrapv`
(`rand_beebs` multiplies a 32-bit `long` past `LONG_MAX`; UBSan on the same code with `int`: "signed integer overflow:
12345 * 1103515245 cannot be represented in type 'int'"), and with GCC's `-fwrapv-pointer` (no `inbounds`) CoreMark
(`core_bench_state` steps its pointer past the end of the data block, C11 6.5.6p8) and Embench's huffbench
(`heap_adjust`'s `--heap` points before the array, to index from 1). clang 18 has no `-fwrapv-pointer`; the
reference build gets nothing for it.
The programs with a `workload` (CoreMark, Embench, zlib's zbench) are timed by the repository's benchmark runner,
[`tools/bench`](../../tools/bench) (`--workloads programs`): built with gcc -O2 and clang -O2 natively, and with clang
--target=wasm32 (`ours`) and ctk-c (`ctkc`) on the x86-64 backend, timed on uu's reserved CPU. Only the ladder's pinned
releases are built natively (the user's decision of 2026-12-06), in `$CTK_THIRD_PARTY/native/`.

## Source layout

| File | What it holds |
|---|---|
| `src/diag.ts` | positions, `CError` (`file:line:col: error: …`) |
| `src/lex.ts` | tokens (with physical positions across line splices), pp-numbers, literals, punctuators |
| `src/pp.ts` | the preprocessor, the predefined macros, `#if` evaluation, character and string escapes |
| `src/ast.ts`, `src/parse.ts` | the syntax tree and the parser |
| `src/types.ts` | C types, sizes, alignments, struct layout, conversions |
| `src/tast.ts`, `src/sema.ts` | the typed tree and the type checker, constant evaluation, initializers |
| `src/lower.ts` | the lowering to mid: storage, expressions, statements, switch, goto, calls, setjmp/longjmp, facts; the module around the code (functions, types, imports, exports, table, data, stack) |
| `src/link.ts` | several translation units as one program: the static linker's rules |
| `src/index.ts` | the API: `compile(source, path, options)`, `compileProgram(files, options)` and `wasmBinary(program)` (node-free) |
| `src/midfile.ts` | a lowered program in a file (mid's text format), for harnesses that compile in one process and run in others |
| `src/host.ts`, `src/resolve.ts`, `src/cli.ts` | the test host, `#include` (and `#include_next`) from directories, the command line |
| `src/archive.ts` | a C library as a static archive: a unit's definitions and uses, the members a program takes |
| `src/wasi.ts`, `src/memdir.ts` | WASI preview1 for apps/wasm's interpreter (`runWasi`), its in-memory file system (`memFS`), and loading/saving it from a directory |
| `realworld/` | the real-world harness: manifests and our port layers per project, fetch, build, run, report |
| `src/native.ts`, `native/wasi-host.c` | the native engine: apps/wasm's x86-64 backend, and the WASI host it links with |
| `src/rv32emu.ts` | the third engine: apps/wasm's RV32 backend on packages/rv32's emulator (optionally the P4 cycle model) |
| `include/` | the freestanding headers: `stddef.h`, `stdint.h`, `stdbool.h`, `stdarg.h`, `limits.h`, `float.h`, `stdalign.h`, `stdnoreturn.h`, `iso646.h` |
| `libc/` | the C library, wasi-libc: its pinned sources (`fetch.ts`), its members and how ctk-c compiles each (`members.json`, `members.ts`), its headers (`sysroot.ts`), the archive (`library.ts`), ctk-c's overlay (`overlay/`), the member check (`build.ts`), wasi-libc's test list (`tests.json`, `test.ts`), and the clang reference (`reference.ts`) |
| `test/` | the tests; `test/programs/` the C1 programs and their expected outputs (clang's); `test/libc/` the library's test programs and their expected outputs (clang + wasi-libc's); `test/sjlj/` the setjmp/longjmp programs (clang's outputs, or hand-checked where C leaves the result undefined) |

## Known gaps

Roughly in order of how much they limit what compiles:

1. GCC's vector types (43 torture tests), nested functions (12) and inline assembly (69) are refused. (Variable
   length arrays and `_Complex`, refused before CTK-018, compile now; the counts in the tables above predate that.)
2. No threads (WASI preview 1); signals are wasi-libc's emulation (`signal` and `raise` within the program); what
   wasi-libc leaves out (`fork`, `exec*`, `pipe`, `wait`, `termios.h`, `tmpfile`, `dlopen`) is missing; `longjmp`
   cannot unwind through a host function (none calls back); one preopened directory.
3. `const` is not part of types (`volatile` and `restrict` are): assigning a const object is an error, but
   converting `const T *` to `T *` passes silently. `_Generic` skips associations qualified at the top level (they
   never match), and refuses to select between pointer types when qualifiers below the top level could decide it
   (c-testsuite's 00219); `__builtin_types_compatible_p` refuses such types.
4. `goto` and labels inside statement expressions compile (a label is a block like any other), and so does a jump
   into a statement expression from outside it, which GCC refuses: ctk-c does not diagnose it.
5. `long double` is `double`; a struct of one scalar is passed by pointer, not as the scalar, and a struct passed
   through `...` is copied by value: not clang's ABI, so ctk-c and clang objects cannot be linked together.
6. Bit-fields of types wider than int compute in their declared type (`unsigned long long : 40` arithmetic is
   64-bit); GCC computes in the bit-field's width (three torture tests).
7. A call through a function pointer of another type traps (`call_indirect` checks the signature), where native
   code would often get away with it (torture's pr67037).
8. ctk-c has no optimizer of its own: what is optimized is mid's (CTK-015 phase 4 builds it out), and until then
   the code is the lowering's, with what apps/wasm's backends do (hoisting constants, vectorizing and unrolling
   loops, inlining on RV32, allocating registers). Address-taken scalars stay in memory.
9. The math functions are musl's: within 1.5 ulps (sinh; atan2 1.1, acosh 1.3, atanh 1.4; see the table above),
   where glibc's are within 0.5 for most.
10. mid's interpreter checks `inbounds` only against the objects it knows (static objects named by `global.addr`,
    live stack slots), not inside heap blocks.
