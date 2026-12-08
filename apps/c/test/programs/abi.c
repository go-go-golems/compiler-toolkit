#include "io.h"
#include <stdarg.h>
#include <stdint.h>

struct one { int x; };
struct two { short a; char b; };
struct mixed { char c; double d; long long q; float f; };
struct arr { int v[5]; };
union num { int i; float f; double d; };

static struct one mk1(int x) { return (struct one){ x }; }
static int get1(struct one o) { return o.x; }
static struct mixed mkm(char c, double d, long long q, float f) { struct mixed m = { c, d, q, f }; return m; }
static double summ(struct mixed m) { return m.c + m.d + (double)m.q + m.f; }
static struct arr twice(struct arr a) { for (int i = 0; i < 5; i++) a.v[i] *= 2; return a; }
static union num pun(int i) { union num n; n.d = 0; n.i = i; return n; }
static struct two swap2(struct two t) { struct two r = { t.b, (char)t.a }; return r; }

static double vsum(int n, ...) {
  va_list ap;
  va_start(ap, n);
  double s = 0;
  for (int i = 0; i < n; i++) {
    int kind = va_arg(ap, int);
    if (kind == 0) s += va_arg(ap, int);
    else if (kind == 1) s += va_arg(ap, double);
    else if (kind == 2) { struct mixed m = va_arg(ap, struct mixed); s += summ(m); }
    else if (kind == 3) s += (double)va_arg(ap, long long);
    else s += va_arg(ap, unsigned);
  }
  va_end(ap);
  return s;
}

typedef struct mixed (*mk_fn)(char, double, long long, float);
static struct mixed call_mk(mk_fn f) { return f('a', 0.5, 1000000000000LL, 0.25f); }

static int deep(int a, int b, int c, int d, int e, int f, int g, int h, long long i, double j) {
  return a + b * 2 + c * 3 + d * 4 + e * 5 + f * 6 + g * 7 + h * 8 + (int)i + (int)j;
}

static struct mixed gm = { 'g', 2.5, -7, 1.5f };

int main(void) {
  SHOW("get1(mk1)", get1(mk1(17)));
  struct mixed m = mkm('A', 1.25, 1LL << 33, 0.5f);
  print_double(summ(m)); NL();
  struct arr a = { { 1, 2, 3, 4, 5 } };
  struct arr b = twice(a);
  SHOW("a.v[4]", a.v[4]);
  SHOW("b.v[4]", b.v[4]);
  SHOW("twice(twice)", twice(twice(a)).v[2]);
  SHOW("pun", pun(0x3f800000).i);
  struct two t = swap2((struct two){ 300, 'z' });
  SHOW("swap2", t.a * 1000 + t.b);
  print_double(vsum(5, 0, 7, 1, 0.5, 2, gm, 3, -5LL, 4, 3000000000u)); NL();
  print_double(summ(call_mk(mkm))); NL();
  SHOW("deep", deep(1, 2, 3, 4, 5, 6, 7, 8, 9LL, 10.9));
  struct mixed arrm[3];
  for (int i = 0; i < 3; i++) arrm[i] = mkm('0' + i, i * 1.5, i * 100, i * 0.25f);
  double s = 0;
  for (int i = 0; i < 3; i++) s += summ(arrm[i]);
  print_double(s); NL();
  SHOW("sizeof mixed", (int)sizeof(struct mixed));
  SHOW("sizeof two", (int)sizeof(struct two));
  SHOW("align mixed", (int)_Alignof(struct mixed));
  return (int)summ(gm);
}
