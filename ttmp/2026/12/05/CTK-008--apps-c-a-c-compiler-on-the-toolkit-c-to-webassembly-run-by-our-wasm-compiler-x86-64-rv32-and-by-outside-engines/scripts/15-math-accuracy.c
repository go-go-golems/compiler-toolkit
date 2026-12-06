/* 15-math-accuracy.c — the accuracy of ctk-c's math library, measured against long double references.

   Built two ways from this one file (15-math-accuracy.ts does both):
   - by ctk-c with its C library (OURS): computes each function on a fixed set of arguments and prints one line per
     result, "function index x y result" (each double's bits in hex);
   - by gcc against glibc (REF): reads those lines and compares ours and glibc's double result on the same arguments
     (they are read, not recomputed: the generator uses exp2, whose last bit may differ between the libraries) with the function computed in x87 long double (64-bit significands,
     about 2^-11 ulp of a double), in ulps of the double result; prints a table: per function the largest and mean
     error of ours and of glibc, and how often ours is the correctly rounded double (as far as the reference tells).

   Arguments: N per function, from distributions that cover each function's domain (uniform near the interesting
   region, log-uniform across the exponent range). */
#include <math.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

#define N 4000

static unsigned long long state;
static unsigned long long next(void) {
  state ^= state << 13;
  state ^= state >> 7;
  state ^= state << 17;
  return state;
}
/* uniform in [0, 1) */
static double unif(void) { return (double)(next() >> 11) * 0x1p-53; }
static double between(double a, double b) { return a + (b - a) * unif(); }
/* log-uniform magnitude between 2^lo and 2^hi */
static double logu(double lo, double hi) { return exp2(between(lo, hi)); }
static double sign(double x) { return next() & 1 ? -x : x; }

/* the arguments of function f's i-th case (y for two-argument functions) */
static void args(int f, int i, double *x, double *y) {
  state = 0x9e3779b97f4a7c15ull * (unsigned long long)(f * 100003 + i + 1);
  next();
  int half = i < N / 2;
  *y = 0;
  switch (f) {
  case 0: *x = half ? between(-1, 1) : between(-745, 709); break;                    /* exp */
  case 1: *x = half ? between(-1, 1) : between(-1074, 1023); break;                  /* exp2 */
  case 2: *x = half ? between(-1, 1) : between(-40, 709); break;                     /* expm1 */
  case 3: case 4: case 5: *x = half ? between(0.5, 2) : logu(-1074, 1023); break;   /* log, log2, log10 */
  case 6: *x = half ? between(-0.999, 1) : logu(-60, 1000); break;                  /* log1p */
  case 7: *x = logu(-30, 30); *y = between(-30, 30); break;                         /* pow */
  case 8: *x = sign(logu(-1074, 1023)); break;                                       /* cbrt */
  case 9: *x = sign(logu(-500, 500)); *y = sign(*x * logu(-30, 30)); break;          /* hypot */
  case 10: case 11: case 12:                                                         /* sin, cos, tan */
    *x = i < N / 2 ? between(-10, 10) : i < 3 * N / 4 ? between(-1e6, 1e6) : sign(logu(20, 1000));
    break;
  case 13: case 14: *x = between(-1, 1); break;                                      /* asin, acos */
  case 15: *x = sign(logu(-60, 60)); break;                                          /* atan */
  case 16: *x = sign(logu(-30, 30)); *y = sign(logu(-30, 30)); break;               /* atan2 (y, x) */
  case 17: case 18: *x = half ? between(-2, 2) : between(-709, 709); break;          /* sinh, cosh */
  case 19: *x = between(-20, 20); break;                                             /* tanh */
  case 20: *x = sign(logu(-60, 1000)); break;                                        /* asinh */
  case 21: *x = half ? between(1, 2) : 1 + logu(-60, 1000); break;                  /* acosh */
  case 22: *x = between(-0.9999, 0.9999); break;                                     /* atanh */
  }
}
static const char *const names[] = {
  "exp", "exp2", "expm1", "log", "log2", "log10", "log1p", "pow", "cbrt", "hypot", "sin", "cos", "tan", "asin", "acos",
  "atan", "atan2", "sinh", "cosh", "tanh", "asinh", "acosh", "atanh",
};
#define NF (int)(sizeof names / sizeof names[0])

static double call(int f, double x, double y) {
  switch (f) {
  case 0: return exp(x);
  case 1: return exp2(x);
  case 2: return expm1(x);
  case 3: return log(x);
  case 4: return log2(x);
  case 5: return log10(x);
  case 6: return log1p(x);
  case 7: return pow(x, y);
  case 8: return cbrt(x);
  case 9: return hypot(x, y);
  case 10: return sin(x);
  case 11: return cos(x);
  case 12: return tan(x);
  case 13: return asin(x);
  case 14: return acos(x);
  case 15: return atan(x);
  case 16: return atan2(y, x);
  case 17: return sinh(x);
  case 18: return cosh(x);
  case 19: return tanh(x);
  case 20: return asinh(x);
  case 21: return acosh(x);
  default: return atanh(x);
  }
}

#ifndef REF
int main(void) {
  for (int f = 0; f < NF; f++)
    for (int i = 0; i < N; i++) {
      double x, y, r;
      args(f, i, &x, &y);
      r = call(f, x, y);
      unsigned long long b, bx, by;
      memcpy(&b, &r, 8);
      memcpy(&bx, &x, 8);
      memcpy(&by, &y, 8);
      printf("%s %d %016llx %016llx %016llx\n", names[f], i, bx, by, b);
    }
  return 0;
}
#else
static long double callL(int f, long double x, long double y) {
  switch (f) {
  case 0: return expl(x);
  case 1: return exp2l(x);
  case 2: return expm1l(x);
  case 3: return logl(x);
  case 4: return log2l(x);
  case 5: return log10l(x);
  case 6: return log1pl(x);
  case 7: return powl(x, y);
  case 8: return cbrtl(x);
  case 9: return hypotl(x, y);
  case 10: return sinl(x);
  case 11: return cosl(x);
  case 12: return tanl(x);
  case 13: return asinl(x);
  case 14: return acosl(x);
  case 15: return atanl(x);
  case 16: return atan2l(y, x);
  case 17: return sinhl(x);
  case 18: return coshl(x);
  case 19: return tanhl(x);
  case 20: return asinhl(x);
  case 21: return acoshl(x);
  default: return atanhl(x);
  }
}
/* the error of d against the reference, in ulps of the double nearest the reference; -1 when they disagree on a
   non-finite value */
static double ulps(double d, long double ref) {
  double r = (double)ref;
  if (!isfinite(r)) return d == r || (isnan(d) && isnan(r)) ? 0 : -1;
  if (!isfinite(d)) return -1;
  int e;
  frexpl(ref, &e);
  long double ulp = ldexpl(1, e - 53 < -1074 ? -1074 : e - 53);
  return (double)(fabsl((long double)d - ref) / ulp);
}
int main(void) {
  static double maxo[NF], sumo[NF], maxg[NF], sumg[NF];
  static int cnt[NF], exact[NF], bad[NF];
  static double wx[NF], wy[NF], wo[NF];
  static long double wr[NF];
  char name[32];
  int i;
  unsigned long long b, bx, by;
  while (scanf("%31s %d %llx %llx %llx", name, &i, &bx, &by, &b) == 5) {
    int f = 0;
    while (f < NF && strcmp(names[f], name)) f++;
    if (f == NF) return 2;
    double x, y, ours;
    memcpy(&x, &bx, 8);
    memcpy(&y, &by, 8);
    memcpy(&ours, &b, 8);
    long double ref = callL(f, x, y);
    double eo = ulps(ours, ref), eg = ulps(call(f, x, y), ref);
    cnt[f]++;
    if (eo < 0) {
      bad[f]++;
      continue;
    }
    if (ours == (double)ref) exact[f]++;
    if (eo > maxo[f]) {
      maxo[f] = eo;
      wx[f] = x, wy[f] = y, wo[f] = ours, wr[f] = ref;
    }
    sumo[f] += eo;
    if (eg > maxg[f]) maxg[f] = eg;
    if (eg >= 0) sumg[f] += eg;
  }
  printf("| function | cases | ctk-c max ulp | ctk-c mean ulp | correctly rounded | glibc max ulp | glibc mean ulp |\n");
  printf("|---|---|---|---|---|---|---|\n");
  for (int f = 0; f < NF; f++)
    printf("| %s | %d | %.3f | %.4f | %.1f%% | %.3f | %.4f |%s\n", names[f], cnt[f], maxo[f], sumo[f] / cnt[f],
           100.0 * exact[f] / cnt[f], maxg[f], sumg[f] / cnt[f], bad[f] ? " (non-finite mismatches)" : "");
  printf("\nthe largest error of each function: %s(x[, y]) = ctk-c's result, the reference\n", "f");
  for (int f = 0; f < NF; f++)
    printf("  %s(%a, %a) = %a, %.21Lg\n", names[f], wx[f], wy[f], wo[f], wr[f]);
  for (int f = 0; f < NF; f++)
    if (bad[f]) printf("%s: %d results where ctk-c and the reference disagree on inf/nan\n", names[f], bad[f]);
  return 0;
}
#endif
