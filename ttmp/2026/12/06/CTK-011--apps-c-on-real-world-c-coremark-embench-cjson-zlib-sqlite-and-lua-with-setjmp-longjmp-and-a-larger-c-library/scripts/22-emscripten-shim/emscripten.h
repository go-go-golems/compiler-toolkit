/* emscripten.h — CTK-011 scripts/22-emscripten-sjlj.ts's shim for Emscripten's setjmp/longjmp tests: only what those
   tests call. emscripten_sleep (Asyncify: give the event loop a turn) is a no-op here, so test_asyncify_longjmp tests
   longjmp without Asyncify. emscripten_run_script (JavaScript) is not provided: a test that needs it does not compile. */
#ifndef __CTK_EMSCRIPTEN_SHIM_H
#define __CTK_EMSCRIPTEN_SHIM_H
#include <emscripten/console.h>
#include <emscripten/stack.h>
static inline void emscripten_sleep(unsigned ms) { (void)ms; }
#endif
