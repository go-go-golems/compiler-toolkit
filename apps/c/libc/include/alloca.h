/* alloca.h — alloca(size): a block on the stack, freed when the calling function returns (GCC's __builtin_alloca) */
#ifndef _ALLOCA_H
#define _ALLOCA_H
#include <stddef.h>
#define alloca(size) __builtin_alloca(size)
#endif
