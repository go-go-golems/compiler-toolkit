/* stdlib.h against glibc: the strto* family (bases, signs, overflow, errno, end pointers), ato*, abs/div, qsort and
   bsearch, rand (glibc's generator), getenv */
#include <stdio.h>
#include <stdlib.h>
#include <errno.h>
#include <limits.h>
#include <string.h>
#include <inttypes.h>

/* long is 32 bits on wasm32 and 64 on x86-64: strtol and strtoul get their boundary inputs from LONG_MAX, and print
   values at their limits as names, so that both data models print the same. long long is 64 bits on both. */
#if LONG_MAX == 2147483647L
#define S_LMAX "2147483647"
#define S_LMAX1 "2147483648"
#define S_LMIN "-2147483648"
#define S_LMIN1 "-2147483649"
#define S_UMAX "4294967295"
#define S_UMAX1 "4294967296"
#else
#define S_LMAX "9223372036854775807"
#define S_LMAX1 "9223372036854775808"
#define S_LMIN "-9223372036854775808"
#define S_LMIN1 "-9223372036854775809"
#define S_UMAX "18446744073709551615"
#define S_UMAX1 "18446744073709551616"
#endif

static void pl(long v) {
  if (v == LONG_MAX) printf("LMAX");
  else if (v == LONG_MIN) printf("LMIN");
  else printf("%ld", v);
}
static void pul(unsigned long v) {
  if (v == ULONG_MAX) printf("UMAX");
  else if (v == (unsigned long)LONG_MAX) printf("LMAX");
  else if (v == (unsigned long)LONG_MIN) printf("-LMIN");
  else if (v > (unsigned long)LONG_MAX) printf("-%lu", 0ul - v);
  else printf("%lu", v);
}

/* the input as printed: the boundary strings by name */
static const char *shown(const char *s) {
  static const char *const names[][2] = {{S_LMAX, "S_LMAX"}, {S_LMAX1, "S_LMAX1"}, {S_LMIN, "S_LMIN"}, {S_LMIN1, "S_LMIN1"},
                                         {S_UMAX, "S_UMAX"}, {S_UMAX1, "S_UMAX1"}, {"-" S_UMAX, "-S_UMAX"},
                                         {"-" S_UMAX1, "-S_UMAX1"}};
  for (size_t i = 0; i < sizeof names / sizeof *names; i++)
    if (!strcmp(s, names[i][0])) return names[i][1];
  return s;
}

static void tl(const char *s, int base) {
  char *e1, *e2;
  errno = 0;
  long v = strtol(s, &e1, base);
  int r1 = errno;
  errno = 0;
  unsigned long uv = strtoul(s, &e2, base);
  int r2 = errno;
  printf("l [%s] base %d: ", shown(s), base);
  pl(v);
  printf("%s ", r1 == ERANGE ? "(R)" : "");
  pul(uv);
  printf("%s end%s end%s\n", r2 == ERANGE ? "(R)" : "", e1 == s + strlen(s) ? "" : e1 == s ? "=s" : "<",
         e2 == s + strlen(s) ? "" : e2 == s ? "=s" : "<");
}

static void tll(const char *s, int base) {
  char *e1, *e2;
  errno = 0;
  long long ll = strtoll(s, &e1, base);
  int r1 = errno;
  errno = 0;
  unsigned long long ull = strtoull(s, &e2, base);
  printf("ll [%s] base %d: %lld%s %llu%s end+%d end+%d\n", s, base, ll, r1 == ERANGE ? "(R)" : "", ull,
         errno == ERANGE ? "(R)" : "", (int)(e1 - s), (int)(e2 - s));
}

static int cmp_int(const void *a, const void *b) {
  int x = *(const int *)a, y = *(const int *)b;
  return (x > y) - (x < y);
}
struct rec {
  int key, seq;
};
static int cmp_rec(const void *a, const void *b) { return ((const struct rec *)a)->key - ((const struct rec *)b)->key; }
static int cmp_str(const void *a, const void *b) { return strcmp(*(char *const *)a, *(char *const *)b); }

int main(void) {
  const char *cases[] = {"0", "42", "-42", "+17", "  \t 99xyz", "0x1F", "0X1f", "017", "0", "-0", "z", "",
                         "2147483647", "2147483648", "-2147483649", "9223372036854775807", "9223372036854775808",
                         "-9223372036854775808", "-9223372036854775809", "18446744073709551615",
                         "18446744073709551616", "-1", "0x", "0xg", "  -0x10", "1010"};
  for (size_t i = 0; i < sizeof cases / sizeof *cases; i++) {
    tll(cases[i], 0);
    tll(cases[i], 10);
  }
  const char *lcases[] = {"0", "42", "-42", "+17", "  \t 99xyz", "0x1F", "0X1f", "017", "-0", "z", "", "-1", "0x",
                          "0xg", "  -0x10", "1010", S_LMAX, S_LMAX1, S_LMIN, S_LMIN1, S_UMAX, S_UMAX1,
                          "-" S_UMAX, "-" S_UMAX1, "99999999999999999999999"};
  for (size_t i = 0; i < sizeof lcases / sizeof *lcases; i++) {
    tl(lcases[i], 0);
    tl(lcases[i], 10);
  }
  tl("zz", 36);
  tl("ZZ", 36);
  tl("1010", 2);
  tl("777", 8);
  tl("7fff", 16);
  tl("12", 3);
  tll("ffffffff", 16);
  tll("0x7fffffffffffffff", 16);
  tll("-0x8000000000000000", 16);
  printf("%d %d %ld %lld %d\n", atoi("123abc"), atoi("  -7"), atol("2000000000"), atoll("-9000000000"), atoi("x"));
  printf("%d %ld %lld\n", abs(-5), labs(-50000L), llabs(-5000000000LL));
  div_t q = div(-7, 2);
  ldiv_t lq = ldiv(7L, -2L);
  lldiv_t llq = lldiv(-7000000000LL, 3);
  printf("%d %d %ld %ld %lld %lld\n", q.quot, q.rem, lq.quot, lq.rem, llq.quot, llq.rem);
  printf("%" PRId64 " %" PRIu32 " %" PRIx64 " %" PRIdMAX "\n", (int64_t)-1, (uint32_t)4000000000u, (uint64_t)255,
         imaxabs(-3));
  int a[50];
  srand(12345);
  for (int i = 0; i < 50; i++) a[i] = rand() % 1000 - 500;
  qsort(a, 50, sizeof *a, cmp_int);
  for (int i = 0; i < 50; i++) printf("%d%c", a[i], i % 10 == 9 ? '\n' : ' ');
  int key = a[17], *hit = bsearch(&key, a, 50, sizeof *a, cmp_int);
  int miss = 10000;
  printf("bsearch %d %d\n", hit ? *hit == key : -1, bsearch(&miss, a, 50, sizeof *a, cmp_int) == NULL);
  struct rec r[40];
  for (int i = 0; i < 40; i++) r[i].key = (i * 7) % 5, r[i].seq = i;
  qsort(r, 40, sizeof *r, cmp_rec);
  int stable = 1;
  for (int i = 1; i < 40; i++)
    if (r[i - 1].key > r[i].key) stable = 0;
  printf("sorted %d\n", stable);
  const char *words[] = {"pear", "apple", "fig", "banana", "cherry", "date"};
  qsort(words, 6, sizeof *words, cmp_str);
  for (int i = 0; i < 6; i++) printf("%s ", words[i]);
  printf("\n");
  qsort(a, 0, sizeof *a, cmp_int);
  srand(1);
  for (int i = 0; i < 8; i++) printf("%d ", rand());
  printf("\n");
  srand(42);
  for (int i = 0; i < 8; i++) printf("%d ", rand());
  printf("\nRAND_MAX %d\n", RAND_MAX);
  printf("getenv %s\n", getenv("CTK_SURELY_UNSET") ? "set" : "unset");
  return 0;
}
