/* libc-stress.c — the coordinator's own check of ctk-c's C library against gcc + glibc: printf of floats and
   integers, snprintf truncation, strtod round trips, sscanf, qsort stability-independent results, malloc/realloc/free
   under a pseudo-random workload, string functions, and exit status through atexit. */
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <ctype.h>
#include <math.h>
#include <limits.h>
#include <stdint.h>
#include <inttypes.h>
#include <float.h>

static uint32_t st = 12345;
static uint32_t rnd(void) { st ^= st << 13; st ^= st >> 17; st ^= st << 5; return st; }
static int cmp(const void *a, const void *b) { int x = *(const int *)a, y = *(const int *)b; return (x > y) - (x < y); }
static void bye(void) { printf("atexit ran\n"); }

int main(int argc, char **argv) {
  atexit(bye);
  printf("argc=%d argv0_nonnull=%d\n", argc, argv[0] != 0);
  double ds[] = {0.0, -0.0, 1.0, 0.1, 1.0/3, 2.5, 3.5, -2.5, 1e-310, 4.9e-324, DBL_MAX, DBL_MIN, 123456789.125,
                 1e21, 1e-5, 0.000123456, 9.9999995, 999.5, 1e15+0.3, 5e-324*3, 6.02214076e23, 1.7976931348623157e308};
  for (unsigned i = 0; i < sizeof ds / sizeof ds[0]; i++) {
    double d = ds[i];
    printf("%g|%e|%.17g|%f|%.3f|%10.4e|%-12.5g|%+.0f|%#g|%a|%.0e|%G\n", d, d, d, d, d, d, d, d, d, d, d, d);
  }
  printf("%f %f %f %e\n", INFINITY, -INFINITY, NAN, -INFINITY);
  printf("[%5d][%-5d][%05d][%+d][% d][%x][%X][%#o][%#x][%llu][%lld][%hhd][%hu][%zu][%c][%5.2s][%%]\n",
         42, 42, -42, 42, 42, 0xdeadbeefu, 0xabcu, 8, 255, ULLONG_MAX, LLONG_MIN, (char)300, (unsigned short)70000,
         sizeof(long double), 'Z', "hello");
  printf("%" PRId64 " %" PRIx32 " %.3d %.0d|\n", INT64_C(-9000000000), UINT32_C(0xCAFE), 7, 0);
  char buf[16];
  int n = snprintf(buf, sizeof buf, "%s-%d-%s", "abcdefgh", 12345, "xyz");
  printf("snprintf %d [%s]\n", n, buf);
  /* strtod round trips */
  int bad = 0;
  for (int i = 0; i < 20000; i++) {
    uint64_t bits = ((uint64_t)rnd() << 32) | rnd();
    double d; memcpy(&d, &bits, 8);
    if (isnan(d) || isinf(d)) continue;
    char s[40]; snprintf(s, sizeof s, "%.17g", d);
    double e = strtod(s, 0);
    if (memcmp(&d, &e, 8)) bad++;
  }
  printf("strtod round trip failures: %d\n", bad);
  printf("strtod: %.17g %.17g %.17g %.17g\n", strtod("0x1.8p3", 0), strtod("1e-400", 0), strtod("  -12.5e2xyz", 0),
         strtod("2.2250738585072011e-308", 0));
  long l = strtol("  -0x7fffffff", 0, 0); unsigned long ul = strtoul("777", 0, 8);
  printf("strtol %ld %lu %lld\n", l, ul, strtoll("9223372036854775807", 0, 10));
  int a1, a2; char w[10]; double f1;
  int got = sscanf("17 0x1f word 2.5e1", "%d %i %9s %lf", &a1, &a2, w, &f1);
  printf("sscanf %d %d %d %s %g\n", got, a1, a2, w, f1);
  /* qsort */
  int arr[1000]; for (int i = 0; i < 1000; i++) arr[i] = (int)(rnd() % 2001) - 1000;
  qsort(arr, 1000, sizeof arr[0], cmp);
  long long sum = 0; int sorted = 1;
  for (int i = 0; i < 1000; i++) { sum += (long long)arr[i] * (i + 1); if (i && arr[i - 1] > arr[i]) sorted = 0; }
  int key = arr[500]; int *hit = bsearch(&key, arr, 1000, sizeof arr[0], cmp);
  printf("qsort sorted=%d weighted=%lld bsearch=%d\n", sorted, sum, hit && *hit == key);
  /* malloc workload */
  void *p[512] = {0}; size_t sz[512] = {0}; uint32_t chk = 0; int corrupt = 0;
  for (int it = 0; it < 200000; it++) {
    int k = rnd() % 512;
    if (p[k]) {
      unsigned char *q = p[k];
      for (size_t j = 0; j < sz[k]; j++) if (q[j] != (unsigned char)(k + j)) corrupt++;
      if (rnd() & 1) { free(p[k]); p[k] = 0; continue; }
      size_t ns = rnd() % 3000 + 1; q = realloc(q, ns);
      for (size_t j = sz[k] < ns ? sz[k] : ns; j < ns; j++) q[j] = (unsigned char)(k + j);
      p[k] = q; sz[k] = ns;
    } else {
      size_t ns = (rnd() & 7) == 0 ? rnd() % 70000 + 1 : rnd() % 200 + 1;
      unsigned char *q = (rnd() & 3) == 0 ? calloc(ns, 1) : malloc(ns);
      if (!q) { printf("alloc failed\n"); return 2; }
      for (size_t j = 0; j < ns; j++) q[j] = (unsigned char)(k + j);
      p[k] = q; sz[k] = ns; chk += (uint32_t)ns;
    }
  }
  for (int k = 0; k < 512; k++) free(p[k]);
  printf("malloc corrupt=%d chk=%u\n", corrupt, chk);
  /* strings */
  char s1[64] = "Hello, World"; char *tok, *save = s1;
  printf("%zu %d %d %s %s %s\n", strlen(s1), strcmp("abc", "abd") < 0, strncmp("abcdef", "abcxyz", 3),
         strchr(s1, 'W'), strrchr(s1, 'o'), strstr(s1, "lo, "));
  for (tok = strtok(s1, ", "); tok; tok = strtok(0, ", ")) printf("[%s]", tok);
  (void)save;
  printf(" %d%d%d%d\n", isalpha('q') != 0, isdigit('7') != 0, isspace('\t') != 0, toupper('m'));
  printf("math %.17g %.17g %.17g %.17g %.17g %.17g\n", sqrt(2.0), exp(1.0), log(10.0), pow(2.0, 0.5), sin(1e6), atan2(1, -1));
  fprintf(stderr, "to stderr\n");
  return 7;
}
