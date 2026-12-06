/* strings.h — ctk-c's C library */
#ifndef __CTK_STRINGS_H
#define __CTK_STRINGS_H
#include <stddef.h>
int strcasecmp(const char *a, const char *b);
int strncasecmp(const char *a, const char *b, size_t n);
int ffs(int i);
#endif
