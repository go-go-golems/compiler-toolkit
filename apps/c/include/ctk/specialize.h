/* ctk/specialize.h: annotations for mid's interpreter specializer (CTK-045). An interpreter that carries them, called
 * with constant bytecode, is replaced at that call by its work for that bytecode (packages/mid's specializeMid). Under
 * another compiler, and in mid after the specializer, they are nothing.
 *
 *   ctk_specialize_on(x)       one specialized copy of the code that follows per value of x (an integer or a pointer,
 *                              a constant whenever the specializer reaches it): the interpreter's program counter
 *   ctk_assume_constant(p, n)  the n bytes at p do not change from here on (the bytecode)
 *   ctk_assume_private(p, n)   the n bytes at p are reached only through p in this function (the operand stack) */
#ifndef CTK_SPECIALIZE_H
#define CTK_SPECIALIZE_H
#ifdef __ctk_c__
#define ctk_specialize_on(x) __builtin_ctk_specialize_on(x)
#define ctk_assume_constant(p, n) __builtin_ctk_assume_constant(p, n)
#define ctk_assume_private(p, n) __builtin_ctk_assume_private(p, n)
#else
#define ctk_specialize_on(x) ((void)0)
#define ctk_assume_constant(p, n) ((void)0)
#define ctk_assume_private(p, n) ((void)0)
#endif
#endif
