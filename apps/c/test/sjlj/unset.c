/* ctk-only: expectations hand-checked, not from clang (scripts/21-sjlj-expected.ts leaves this file's alone).
   A longjmp with a jmp_buf that no setjmp has filled (undefined in C): its token is 0, which no activation has, so
   ctk-c's unwinding goes up to _start, which reports it (stdout flushed, a message, status 134). */
#include <setjmp.h>
#include <stdio.h>

static void thrower(jmp_buf env) { longjmp(env, 2); }

int main(void) {
  jmp_buf never = { { 0, 0, 0, 0 } };
  printf("before\n");
  thrower(never);
  printf("not reached\n");
  return 0;
}
