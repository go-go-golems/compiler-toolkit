// mphalport.h — the HAL of ctk-c's WASI port (CTK-024): stdio and clocks through the C library (WASI underneath)

#include <errno.h>
#include <unistd.h>
#include <stdbool.h>

#ifndef CHAR_CTRL_C
#define CHAR_CTRL_C (3)
#endif

// no interrupt character: a WASI command has no terminal and no signals
static inline void mp_hal_set_interrupt_char(char c) {
    (void)c;
}

void mp_hal_delay_us(mp_uint_t us);
#define mp_hal_ticks_cpu() 0

// PEP 475: retry a call interrupted by a signal (no signals here, but VfsPosix uses the macro)
#define MP_HAL_RETRY_SYSCALL(ret, syscall, raise) { \
        for (;;) { \
            ret = syscall; \
            if (ret == -1) { \
                int err = errno; \
                if (err == EINTR) { \
                    continue; \
                } \
                raise; \
            } \
            break; \
        } \
}

#define RAISE_ERRNO(err_flag, error_val) \
    { if (err_flag == -1) \
      { mp_raise_OSError(error_val); } }

// in lieu of a WFI
#define MICROPY_INTERNAL_WFE(TIMEOUT_MS) mp_hal_delay_us(500)
