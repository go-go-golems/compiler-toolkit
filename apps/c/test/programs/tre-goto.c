/* tre-goto.c — accumulator recursion (tre.ts) in functions compiled with the basic-block scheme (codegen.ts cfgBody):
 * a function with goto, or with a switch whose case labels are below its top level (Duff's device). The scheme
 * dispatches on a state local that a backward jump sets; tre turns the recursive call into a jump back to the start of
 * the body, so the state must be set to 0 there, not left to wasm's zeroed locals (CTK-011 P3: the rule checker found
 * it; at -O1 `f(3)` gave 9 instead of 6). */
#include "io.h"

/* the reduced case: a backward goto before the recursion */
static int f(int n) {
  int i = 0;
again:
  i++;
  if (i < 2) goto again;
  if (n <= 0) return 0;
  return i + f(n - 1);
}

/* 64-bit, the loop written with goto, a constant after the call */
static long long g(int n) {
  long long s = 0;
  int k = 0;
loop:
  s += k;
  if (++k < 4) goto loop;
  if (n == 0) return s;
  return s + g(n - 1) + 1;
}

/* Duff's device: case labels inside a do-while, so the whole function is in the basic-block scheme */
static unsigned h(const unsigned char *p, int len, int depth) {
  unsigned sum = 0;
  int n = (len + 3) / 4;
  switch (len % 4) {
  case 0: do { sum += *p++;
  case 3:      sum += *p++;
  case 2:      sum += *p++;
  case 1:      sum += *p++;
          } while (--n > 0);
  }
  if (depth == 0) return sum;
  return sum + h(p - len, len, depth - 1);
}

int main(void) {
  static const unsigned char bytes[7] = {1, 2, 3, 4, 5, 6, 7};
  SHOW("f(0)", f(0));
  SHOW("f(3)", f(3));
  SHOW("f(10)", f(10));
  print_str("g(5) = ");
  print_i64(g(5));
  NL();
  SHOW("h(7, 0)", (int)h(bytes, 7, 0));
  SHOW("h(7, 3)", (int)h(bytes, 7, 3));
  SHOW("h(5, 2)", (int)h(bytes, 5, 2));
  return 0;
}
