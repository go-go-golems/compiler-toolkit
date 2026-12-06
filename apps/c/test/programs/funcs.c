#include "io.h"
#include <stdarg.h>

typedef int (*binop)(int, int);
static int add(int a, int b) { return a + b; }
static int sub(int a, int b) { return a - b; }
static int mul(int a, int b) { return a * b; }
static binop table[] = { add, sub, mul };
struct op { const char *name; binop f; };
static const struct op ops[] = { { "add", add }, { "mul", mul } };

static int apply(binop f, int a, int b) { return f(a, b); }
static int fold(int (*f)(int, int), const int *xs, int n, int init) {
  for (int i = 0; i < n; i++) init = f(init, xs[i]);
  return init;
}

static int sum(int n, ...) {
  va_list ap;
  va_start(ap, n);
  int s = 0;
  for (int i = 0; i < n; i++) s += va_arg(ap, int);
  va_end(ap);
  return s;
}

static double mixed(const char *fmt, ...) {
  va_list ap;
  va_start(ap, fmt);
  double acc = 0;
  for (const char *p = fmt; *p; p++) {
    if (*p == 'i') acc += va_arg(ap, int);
    else if (*p == 'd') acc += va_arg(ap, double);
    else if (*p == 'l') acc += (double)va_arg(ap, long long);
    else if (*p == 's') { const char *s = va_arg(ap, const char *); while (*s++) acc += 1; }
  }
  va_end(ap);
  return acc;
}

static int vsum(int n, va_list ap) { int s = 0; while (n--) s += va_arg(ap, int); return s; }
static int sum2(int n, ...) { va_list ap, aq; va_start(ap, n); va_copy(aq, ap); int a = vsum(n, ap); int b = vsum(n, aq); va_end(ap); va_end(aq); return a + b; }

static int fib(int n) { return n < 2 ? n : fib(n - 1) + fib(n - 2); }
static int ack(int m, int n) { return m == 0 ? n + 1 : n == 0 ? ack(m - 1, 1) : ack(m - 1, ack(m, n - 1)); }

static int counter(void) { static int c = 100; return c++; }

static int is_even(int n);
static int is_odd(int n) { return n == 0 ? 0 : is_even(n - 1); }
static int is_even(int n) { return n == 0 ? 1 : is_odd(n - 1); }

static void fill(int *out, int n, int (*gen)(void)) { for (int i = 0; i < n; i++) out[i] = gen(); }

int main(void) {
  for (int i = 0; i < 3; i++) { print_int(table[i](7, 3)); putchar(' '); }
  NL();
  SHOW("apply", apply(mul, 6, 7));
  int xs[] = { 1, 2, 3, 4, 5 };
  SHOW("fold add", fold(add, xs, 5, 0));
  SHOW("fold mul", fold(&mul, xs, 5, 1));
  SHOW("ops", ops[1].f(ops[0].f(2, 3), 4));
  print_str(ops[0].name); NL();
  SHOW("sum", sum(4, 10, 20, 30, 40));
  SHOW("sum0", sum(0));
  print_double(mixed("idls", 3, 2.5, 10000000000LL, "abcd")); NL();
  SHOW("sum2", sum2(3, 1, 2, 3));
  SHOW("fib", fib(20));
  SHOW("ack", ack(2, 3));
  counter(); counter();
  SHOW("counter", counter());
  SHOW("odd 7", is_odd(7));
  int out[3];
  fill(out, 3, counter);
  SHOW("fill", out[0] + out[1] + out[2]);
  binop f = 0;
  SHOW("null fp", f == 0);
  f = sub;
  SHOW("(*f)", (*f)(1, 2));
  return 0;
}
