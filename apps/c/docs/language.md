# The C that ctk-c compiles

ctk-c compiles C11, hosted (linked with its C library, [wasi-libc](libc.md)) or freestanding (`-nostdlib`), together
with the GNU extensions that real programs depend on. The target is wasm32: `int`, `long` and pointers have 32 bits
(ILP32), as in clang's `--target=wasm32`. This page lists what is accepted, what is refused, and where ctk-c's
choices differ from clang's. [Known gaps](gaps.md) orders the limits by how much they matter.

## Types

- The integer types: `_Bool`, `char` (signed), `short`, `int`, `long` (32 bits), `long long`, and their unsigned forms.
- The floating types: `float` and `double`. `long double` is `double`, a deliberate deviation (clang's wasm32
  `long double` is a 128-bit software type).
- Complex types: `float _Complex`, `double _Complex` and `long double _Complex`. A complex value is laid out, passed
  and returned as a struct of its two parts. Multiplication and division follow C11 Annex G, in the library's
  `__mulsc3`, `__muldc3`, `__divsc3` and `__divdc3`. GNU's imaginary constants (`2.0i`) and `~z` (the conjugate) are
  accepted.
- Variable length arrays live on the stack and are freed at the end of their block, or when a jump leaves it.
  Pointers to them and `sizeof` of them are computed at run time.
- Qualifiers: `volatile` and `restrict` are part of a type (every access to a volatile object is a load or a store
  that mid marks `volatile`; a `restrict` pointer parameter is `noalias`). `const` is not part of a type: ctk-c keeps
  it on the declared object, so assigning a const object is an error, but the qualifiers of a pointed-to type are not
  checked. `_Atomic`, as a qualifier or as `_Atomic(T)`, is dropped: a module has one thread, so every access is
  atomic, and `<stdatomic.h>`'s operations are the plain ones.

## Declarations

- Structs and unions: nested, with anonymous members, flexible array members, and bit-fields laid out by the Itanium
  ABI's rules (a field goes into the current storage unit of its type if it fits).
- Enums, typedefs, arrays (multidimensional, or incomplete with the size taken from the initializer), pointers to
  functions and to arrays.
- Storage and linkage: `static`, `extern`, `inline`, `_Thread_local` (an ordinary object, since there is one thread).
- `_Alignas`, `_Alignof`, `_Static_assert`, `typeof`, `#pragma pack` (`N`, `push`, `pop`, also through `_Pragma`).
- Attributes: `aligned`, `packed`, `visibility`, `export_name`, `import_module`, `import_name`, `weak`, `alias`,
  `constructor` (with a priority; the constructors run from the `__wasm_call_ctors` that the linker synthesizes),
  `noinline` and `noipa` (passed on to mid's inliner), and `mode` for the integer modes (QI, HI, SI, DI, byte, word,
  pointer). Other attributes are parsed and ignored, except those that change a program's meaning, which are
  refused (below).
- Old-style (K&R) function definitions and C89's implicit `int`.

## Initializers

Designated initializers (`.x =`, `[3] =`, and GNU's ranges `[1 ... 4] =`), brace elision, string literals for
character arrays (and wide and UTF-8 literals for arrays of their element types), and compound literals: static at
file scope, in the function's frame inside a function. A static initializer may hold address constants (`&a[2]`,
`"abc" + 1`, the address of a function); they become data segments and function table entries.

## Expressions and statements

- Every C operator, with the integer promotions and the usual arithmetic conversions; `sizeof`, `_Generic`, the
  comma operator, string concatenation, wide and UTF-8 literals.
- GNU's statement expressions and the two-operand `?:`.
- Every statement, including `goto` to any label of the function (into or out of loops), and `switch` with case
  labels anywhere in its body (Duff's device).

## Functions

Recursion, function pointers (a call through one is `call_indirect`), structs passed and returned by value, variadic
functions with `<stdarg.h>`, and calls without a prototype (with the default argument promotions). An old-style
definition receives its arguments as the promoted types and uses them as the declared ones.

## Builtins

- The operations WebAssembly has an instruction for: `__builtin_sqrt`, `fabs`, `floor`, `ceil`, `trunc`,
  `nearbyint`, `copysign`, `fmin`, `fmax`, `clz`, `ctz`, `popcount`.
- `bswap16/32/64`; `memcpy`, `memmove` and `memset` (to `memory.copy` and `memory.fill`); `expect`, `unreachable`,
  `trap`, `offsetof`, `va_*`, `constant_p`, `types_compatible_p`, `choose_expr`, `prefetch`, `ffs`, `parity`,
  `clrsb`, `signbit`, `isinf`, `isnan`, `alloca`, `{add,sub,mul}_overflow` and their `_p` forms (through the
  library helper in `libc/overlay/src/overflow.c`), and `frame_address(0)` (the shadow stack pointer).
- The library builtins (`__builtin_memcmp`, `strlen`, `printf`, `abort`, …) call the library's function.
- The specializer's annotations, which `<ctk/specialize.h>` names `ctk_specialize_on(x)`, `ctk_assume_constant(p, n)`
  and `ctk_assume_private(p, n)` (empty under other compilers): `__builtin_ctk_specialize_on`,
  `__builtin_ctk_assume_constant`, `__builtin_ctk_assume_private`. See "After the lowering" in
  [internals.md](internals.md).

## The preprocessor

All of C11 6.10, by Prosser's algorithm with hide sets: placemarkers for empty arguments, `#` and `##`, variadic
macros, `#if` in 64-bit arithmetic, `#include` with `"…"` and `<…>`, `#include_next`, `#line` and `_Pragma`. GNU's
`, ## __VA_ARGS__`, `__COUNTER__`, `__has_include` and its relatives, and clang's predefined macros for wasm32
(`__SIZE_TYPE__`, `__INT64_TYPE__`, `__FLT_MAX__`, …), so that headers written for clang work. `__GNUC__` is not
defined.

## setjmp and longjmp

`setjmp` is accepted where it is evaluated before the rest of its statement: the places C11 7.13.1.1 allows (the
whole controlling expression, compared with a constant, negated, or a whole expression statement), and also
`x = setjmp(b)`, `f(setjmp(b))`, and after a comma whose left operand comes first (`(f(), setjmp(b))`, MicroPython's
`nlr_push`: the left operand runs once, before the setjmp). It is refused after `&&` or `||`, in an arm of `?:`, in a
statement expression, and twice in one statement. Non-volatile locals of the function that called `setjmp` keep
their latest values after a `longjmp` (C leaves them indeterminate). How it works:
[internals](internals.md#setjmp-and-longjmp).

## Refused

Each of these is an error at its line and column:

- complex integer types;
- inline assembly, except an empty template, a compiler barrier, and wasi-libc's read of `__stack_pointer`;
- computed `goto` (label values), nested functions, local labels (`__label__`);
- the GCC attributes that change what a program means: `vector_size` (GCC's vector types), `mode` other than the
  integer modes above, `scalar_storage_order`, `cleanup`, `destructor`, `transparent_union`;
- variable length arrays as struct members (clang refuses them too) and as parameters;
- GNU's `__real__` and `__imag__` operators, casts to a union, and `__alignof__` of a function;
- `_Generic` choosing between pointer types that differ only in the qualifiers of what they point to (since `const`
  is not part of a type), and `__builtin_types_compatible_p` on such types.

## Where ctk-c differs from clang

- `long double` is `double`, so `printf`'s `%Lf` and `strtold` work at double precision.
- A struct of one scalar is passed by pointer, like any other struct (clang passes the scalar), and a struct passed
  through `...` is copied by value. ctk-c and clang objects cannot be linked together.
- Float-to-integer conversions use the saturating instructions (`trunc_sat`); clang, without that feature, emits a
  range check. C leaves an out-of-range conversion undefined either way.
- Bit-fields of types wider than `int` compute in their declared type: `unsigned long long : 40` arithmetic is 64-bit
  (GCC computes in the bit-field's width; clang computes as ctk-c does).
- A call through a function pointer of the wrong type traps (`call_indirect` checks the signature), where native code
  often survives it.
- With `-fwrapv`, signed arithmetic wraps; with GCC's `-fwrapv-pointer`, pointer arithmetic wraps. Without them, ctk-c
  tells mid that overflow does not happen ([facts](internals.md#facts)).
- With `-fgc-roots[=F,G]`, the values live across every call that may reach a collector `F` are also stored into the
  caller's frame on the shadow stack, for a conservative GC that scans it ([GC roots](internals.md#gc-roots--fgc-roots)).
