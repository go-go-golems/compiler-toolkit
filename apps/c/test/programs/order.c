/* order.c — evaluation order that an optimization or a lowering must keep (PR #7's review):
   - `c ? a : b` turned into a wasm select, which evaluates the arms before the condition;
   - a bit-field store's read-modify-write, whose storage unit must be read after the right operand, since the right
     operand may change another field of the same unit. */
#include "io.h"

struct S { unsigned a : 4, b : 4; } s;
struct W { unsigned long long a : 20, b : 30; } w;
struct G { int lo : 3, hi : 5; } g;

static int set_b(void) { s.b = 7; return 3; }
static int set_a(void) { s.a = 5; return 2; }
static int set_wb(void) { w.b = 12345; return 9; }
static int set_glo(void) { g.lo = -2; return -9; }

static int pick(int x) { return (x = 1) ? x : 2; }       /* the condition writes the arm's local: 1 */
static int pick2(int y) { return (y = 0) ? y : y + 1; }  /* 1, not the old y + 1 */

int main(void) {
  SHOW("pick(0)", pick(0));
  SHOW("pick2(5)", pick2(5));

  s.a = set_b(); /* the store to s.a keeps s.b = 7 */
  SHOW("s.a", s.a);
  SHOW("s.b", s.b);
  s.b += set_a(); /* compound: s.b = 7 + 2, and s.a = 5 survives */
  SHOW("s.a", s.a);
  SHOW("s.b", s.b);
  s.a = 0;
  s.b = 0;
  int r = (s.a = set_b()); /* the value of the assignment, and s.b */
  SHOW("r", r);
  SHOW("s.a", s.a);
  SHOW("s.b", s.b);

  w.a = set_wb(); /* a 64-bit storage unit */
  SHOW("w.a", (int)w.a);
  SHOW("w.b", (int)w.b);

  g.hi = set_glo(); /* signed fields */
  SHOW("g.lo", g.lo);
  SHOW("g.hi", g.hi);
  return 0;
}
