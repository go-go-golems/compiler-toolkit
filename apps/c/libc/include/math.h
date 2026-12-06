/* math.h — ctk-c's C library. sqrt, fabs, floor, ceil, trunc, rint, nearbyint, fmin, fmax and copysign are wasm
   instructions (the function-like macros below use them directly; the functions exist too). The rest is computed in
   C, see libc/src/math.c for the accuracy of each. long double is double. */
#ifndef __CTK_MATH_H
#define __CTK_MATH_H

typedef float float_t;
typedef double double_t;

#define HUGE_VAL (__builtin_huge_val())
#define HUGE_VALF (__builtin_huge_valf())
#define HUGE_VALL (__builtin_huge_val())
#define INFINITY (__builtin_inff())
#define NAN (__builtin_nanf(""))
#define M_E 2.71828182845904523536
#define M_LOG2E 1.44269504088896340736
#define M_LOG10E 0.434294481903251827651
#define M_LN2 0.693147180559945309417
#define M_LN10 2.30258509299404568402
#define M_PI 3.14159265358979323846
#define M_PI_2 1.57079632679489661923
#define M_PI_4 0.785398163397448309616
#define M_1_PI 0.318309886183790671538
#define M_2_PI 0.636619772367581343076
#define M_2_SQRTPI 1.12837916709551257390
#define M_SQRT2 1.41421356237309504880
#define M_SQRT1_2 0.707106781186547524401

#define FP_NAN 0
#define FP_INFINITE 1
#define FP_ZERO 2
#define FP_SUBNORMAL 3
#define FP_NORMAL 4
#define MATH_ERRNO 1
#define MATH_ERREXCEPT 2
#define math_errhandling MATH_ERRNO

int __fpclassify(double x);
int __fpclassifyf(float x);
int __signbit(double x);
int __signbitf(float x);
#define fpclassify(x) _Generic((x), float: __fpclassifyf, default: __fpclassify)(x)
#define signbit(x) _Generic((x), float: __signbitf, default: __signbit)(x)
#define isnan(x) (fpclassify(x) == FP_NAN)
#define isinf(x) (fpclassify(x) == FP_INFINITE)
#define isfinite(x) (fpclassify(x) > FP_INFINITE)
#define isnormal(x) (fpclassify(x) == FP_NORMAL)
#define isunordered(a, b) (isnan(a) || isnan(b))
#define isgreater(a, b) (!isunordered(a, b) && (a) > (b))
#define isgreaterequal(a, b) (!isunordered(a, b) && (a) >= (b))
#define isless(a, b) (!isunordered(a, b) && (a) < (b))
#define islessequal(a, b) (!isunordered(a, b) && (a) <= (b))
#define islessgreater(a, b) (!isunordered(a, b) && ((a) < (b) || (a) > (b)))

double sqrt(double x);
double fabs(double x);
double floor(double x);
double ceil(double x);
double trunc(double x);
double rint(double x);
double nearbyint(double x);
double round(double x);
long lround(double x);
long long llround(double x);
long lrint(double x);
long long llrint(double x);
double fmin(double a, double b);
double fmax(double a, double b);
double fdim(double a, double b);
double copysign(double a, double b);
double fma(double a, double b, double c);
double nan(const char *tag);

float sqrtf(float x);
float fabsf(float x);
float floorf(float x);
float ceilf(float x);
float truncf(float x);
float rintf(float x);
float roundf(float x);
float fminf(float a, float b);
float fmaxf(float a, float b);
float copysignf(float a, float b);

double exp(double x);
double exp2(double x);
double expm1(double x);
double log(double x);
double log2(double x);
double log10(double x);
double log1p(double x);
double pow(double x, double y);
double cbrt(double x);
double hypot(double x, double y);
double sin(double x);
double cos(double x);
double tan(double x);
double asin(double x);
double acos(double x);
double atan(double x);
double atan2(double y, double x);
double sinh(double x);
double cosh(double x);
double tanh(double x);
double asinh(double x);
double acosh(double x);
double atanh(double x);
double fmod(double x, double y);
double remainder(double x, double y);
double frexp(double x, int *e);
double ldexp(double x, int e);
double scalbn(double x, int e);
double modf(double x, double *ip);
int ilogb(double x);
double logb(double x);
double nextafter(double x, double y);

float expf(float x);
float logf(float x);
float powf(float x, float y);
float sinf(float x);
float cosf(float x);
float tanf(float x);
float atanf(float x);
float atan2f(float y, float x);
float fmodf(float x, float y);
float frexpf(float x, int *e);
float ldexpf(float x, int e);
float modff(float x, float *ip);

#ifdef __ctk_c__
long double fabsl(long double x);
long double sqrtl(long double x);
long double floorl(long double x);
long double ceill(long double x);
long double copysignl(long double a, long double b);
#endif

#define sqrt(x) __builtin_sqrt(x)
#define fabs(x) __builtin_fabs(x)
#define floor(x) __builtin_floor(x)
#define ceil(x) __builtin_ceil(x)
#define trunc(x) __builtin_trunc(x)
#define sqrtf(x) __builtin_sqrtf(x)
#define fabsf(x) __builtin_fabsf(x)
#endif
