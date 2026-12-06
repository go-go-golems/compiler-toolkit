#include "io.h"
#include <stdint.h>
#include <limits.h>

struct pair { int a; double b; };
struct trio { char c[3]; };
typedef struct pair (*maker)(int);
static struct pair mkpair(int x) { struct pair p = { x, x / 2.0 }; return p; }
static int bump(struct pair p) { p.a += 100; return p.a; }
static struct trio mktrio(const char *s) { struct trio t; for (int i = 0; i < 3; i++) t.c[i] = s[i]; return t; }
static int (*pick(int which))(int) ;
static int twice(int x) { return 2 * x; }
static int thrice(int x) { return 3 * x; }
static int (*pick(int which))(int) { return which ? thrice : twice; }

static int64_t sdiv(int64_t a, int64_t b) { return a / b; }
static uint64_t udiv(uint64_t a, uint64_t b) { return a / b; }

static int count_side;
static int side(void) { return ++count_side; }

int global_arr[4] = { 1, 2, 3, 4 };
int *ptr_into = &global_arr[2];
int (*parr)[4] = &global_arr;
struct { int *p; const char *s; } refs = { global_arr + 1, "xyz" + 1 };
static union { int i; char c[4]; struct { short lo, hi; } h; } un = { .h = { 1, 2 } };

int main(void) {
  maker m = mkpair;
  struct pair p = m(7);
  SHOW("p.a", p.a);
  print_double(p.b); NL();
  SHOW("bump", bump(p));
  SHOW("p.a after", p.a);
  struct trio t = mktrio("abc");
  putchar(t.c[0]); putchar(t.c[2]); NL();
  SHOW("pick", pick(1)(5) + pick(0)(5));
  print_i64(sdiv(-7, 2)); putchar(' '); print_i64(-7 % 2); putchar(' '); print_u64(udiv(~0ull, 3)); NL();
  int64_t big = INT64_MIN;
  print_i64(big); NL();
  print_i64(big >> 63); NL();
  print_u64((uint64_t)big >> 63); NL();
  print_i64((int64_t)1 << 62); NL();
  uint32_t u = 0x80000000u;
  SHOW("u>>31", (int)(u >> 31));
  SHOW("(int)u>>31", (int)u >> 31);
  SHOW("shift neg", -16 >> 2);
  SHOW("sizeof side", (int)sizeof(side()));
  SHOW("count_side", count_side);
  SHOW("promote", (unsigned char)250 + (unsigned char)10);
  SHOW("ternary promote", (int)(1 ? (unsigned char)200 : -1));
  SHOW("u cmp", (unsigned)-1 > 0u);
  SHOW("char cmp", (char)-1 < 0);
  SHOW("d2uc", (unsigned char)200.7);
  SHOW("neg mod", -13 % 5);
  SHOW("neg div", -13 / 5);
  SHOW("bool ptr", (_Bool)ptr_into);
  SHOW("ptr_into", *ptr_into);
  SHOW("parr", (*parr)[3]);
  SHOW("refs", *refs.p + refs.s[1]);
  SHOW("union", un.h.hi * 10 + un.h.lo);
  SHOW("INT_MAX+1 wraps", (int)((unsigned)INT_MAX + 1u) < 0);
  int x = 0;
  x = x++ ? 10 : 20;
  SHOW("x", x);
  int arr[3] = { 1, 2, 3 }, *q = arr;
  *q++ += 10;
  SHOW("arr0", arr[0]);
  SHOW("*q", *q);
  char s[] = "tab\there \"quoted\" back\\slash \x41\102\n";
  print_str(s);
  SHOW("sizeof L", (int)sizeof(L"ab"));
  SHOW("u8", (int)sizeof(u8"é"));
  switch ('b') { case 'a': SHOW("sw", 1); break; case 'b': SHOW("sw", 2); /* fallthrough */ case 'c': SHOW("sw", 3); break; }
  for (int i = 0, j = 10; i < j; i += 3, j -= 3) SHOW("ij", i * 100 + j);
  long double ld = 1.25L;
  print_double((double)ld * 2); NL();
  return 0;
}
