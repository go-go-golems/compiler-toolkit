/* setjmp.h — ctk-c's C library. WebAssembly has no way to save and restore the call stack (no exception handling
   in the MVP and 2.0 features ctk-c targets), so setjmp and longjmp are not provided: using them is a compile error. */
#ifndef __CTK_SETJMP_H
#define __CTK_SETJMP_H
#error "setjmp.h: setjmp and longjmp are not supported by ctk-c on wasm32 (no way to unwind the wasm stack)"
#endif
