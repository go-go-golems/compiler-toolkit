// The setjmp of micropython-nothrow (CTK-024), the timing build shared by all four compilers.
// It returns once. The timed workload raises no exceptions, and a longjmp aborts.
#ifndef CTK_MPY_NOTHROW_SETJMP_H
#define CTK_MPY_NOTHROW_SETJMP_H
#include <stdio.h>
#include <stdlib.h>
typedef int jmp_buf[1];
#define setjmp(b) ((void)(b), 0)
static inline _Noreturn void ctk_mpy_nothrow(void) {
    fputs("micropython-nothrow: an exception was raised (this build cannot unwind)\n", stderr);
    abort();
}
#define longjmp(b, v) ((void)(b), (void)(v), ctk_mpy_nothrow())
#endif
