/* crt1.c — the start of a WASI command: _start fetches the arguments, calls main(argc, argv) and exits with its
   result (exit runs the atexit handlers and flushes the streams). Linked only into programs that define main. */
#include <stdlib.h>
#include "__libc.h"

static int args(char ***out);

#ifdef __clang__
/* clang, when it compiles the library: on wasm it renames main(int, char **) to __main_argc_argv, and a main(void)
   defines __main_void itself; this weak __main_void is the one used when main takes arguments (the undefined weak
   __main_argc_argv of a main(void) program is never called) */
__attribute__((weak)) int __main_argc_argv(int argc, char **argv);
__attribute__((weak)) int __main_void(void) {
  char **argv;
  int argc = args(&argv);
  return __main_argc_argv(argc, argv);
}
__attribute__((export_name("_start"))) void _start(void) { exit(__main_void()); }
#else
int main(int argc, char **argv);

__attribute__((export_name("_start"))) void _start(void) {
  char **argv;
  int argc = args(&argv);
  exit(main(argc, argv));
}
#endif

/* the program's arguments from WASI, null-terminated; none when there is no memory for them */
static int args(char ***out) {
  size_t argc = 0, size = 0;
  char **argv = 0;
  if (__wasi_args_sizes_get(&argc, &size) == 0 && argc) {
    argv = malloc((argc + 1) * sizeof(char *));
    char *buf = malloc(size ? size : 1);
    if (!argv || !buf || __wasi_args_get(argv, buf) != 0) argc = 0;
    else argv[argc] = 0;
  }
  if (!argv) {
    static char *none[1];
    argv = none;
    argc = 0;
  }
  *out = argv;
  return (int)argc;
}
