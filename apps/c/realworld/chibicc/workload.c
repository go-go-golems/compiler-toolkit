/* workload.c — the input of chibicc's timed workload (CTK-023, written for the harness): chibicc compiles one file per
   process, and its own largest source (parse.c) takes it 30 ms, too short to time. This file is 1,000 functions made
   by the preprocessor from one template, so that one run preprocesses (macro expansion, token pasting) and parses,
   types and generates code for a large translation unit: loops, a switch, structs and unions, pointers, arrays,
   floating point, calls, compound literals and statement expressions, as chibicc's tests use them. Compiled by
   chibicc -cc1 -Isys -Iinclude (no system header). */
#include <stddef.h>

struct point { int x, y; double w; };
union word { long l; char c[8]; };
typedef int (*binop)(int, int);

int printf(const char *fmt, ...);
static int add(int a, int b) { return a + b; }
static int sub(int a, int b) { return a - b; }

#define CAT(a, b) CAT_(a, b)
#define CAT_(a, b) a##b

#define FUNC(n)                                                        \
  int CAT(f, n)(int a, int b, struct point *p, union word *u) {         \
    int s = 0, t[8] = {n % 7, 1, 2, 3};                                 \
    double d = a * 0.5 + (n) / 3.0;                                     \
    binop op = (n) % 2 ? add : sub;                                     \
    for (int i = 0; i < a; i++) {                                       \
      s += i * b + (n);                                                 \
      if (s > 1000 + (n)) s -= a;                                       \
      t[i & 7] ^= s;                                                    \
    }                                                                   \
    switch ((n) % 5) {                                                  \
    case 0: s += p->x; break;                                           \
    case 1: s -= p->y; /* fall through */                               \
    case 2: s *= 3; break;                                              \
    case 3 ... 4: s = op(s, u->c[(n) % 8]); break;                       \
    default: s = 0;                                                     \
    }                                                                   \
    p->w += d * s;                                                      \
    u->l = ({ long v = s; v << ((n) % 13); });                          \
    struct point q = (struct point){.x = s, .y = t[3], .w = d};         \
    return s + q.x * q.y + (int)q.w + (int)sizeof(struct point) + (n);  \
  }

#define F10(n) FUNC(n##0) FUNC(n##1) FUNC(n##2) FUNC(n##3) FUNC(n##4) FUNC(n##5) FUNC(n##6) FUNC(n##7) FUNC(n##8) FUNC(n##9)
#define F100(n) F10(n##0) F10(n##1) F10(n##2) F10(n##3) F10(n##4) F10(n##5) F10(n##6) F10(n##7) F10(n##8) F10(n##9)
#define F1000(n) F100(n##0) F100(n##1) F100(n##2) F100(n##3) F100(n##4) F100(n##5) F100(n##6) F100(n##7) F100(n##8) F100(n##9)

F1000(1)

int main(void) {
  struct point p = {1, 2, 0.0};
  union word u = {0};
  printf("%d\n", f1000(3, 4, &p, &u) + f1999(5, 6, &p, &u));
  return 0;
}
