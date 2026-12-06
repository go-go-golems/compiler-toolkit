/* setjmp.c — longjmp and its aliases, and the report of a longjmp whose target is not active. setjmp is the compiler's
   builtin (setjmp.h); __builtin_longjmp records the target and the value and unwinds (apps/c/src/codegen.ts). */
#include <setjmp.h>
#include <stdio.h>
#include <stdlib.h>

#ifdef __ctk_c__
void longjmp(jmp_buf env, int val) { __builtin_longjmp(env, val); }
void _longjmp(jmp_buf env, int val) { __builtin_longjmp(env, val); }
void siglongjmp(sigjmp_buf env, int val) { __builtin_longjmp(env, val); }

/* an unwinding reached the program's entry point: no active function called setjmp with this jmp_buf (it has returned,
   or the jmp_buf was never filled). The streams are flushed, so what the program printed before is not lost. */
void __ctk_longjmp_lost(void) {
  fflush(stdout);
  fputs("longjmp: the jmp_buf's setjmp is not active (its function has returned, or setjmp was never called)\n", stderr);
  abort();
}
#endif
