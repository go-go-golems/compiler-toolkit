/* corpus-only shim (scripts/04-c-testsuite.ts): prototypes */
#ifndef SHIM_STDLIB_H
#define SHIM_STDLIB_H
#include <stddef.h>
void *malloc(size_t n);
void *calloc(size_t n, size_t m);
void *realloc(void *p, size_t n);
void free(void *p);
void exit(int code);
void abort(void);
int abs(int x);
long labs(long x);
int atoi(const char *s);
long strtol(const char *s, char **end, int base);
#define EXIT_SUCCESS 0
#define EXIT_FAILURE 1
#endif
