/* math.c — math.h. sqrt, fabs, floor, ceil, trunc, rint, nearbyint, fmin, fmax and copysign are single wasm
 * instructions (exact, or correctly rounded). The rest is computed here in double precision, using double-double
 * arithmetic (pairs hi + lo, with Dekker's exact products) where the last bits matter. The accuracy below was
 * measured against x87 long double references on 4000 arguments per function spread over its domain (the ticket's
 * scripts/15-math-accuracy.ts, which prints the full table and glibc's figures beside them): the largest error in
 * units in the last place, and the share of results that are correctly rounded.
 *
 *   exp 0.53 ulp (99.8%), exp2 0.51 (99.7%), expm1 0.57 (99.5%), pow 0.52 (99.8%; exact when the result is
 *   representable, e.g. pow(10, 2) == 100), log, log2, log10 and cbrt 0.50 (100%), log1p 1.5 (86%)
 *   sin 0.68 (98.7%), cos 0.62 (98.1%): Cody-Waite reduction with a 4-part pi/2 below 2^20, Payne-Hanek with 1280
 *   bits of 2/pi above (any finite argument); tan 1.9 (68%)
 *   atan 1.1 (99%), atan2 1.1 (83%), asin 2.8 (62%), acos 2.1 (81%)
 *   sinh 1.3 (93%), cosh 0.98 (92%), tanh 1.4 (96%), asinh 1.4 (82%), acosh 2.1 (74%), atanh 2.2 (72%),
 *   hypot 0.83 (89%)
 *   fmod, remainder, frexp, ldexp, modf, scalbn, nextafter: exact
 *   fma: not fused in one rounding: an exact product (Dekker) plus one addition
 *   float versions: the double function, rounded to float
 *
 * Polynomials are truncated Taylor series whose coefficients are 1/n! or 1/n, written as divisions the compiler
 * folds, so no coefficient table is copied from anywhere. Split constants (ln 2, pi/2, …) were computed exactly with
 * arbitrary-precision decimal arithmetic.
 */
#include <errno.h>
#include <math.h>
#include <stdint.h>

#undef sqrt
#undef fabs
#undef floor
#undef ceil
#undef trunc
#undef sqrtf
#undef fabsf

typedef union {
  double d;
  uint64_t u;
} bits64;
static uint64_t B(double x) {
  bits64 b;
  b.d = x;
  return b.u;
}
static double D(uint64_t u) {
  bits64 b;
  b.u = u;
  return b.d;
}

/* ------------------------------------------------------------------ the wasm instructions */
double sqrt(double x) { return __builtin_sqrt(x); }
double fabs(double x) { return __builtin_fabs(x); }
double floor(double x) { return __builtin_floor(x); }
double ceil(double x) { return __builtin_ceil(x); }
double trunc(double x) { return __builtin_trunc(x); }
double rint(double x) { return __builtin_rint(x); }
double nearbyint(double x) { return __builtin_nearbyint(x); }
#ifdef __ctk_c__
/* wasm's min and max, once NaNs are out of the way (they return NaN, fmin and fmax the other operand) */
double fmin(double a, double b) { return a != a ? b : b != b ? a : __builtin_fmin(a, b); }
double fmax(double a, double b) { return a != a ? b : b != b ? a : __builtin_fmax(a, b); }
#else
/* other compilers (clang, when it compiles the library) may turn __builtin_fmax back into a call of fmax; -0 is
   below +0, as with wasm's instructions and in glibc */
double fmin(double a, double b) { return a != a ? b : b != b ? a : a == b ? (__builtin_signbit(a) ? a : b) : a < b ? a : b; }
double fmax(double a, double b) { return a != a ? b : b != b ? a : a == b ? (__builtin_signbit(a) ? b : a) : a > b ? a : b; }
#endif
double copysign(double a, double b) { return __builtin_copysign(a, b); }
float sqrtf(float x) { return __builtin_sqrtf(x); }
float fabsf(float x) { return __builtin_fabsf(x); }
float floorf(float x) { return __builtin_floorf(x); }
float ceilf(float x) { return __builtin_ceilf(x); }
float truncf(float x) { return __builtin_truncf(x); }
float rintf(float x) { return (float)__builtin_rint(x); }
float fminf(float a, float b) { return (float)fmin(a, b); }
float fmaxf(float a, float b) { return (float)fmax(a, b); }
float copysignf(float a, float b) { return (float)__builtin_copysign(a, b); }
#ifdef __ctk_c__
long double fabsl(long double x) { return __builtin_fabs(x); }
long double sqrtl(long double x) { return __builtin_sqrt(x); }
long double floorl(long double x) { return __builtin_floor(x); }
long double ceill(long double x) { return __builtin_ceil(x); }
long double copysignl(long double a, long double b) { return __builtin_copysign(a, b); }
#endif

double round(double x) {
  double r = __builtin_trunc(x);
  if (__builtin_fabs(x - r) >= 0.5) r += __builtin_copysign(1.0, x);
  return r;
}
float roundf(float x) { return (float)round(x); }
long lround(double x) { return (long)round(x); }
long long llround(double x) { return (long long)round(x); }
long lrint(double x) { return (long)__builtin_rint(x); }
long long llrint(double x) { return (long long)__builtin_rint(x); }
double fdim(double a, double b) { return a != a || b != b ? a + b : a > b ? a - b : 0; }
double nan(const char *tag) {
  (void)tag;
  return D(0x7ff8000000000000ull);
}

/* ------------------------------------------------------------------ classification and bits */
int __fpclassify(double x) {
  uint64_t u = B(x);
  int e = (int)((u >> 52) & 0x7ff);
  uint64_t f = u & ((1ull << 52) - 1);
  if (e == 0x7ff) return f ? FP_NAN : FP_INFINITE;
  if (e == 0) return f ? FP_SUBNORMAL : FP_ZERO;
  return FP_NORMAL;
}
int __fpclassifyf(float x) { return __fpclassify(x); }
int __signbit(double x) { return (int)(B(x) >> 63); }
int __signbitf(float x) { return (int)(B(x) >> 63); }

double scalbn(double x, int n) {
  if (n > 1023) {
    x *= 0x1p1023;
    n -= 1023;
    if (n > 1023) {
      x *= 0x1p1023;
      n -= 1023;
      if (n > 1023) n = 1023;
    }
  } else if (n < -1022) {
    /* in two steps that keep the significand whole until the last one (one rounding) */
    x *= 0x1p-1022 * 0x1p53;
    n += 1022 - 53;
    if (n < -1022) {
      x *= 0x1p-1022 * 0x1p53;
      n += 1022 - 53;
      if (n < -1022) n = -1022;
    }
  }
  return x * D((uint64_t)(0x3ff + n) << 52);
}
double ldexp(double x, int e) { return scalbn(x, e); }
float ldexpf(float x, int e) { return (float)scalbn(x, e); }

double frexp(double x, int *e) {
  uint64_t u = B(x);
  int be = (int)((u >> 52) & 0x7ff);
  if (be == 0) {
    if (x == 0) {
      *e = 0;
      return x;
    }
    x = frexp(x * 0x1p64, e);
    *e -= 64;
    return x;
  }
  if (be == 0x7ff) {
    *e = 0;
    return x;
  }
  *e = be - 1022;
  return D((u & 0x800fffffffffffffull) | 0x3fe0000000000000ull);
}
float frexpf(float x, int *e) { return (float)frexp(x, e); }

double modf(double x, double *ip) {
  double t = __builtin_trunc(x);
  *ip = t;
  if (__fpclassify(x) == FP_INFINITE) return __builtin_copysign(0.0, x);
  return __builtin_copysign(x - t, x);
}
float modff(float x, float *ip) {
  double i;
  float r = (float)modf(x, &i);
  *ip = (float)i;
  return r;
}

int ilogb(double x) {
  int c = __fpclassify(x);
  if (c == FP_ZERO || c == FP_NAN) return -2147483647 - 1;
  if (c == FP_INFINITE) return 2147483647;
  int e;
  frexp(x, &e);
  return e - 1;
}
double logb(double x) {
  int c = __fpclassify(x);
  if (c == FP_ZERO) return -1.0 / 0.0 * 1.0;
  if (c == FP_INFINITE) return __builtin_fabs(x);
  if (c == FP_NAN) return x;
  return (double)ilogb(x);
}

double nextafter(double x, double y) {
  if (x != x || y != y) return x + y;
  if (x == y) return y;
  if (x == 0) return __builtin_copysign(D(1), y);
  uint64_t u = B(x);
  if ((x < y) == (x > 0)) u++;
  else u--;
  return D(u);
}

/* fmod: exact, by shifting and subtracting the significands */
double fmod(double x, double y) {
  uint64_t ux = B(x), uy = B(y);
  int ex = (int)((ux >> 52) & 0x7ff), ey = (int)((uy >> 52) & 0x7ff);
  uint64_t sx = ux & (1ull << 63);
  if (y == 0 || ex == 0x7ff || y != y) {
    if (y == 0 || ex == 0x7ff) errno = EDOM;
    return (x * y) / (x * y);
  }
  if (__builtin_fabs(x) < __builtin_fabs(y)) return x;
  uint64_t mx = ux & ((1ull << 52) - 1), my = uy & ((1ull << 52) - 1);
  if (ex) mx |= 1ull << 52;
  else {
    ex = 1;
    while (!(mx >> 52)) {
      mx <<= 1;
      ex--;
    }
  }
  if (ey) my |= 1ull << 52;
  else {
    ey = 1;
    while (!(my >> 52)) {
      my <<= 1;
      ey--;
    }
  }
  for (; ex > ey; ex--) {
    if (mx >= my) mx -= my;
    mx <<= 1;
  }
  if (mx >= my) mx -= my;
  if (!mx) return D(sx);
  while (!(mx >> 52)) {
    mx <<= 1;
    ey--;
  }
  if (ey > 0) return D(sx | ((uint64_t)ey << 52) | (mx & ((1ull << 52) - 1)));
  return D(sx | (mx >> (1 - ey)));
}
float fmodf(float x, float y) { return (float)fmod(x, y); }

/* remainder: x - n*y with n the integer nearest x/y (ties to even), exactly. With r = fmod(x, 2|y|), x/|y| is an
   even integer plus |r|/|y| in [0, 2), so n's last part is 0, 1 or 2 by comparing |r| with |y|/2 and 3|y|/2 */
double remainder(double x, double y) {
  if (y == 0 || x != x || y != y || __fpclassify(x) == FP_INFINITE) return (x * y) / (x * y);
  double ay = __builtin_fabs(y);
  double a = __builtin_fabs(ay > 0x1p1022 ? x : fmod(x, 2 * ay));
  int big = ay >= 0x1p1021;
  /* a > ay/2, written so that neither side under- or overflows */
  if (big ? a > 0.5 * ay : 2 * a > ay) {
    a -= ay;
    if (big ? a >= 0.5 * ay : 2 * a >= ay) a -= ay;
  }
  return __signbit(x) ? -a : a;
}

/* ------------------------------------------------------------------ double-double */
typedef struct {
  double hi, lo;
} dd;

static dd two_sum(double a, double b) {
  double s = a + b, bb = s - a;
  return (dd){s, (a - (s - bb)) + (b - bb)};
}
static dd fast_sum(double a, double b) { /* |a| >= |b| */
  double s = a + b;
  return (dd){s, b - (s - a)};
}
static void split(double a, double *h, double *l) {
  double t = 134217729.0 * a; /* 2^27 + 1 */
  *h = t - (t - a);
  *l = a - *h;
}
static dd two_prod(double a, double b) {
  double p = a * b, ah, al, bh, bl;
  split(a, &ah, &al);
  split(b, &bh, &bl);
  return (dd){p, ((ah * bh - p) + ah * bl + al * bh) + al * bl};
}
static dd dd_add(dd a, dd b) {
  dd s = two_sum(a.hi, b.hi);
  s.lo += a.lo + b.lo;
  return fast_sum(s.hi, s.lo);
}
static dd dd_add_d(dd a, double b) {
  dd s = two_sum(a.hi, b);
  s.lo += a.lo;
  return fast_sum(s.hi, s.lo);
}
static dd dd_mul(dd a, dd b) {
  dd p = two_prod(a.hi, b.hi);
  p.lo += a.hi * b.lo + a.lo * b.hi;
  return fast_sum(p.hi, p.lo);
}
static dd dd_mul_d(dd a, double b) {
  dd p = two_prod(a.hi, b);
  p.lo += a.lo * b;
  return fast_sum(p.hi, p.lo);
}

static const dd LN2 = {0x1.62e42fefa39efp-1, 0x1.abc9e3b39803fp-56};
static const double LN2_HI = 0x1.62e42fee00000p-1; /* 32 significant bits: k * LN2_HI is exact for |k| < 2^21 */
static const double LN2_LO = 0x1.a39ef35793c76p-33;
static const dd LOG2E = {0x1.71547652b82fep+0, 0x1.777d0ffda0d24p-56};
static const dd LOG10E = {0x1.bcb7b1526e50ep-2, 0x1.95355baaafad3p-57};
static const dd PI = {0x1.921fb54442d18p+1, 0x1.1a62633145c07p-53};
static const dd PIO2 = {0x1.921fb54442d18p+0, 0x1.1a62633145c07p-54};
static const dd PIO4 = {0x1.921fb54442d18p-1, 0x1.1a62633145c07p-55};
static const dd ATAN_HALF = {0x1.dac670561bb4fp-2, 0x1.a2b7f222f65e2p-56};

/* Horner: c[0] + x (c[1] + x (c[2] + …)), n coefficients */
static double poly(double x, const double *c, int n) {
  double r = c[n - 1];
  for (int i = n - 2; i >= 0; i--) r = c[i] + x * r;
  return r;
}

/* the series' coefficients: 1/n! (exp), alternating 1/n! (sin, cos), 1/(2n+1) (log's atanh), alternating 1/(2n+1)
   (atan) */
static const double EXP3[11] = {1.0 / 6, 1.0 / 24, 1.0 / 120, 1.0 / 720, 1.0 / 5040, 1.0 / 40320, 1.0 / 362880,
                                1.0 / 3628800, 1.0 / 39916800, 1.0 / 479001600, 1.0 / 6227020800.0};
static const double SIN3[9] = {-1.0 / 6, 1.0 / 120, -1.0 / 5040, 1.0 / 362880, -1.0 / 39916800, 1.0 / 6227020800.0,
                               -1.0 / 1307674368000.0, 1.0 / 355687428096000.0, -1.0 / 121645100408832000.0};
static const double SINH3[10] = {1.0 / 6, 1.0 / 120, 1.0 / 5040, 1.0 / 362880, 1.0 / 39916800, 1.0 / 6227020800.0,
                                1.0 / 1307674368000.0, 1.0 / 355687428096000.0, 1.0 / 121645100408832000.0,
                                1.0 / 51090942171709440000.0};
static const double COS4[8] = {1.0 / 24, -1.0 / 720, 1.0 / 40320, -1.0 / 3628800, 1.0 / 479001600,
                               -1.0 / 87178291200.0, 1.0 / 20922789888000.0, -1.0 / 6402373705728000.0};
static const double ATANH5[10] = {1.0 / 5, 1.0 / 7, 1.0 / 9, 1.0 / 11, 1.0 / 13, 1.0 / 15, 1.0 / 17, 1.0 / 19, 1.0 / 21, 1.0 / 23};
static const double ATAN3[14] = {-1.0 / 3, 1.0 / 5, -1.0 / 7, 1.0 / 9, -1.0 / 11, 1.0 / 13, -1.0 / 15,
                                 1.0 / 17, -1.0 / 19, 1.0 / 21, -1.0 / 23, 1.0 / 25, -1.0 / 27, 1.0 / 29};

/* ------------------------------------------------------------------ exp and log */
/* e^(r + c) as a double-double, |r| <= 0.35, |c| tiny: 1 + r + r^2/2 exactly as double-double, the rest of the
   series in double */
static dd exp_core_dd(double r, double c) {
  double t = r * r * r * poly(r, EXP3, 11);
  dd h = two_prod(r, r);
  h.hi *= 0.5;
  h.lo *= 0.5;
  dd s = fast_sum(1.0, r);
  s = dd_add(s, h);
  return dd_add_d(s, t + c * (1 + r + 0.5 * r * r));
}

/* e^(r + c) * 2^k */
static double exp_core(double r, double c, int k) {
  dd s = exp_core_dd(r, c);
  double y = s.hi + s.lo;
  if (k > 1023) return y * 2.0 * D((uint64_t)(0x3ff + k - 1) << 52);
  if (k < -1021) return scalbn(y, k);
  return y * D((uint64_t)(0x3ff + k) << 52);
}

/* e^(z.hi + z.lo) for a double-double z (overflow and underflow handled) */
static double exp_dd(dd z) {
  if (z.hi != z.hi) return z.hi;
  if (z.hi > 709.782712893384) {
    errno = ERANGE;
    return 1.0 / 0.0 * 1.0;
  }
  if (z.hi < -745.1332191019412) {
    errno = ERANGE;
    return 0;
  }
  double kd = __builtin_rint(z.hi * LOG2E.hi);
  double r = z.hi - kd * LN2_HI; /* exact */
  dd rc = two_sum(r, z.lo - kd * LN2_LO);
  return exp_core(rc.hi, rc.lo, (int)kd);
}

double exp(double x) {
  if (x != x) return x;
  if (x == 1.0 / 0.0 * 1.0) return x;
  if (x == -1.0 / 0.0 * 1.0) return 0;
  return exp_dd((dd){x, 0});
}

double exp2(double x) {
  if (x != x) return x;
  if (x > 1024) return exp(x);
  if (x < -1080) return exp(-x * -1.0e10);
  double k = __builtin_rint(x), f = x - k; /* exact */
  dd z = dd_mul_d(LN2, f);
  return exp_core(z.hi, z.lo, 0) * (k > 1000 ? 0x1p1000 * D((uint64_t)(0x3ff + (int)k - 1000) << 52) : k < -1000 ? scalbn(1.0, (int)k) : D((uint64_t)(0x3ff + (int)k) << 52));
}

double expm1(double x) {
  if (x != x) return x;
  if (__builtin_fabs(x) < 0.35) {
    double x2 = x * x;
    double t = x * x2 * poly(x, EXP3, 11); /* (through x^13/13!: the first term left out is under 0.2 ulp) */
    dd h = two_prod(x, x);
    dd s = fast_sum(x, 0.5 * h.hi);
    s.lo += 0.5 * h.lo + t;
    return s.hi + s.lo;
  }
  if (x < -40) return -1;
  if (x > 700) return exp(x);
  /* e^x = s * 2^k as a double-double; s * 2^k - 1 with one rounding at the end */
  double kd = __builtin_rint(x * LOG2E.hi);
  double r = x - kd * LN2_HI; /* exact */
  dd rc = two_sum(r, -kd * LN2_LO);
  dd s = exp_core_dd(rc.hi, rc.lo);
  double sc = D((uint64_t)(0x3ff + (int)kd) << 52);
  dd y = two_sum(s.hi * sc, -1.0);
  return y.hi + (y.lo + s.lo * sc);
}

/* log of x > 0 (finite) as a double-double: x = m * 2^k with m in [sqrt(1/2), sqrt(2)), f = m - 1 (exact), and
   log(m) = 2 atanh(s) = 2s + 2s^3/3 + 2s^5 (1/5 + s^2/7 + …) with s = f / (2 + f) as a double-double */
static dd log_dd(double x) {
  int k = 0;
  uint64_t u = B(x);
  if (!(u >> 52)) {
    x *= 0x1p54;
    k = -54;
    u = B(x);
  }
  k += (int)(u >> 52) - 1023;
  double m = D((u & ((1ull << 52) - 1)) | 0x3ff0000000000000ull);
  if (m > 0x1.6a09e667f3bcdp+0) {
    m *= 0.5;
    k++;
  }
  double f = m - 1;
  double dh = 2 + f, dl = f - (dh - 2);
  double sh = f / dh;
  dd p = two_prod(sh, dh);
  double sl = (((f - p.hi) - p.lo) - sh * dl) / dh;
  /* s^3 */
  dd s2 = two_prod(sh, sh);
  s2.lo += 2 * sh * sl;
  dd s3 = dd_mul(s2, (dd){sh, sl});
  /* 2 s^3 / 3 */
  double th = 2 * s3.hi / 3;
  dd q = two_prod(th, 3);
  double tl = ((2 * s3.hi - q.hi) - q.lo + 2 * s3.lo) / 3;
  double z = sh * sh;
  double tail = 2 * sh * z * z * poly(z, ATANH5, 10);
  dd lm = fast_sum(2 * sh, 2 * sl);
  lm = dd_add(lm, (dd){th, tl});
  lm = dd_add_d(lm, tail);
  dd kl = {k * LN2_HI, k * LN2_LO};
  return dd_add(kl, lm);
}

static double log_special(double x, int *done) {
  *done = 1;
  if (x != x) return x;
  if (x < 0) {
    errno = EDOM;
    return D(0x7ff8000000000000ull);
  }
  if (x == 0) {
    errno = ERANGE;
    return -1.0 / 0.0 * 1.0;
  }
  if (x == 1.0 / 0.0 * 1.0) return x;
  *done = 0;
  return 0;
}

double log(double x) {
  int done;
  double r = log_special(x, &done);
  if (done) return r;
  dd l = log_dd(x);
  return l.hi + l.lo;
}
double log2(double x) {
  int done;
  double r = log_special(x, &done);
  if (done) return r;
  dd l = dd_mul(log_dd(x), LOG2E);
  return l.hi + l.lo;
}
double log10(double x) {
  int done;
  double r = log_special(x, &done);
  if (done) return r;
  dd l = dd_mul(log_dd(x), LOG10E);
  return l.hi + l.lo;
}
double log1p(double x) {
  if (x != x) return x;
  if (x < -1) {
    errno = EDOM;
    return D(0x7ff8000000000000ull);
  }
  if (x == -1) {
    errno = ERANGE;
    return -1.0 / 0.0 * 1.0;
  }
  if (__builtin_fabs(x) < 0x1p-54) return x;
  double u = 1 + x;
  if (u == 1) return x;
  /* log(u) * x / (u - 1): the rounding of 1 + x cancels out */
  dd l = log_dd(u);
  return (l.hi + l.lo) * (x / (u - 1));
}

/* is y an integer, and if so, is it odd */
static int int_kind(double y) {
  if (__builtin_trunc(y) != y) return 0;
  if (__builtin_fabs(y) >= 0x1p53) return 2; /* even */
  long long n = (long long)y;
  return n & 1 ? 1 : 2;
}

double pow(double x, double y) {
  if (y == 0) return 1;
  if (x == 1) return 1;
  if (x != x || y != y) return x + y;
  int yk = int_kind(y);
  double ax = __builtin_fabs(x);
  double inf = 1.0 / 0.0 * 1.0;
  if (y == inf || y == -inf) {
    if (ax == 1) return 1;
    return (ax > 1) == (y > 0) ? inf : 0;
  }
  if (x == 0) {
    if (y < 0) {
      errno = ERANGE;
      return yk == 1 ? __builtin_copysign(inf, x) : inf;
    }
    return yk == 1 ? x : 0;
  }
  if (ax == inf) {
    double r = y < 0 ? 0 : inf;
    return x < 0 && yk == 1 ? -r : r;
  }
  if (x < 0 && !yk) {
    errno = EDOM;
    return D(0x7ff8000000000000ull);
  }
  dd l = log_dd(ax);
  dd z = dd_mul_d(l, y);
  double r = exp_dd(z);
  return x < 0 && yk == 1 ? -r : r;
}

double cbrt(double x) {
  if (x == 0 || x != x || __fpclassify(x) == FP_INFINITE) return x;
  double ax = __builtin_fabs(x);
  int e;
  double m = frexp(ax, &e); /* ax = m * 2^e, m in [0.5, 1) */
  while (e % 3) {
    m *= 2;
    e--;
  }
  /* m in [0.5, 4): Newton from a linear guess */
  double y = 0.6 + 0.4 * m;
  for (int i = 0; i < 6; i++) y -= (y * y * y - m) / (3 * y * y);
  /* one correction with the residual m - y^3 computed exactly */
  dd y2 = two_prod(y, y);
  dd y3 = dd_mul_d(y2, y);
  double res = (m - y3.hi) - y3.lo;
  y += res / (3 * y * y);
  return __builtin_copysign(scalbn(y, e / 3), x);
}

double hypot(double x, double y) {
  double ax = __builtin_fabs(x), ay = __builtin_fabs(y);
  double inf = 1.0 / 0.0 * 1.0;
  if (ax == inf || ay == inf) return inf;
  if (ax != ax || ay != ay) return ax + ay;
  if (ax < ay) {
    double t = ax;
    ax = ay;
    ay = t;
  }
  if (ax == 0) return 0;
  int e;
  frexp(ax, &e);
  double a = scalbn(ax, -e), b = scalbn(ay, -e);
  dd s = dd_add(two_prod(a, a), two_prod(b, b));
  double r = __builtin_sqrt(s.hi);
  r += (s.hi - r * r + s.lo) / (2 * r);
  return scalbn(r, e);
}

/* ------------------------------------------------------------------ trigonometry */
static const double PIO2_1 = 0x1.921fb54400000p+0, PIO2_2 = 0x1.0b4611a600000p-34, PIO2_3 = 0x1.3198a2e000000p-69,
                    PIO2_4 = 0x1.b839a252049c1p-104;

/* the bits of 2/pi after the binary point, 32 to a word: word k holds bits 32k+1 … 32k+32. Computed exactly with
   integer arithmetic (pi by Machin's formula to 1700 bits, checked against the Gauss-Legendre iteration). */
static const uint32_t TWO_OVER_PI[40] = {
    0xa2f9836e, 0x4e441529, 0xfc2757d1, 0xf534ddc0, 0xdb629599, 0x3c439041,
    0xfe5163ab, 0xdebbc561, 0xb7246e3a, 0x424dd2e0, 0x06492eea, 0x09d1921c,
    0xfe1deb1c, 0xb129a73e, 0xe88235f5, 0x2ebb4484, 0xe99c7026, 0xb45f7e41,
    0x3991d639, 0x835339f4, 0x9c845f8b, 0xbdf9283b, 0x1ff897ff, 0xde05980f,
    0xef2f118b, 0x5a0a6d1f, 0x6d367ecf, 0x27cb09b7, 0x4f463f66, 0x9e5fea2d,
    0x7527bac7, 0xebe5f17b, 0x3d0739f7, 0x8a5292ea, 0x6bfb5fb1, 0x1f8d5d08,
    0x56033046, 0xfc7b6bab, 0xf0cfbc20, 0x9af4361d,
};

/* 32 bits of 2/pi from bit i (i >= 1) on */
static uint32_t two_over_pi32(int i) {
  int w = (i - 1) / 32, b = (i - 1) % 32;
  uint64_t two = (uint64_t)TWO_OVER_PI[w] << 32 | TWO_OVER_PI[w + 1];
  return (uint32_t)(two >> (32 - b));
}

/* 64 bits of the 256-bit integer P (8 words, least significant first) from bit pos on (bits below 0 are 0) */
static uint64_t pbits(const uint32_t *P, int pos) {
  uint64_t r = 0;
  for (int k = 63; k >= 0; k--) {
    int b = pos + k;
    r = r << 1 | (b >= 0 && b < 256 ? (P[b / 32] >> (b % 32)) & 1 : 0);
  }
  return r;
}

/* Payne-Hanek: |x| = m * 2^e (m < 2^53), and x * 2/pi = m * sum(b_i 2^(e-i)) over the bits b_i of 2/pi. The terms
   with e - i >= 2 are multiples of 4 and do not change the quadrant or the remainder, so only the bits from
   s = max(1, e - 1) on are needed: 192 of them, times m, give the quadrant and at least 128 significant bits of the
   fraction (the closest a double comes to a multiple of pi/2 is about 2^-61 times its size) */
static int reduce_big(double x, dd *r) {
  uint64_t u = B(x);
  uint64_t m = (u & ((1ull << 52) - 1)) | 1ull << 52;
  int e = (int)((u >> 52) & 0x7ff) - 1075;
  int s = e - 1 > 1 ? e - 1 : 1;
  uint32_t W[6], P[8] = {0, 0, 0, 0, 0, 0, 0, 0};
  for (int k = 0; k < 6; k++) W[5 - k] = two_over_pi32(s + 32 * k); /* least significant first */
  uint32_t mw[2] = {(uint32_t)m, (uint32_t)(m >> 32)};
  for (int i = 0; i < 6; i++) {
    uint64_t c = 0;
    for (int j = 0; j < 2; j++) {
      uint64_t t = (uint64_t)W[i] * mw[j] + P[i + j] + c;
      P[i + j] = (uint32_t)t;
      c = t >> 32;
    }
    P[i + 2] = (uint32_t)c;
  }
  /* x * 2/pi = P * 2^(e - s - 191) mod 4: F fraction bits */
  int F = s + 191 - e;
  int n = (int)((pbits(P, F) & 3));
  int neg = 0;
  if ((P[(F - 1) / 32] >> ((F - 1) % 32)) & 1) {
    /* the fraction is 1/2 or more: take 1 - fraction, in the next quadrant, negated */
    uint64_t borrow = 0;
    for (int k = 0; k < 8; k++) {
      uint64_t t = (uint64_t)0 - P[k] - borrow;
      P[k] = (uint32_t)t;
      borrow = (t >> 32) & 1;
    }
    n++;
    neg = 1;
  }
  /* clear the integer bits, find the fraction's top bit */
  for (int b = F; b < 256; b++) P[b / 32] &= ~(1u << (b % 32));
  int t = F - 1;
  while (t >= 0 && !((P[t / 32] >> (t % 32)) & 1)) t--;
  if (t < 0) {
    *r = (dd){0, 0};
    return n & 3;
  }
  uint64_t a = pbits(P, t - 63), c = pbits(P, t - 127);
  double hi = (double)(a >> 11) * scalbn(1.0, t - 52 - F);
  double lo = (double)(a & 0x7ff) * scalbn(1.0, t - 63 - F) + (double)c * scalbn(1.0, t - 127 - F);
  dd f = fast_sum(hi, lo);
  dd y = dd_mul(f, PIO2);
  if (neg) y = (dd){-y.hi, -y.lo};
  if (x < 0) {
    y = (dd){-y.hi, -y.lo};
    n = -n;
  }
  *r = y;
  return n & 3;
}

/* x = n * pi/2 + (r.hi + r.lo), |r| <= pi/4 (about) */
static int reduce(double x, dd *r) {
  if (__builtin_fabs(x) <= PIO4.hi) {
    *r = (dd){x, 0};
    return 0;
  }
  if (__builtin_fabs(x) >= 0x1p20) return reduce_big(x, r);
  double n = __builtin_rint(x * 0x1.45f306dc9c883p-1); /* 2/pi */
  double a = x - n * PIO2_1;                          /* exact while |n| < 2^20 */
  double b = n * PIO2_2;
  dd t = two_sum(a, -b);
  double c = n * PIO2_3;
  dd u = two_sum(t.hi, -c);
  u.lo += t.lo - n * PIO2_4;
  *r = fast_sum(u.hi, u.lo);
  return (int)((long long)n & 3);
}

/* sin(r + c), |r| <= pi/4 */
static double sin_core(double r, double c) {
  double z = r * r;
  double p = z * poly(z, SIN3, 9);
  return r + (r * p + c * (1 - 0.5 * z));
}
/* cos(r + c), |r| <= pi/4: 1 - r^2/2 as a double-double */
static double cos_core(double r, double c) {
  double z = r * r;
  double p = z * z * poly(z, COS4, 8);
  dd h = two_prod(r, r);
  dd s = two_sum(1.0, -0.5 * h.hi);
  s.lo += -0.5 * h.lo + p - c * r;
  return s.hi + s.lo;
}

double sin(double x) {
  if (x != x) return x;
  if (__fpclassify(x) == FP_INFINITE) {
    errno = EDOM;
    return D(0x7ff8000000000000ull);
  }
  if (__builtin_fabs(x) < 0x1p-27) return x;
  dd r;
  int n = reduce(x, &r);
  switch (n) {
  case 0: return sin_core(r.hi, r.lo);
  case 1: return cos_core(r.hi, r.lo);
  case 2: return -sin_core(r.hi, r.lo);
  default: return -cos_core(r.hi, r.lo);
  }
}

double cos(double x) {
  if (x != x) return x;
  if (__fpclassify(x) == FP_INFINITE) {
    errno = EDOM;
    return D(0x7ff8000000000000ull);
  }
  dd r;
  int n = reduce(x, &r);
  switch (n) {
  case 0: return cos_core(r.hi, r.lo);
  case 1: return -sin_core(r.hi, r.lo);
  case 2: return -cos_core(r.hi, r.lo);
  default: return sin_core(r.hi, r.lo);
  }
}

double tan(double x) {
  if (x != x) return x;
  if (__fpclassify(x) == FP_INFINITE) {
    errno = EDOM;
    return D(0x7ff8000000000000ull);
  }
  if (__builtin_fabs(x) < 0x1p-27) return x;
  dd r;
  int n = reduce(x, &r);
  double s = sin_core(r.hi, r.lo), c = cos_core(r.hi, r.lo);
  return n & 1 ? -c / s : s / c;
}

/* atan(t), 0 <= t <= 1 */
static double atan_core(double t) {
  dd base = {0, 0};
  double u = t;
  if (t > 0.75) {
    base = PIO4;
    u = (t - 1) / (t + 1);
  } else if (t > 0.25) {
    base = ATAN_HALF;
    u = (t - 0.5) / (1 + 0.5 * t);
  }
  double z = u * u;
  double p = z * poly(z, ATAN3, 14);
  return base.hi + (u + (u * p + base.lo));
}

double atan(double x) {
  if (x != x) return x;
  double ax = __builtin_fabs(x);
  double r;
  if (ax <= 1) r = atan_core(ax);
  else if (ax > 0x1p60) r = PIO2.hi;
  else {
    double t = atan_core(1 / ax);
    r = PIO2.hi + (PIO2.lo - t);
  }
  return __builtin_copysign(r, x);
}

double atan2(double y, double x) {
  if (x != x || y != y) return x + y;
  double inf = 1.0 / 0.0 * 1.0;
  int sx = __signbit(x), sy = __signbit(y);
  double ax = __builtin_fabs(x), ay = __builtin_fabs(y);
  double r;
  if (ay == 0) r = sx ? PI.hi : 0;
  else if (ax == 0) r = PIO2.hi;
  else if (ax == inf && ay == inf) r = sx ? 3 * PIO4.hi : PIO4.hi;
  else if (ax == inf) r = sx ? PI.hi : 0;
  else if (ay == inf) r = PIO2.hi;
  else {
    double t;
    if (ay <= ax) {
      double q = ay / ax;
      t = q == 0 ? 0 : atan_core(q);
    } else {
      double q = ax / ay;
      t = PIO2.hi + (PIO2.lo - (q == 0 ? 0 : atan_core(q)));
    }
    r = sx ? PI.hi + (PI.lo - t) : t;
  }
  return sy ? -r : r;
}

double asin(double x) {
  if (x != x) return x;
  double ax = __builtin_fabs(x);
  if (ax > 1) {
    errno = EDOM;
    return D(0x7ff8000000000000ull);
  }
  double r;
  if (ax <= 0.5) r = atan2(ax, __builtin_sqrt((1 - ax) * (1 + ax)));
  else {
    double s = __builtin_sqrt((1 - ax) * 0.5);
    double a = atan2(s, __builtin_sqrt((1 - s) * (1 + s)));
    r = PIO2.hi + (PIO2.lo - 2 * a);
  }
  return __builtin_copysign(r, x);
}

double acos(double x) {
  if (x != x) return x;
  double ax = __builtin_fabs(x);
  if (ax > 1) {
    errno = EDOM;
    return D(0x7ff8000000000000ull);
  }
  if (ax <= 0.5) return PIO2.hi + (PIO2.lo - asin(x));
  double s = __builtin_sqrt((1 - ax) * 0.5);
  double a = 2 * atan2(s, __builtin_sqrt((1 - s) * (1 + s)));
  return x > 0 ? a : PI.hi + (PI.lo - a);
}

/* ------------------------------------------------------------------ hyperbolic */
double sinh(double x) {
  double ax = __builtin_fabs(x), r;
  if (ax != ax) return x;
  if (ax < 1) {
    /* the series x + x^3/3! + x^5/5! + …, whose terms after x add up to at most x/5 */
    r = ax + ax * ax * ax * poly(ax * ax, SINH3, 10);
  } else if (ax < 709) {
    double e = exp(ax);
    r = 0.5 * (e - 1 / e);
  } else {
    double e = exp(0.5 * ax);
    r = (0.5 * e) * e;
  }
  return __builtin_copysign(r, x);
}
double cosh(double x) {
  double ax = __builtin_fabs(x);
  if (ax != ax) return ax;
  if (ax < 1) {
    double e = expm1(ax);
    return 1 + e * e / (2 * (1 + e));
  }
  if (ax < 709) {
    double e = exp(ax);
    return 0.5 * (e + 1 / e);
  }
  double e = exp(0.5 * ax);
  return (0.5 * e) * e;
}
double tanh(double x) {
  double ax = __builtin_fabs(x), r;
  if (ax != ax) return x;
  if (ax > 22) r = 1;
  else {
    double e = expm1(2 * ax);
    r = e / (e + 2);
  }
  return __builtin_copysign(r, x);
}
double asinh(double x) {
  double ax = __builtin_fabs(x), r;
  if (ax != ax || __fpclassify(x) == FP_INFINITE) return x;
  if (ax > 0x1p28) r = log(ax) + LN2.hi;
  else if (ax < 0x1p-28) r = ax;
  else r = log1p(ax + ax * ax / (1 + __builtin_sqrt(1 + ax * ax)));
  return __builtin_copysign(r, x);
}
double acosh(double x) {
  if (x != x) return x;
  if (x < 1) {
    errno = EDOM;
    return D(0x7ff8000000000000ull);
  }
  if (x > 0x1p28) return log(x) + LN2.hi;
  double t = x - 1;
  return log1p(t + __builtin_sqrt(2 * t + t * t));
}
double atanh(double x) {
  double ax = __builtin_fabs(x);
  if (ax != ax) return x;
  if (ax > 1) {
    errno = EDOM;
    return D(0x7ff8000000000000ull);
  }
  if (ax == 1) {
    errno = ERANGE;
    return __builtin_copysign(1.0 / 0.0 * 1.0, x);
  }
  return __builtin_copysign(0.5 * log1p(2 * ax / (1 - ax)), x);
}

double fma(double a, double b, double c) {
  dd p = two_prod(a, b);
  if (p.hi != p.hi || __fpclassify(p.hi) == FP_INFINITE) return a * b + c;
  dd s = dd_add_d(p, c);
  return s.hi + s.lo;
}

/* ------------------------------------------------------------------ float versions */
float expf(float x) { return (float)exp(x); }
float logf(float x) { return (float)log(x); }
float powf(float x, float y) { return (float)pow(x, y); }
float sinf(float x) { return (float)sin(x); }
float cosf(float x) { return (float)cos(x); }
float tanf(float x) { return (float)tan(x); }
float atanf(float x) { return (float)atan(x); }
float atan2f(float y, float x) { return (float)atan2(y, x); }
