/* stdlib.c — integer conversions, sorting and searching, arithmetic, rand, the environment, and the end of a program
   (exit runs the atexit handlers in reverse order, flushes the streams and calls WASI's proc_exit) */
#include <ctype.h>
#include <errno.h>
#include <inttypes.h>
#include <limits.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include "__libc.h"

/* ------------------------------------------------------------------ integers from text */
static int digit(int c) {
  if ((unsigned)c - '0' < 10) return c - '0';
  if ((unsigned)(c | 32) - 'a' < 26) return (c | 32) - 'a' + 10;
  return 99;
}

/* parse an integer: skip spaces, a sign, a prefix (base 0 or 16); *ovf when the magnitude exceeds 2^64 - 1 */
static unsigned long long scan(const char *s, char **end, int base, int *neg, int *ovf) {
  const char *p = s;
  *neg = 0;
  *ovf = 0;
  if (base < 0 || base == 1 || base > 36) {
    errno = EINVAL;
    if (end) *end = (char *)s;
    return 0;
  }
  while (isspace((unsigned char)*p)) p++;
  if (*p == '+' || *p == '-') *neg = *p++ == '-';
  if ((base == 0 || base == 16) && p[0] == '0' && (p[1] | 32) == 'x' && digit((unsigned char)p[2]) < 16) {
    p += 2;
    base = 16;
  } else if (base == 0)
    base = p[0] == '0' ? 8 : 10;
  unsigned long long v = 0;
  const char *start = p;
  for (int d; (d = digit((unsigned char)*p)) < base; p++) {
    if (v > (ULLONG_MAX - (unsigned)d) / (unsigned)base) *ovf = 1;
    v = v * (unsigned)base + (unsigned)d;
  }
  if (p == start) {
    if (end) *end = (char *)s;
    *neg = 0;
    return 0;
  }
  if (end) *end = (char *)p;
  return v;
}

unsigned long long strtoull(const char *restrict s, char **restrict end, int base) {
  int neg, ovf;
  unsigned long long v = scan(s, end, base, &neg, &ovf);
  if (ovf) {
    errno = ERANGE;
    return ULLONG_MAX;
  }
  return neg ? -v : v;
}

long long strtoll(const char *restrict s, char **restrict end, int base) {
  int neg, ovf;
  unsigned long long v = scan(s, end, base, &neg, &ovf);
  if (ovf || v > (neg ? (unsigned long long)LLONG_MAX + 1 : (unsigned long long)LLONG_MAX)) {
    errno = ERANGE;
    return neg ? LLONG_MIN : LLONG_MAX;
  }
  return neg ? (long long)-v : (long long)v;
}

unsigned long strtoul(const char *restrict s, char **restrict end, int base) {
  int neg, ovf;
  unsigned long long v = scan(s, end, base, &neg, &ovf);
  if (ovf || v > ULONG_MAX) {
    errno = ERANGE;
    return ULONG_MAX;
  }
  return neg ? (unsigned long)-v : (unsigned long)v;
}

long strtol(const char *restrict s, char **restrict end, int base) {
  int neg, ovf;
  unsigned long long v = scan(s, end, base, &neg, &ovf);
  if (ovf || v > (neg ? (unsigned long long)LONG_MAX + 1 : (unsigned long long)LONG_MAX)) {
    errno = ERANGE;
    return neg ? LONG_MIN : LONG_MAX;
  }
  return neg ? (long)-v : (long)v;
}

intmax_t strtoimax(const char *restrict s, char **restrict end, int base) { return strtoll(s, end, base); }
uintmax_t strtoumax(const char *restrict s, char **restrict end, int base) { return strtoull(s, end, base); }
int atoi(const char *s) { return (int)strtol(s, 0, 10); }
long atol(const char *s) { return strtol(s, 0, 10); }
long long atoll(const char *s) { return strtoll(s, 0, 10); }
double atof(const char *s) { return strtod(s, 0); }

/* ------------------------------------------------------------------ arithmetic */
int abs(int x) { return x < 0 ? -x : x; }
long labs(long x) { return x < 0 ? -x : x; }
long long llabs(long long x) { return x < 0 ? -x : x; }
intmax_t imaxabs(intmax_t x) { return x < 0 ? -x : x; }
div_t div(int a, int b) { return (div_t){ a / b, a % b }; }
ldiv_t ldiv(long a, long b) { return (ldiv_t){ a / b, a % b }; }
lldiv_t lldiv(long long a, long long b) { return (lldiv_t){ a / b, a % b }; }
imaxdiv_t imaxdiv(intmax_t a, intmax_t b) { return (imaxdiv_t){ a / b, a % b }; }

/* ------------------------------------------------------------------ sorting and searching */
typedef int (*cmp_fn)(const void *, const void *);

/* stable merge sort of n elements of size sz at b, with tmp (n / 2 + 1 elements) as scratch */
static void msort(char *b, size_t n, size_t sz, cmp_fn cmp, char *tmp) {
  if (n <= 8) {
    for (size_t i = 1; i < n; i++) {
      size_t j = i;
      if (cmp(b + (j - 1) * sz, b + i * sz) <= 0) continue;
      memcpy(tmp, b + i * sz, sz);
      while (j > 0 && cmp(b + (j - 1) * sz, tmp) > 0) {
        memcpy(b + j * sz, b + (j - 1) * sz, sz);
        j--;
      }
      memcpy(b + j * sz, tmp, sz);
    }
    return;
  }
  size_t h = n / 2;
  msort(b, h, sz, cmp, tmp);
  msort(b + h * sz, n - h, sz, cmp, tmp);
  if (cmp(b + (h - 1) * sz, b + h * sz) <= 0) return;
  memcpy(tmp, b, h * sz);
  size_t i = 0, j = h, k = 0;
  while (i < h && j < n) {
    if (cmp(tmp + i * sz, b + j * sz) <= 0) memcpy(b + k++ * sz, tmp + i++ * sz, sz);
    else memcpy(b + k++ * sz, b + j++ * sz, sz);
  }
  if (i < h) memcpy(b + k * sz, tmp + i * sz, (h - i) * sz);
}

static void swap(char *a, char *b, size_t sz) {
  for (size_t i = 0; i < sz; i++) {
    char t = a[i];
    a[i] = b[i];
    b[i] = t;
  }
}

/* in place, when there is no memory for the merge sort's scratch */
static void heapsort(char *b, size_t n, size_t sz, cmp_fn cmp) {
  for (size_t k = n; k-- > 0;) {
    for (size_t i = k, c; (c = 2 * i + 1) < n; i = c) {
      if (c + 1 < n && cmp(b + c * sz, b + (c + 1) * sz) < 0) c++;
      if (cmp(b + i * sz, b + c * sz) >= 0) break;
      swap(b + i * sz, b + c * sz, sz);
    }
  }
  for (size_t m = n; m-- > 1;) {
    swap(b, b + m * sz, sz);
    for (size_t i = 0, c; (c = 2 * i + 1) < m; i = c) {
      if (c + 1 < m && cmp(b + c * sz, b + (c + 1) * sz) < 0) c++;
      if (cmp(b + i * sz, b + c * sz) >= 0) break;
      swap(b + i * sz, b + c * sz, sz);
    }
  }
}

void qsort(void *base, size_t n, size_t sz, int (*cmp)(const void *, const void *)) {
  if (n < 2 || !sz) return;
  char *tmp = malloc((n / 2 + 1) * sz);
  if (tmp) {
    msort(base, n, sz, cmp, tmp);
    free(tmp);
  } else
    heapsort(base, n, sz, cmp);
}

void *bsearch(const void *key, const void *base, size_t n, size_t sz, int (*cmp)(const void *, const void *)) {
  const char *b = base;
  while (n) {
    const char *mid = b + (n / 2) * sz;
    int c = cmp(key, mid);
    if (!c) return (void *)mid;
    if (c > 0) {
      b = mid + sz;
      n -= n / 2 + 1;
    } else
      n /= 2;
  }
  return 0;
}

/* ------------------------------------------------------------------ rand: glibc's additive feedback generator
   (TYPE_3: r[i] = r[i-3] + r[i-31], seeded by the Park-Miller generator, the first 310 values discarded), so that
   programs print the same numbers as with glibc */
static uint32_t rstate[34];
static int rpos = -1;

void srand(unsigned seed) {
  int32_t r[34];
  r[0] = seed ? (int32_t)seed : 1;
  for (int i = 1; i < 31; i++) {
    /* 16807 * r[i-1] mod (2^31 - 1), Schrage's method as glibc computes it */
    int32_t hi = r[i - 1] / 127773, lo = r[i - 1] % 127773;
    int32_t w = 16807 * lo - 2836 * hi;
    r[i] = w < 0 ? w + 2147483647 : w;
  }
  for (int i = 31; i < 34; i++) r[i] = r[i - 31];
  for (int i = 0; i < 34; i++) rstate[i] = (uint32_t)r[i];
  rpos = 0;
  /* discard 310 values */
  for (int i = 0; i < 310; i++) rand();
}

int rand(void) {
  if (rpos < 0) srand(1);
  /* rstate is a ring of the last 34 values: r[i] = r[i-31] + r[i-3] */
  uint32_t v = rstate[(rpos + 34 - 31) % 34] + rstate[(rpos + 34 - 3) % 34];
  rstate[rpos] = v;
  rpos = (rpos + 1) % 34;
  return (int)(v >> 1);
}

/* ------------------------------------------------------------------ the environment */
static char **environ_list;

char *getenv(const char *name) {
  if (!environ_list) {
    size_t n = 0, size = 0;
    if (__wasi_environ_sizes_get(&n, &size) != 0) n = 0;
    environ_list = malloc((n + 1) * sizeof(char *));
    char *buf = malloc(size ? size : 1);
    if (!environ_list || !buf) return 0;
    if (n && __wasi_environ_get(environ_list, buf) != 0) n = 0;
    environ_list[n] = 0;
  }
  size_t len = strlen(name);
  for (char **e = environ_list; *e; e++)
    if (!strncmp(*e, name, len) && (*e)[len] == '=') return *e + len + 1;
  return 0;
}

int system(const char *cmd) { return cmd ? -1 : 0; }

/* ------------------------------------------------------------------ the end */
static void (*handlers[64])(void);
static int nhandlers;

int atexit(void (*f)(void)) {
  if (nhandlers == 64) return -1;
  handlers[nhandlers++] = f;
  return 0;
}

_Noreturn void exit(int code) {
  while (nhandlers) handlers[--nhandlers]();
  __ctk_flush_all();
  __wasi_proc_exit(code);
}

_Noreturn void _Exit(int code) { __wasi_proc_exit(code); }

/* abort ends the program with status 134 (128 + SIGABRT, what a shell reports for glibc's abort), without flushing
   the streams; a trap would end it the same way on our hosts, but the status tells a caller that abort was called */
_Noreturn void abort(void) { __wasi_proc_exit(134); }

_Noreturn void __assert_fail(const char *expr, const char *file, int line, const char *func) {
  fprintf(stderr, "%s:%d: %s: Assertion `%s' failed.\n", file, line, func, expr);
  abort();
}
