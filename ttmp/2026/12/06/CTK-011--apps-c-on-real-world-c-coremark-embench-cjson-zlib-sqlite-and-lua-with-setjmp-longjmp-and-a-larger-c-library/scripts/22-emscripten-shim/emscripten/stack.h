/* emscripten/stack.h — the shim (see ../emscripten.h): emscripten_stack_get_current is the shadow stack pointer, as
   the address of a local of a function that is not inlined (ctk-c puts it in its frame, at a fixed distance below the
   caller's stack pointer) */
#ifndef __CTK_EMSCRIPTEN_STACK_SHIM_H
#define __CTK_EMSCRIPTEN_STACK_SHIM_H
#include <stdint.h>
static uintptr_t emscripten_stack_get_current(void) {
  volatile char here[16];
  here[0] = 0;
  return (uintptr_t)here;
}
#endif
