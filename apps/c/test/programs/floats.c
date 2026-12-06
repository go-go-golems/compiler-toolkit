#include "io.h"
#include <float.h>

static double poly(double x) { return ((2.0 * x - 3.0) * x + 0.5) * x - 7.0; }
static float halve(float f) { return f / 2; }
static double sqrt_newton(double x) { double r = x; for (int i = 0; i < 30; i++) r = 0.5 * (r + x / r); return r; }

int main(void) {
  print_double(poly(1.25)); NL();
  print_double(halve(5.0f)); NL();
  print_double(sqrt_newton(2.0)); NL();
  print_double(__builtin_sqrt(2.0)); NL();
  print_double(__builtin_fabs(-3.5)); NL();
  print_double(__builtin_floor(-3.5)); NL();
  double d = 1e300;
  print_double(d * 10); NL();
  print_double(-d * 10); NL();
  print_double(DBL_EPSILON); NL();
  print_double(FLT_MAX); NL();
  int i = (int)3.99;
  SHOW("i", i);
  unsigned u = (unsigned)3e9;
  print_uint(u); NL();
  long long ll = (long long)-1e15;
  print_i64(ll); NL();
  double back = (double)ll;
  print_double(back); NL();
  float f = 16777217;
  print_double(f); NL();
  SHOW("cmp", (0.1 + 0.2 == 0.3) * 10 + (0.1f + 0.2f == 0.3f));
  SHOW("lt", 1.5 < 2);
  double z = 0.0;
  SHOW("nan", (z / z) != (z / z));
  double acc = 0;
  for (int k = 1; k <= 100; k++) acc += 1.0 / k;
  print_double(acc); NL();
  float fa = 0;
  for (int k = 0; k < 10; k++) fa += 0.1f;
  print_double(fa); NL();
  print_double((float)1 / 3); NL();
  print_double(-0.0); NL();
  unsigned long long big = 18446744073709551615ull;
  print_double((double)big); NL();
  print_double((double)(unsigned)4000000000u); NL();
  SHOW("d2i", (int)(2.5 * 4));
  d = 7;
  d /= 2;
  d -= 0.25;
  print_double(d); NL();
  d++;
  print_double(d); NL();
  return 0;
}
