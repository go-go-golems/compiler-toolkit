/* math.h against glibc. The exactly specified functions (sqrt, floor, ceil, trunc, round, rint, fmod, remainder,
   frexp, ldexp, modf, fmin, fmax, copysign, nextafter, classification) are printed exactly (%a); the others with 14
   significant digits, which hides a last-place difference from glibc (both are within 1-2 ulps) */
#include <stdio.h>
#include <math.h>
#include <float.h>

#define N(f, x) printf("%s(%g) = %.14g\n", #f, (double)(x), f(x))
#define N2(f, x, y) printf("%s(%g, %g) = %.14g\n", #f, (double)(x), (double)(y), f(x, y))
#define X(f, x) printf("%s(%g) = %a\n", #f, (double)(x), f(x))
#define X2(f, x, y) printf("%s(%g, %g) = %a\n", #f, (double)(x), (double)(y), f(x, y))

int main(void) {
  double xs[] = {0.0, 0.5, 1.0, 2.0, 3.0, 10.0, 100.0, 0.001, 1e-10, 12345.678, -0.5, -2.0, -7.25, 1e10, 3.5e-5};
  for (int i = 0; i < 15; i++) {
    double x = xs[i];
    X(sqrt, fabs(x));
    X(floor, x);
    X(ceil, x);
    X(trunc, x);
    X(round, x);
    X(rint, x);
    N(exp, x / 4);
    N(exp2, x / 3);
    N(expm1, x / 100);
    N(sin, x);
    N(cos, x);
    N(tan, x);
    N(atan, x);
    N(sinh, x / 10);
    N(cosh, x / 10);
    N(tanh, x / 3);
    N(asinh, x);
    N(cbrt, x);
    if (x > 0) {
      N(log, x);
      N(log2, x);
      N(log10, x);
      N(log1p, x);
      N(acosh, x + 1);
    }
    if (fabs(x) <= 1) {
      N(asin, x);
      N(acos, x);
      N(atanh, x * 0.99);
    }
    int e;
    double m = frexp(x, &e);
    printf("frexp(%g) = %a, %d; ldexp = %a\n", x, m, e, ldexp(m, e));
    double ip, fp = modf(x, &ip);
    printf("modf(%g) = %a, %a\n", x, fp, ip);
  }
  N2(pow, 2.0, 10.0);
  N2(pow, 10.0, -3.0);
  N2(pow, 2.0, 0.5);
  printf("pow(-8, 1/3) is a NaN: %d\n", isnan(pow(-8.0, 1.0 / 3)) != 0); /* the sign of a NaN is unspecified */
  N2(pow, -2.0, 3.0);
  N2(pow, 1.0001, 10000.0);
  N2(pow, 0.0, -1.0);
  N2(pow, -0.0, -3.0);
  N2(pow, 1.0, NAN);
  N2(pow, NAN, 0.0);
  N2(pow, 2.0, 1024.0);
  N2(pow, 2.0, -1075.0);
  N2(pow, 7.0, 13.0);
  printf("pow exact %d %d %d\n", pow(10, 2) == 100, pow(3, 20) == 3486784401.0, pow(2, -3) == 0.125);
  N2(atan2, 1.0, 1.0);
  N2(atan2, -1.0, -1.0);
  N2(atan2, 0.0, -1.0);
  N2(atan2, -0.0, -1.0);
  N2(atan2, 1.0, 0.0);
  N2(atan2, 3.0, -4.0);
  N2(hypot, 3.0, 4.0);
  N2(hypot, 1e300, 1e300);
  N2(hypot, 1e-300, 1e-300);
  X2(fmod, 10.5, 3.0);
  X2(fmod, -10.5, 3.0);
  X2(fmod, 1e300, 3.0);
  X2(fmod, 5e-324, 3.0);
  X2(fmod, 3.0, 5e-324);
  X2(remainder, 10.5, 3.0);
  X2(remainder, 7.5, 3.0);
  X2(remainder, 4.5, 3.0);
  X2(remainder, -1e300, 7.0);
  X2(fmin, 1.0, 2.0);
  X2(fmax, -0.0, 0.0);
  X2(fmax, NAN, 1.0);
  X2(copysign, 3.0, -0.0);
  X2(nextafter, 1.0, 2.0);
  X2(nextafter, 1.0, 0.0);
  X2(nextafter, 0.0, -1.0);
  X2(fdim, 5.0, 3.0);
  printf("%a %a %a\n", ldexp(1.0, -1074), ldexp(1.0, 1023) * 2 / 2, ldexp(0x1.fffffffffffffp-1, -1022));
  printf("%a %a\n", scalbn(1.5, -1073), ldexp(3.0, 2000));
  printf("ilogb %d %d %d; logb %g\n", ilogb(1.0), ilogb(1e-310), ilogb(1024.0), logb(0.1));
  printf("lround %ld %ld %lld; lrint %ld\n", lround(2.5), lround(-2.5), llround(1e15 + 0.5), lrint(2.5));
  double v[] = {0.0, -0.0, 1.0, 1e-310, INFINITY, -INFINITY, NAN};
  for (int i = 0; i < 7; i++)
    printf("class %d nan %d inf %d fin %d norm %d sign %d\n", fpclassify(v[i]) == FP_ZERO ? 0 : fpclassify(v[i]) == FP_SUBNORMAL ? 1 : fpclassify(v[i]) == FP_NORMAL ? 2 : fpclassify(v[i]) == FP_INFINITE ? 3 : 4,
           isnan(v[i]) != 0, isinf(v[i]) != 0, isfinite(v[i]) != 0, isnormal(v[i]) != 0, signbit(v[i]) != 0);
  printf("%d %d %d\n", isgreater(1.0, 2.0), isless(1.0, 2.0), isunordered(1.0, NAN));
  printf("f: %.7g %.7g %.7g %.7g %a %a\n", sinf(1.0f), expf(1.0f), powf(2.0f, 0.5f), sqrtf(2.0f), floorf(-1.5f), fabsf(-3.0f));
  printf("big sin %.14g %.14g %.14g\n", sin(1e6), cos(1e5), sin(1e15));
  return 0;
}
