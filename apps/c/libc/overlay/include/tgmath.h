/* tgmath.h — ctk-c's wrapper around musl's (libc/overlay, which comes before wasi-libc's headers). musl's macros give
   a type-generic call its C11 type (sqrt(2.0f) a float, pow(2.0, 0.5) a double) only `#ifdef __GNUC__`: they cast the
   result to a type chosen with __typeof__ and the type of `0 ? (T *)0 : (void *)!(c)` (a null pointer constant takes
   the other operand's type). ctk-c has both, but does not claim to be GCC; without the casts every call would have the
   type the ?: chain converts to, long double _Complex (a double _Complex here). So musl's header is read with
   __GNUC__ defined, and only while it is read: math.h and complex.h come first, as they are for every other header.
   (CTK-018: libc-test's functional/tgmath.c.) */
#ifndef _CTK_TGMATH_H
#define _CTK_TGMATH_H
#include <math.h>
#include <complex.h>
#ifndef __GNUC__
#define __GNUC__ 4
#define _CTK_TGMATH_GNUC
#endif
#include_next <tgmath.h>
#ifdef _CTK_TGMATH_GNUC
#undef __GNUC__
#undef _CTK_TGMATH_GNUC
#endif
#endif
