// mpconfigport.h — MicroPython's configuration for ctk-c's WASI port (CTK-024): a command-line interpreter over WASI
// stdio and the WASI filesystem, in the shape of upstream's unix and webassembly ports, without what a WASI command
// cannot have (threads, sockets, terminals, signals, native code). The same configuration builds natively (gcc, clang:
// the reference and the timing baseline) and for wasm32 (ctk-c, clang --target=wasm32-wasip1).

#include <stdint.h>
#include <stdlib.h>

// the "everything" level (as the unix port's coverage variant): as much of the language and extmod as a WASI
// command can have, for the widest test coverage
#define MICROPY_CONFIG_ROM_LEVEL (MICROPY_CONFIG_ROM_LEVEL_EVERYTHING)

// non-local returns through setjmp/longjmp (ctk-c's longjmp unwinds by returning, CTK-011)
#define MICROPY_NLR_SETJMP (1)

#define MICROPY_ENABLE_GC (1)
// natively the registers are found with setjmp (upstream's gchelper_generic.c); on wasm32 gccollect.c scans the shadow
// stack, where ctk-c's -fgc-roots keeps every value a call into the collector may need (the design doc, §3)
#define MICROPY_GCREGS_SETJMP (1)
#define MICROPY_ENABLE_FINALISER (1)
#define MICROPY_STACK_CHECK (1)
#define MICROPY_ALLOC_PATH_MAX (4096) // PATH_MAX (the tests import modules with names of 100 characters and more)
#define MICROPY_PERSISTENT_CODE_LOAD (1)
#define MICROPY_COMP_ALLOW_TOP_LEVEL_AWAIT (0)
#define MICROPY_LONGINT_IMPL (MICROPY_LONGINT_IMPL_MPZ)
#define MICROPY_FLOAT_IMPL (MICROPY_FLOAT_IMPL_DOUBLE)
#define MICROPY_ENABLE_DOC_STRING (1)
#define MICROPY_WARNINGS (1)
// what upstream's unix variants add (ports/unix/variants/mpconfigvariant_common.h) that a WASI command can have
#define MICROPY_ERROR_REPORTING (MICROPY_ERROR_REPORTING_DETAILED)
#define MICROPY_DEBUG_PRINTERS (1)
#define MICROPY_ENABLE_EMERGENCY_EXCEPTION_BUF (1)
#define MICROPY_EMERGENCY_EXCEPTION_BUF_SIZE (256)
#define MICROPY_MALLOC_USES_ALLOCATED_SIZE (1)
#define MICROPY_MEM_STATS (1)
#define MICROPY_PY_GC_COLLECT_RETVAL (1)
#define MICROPY_PY_STR_BYTES_CMP_WARN (1)
#define MICROPY_PY_SYS_EXC_INFO (1)
#define MICROPY_ERROR_PRINTER (&mp_stderr_print)
#define MICROPY_DEBUG_PRINTER (&mp_stderr_print)
// MicroPython's own errno numbers (Linux's), which the tests print; the C library's are translated where vfs_posix
// reports them (errno_wasi.h). <errno.h> for the files that use errno itself (py/reader.c)
#define MICROPY_USE_INTERNAL_ERRNO (1)
#include <errno.h>
#define MICROPY_USE_INTERNAL_PRINTF (0)
#define MICROPY_EPOCH_IS_1970 (1)
#define MICROPY_HELPER_REPL (1)
#define MICROPY_REPL_EMACS_KEYS (0)
#define MICROPY_USE_READLINE (0)
#define MICROPY_PY_SYS_PLATFORM "wasi"
#define MICROPY_PY_SYS_PATH_ARGV_DEFAULTS (0)
#define MICROPY_PY_SYS_EXIT (1)
#define MICROPY_PY_SYS_ATEXIT (1)
#define MICROPY_PY_SYS_STDFILES (1)
#define MICROPY_PY_BUILTINS_INPUT (0)
#define MICROPY_MODULE_OVERRIDE_MAIN_IMPORT (1)
#define MICROPY_PYEXEC_ENABLE_EXIT_CODE_HANDLING (1)

// files: the host's filesystem (WASI preopens) mounted at / through VfsPosix, as the unix port
#define MICROPY_VFS (1)
#define MICROPY_VFS_POSIX (1)
#define MICROPY_READER_VFS (1)
#define MICROPY_READER_POSIX (1)
#define MICROPY_HELPER_LEXER_UNIX (1)
#define MICROPY_PY_OS_STATVFS (0)
// FAT and littlefs images in memory (the tests' RAM block devices): the unix port's settings
#define MICROPY_FATFS_ENABLE_LFN (1)
#define MICROPY_FATFS_RPATH (2)
#define MICROPY_FATFS_MAX_SS (4096)
#define MICROPY_FATFS_LFN_CODE_PAGE 437
#define MICROPY_PY_OS_URANDOM (0)

// time: clock_gettime through WASI
#define MICROPY_PY_TIME_GMTIME_LOCALTIME_MKTIME (1)
#define MICROPY_PY_TIME_TIME_TIME_NS (1)
#define MICROPY_PY_TIME_INCLUDEFILE "modtime_port.c"

// what a WASI command does not have
#define MICROPY_PY_THREAD (0)
#define MICROPY_PY_SOCKET (0)
#define MICROPY_PY_NETWORK (0)
#define MICROPY_PY_SSL (0)
#define MICROPY_PY_MACHINE (0)
#define MICROPY_PY_BLUETOOTH (0)
#define MICROPY_PY_SELECT (0)
#define MICROPY_PY_ASYNCIO (0)
#define MICROPY_PY_BTREE (0)
#define MICROPY_PY_OS_DUPTERM (0)

#define MICROPY_KBD_EXCEPTION (0)

// a deterministic seed (no entropy source is assumed): random's output is still checked only by its own tests
#define MICROPY_PY_RANDOM_SEED_INIT_FUNC (0x2545f491)

#define MP_SSIZE_MAX (0x7fffffff)
typedef long mp_off_t;
#define MICROPY_HW_BOARD_NAME "ctk-c"
#define MICROPY_HW_MCU_NAME "wasi"
#define MP_STATE_PORT MP_STATE_VM

// DT_xxx from dirent.h
#ifndef _GNU_SOURCE
#define _GNU_SOURCE
#endif

extern const struct _mp_print_t mp_stderr_print;
