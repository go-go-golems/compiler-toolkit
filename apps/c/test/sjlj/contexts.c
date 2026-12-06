/* setjmp in every context C11 7.13.1.1 allows, and the forms real code writes: an if, a while/for/do condition, a
   switch, negated, compared with a constant (on either side), an expression statement (also cast to void),
   `r = setjmp(b)`, `int r = setjmp(b)`, `if ((r = setjmp(b)) != 0)`, a return of setjmp's value passed on; and
   longjmp(env, 0), which makes setjmp return 1. */
#include <setjmp.h>
#include <stdio.h>

static jmp_buf b;
static int calls;

static void jump(int v) {
  calls++;
  longjmp(b, v);
}

static void in_if(void) {
  if (setjmp(b)) printf("if: landed\n");
  else {
    printf("if: first\n");
    jump(3);
  }
}

static void negated(void) {
  if (!setjmp(b)) {
    printf("negated: first\n");
    jump(4);
  } else
    printf("negated: landed\n");
}

static void compared(void) {
  volatile int n = 0; /* modified between setjmp and longjmp: volatile, or its value after the longjmp is indeterminate */
  if (setjmp(b) == 0) {
    printf("compared ==: first\n");
    jump(5);
  }
  printf("compared ==: after\n");
  if (2 > setjmp(b)) {
    printf("compared > (constant on the left): first\n");
    jump(2);
  }
  printf("compared >: after\n");
  if (setjmp(b) < 3) {
    n++;
    printf("compared <: round %d\n", n);
    jump(n);
  }
  printf("compared <: after %d rounds\n", n);
}

static void in_while(void) {
  volatile int n = 0;
  while (setjmp(b) < 4) {
    n++;
    printf("while: round %d\n", n);
    jump(n);
  }
  printf("while: done after %d\n", n);
}

static void in_for(void) {
  volatile int n = 0;
  for (; setjmp(b) != 3;) {
    n++;
    printf("for: round %d\n", n);
    jump(n);
  }
  printf("for: done after %d\n", n);
}

static void in_do(void) {
  volatile int n = 0;
  do {
    n++;
    printf("do: body %d\n", n);
  } while (setjmp(b) == 0 ? (jump(n), 1) : n < 3);
  printf("do: done after %d\n", n);
}

static void in_switch(void) {
  switch (setjmp(b)) {
  case 0:
    printf("switch: 0\n");
    jump(7);
    break;
  case 7:
    printf("switch: 7\n");
    jump(8);
    break;
  case 8:
    printf("switch: 8\n");
    break;
  default:
    printf("switch: unexpected\n");
  }
}

static void statement(void) {
  volatile int n = 0;
  setjmp(b);
  n++;
  printf("statement: pass %d\n", n);
  if (n < 3) jump(1);
  (void)setjmp(b);
  n++;
  printf("statement (void): pass %d\n", n);
  if (n < 5) jump(1);
}

static void assigned(void) {
  volatile int r;
  r = setjmp(b);
  printf("assigned: r = %d\n", r);
  if (r < 2) jump(r + 1);
  int s = setjmp(b);
  printf("declared: s = %d\n", s);
  if (s == 0) jump(-5);
  int t;
  if ((t = setjmp(b)) != 0) printf("assign in the condition: t = %d\n", t);
  else jump(99);
}

static void zero(void) {
  int r = setjmp(b);
  printf("zero: r = %d\n", r);
  if (r == 0) {
    calls++;
    longjmp(b, 0);
  }
}

static int ret_value(void) { return setjmp(b); }

int main(void) {
  in_if();
  negated();
  compared();
  in_while();
  in_for();
  in_do();
  in_switch();
  statement();
  assigned();
  zero();
  printf("ret_value: %d\n", ret_value());
  printf("calls = %d\n", calls);
  return 0;
}
