/* ctk-only: expectations hand-checked, not from clang (scripts/21-sjlj-expected.ts leaves this file's alone).
   A longjmp to a jmp_buf whose setjmp's function has returned is undefined in C (glibc usually crashes). In ctk-c
   the jmp_buf's token names an activation that no longer exists, so the unwinding returns through every frame up to
   _start, which flushes stdout, says so on stderr and aborts (134); the shadow stack is never touched on the way.
   (unset.c: a jmp_buf no setjmp has filled.) */
#include <setjmp.h>
#include <stdio.h>

static jmp_buf b;

static int set_and_return(void) {
  if (setjmp(b)) {
    printf("not reached\n");
    return 1;
  }
  return 0;
}

static void below(int n) {
  char frame[100];
  frame[0] = (char)n;
  if (n == 0) longjmp(b, 1);
  below(n - 1);
  printf("not reached %d\n", frame[0]);
}

int main(void) {
  printf("before\n");
  set_and_return();
  below(5);
  printf("not reached\n");
  return 0;
}
