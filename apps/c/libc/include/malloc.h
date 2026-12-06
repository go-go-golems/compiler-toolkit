/* malloc.h — glibc's malloc.h, the part ctk-c's C library has: the stdlib.h allocator and malloc_usable_size
   (libc/src/malloc.c) */
#ifndef __CTK_MALLOC_H
#define __CTK_MALLOC_H
#include <stdlib.h>
size_t malloc_usable_size(void *p);
#endif
