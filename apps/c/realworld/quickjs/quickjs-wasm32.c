/* quickjs-wasm32.c — QuickJS's engine (quickjs.c, unchanged) as ctk-c and the clang reference build compile it for
   wasm32. quickjs.c chooses its configuration from the platform, not from -D options, so this file defines the
   platform before including it, for this translation unit only:
   - __EMSCRIPTEN__, QuickJS's wasm32 configuration: DIRECT_DISPATCH 0 (the interpreter loop is a switch: ctk-c has
     no computed goto, and on WebAssembly both become a br_table), no CONFIG_ATOMICS (a WASI module has no threads,
     so there is no Atomics object), and malloc_usable_size is not asked (0);
   - CONFIG_STACK_CHECK again (Emscripten's build leaves it out): QuickJS compares __builtin_frame_address(0), the
     shadow stack pointer here, with a limit 1 MiB (JS_DEFAULT_STACK_SIZE) below where it started, so deep JavaScript
     recursion throws a RangeError instead of running the shadow stack into the data below it (the manifest gives the
     program 2 MiB of shadow stack). */
#define __EMSCRIPTEN__ 1
#define CONFIG_STACK_CHECK 1
#include "quickjs.c"
