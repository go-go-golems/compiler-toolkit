// gccollect.c — how ctk-c's WASI port finds the GC's roots on the C stack (CTK-024, the design doc §3).
//
// Natively (gcc, clang: the reference builds) as the unix port: upstream's gchelper puts the registers in a jmp_buf on
// the stack (MICROPY_GCREGS_SETJMP) and scans the stack from there to its top.
//
// On wasm32 a C function's values live in Wasm locals (ctk-c: mid values, in registers or the native stack of whatever
// runs the module), which no scan of memory can see. A program built with ctk-c's -fgc-roots keeps them visible: before
// every call that may reach gc_collect, each value live across the call is stored into the caller's frame on the
// shadow stack, which is memory between our frame and the stack's top. So scanning the shadow stack finds every value
// a suspended caller still holds.
//
// Those values are what the compiled code holds, not what the source names: the optimizer may keep a pointer into an
// object (p + 16, an induction variable walking an array) instead of the object's address, and the GC only marks a
// block's exact head (VERIFY_PTR). So on wasm32 a word of the stack that points into an allocated block — its head or
// one of its tail blocks — marks that block's head. This is more conservative than upstream's scan (which ignores
// pointers into tails), never less.

#include "py/mpstate.h"
#include "py/gc.h"
#include "py/cstack.h"

#if MICROPY_ENABLE_GC

#if defined(__wasm__)

#define BLOCK_BYTES (MICROPY_BYTES_PER_GC_BLOCK)
// the allocation table: 2 bits a block, 4 blocks a byte (py/gc.c)
#define KIND(area, b) (((area)->gc_alloc_table_start[(b) / 4] >> (2 * ((b) & 3))) & 3)
#define KIND_FREE 0
#define KIND_TAIL 2

// the head of the allocated block `p` points into, or NULL
static void *block_head(mp_state_mem_area_t *area, uintptr_t p) {
    uintptr_t start = (uintptr_t)area->gc_pool_start;
    if (p < start || p >= (uintptr_t)area->gc_pool_end) {
        return NULL;
    }
    size_t b = (p - start) / BLOCK_BYTES;
    while (b > 0 && KIND(area, b) == KIND_TAIL) {
        b--;
    }
    if (KIND(area, b) == KIND_FREE || KIND(area, b) == KIND_TAIL) {
        return NULL;
    }
    return (void *)(start + b * BLOCK_BYTES);
}

// the shadow stack from `start` up to the top main recorded (main's frame holds no roots: it calls main_)
static MP_NOINLINE void collect_shadow_stack(uintptr_t *start) {
    uintptr_t *top = (uintptr_t *)MP_STATE_THREAD(stack_top);
    mp_state_mem_area_t *area = &MP_STATE_MEM(area);
    for (uintptr_t *p = start; p < top; p++) {
        void *head = block_head(area, *p);
        if (head != NULL) {
            gc_collect_root(&head, 1);
        }
    }
}

void gc_collect(void) {
    // the scan starts at this frame, which the array fills (16 bytes, the shadow stack's alignment): no word of an
    // older, deeper frame (a callee's slot area, still holding its pointers) is left in it to keep a dead object alive,
    // and the scanning function's own frame, below it, is not scanned
    volatile uintptr_t here[16 / sizeof(uintptr_t)] = {0};
    gc_collect_start();
    collect_shadow_stack((uintptr_t *)here);
    gc_collect_end();
}

#else

#include "shared/runtime/gchelper.h"

void gc_collect(void) {
    gc_collect_start();
    gc_helper_collect_regs_and_stack();
    gc_collect_end();
}

#endif

#endif // MICROPY_ENABLE_GC
