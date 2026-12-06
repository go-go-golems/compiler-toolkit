#include "io.h"

struct msg { int len; char text[]; };
static struct msg hello = { 5, "hello" };
struct vec { int n; int v[]; };
static struct vec squares = { 4, { 0, 1, 4, 9 } };

static int classify(int c) {
  switch (c) {
  case '0' ... '9': return 1;
  case 'a' ... 'z':
  case 'A' ... 'Z': return 2;
  default: return 0;
  }
}

#define max(a, b) ({ __typeof__(a) _a = (a); __typeof__(b) _b = (b); _a > _b ? _a : _b; })

static int table[10] = { [0 ... 4] = 7, [5 ... 9] = 9, [2] = 1 };

__attribute__((noinline)) static int ident(int x) { return x; }

static int calls;
__attribute__((noinline)) static int counted(int x) { calls++; return x; }
__attribute__((noinline)) static const char *name_or(const char *p) { calls++; return p; }

/* `a ?: b` evaluates a once, as the condition and as the value, also when the value is discarded (PR #5 review) */
static void elvis_once(void) {
  int i = 4;
  int a = i++ ?: 9;
  SHOW("elvis i++", 10 * a + i);
  i = 0;
  a = i++ ?: 9;
  SHOW("elvis i++ zero", 10 * a + i);
  calls = 0;
  long long w = counted(3) ?: 5LL;
  print_i64(w); NL();
  double d = counted(0) ?: 2.5;
  print_double(d); NL();
  counted(1) ?: 7;
  (void)(counted(0) ?: counted(8));
  print_str(name_or("x") ?: "none"); NL();
  print_str(name_or(0) ?: "none"); NL();
  SHOW("elvis calls", calls);
}

int main(void) {
  print_str(hello.text); NL();
  SHOW("hello.len", hello.len);
  int s = 0;
  for (int i = 0; i < squares.n; i++) s += squares.v[i];
  SHOW("squares", s);
  SHOW("classify", classify('7') * 100 + classify('q') * 10 + classify('#'));
  int k = 3;
  SHOW("max", max(k++, 2));
  SHOW("k", k);
  unsigned t = 0;
  for (int i = 0; i < 10; i++) t = t * 10 + table[i];
  print_uint(t); NL();
  int z = 0;
  SHOW("elvis", (z ?: 42) + (k ?: 1));
  elvis_once();
  if (__builtin_expect(ident(1), 1)) SHOW("expect", 1);
  __extension__ long long ll = 1LL << 40;
  print_i64(ll); NL();
  __typeof__(ll) copy = ll >> 20;
  print_i64(copy); NL();
  SHOW("clz", __builtin_clz(1u << 20));
  SHOW("ctz", __builtin_ctzll(1ull << 40));
  SHOW("popcount", __builtin_popcount(0xf0f0u));
  print_uint(__builtin_bswap32(0x11223344u)); NL();
  SHOW("bswap16", __builtin_bswap16(0x1234));
  return 0;
}
