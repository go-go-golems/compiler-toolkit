/* libgen.h — a declarations-only header of chibicc's port (CTK-023), for x86-64 Linux (LP64), chibicc's target: what
   chibicc's tests and its own sources use, so that no run reads the host's /usr/include. */
#ifndef CTK_SYS_LIBGEN_H
#define CTK_SYS_LIBGEN_H
char *basename(char *path);
char *dirname(char *path);
#endif
