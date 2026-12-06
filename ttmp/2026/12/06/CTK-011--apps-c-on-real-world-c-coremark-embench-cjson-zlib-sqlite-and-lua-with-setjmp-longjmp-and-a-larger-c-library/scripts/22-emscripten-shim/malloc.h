/* malloc.h — the shim (see emscripten.h): ctk-c's library has no mallinfo; this one reports zeros, so a test that
   compares two mallinfo results cannot see a leak (the script reports such a test as vacuous) */
#ifndef __CTK_MALLOC_SHIM_H
#define __CTK_MALLOC_SHIM_H
#include <stddef.h>
#include <stdlib.h>
struct mallinfo {
  size_t arena, ordblks, smblks, hblks, hblkhd, usmblks, fsmblks, uordblks, fordblks, keepcost;
};
static inline struct mallinfo mallinfo(void) {
  struct mallinfo m = { 0 };
  return m;
}
#endif
