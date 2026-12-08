// setjmp.h — the setjmp of micropython-nothrow (CTK-024): it returns once and longjmp stops the program, so MicroPython's
// nlr (MICROPY_NLR_SETJMP) builds without setjmp. That program exists for one comparison: clang --target=wasm32
// compiles a real setjmp to Wasm exception handling, which apps/wasm does not implement, so this is the build all four
// timed builds (gcc, clang, clang→wasm32→ours, ctk-c) can share. Its workload raises no exception; one that did would
// stop with the message below and fail its check.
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
