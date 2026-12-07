/* strings.h — a declarations-only header of chibicc's port (CTK-023), for x86-64 Linux (LP64), chibicc's target: what
   chibicc's tests and its own sources use, so that no run reads the host's /usr/include. */
#ifndef CTK_SYS_STRINGS_H
#define CTK_SYS_STRINGS_H
#include <sys/types.h>
int strcasecmp(const char *a, const char *b);
int strncasecmp(const char *a, const char *b, size_t n);
#endif
