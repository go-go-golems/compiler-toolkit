#include "io.h"
#include <stdint.h>
#include <stdbool.h>
#include <stddef.h>

enum color { RED, GREEN = 5, BLUE };
typedef enum { A = -2, B, C } letter;
typedef unsigned long ulong;

#define TYPE_NAME(x) _Generic((x), int: "int", double: "double", char *: "char*", default: "other")
#define MAX(a, b) ((a) > (b) ? (a) : (b))
#define STR(x) #x
#define XSTR(x) STR(x)
#define CAT(a, b) a##b
#define VA(fmt, ...) sum3(fmt, ##__VA_ARGS__)

_Static_assert(sizeof(int) == 4, "int is 32 bits");
_Static_assert(_Alignof(double) == 8, "double alignment");

static int sum3(int a, ...) { return a; }
static _Alignas(16) char aligned[3];

static const char greeting[] = "hi there";
static char letters[5] = "abc";
static const int primes[] = { 2, 3, 5, 7, 11, 13 };
static int matrix[2][3] = { 1, 2, 3, 4, 5, 6 };
static const char *words[] = { "alpha", "beta", "gamma" };
static struct { int k; const char *v; } kv[] = { { 1, "one" }, { 2, "two" } };
static uint8_t bytes[4] = { 0xff, 0x80, 1 };
static int64_t big = -1;
static double dd[2] = { 1.5, -0.25 };
static float ff = 3.25f;
static int *pprime = (int *)&primes[2];

int main(void) {
  SHOW("BLUE", BLUE);
  SHOW("C", C);
  enum color c = GREEN;
  SHOW("c", c);
  print_str(TYPE_NAME(1)); putchar(' ');
  print_str(TYPE_NAME(1.0)); putchar(' ');
  print_str(TYPE_NAME((char *)0)); putchar(' ');
  print_str(TYPE_NAME(1L)); NL();
  SHOW("MAX", MAX(3, 9));
  print_str(XSTR(MAX(1, 2))); NL();
  int CAT(my, var) = 17;
  SHOW("myvar", myvar);
  SHOW("VA", VA(5) + VA(6, 7));
  SHOW("aligned", ((uintptr_t)aligned & 15) == 0);
  print_str(greeting); NL();
  SHOW("sizeof greeting", (int)sizeof greeting);
  SHOW("letters[3]", letters[3]);
  print_str(letters); NL();
  SHOW("primes", primes[5] + (int)(sizeof primes / sizeof primes[0]));
  SHOW("matrix", matrix[1][2]);
  print_str(words[2]); NL();
  print_str(kv[1].v); NL();
  SHOW("bytes", bytes[0] + bytes[1] + bytes[2] + bytes[3]);
  print_i64(big); NL();
  print_double(dd[0] + dd[1] + ff); NL();
  SHOW("pprime", *pprime);
  bool b = 5;
  SHOW("bool", b);
  b = 0.5;
  SHOW("bool 0.5", b);
  /* the value of b++ and b-- is b's old value (ctk-c gave 0: ++ on a _Bool stores 1 without reading b, and the
     read that keeps the old value was dropped with it) */
  b = 1;
  int bv = b++;
  SHOW("bool b++", bv * 10 + b);
  b = 0;
  bv = b++;
  SHOW("bool b++ from 0", bv * 10 + b);
  b = 1;
  bv = b--;
  SHOW("bool b--", bv * 10 + b);
  b = 0;
  bv = b--;
  SHOW("bool b-- from 0", bv * 10 + b);
  struct { bool m; } sb = { 1 };
  bv = sb.m++;
  SHOW("bool member++", bv * 10 + sb.m);
  ulong ul = (ulong)-1;
  print_uint(ul); NL();
  int x = ({ int t = 3; t * t; });
  SHOW("stmtexpr", x);
  SHOW("comma", (x = 4, x + 1));
  SHOW("__LINE__", __LINE__);
  print_str(__func__); NL();
  char local[] = "local";
  local[0] = 'L';
  print_str(local); NL();
  int arr[5] = { [3] = 9, [1] = 4 };
  SHOW("arr", arr[0] + arr[1] * 10 + arr[3] * 100);
  unsigned char uc = 255;
  uc++;
  SHOW("uc wrap", uc);
  int8_t s8 = 127;
  s8++;
  SHOW("s8 wrap", s8);
  uint16_t u16 = 65535;
  u16 += 2;
  SHOW("u16", u16);
  SHOW("char lit", 'A' + '\n' + '\x41' + '\101');
  SHOW("sizeof char lit", (int)sizeof 'a');
  SHOW("multi", L'x' == 'x');
  return 0;
}
