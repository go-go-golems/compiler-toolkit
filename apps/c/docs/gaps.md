# Known gaps

The limits of ctk-c, roughly in order of how much they limit what compiles and runs. The counts of torture tests are
from [GCC's torture tests](testing.md#gccs-torture-tests).

1. **Refused GNU features.** GCC's vector types (43 torture tests), inline assembly with instructions (21) and nested
   functions (12) are refused. Variable length arrays and `_Complex`, refused before CTK-018, compile now.
2. **What WASI preview 1 and wasi-libc leave out.** No threads; signals are wasi-libc's emulation (`signal` and `raise`
   within the program); `fork`, `exec*`, `pipe`, `wait`, `termios.h`, `tmpfile`, `tmpnam` and `dlopen` are missing.
   A program sees one preopened directory. `longjmp` cannot unwind through a host function (none calls back).
3. **`const` is not part of types** (`volatile` and `restrict` are). Assigning a const object is an error, but
   converting `const T *` to `T *` passes silently. `_Generic` skips associations qualified at the top level (they
   never match) and refuses to choose between pointer types when qualifiers below the top level would decide it
   (c-testsuite's 00219); `__builtin_types_compatible_p` refuses such types.
4. **Jumps into statement expressions.** `goto` and labels inside statement expressions compile (a label is a block
   like any other), and so does a jump into a statement expression from outside it, which GCC refuses; ctk-c does not
   diagnose it.
5. **Not clang's ABI.** `long double` is `double`; a struct of one scalar is passed by pointer, not as the scalar; a
   struct passed through `...` is copied by value. ctk-c and clang objects cannot be linked together.
6. **Wide bit-fields** compute in their declared type (`unsigned long long : 40` arithmetic is 64-bit); GCC computes in
   the bit-field's width (four torture tests).
7. **A call through a function pointer of another type traps** (`call_indirect` checks the signature), where native
   code often gets away with it (torture's pr67037; Doom's `G_CheckDemoStatus`, worked around in its manifest).
8. **No optimizer of ctk-c's own.** What is optimized is mid's, shared with every front end, plus what the backends do
   (hoisting constants, vectorizing and unrolling loops, inlining on RV32, allocating registers). Address-taken
   scalars stay in memory.
9. **Math accuracy.** The math functions are musl's: within 1.51 ulp (sinh; atan2 1.10, acosh 1.34, atanh 1.38), where
   glibc's are within about 0.5 for most ([the table](libc.md#math-accuracy)).
10. **The interpreter's `inbounds` check** sees only the objects it knows (static objects named by `global.addr`, live
    stack slots), not the inside of heap blocks.
11. **The ESP32-P4's firmware** lacks `fd_fdstat_get`, `fd_seek` and `fd_close`, so hosted programs do not link there
    yet ([WASI](libc.md#wasi-commands)).
