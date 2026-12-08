/* setjmp.h — ctk-c's, in place of musl's (libc/overlay, which comes before wasi-libc's headers). WebAssembly 1.0/2.0
   cannot leave several frames at once, so ctk-c's longjmp unwinds by returning: it records its target and sets a
   flag, and every function between it and the target's setjmp returns
   (the compiler tests the flag after each call to a function that may longjmp, decided over the whole program). The
   function that called setjmp then continues at its setjmp, which returns the value. See apps/c/docs/internals.md, "setjmp
   and longjmp".

   jmp_buf is 16 bytes, aligned to 4: the token of the activation that called setjmp (each activation of a function
   with setjmp gets a new one, so a jmp_buf whose function has returned matches nothing), the setjmp's site in that
   function, the stack pointer at the call, and a word reserved. A jmp_buf may be copied (memcpy) and used from the copy.

   setjmp is a macro for the compiler's __builtin_setjmp. It may stand where C11 7.13.1.1 allows (the whole controlling
   expression of an if, switch, while, do or for, alone, negated or compared with a constant; or a whole expression
   statement), and more generally anywhere it is evaluated first in its statement (`x = setjmp(env);`,
   `int x = setjmp(env);`, `if ((r = setjmp(env)) != 0)`), but not after `&&`, `||`, a comma, in an arm of `?:`, or in a
   statement expression; one per statement. Elsewhere ctk-c refuses it at compile time.

   Locals keep their latest values across a longjmp, volatile or not (C leaves the non-volatile ones that changed
   since the setjmp indeterminate). A longjmp whose setjmp's function has returned, or with a jmp_buf no setjmp has
   filled, unwinds to the program's entry point, which prints a message and aborts (status 134).

   There are no signals: sigsetjmp ignores savemask and siglongjmp is longjmp; _setjmp and _longjmp are setjmp and
   longjmp. */
#ifndef __CTK_SETJMP_H
#define __CTK_SETJMP_H

typedef struct __ctk_jmp_buf {
  unsigned long __token, __site, __sp, __reserved;
} jmp_buf[1];
typedef jmp_buf sigjmp_buf;

#define setjmp(env) __builtin_setjmp(env)
#define _setjmp(env) __builtin_setjmp(env)
#define sigsetjmp(env, savemask) __builtin_setjmp(env)

_Noreturn void longjmp(jmp_buf env, int val);
_Noreturn void _longjmp(jmp_buf env, int val);
_Noreturn void siglongjmp(sigjmp_buf env, int val);

#endif
