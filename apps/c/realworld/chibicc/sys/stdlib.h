/* stdlib.h — a declarations-only header of chibicc's port (CTK-023), for x86-64 Linux (LP64), chibicc's target: what
   chibicc's tests and its own sources use, so that no run reads the host's /usr/include. */
#ifndef CTK_SYS_STDLIB_H
#define CTK_SYS_STDLIB_H
#include <sys/types.h>
#define NULL ((void *)0)
#define EXIT_SUCCESS 0
#define EXIT_FAILURE 1
void *malloc(size_t n);
void *calloc(size_t n, size_t size);
void *realloc(void *p, size_t n);
void free(void *p);
void exit(int status);
void _Exit(int status);
void abort(void);
int atexit(void (*f)(void));
char *getenv(const char *name);
int atoi(const char *s);
long atol(const char *s);
long strtol(const char *s, char **end, int base);
long long strtoll(const char *s, char **end, int base);
unsigned long strtoul(const char *s, char **end, int base);
unsigned long long strtoull(const char *s, char **end, int base);
double strtod(const char *s, char **end);
long double strtold(const char *s, char **end);
int mkstemp(char *tmpl);
void qsort(void *base, size_t n, size_t size, int (*cmp)(const void *, const void *));
int abs(int x);
long labs(long x);
#endif
