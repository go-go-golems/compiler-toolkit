/* crt1.c — the start of a WASI command: _start fetches the arguments, calls main(argc, argv) and exits with its
   result (exit runs the atexit handlers and flushes the streams). Linked only into programs that define main. */
#include <stdlib.h>
#include "__libc.h"

int main(int argc, char **argv);

__attribute__((export_name("_start"))) void _start(void) {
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
  exit(main((int)argc, argv));
}
