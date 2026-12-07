/* math.h — a declarations-only header of chibicc's port (CTK-023), for x86-64 Linux (LP64), chibicc's target: what
   chibicc's tests and its own sources use, so that no run reads the host's /usr/include. */
#ifndef CTK_SYS_MATH_H
#define CTK_SYS_MATH_H
double fabs(double x);
long double fabsl(long double x);
long double frexpl(long double x, int *e);
long double ldexpl(long double x, int e);
int __signbitl(long double x);
int __isinfl(long double x);
#define signbit(x) __signbitl(x)
#define isnan(x) ((x) != (x))
#define isinf(x) __isinfl(x)
#endif
