/* nested setjmp: inner and outer jmp_bufs in one function and across functions, several jmp_bufs live at once, a
   longjmp to the outer one from below the inner one (the inner function's activation is unwound), and a longjmp to a
   frame further up after other calls with their own setjmp have returned. */
#include <setjmp.h>
#include <stdio.h>
#include <string.h>

static jmp_buf outer, inner, third;
static volatile int trace;

static void thrower(jmp_buf *b, int v) {
  trace = trace * 10 + v;
  longjmp(*b, v);
}

static int middle(int to_outer) {
  jmp_buf local;
  memcpy(local, inner, sizeof local); /* save the caller's inner target and install ours: Lua's pattern, by copy */
  int r = setjmp(inner);
  if (r == 0) {
    thrower(to_outer ? &outer : &inner, to_outer ? 2 : 1);
    printf("not reached\n");
  }
  printf("middle landed with %d\n", r);
  memcpy(inner, local, sizeof local);
  return r;
}

static void same_function(void) {
  jmp_buf a, b;
  volatile int step = 0;
  if (setjmp(a) == 0) {
    step = 1;
    if (setjmp(b) == 0) {
      step = 2;
      longjmp(b, 5);
    } else {
      printf("same_function: inner landed, step %d\n", step);
      step = 3;
      longjmp(a, 6);
    }
  } else
    printf("same_function: outer landed, step %d\n", step);
}

/* sets its own jmp_buf and returns: nothing of it is used afterwards */
static int returns_with_setjmp(int x) {
  jmp_buf mine;
  if (setjmp(mine) == 0) return x + 1;
  return -1;
}

static void further_up(void) {
  int r = setjmp(third);
  if (r == 0) {
    int a = returns_with_setjmp(1);
    int b = returns_with_setjmp(a);
    printf("further_up: helpers returned %d %d\n", a, b);
    thrower(&third, 9);
  }
  printf("further_up: landed with %d\n", r);
}

int main(void) {
  int r = setjmp(outer);
  if (r == 0) {
    printf("middle returned %d\n", middle(0));
    printf("middle returned %d\n", middle(0));
    middle(1);
    printf("not reached\n");
  } else
    printf("main: outer landed with %d\n", r);
  same_function();
  further_up();
  printf("trace = %d\n", trace);
  return 0;
}
