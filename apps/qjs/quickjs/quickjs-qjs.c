/* quickjs-qjs.c — QuickJS's engine as apps/qjs compiles it: quickjs.c (patched by ctk-qjs.patch, which includes
   c/ctk-qjs.h: the specialization annotations and the image type) in QuickJS's wasm32 configuration, as
   apps/c/realworld/quickjs's quickjs-wasm32.c builds it (__EMSCRIPTEN__: DIRECT_DISPATCH 0, the interpreter loop is a
   switch, and no Atomics; CONFIG_STACK_CHECK: deep recursion throws a RangeError), followed in the same translation
   unit by apps/qjs's C that needs quickjs.c's own types: the binding of compiled code (c/ctk-qjs-bind.c) and the
   build-time dump (c/ctk-qjs-dump.c). */
#define __EMSCRIPTEN__ 1
#define CONFIG_STACK_CHECK 1
#include "quickjs.c"
#include "ctk-qjs-bind.c"
#include "ctk-qjs-dump.c"
#ifdef CTK_QJS_PROGRAM
/* a built program: its images, stubs and bytecode (src/images.ts), from the build's own include directory */
#include "ctk-qjs-program.c"
#endif
