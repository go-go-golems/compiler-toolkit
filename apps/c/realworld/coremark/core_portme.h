/* core_portme.h — CoreMark's port layer for a WASI command built by ctk-c (or by clang for the reference build),
   written for CTK-011's harness (apps/c/realworld/coremark), not taken from CoreMark. The timer is the C library's
   clock() (CLOCKS_PER_SEC ticks: WASI's process CPU-time clock), the data block is on the stack, and the seeds are in
   volatile variables chosen by the kind of run (core_portme.c); ITERATIONS and TOTAL_DATA_SIZE come from -D. */
#ifndef CORE_PORTME_H
#define CORE_PORTME_H
#include <stddef.h>
#include <stdint.h>
#include <time.h>

#define HAS_FLOAT 1
#define HAS_TIME_H 1
#define USE_CLOCK 1
#define HAS_STDIO 1
#define HAS_PRINTF 1

typedef clock_t CORE_TICKS;

#if defined(__ctk_c__)
#define COMPILER_VERSION "ctk-c"
#elif defined(__clang__)
#define COMPILER_VERSION "clang " __clang_version__
#else
#define COMPILER_VERSION "unknown"
#endif
#ifndef COMPILER_FLAGS
#define COMPILER_FLAGS "(see apps/c/realworld/coremark/manifest.json)"
#endif
#define MEM_LOCATION "STACK"

typedef signed short ee_s16;
typedef unsigned short ee_u16;
typedef signed int ee_s32;
typedef double ee_f32;
typedef unsigned char ee_u8;
typedef unsigned int ee_u32;
typedef uintptr_t ee_ptr_int; /* 32 bits on wasm32, 64 natively (the time step's gcc and clang builds) */
typedef size_t ee_size_t;

#define align_mem(x) (void *)(4 + (((ee_ptr_int)(x)-1) & ~3))

#define SEED_METHOD SEED_VOLATILE
#define MEM_METHOD MEM_STACK
#define MULTITHREAD 1
#define USE_PTHREAD 0
#define USE_FORK 0
#define USE_SOCKET 0
#define MAIN_HAS_NOARGC 0
#define MAIN_HAS_NORETURN 0

extern ee_u32 default_num_contexts;

typedef struct CORE_PORTABLE_S {
  ee_u8 portable_id;
} core_portable;

void portable_init(core_portable *p, int *argc, char *argv[]);
void portable_fini(core_portable *p);

/* the kind of run, from the size unless -D says (CoreMark's convention) */
#if !defined(PROFILE_RUN) && !defined(PERFORMANCE_RUN) && !defined(VALIDATION_RUN)
#if (TOTAL_DATA_SIZE == 1200)
#define PROFILE_RUN 1
#elif (TOTAL_DATA_SIZE == 2000)
#define PERFORMANCE_RUN 1
#else
#define VALIDATION_RUN 1
#endif
#endif

#endif /* CORE_PORTME_H */
