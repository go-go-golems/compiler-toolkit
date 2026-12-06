#include "io.h"
#include <limits.h>
#include <stdint.h>

static int sq(int x) { return x * x; }
unsigned u = 3000000000u;

int main(void) {
  int a = 7, b = -3;
  SHOW("a+b", a + b);
  SHOW("a*b", a * b);
  SHOW("a/b", a / b);
  SHOW("a%b", a % b);
  SHOW("b>>1", b >> 1);
  SHOW("a<<3", a << 3);
  SHOW("~a", ~a);
  SHOW("!a", !a);
  SHOW("a<b", a < b);
  SHOW("sq(a)", sq(a));
  print_uint(u / 7); NL();
  print_uint(u >> 4); NL();
  SHOW("INT_MIN<0", INT_MIN < 0);
  SHOW("u>a", u > (unsigned)a);
  SHOW("-1<1u", -1 < 1u);
  long long big = 1LL << 40;
  print_i64(big * 3 + 5); NL();
  print_i64(-big / 7); NL();
  uint64_t x = 0xdeadbeefcafebabeull;
  print_u64(x >> 3); NL();
  print_u64(x * 0x9e3779b97f4a7c15ull); NL();
  char c = (char)200;
  SHOW("c", c);
  unsigned char uc = 200;
  SHOW("uc", uc);
  short s = (short)40000;
  SHOW("s", s);
  SHOW("uc+1", uc + 1);
  uc += 100;
  SHOW("uc+=100", uc);
  double d = 1.5;
  print_double(d * 3); NL();
  print_double(a / 2.0); NL();
  SHOW("(int)-2.7", (int)-2.7);
  float f = 0.1f;
  print_double(f); NL();
  SHOW("sizeof(long)", (int)sizeof(long));
  SHOW("sizeof(void*)", (int)sizeof(void *));
  SHOW("sizeof(long long)", (int)sizeof(long long));
  int i = 5;
  int j = i++ + ++i;
  SHOW("j", j);
  SHOW("i", i);
  i -= 2; i *= 3; i /= 2; i %= 5; i <<= 2; i |= 1; i ^= 3; i &= 6;
  SHOW("i", i);
  SHOW("cond", a > 0 ? 10 : 20);
  SHOW("logic", (a > 0 && b > 0) || (a == 7));
  return 0;
}
