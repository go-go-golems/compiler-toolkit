// main.c — ctk-c's WASI port of MicroPython (CTK-024): the command line of upstream's unix port, smaller.
//
//   micropython [-v] [-O[N]] [-X heapsize=N[K|M]] [-X compile-only] [-c COMMAND | -m MODULE | FILE | -] [ARG…]
//
// A file runs as the unix port runs it: sys.path[0] is its directory, sys.argv the file and the arguments after it, an
// uncaught exception is printed on stderr and exits with 1, SystemExit exits with its value. Without a file the program
// is read from stdin (there is no REPL: a WASI command has no terminal). Files are the host's, mounted at / through
// VfsPosix.
//
// A WASI command starts in "/". When the environment has PWD (as a shell sets it) a WASI build changes to it first, so
// that a test run from its directory (upstream's run-tests.py runs each test in the test's directory) opens its data
// files the same way on every build; a native build keeps the directory it was started in.
//
// MPY_GC_STRESS (a -D): a collection before every allocation (gc.threshold(0) from the start), the stress test of the
// GC's roots (the design doc §3.4). MPY_NO_COLLECT: no automatic collection (micropython-nothrow).
//
// Parts are adapted from ports/unix/main.c (MIT, Damien P. George and the MicroPython contributors).

#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <unistd.h>

#include "py/builtin.h"
#include "py/compile.h"
#include "py/cstack.h"
#include "py/gc.h"
#include "py/lexer.h"
#include "py/mperrno.h"
#include "py/mphal.h"
#include "py/runtime.h"
#include "py/misc.h"
#include "extmod/vfs.h"
#include "extmod/vfs_posix.h"

#ifndef MPY_HEAP_SIZE
#define MPY_HEAP_SIZE (1024 * 1024 * (sizeof(mp_uint_t) / 4))
#endif
// the C stack the recursion check allows (on wasm32: the shadow stack, which ctk-c's manifest sizes at 1 MiB)
#ifndef MPY_STACK_LIMIT
#define MPY_STACK_LIMIT (512 * 1024)
#endif

static long heap_size = MPY_HEAP_SIZE;
// -X compile-only: parse and compile, do not run
static bool compile_only = false;

#define FORCED_EXIT (0x100)

// SystemExit: FORCED_EXIT and its value; anything else is printed and gives 1 (as the unix port)
static int handle_uncaught_exception(mp_obj_base_t *exc) {
    if (mp_obj_is_subclass_fast(MP_OBJ_FROM_PTR(exc->type), MP_OBJ_FROM_PTR(&mp_type_SystemExit))) {
        mp_obj_t exit_val = mp_obj_exception_get_value(MP_OBJ_FROM_PTR(exc));
        mp_int_t val = 0;
        if (exit_val != mp_const_none && !mp_obj_get_int_maybe(exit_val, &val)) {
            val = 1;
        }
        return FORCED_EXIT | (val & 255);
    }
    mp_obj_print_exception(&mp_stderr_print, MP_OBJ_FROM_PTR(exc));
    return 1;
}

#define SRC_STR 1
#define SRC_FILE 2
#define SRC_STDIN 3

static int execute(int kind, const char *source) {
    nlr_buf_t nlr;
    if (nlr_push(&nlr) == 0) {
        mp_lexer_t *lex;
        if (kind == SRC_STR) {
            lex = mp_lexer_new_from_str_len(MP_QSTR__lt_stdin_gt_, source, strlen(source), false);
        } else if (kind == SRC_FILE) {
            lex = mp_lexer_new_from_file(qstr_from_str(source));
        } else {
            lex = mp_lexer_new_from_fd(MP_QSTR__lt_stdin_gt_, 0, false);
        }
        qstr source_name = lex->source_name;
        if (kind == SRC_FILE) {
            mp_store_global(MP_QSTR___file__, MP_OBJ_NEW_QSTR(source_name));
        }
        mp_parse_tree_t tree = mp_parse(lex, MP_PARSE_FILE_INPUT);
        mp_obj_t fun = mp_compile(&tree, source_name, false);
        if (!compile_only) {
            mp_call_function_0(fun);
        }
        mp_handle_pending(MP_HANDLE_PENDING_CALLBACKS_AND_EXCEPTIONS);
        nlr_pop();
        return 0;
    } else {
        mp_handle_pending(MP_HANDLE_PENDING_CALLBACKS_AND_CLEAR_EXCEPTIONS);
        return handle_uncaught_exception(nlr.ret_val);
    }
}

static void set_sys_argv(char *argv[], int argc, int start) {
    for (int i = start; i < argc; i++) {
        mp_obj_list_append(mp_sys_argv, MP_OBJ_NEW_QSTR(qstr_from_str(argv[i])));
    }
}

static int usage(const char *prog) {
    fprintf(stderr, "usage: %s [-v] [-O[N]] [-X heapsize=N[K|M]] [-X compile-only] [-c COMMAND | -m MODULE | FILE | -] [ARG...]\n", prog);
    return 2;
}

// the options that must be known before the heap exists
static int pre_options(int argc, char **argv) {
    for (int a = 1; a < argc; a++) {
        if (argv[a][0] != '-' || argv[a][1] == 0) {
            break;
        }
        if (strcmp(argv[a], "-X") == 0) {
            if (a + 1 >= argc) {
                return usage(argv[0]);
            }
            if (strcmp(argv[a + 1], "compile-only") == 0) {
                compile_only = true;
            } else if (strncmp(argv[a + 1], "heapsize=", 9) == 0) {
                char *end;
                heap_size = strtol(argv[a + 1] + 9, &end, 0);
                if (*end == 'K' || *end == 'k') {
                    heap_size *= 1024;
                } else if (*end == 'M' || *end == 'm') {
                    heap_size *= 1024 * 1024;
                }
            }
            a++;
        } else if (strcmp(argv[a], "-c") == 0 || strcmp(argv[a], "-m") == 0) {
            break;
        }
    }
    return 0;
}

MP_NOINLINE static int main_(int argc, char **argv);

int main(int argc, char **argv) {
    // the stack's top, before any other local of ours is on it
    mp_cstack_init_with_sp_here(MPY_STACK_LIMIT);
    return main_(argc, argv);
}

MP_NOINLINE static int main_(int argc, char **argv) {
    #if defined(__wasi__)
    // a WASI command has no inherited working directory: PWD stands for it (natively the process has its own)
    const char *pwd = getenv("PWD");
    if (pwd != NULL && pwd[0] == '/') {
        if (chdir(pwd) != 0) {
            // not fatal: relative paths stay relative to "/"
        }
    }
    #endif
    int err = pre_options(argc, argv);
    if (err) {
        return err;
    }
    char *heap = malloc(heap_size);
    if (heap == NULL) {
        fprintf(stderr, "%s: no memory for a heap of %ld bytes\n", argv[0], heap_size);
        return 1;
    }
    gc_init(heap, heap + heap_size);
    mp_init();
    #if defined(MPY_GC_STRESS)
    // a collection before every allocation
    MP_STATE_MEM(gc_alloc_threshold) = 0;
    #endif
    #if defined(MPY_NO_COLLECT)
    // no collection unless the program asks (gc.disable() from the start): for a build whose roots the scan cannot see
    // (clang's wasm32 module keeps them in Wasm locals); a heap too small fails with MemoryError, never with a wrong
    // result. micropython-nothrow, the design doc §5
    MP_STATE_MEM(gc_auto_collect_enabled) = 0;
    #endif

    {
        // the host's filesystem at /, the current VFS (as the unix port)
        mp_obj_t args[2] = {
            MP_OBJ_TYPE_GET_SLOT(&mp_type_vfs_posix, make_new)(&mp_type_vfs_posix, 0, 0, NULL),
            MP_OBJ_NEW_QSTR(MP_QSTR__slash_),
        };
        mp_vfs_mount(2, args, (mp_map_t *)&mp_const_empty_map);
        MP_STATE_VM(vfs_cur) = MP_STATE_VM(vfs_mount_table);
        while (MP_STATE_VM(vfs_cur)->next != NULL) {
            MP_STATE_VM(vfs_cur) = MP_STATE_VM(vfs_cur)->next;
        }
    }

    // sys.path: "" (later the script's directory) and MICROPYPATH's entries
    mp_sys_path = mp_obj_new_list(0, NULL);
    mp_obj_list_append(mp_sys_path, MP_OBJ_NEW_QSTR(MP_QSTR_));
    const char *path = getenv("MICROPYPATH");
    while (path != NULL && *path) {
        const char *end = strchr(path, ':');
        size_t n = end ? (size_t)(end - path) : strlen(path);
        mp_obj_list_append(mp_sys_path, mp_obj_new_str_via_qstr(path, n));
        path = end ? end + 1 : NULL;
    }
    mp_obj_list_init(MP_OBJ_TO_PTR(mp_sys_argv), 0);

    int ret = -1;
    int a = 1;
    for (; a < argc; a++) {
        if (argv[a][0] == '-' && argv[a][1] != 0) {
            if (strcmp(argv[a], "-X") == 0) {
                a++;
            } else if (strcmp(argv[a], "-v") == 0) {
                // verbose: with -v -v the compiled bytecode is printed (MICROPY_DEBUG_PRINTERS)
                MP_STATE_VM(mp_verbose_flag)++;
            } else if (strncmp(argv[a], "-O", 2) == 0) {
                // -O[N] or -OO…: the optimisation level (as the unix port)
                if (unichar_isdigit(argv[a][2])) {
                    MP_STATE_VM(mp_optimise_value) = argv[a][2] & 0xf;
                } else {
                    MP_STATE_VM(mp_optimise_value) = 0;
                    for (char *p = argv[a] + 1; *p == 'O'; p++) {
                        MP_STATE_VM(mp_optimise_value)++;
                    }
                }
            } else if (strcmp(argv[a], "-c") == 0) {
                if (a + 1 >= argc) {
                    return usage(argv[0]);
                }
                set_sys_argv(argv, a + 1, a);
                set_sys_argv(argv, argc, a + 2);
                ret = execute(SRC_STR, argv[a + 1]);
                break;
            } else if (strcmp(argv[a], "-m") == 0) {
                if (a + 1 >= argc) {
                    return usage(argv[0]);
                }
                set_sys_argv(argv, argc, a + 1);
                mp_obj_t import_args[4] = { mp_obj_new_str_from_cstr(argv[a + 1]), mp_const_none, mp_const_none, mp_const_false };
                nlr_buf_t nlr;
                if (nlr_push(&nlr) == 0) {
                    mp_builtin___import__(MP_ARRAY_SIZE(import_args), import_args);
                    nlr_pop();
                    ret = 0;
                } else {
                    ret = handle_uncaught_exception(nlr.ret_val);
                }
                break;
            } else {
                return usage(argv[0]);
            }
        } else {
            if (strcmp(argv[a], "-") != 0) {
                // sys.path[0]: the script's directory
                const char *slash = strrchr(argv[a], '/');
                if (slash != NULL) {
                    mp_obj_list_store(mp_sys_path, MP_OBJ_NEW_SMALL_INT(0), mp_obj_new_str_via_qstr(argv[a], slash - argv[a]));
                }
                set_sys_argv(argv, argc, a);
                // a missing file: the unix port's message, and 2 as CPython
                FILE *f = fopen(argv[a], "rb");
                if (f == NULL) {
                    fprintf(stderr, "%s: can't open file '%s'\n", argv[0], argv[a]);
                    ret = 2;
                    break;
                }
                fclose(f);
                ret = execute(SRC_FILE, argv[a]);
            } else {
                set_sys_argv(argv, argc, a);
                ret = execute(SRC_STDIN, NULL);
            }
            break;
        }
    }
    if (ret == -1) {
        #if defined(__wasi__)
        // WASI reports every standard stream as a terminal: read the program from stdin
        if (0) {
        #else
        if (isatty(STDIN_FILENO)) {
        #endif
            // no REPL in this port (upstream's unix port starts one here)
            fprintf(stderr, "%s: no REPL in this port: give a file, -c or -m\n", argv[0]);
            ret = 2;
        } else {
            ret = execute(SRC_STDIN, NULL);
        }
    }

    #if MICROPY_PY_SYS_ATEXIT
    if (mp_obj_is_callable(MP_STATE_VM(sys_exitfunc))) {
        mp_call_function_0(MP_STATE_VM(sys_exitfunc));
    }
    #endif
    mp_deinit();
    fflush(stdout);
    return ret & 0xff;
}

void nlr_jump_fail(void *val) {
    fprintf(stderr, "FATAL: uncaught NLR %p\n", val);
    exit(1);
}
