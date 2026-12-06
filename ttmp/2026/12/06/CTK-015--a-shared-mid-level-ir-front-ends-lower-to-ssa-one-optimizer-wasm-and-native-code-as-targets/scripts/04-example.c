/* 04-example.c — CTK-015's running example: a small stack-machine interpreter with a backward goto (the dispatch
   loop), a forward goto to an error label, and a setjmp that a failed check longjmps to. The design document shows it
   as C, as today's wasm trees (ctk-c --wir), as mid IR, as structured Wasm and as RV32.

   ctk-c (CTK-011's realworld branch):  node --conditions=ctk-source apps/c/src/cli.ts --wir 04-example.c
   run it:                              node --conditions=ctk-source apps/c/src/cli.ts --run 04-example.c */
#include <setjmp.h>
#include <stdio.h>

static jmp_buf fail;

static void check(int v) {
  if (v > 9) longjmp(fail, 1); /* "overflow" */
}

int run(const unsigned char *code, int n, int *stack) {
  int pc = 0, sp = 0, acc = 0;
  if (setjmp(fail)) return -1; /* a failed check lands here */
next:
  if (pc >= n) return acc;
  switch (code[pc++]) {
  case 0: acc += stack[--sp]; goto next; /* pop and add */
  case 1: stack[sp++] = acc; goto next;  /* push */
  case 2: acc += 4; goto next;
  case 3: check(acc); goto next;         /* may longjmp */
  default: goto error;                   /* forward goto */
  }
error:
  return -2;
}

int main(void) {
  static const unsigned char ok[] = {2, 1, 0, 3}, bad[] = {2, 2, 2, 3}, ill[] = {7};
  int stack[8];
  printf("%d %d %d\n", run(ok, 4, stack), run(bad, 4, stack), run(ill, 1, stack));
  return 0;
}
