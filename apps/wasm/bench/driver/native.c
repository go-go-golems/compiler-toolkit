/* bench-native: times `bench_run(n)` in a shared object, and prints one line of JSON.
 *
 *   bench-native LIB.so N [--runs R] [--warmup W] [--result i32|i64] [--name NAME] [--engine ENGINE]
 *   bench-native LIB.so --selftest
 *
 * The contract with the shared object (see ../README.md, "Plugging in a compiler"):
 *   - it exports `bench_run`, callable with the SysV x86-64 ABI as `uint32_t bench_run(uint32_t)`, or as
 *     `uint64_t bench_run(uint32_t)` when --result i64 is given;
 *   - it may export `int bench_init(void)`, called once after loading and before any timing (its time is reported as
 *     init_ns, and a nonzero result is an error); a compiled Wasm module instantiates itself there;
 *   - every call of bench_run with the same n returns the same checksum.
 *
 * The driver loads the library with dlopen(RTLD_NOW), calls bench_run(n) W times untimed (the warm-up), then R times,
 * each timed alone with clock_gettime(CLOCK_MONOTONIC). The JSON has the checksum (as a decimal string, since a 64-bit
 * value does not fit a JSON number exactly), every time in nanoseconds, and their median, minimum and maximum. All R
 * checksums must agree; the driver fails otherwise. */
#define _GNU_SOURCE
#include <dlfcn.h>
#include <inttypes.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <time.h>

typedef uint32_t (*run32_fn)(uint32_t);
typedef uint64_t (*run64_fn)(uint32_t);
typedef int (*init_fn)(void);
typedef uint32_t (*selftest_fn)(void);

static int64_t now_ns(void) {
  struct timespec ts;
  clock_gettime(CLOCK_MONOTONIC, &ts);
  return (int64_t)ts.tv_sec * 1000000000 + ts.tv_nsec;
}

static int cmp_i64(const void *a, const void *b) {
  int64_t x = *(const int64_t *)a, y = *(const int64_t *)b;
  return x < y ? -1 : x > y;
}

static void usage(void) {
  fprintf(stderr, "usage: bench-native LIB.so N [--runs R] [--warmup W] [--result i32|i64] [--name NAME] "
                  "[--engine ENGINE]\n       bench-native LIB.so --selftest\n");
  exit(2);
}

/* Writes s as a JSON string (the paths and names here need no more than escaping quotes and backslashes). */
static void json_str(const char *s) {
  putchar('"');
  for (; *s; s++) {
    if (*s == '"' || *s == '\\') putchar('\\');
    putchar(*s);
  }
  putchar('"');
}

int main(int argc, char **argv) {
  if (argc < 3) usage();
  const char *lib = argv[1];
  const char *name = "", *engine = "native", *result = "i32";
  int runs = 5, warmup = 1, selftest = 0;
  uint32_t n = 0;
  int argi = 2;
  if (strcmp(argv[2], "--selftest") == 0) {
    selftest = 1;
    argi = 3;
  } else {
    char *end;
    unsigned long v = strtoul(argv[2], &end, 10);
    if (*end || v > UINT32_MAX) usage();
    n = (uint32_t)v;
    argi = 3;
  }
  for (; argi < argc; argi++) {
    const char *a = argv[argi];
    if (argi + 1 >= argc) usage();
    const char *v = argv[++argi];
    if (strcmp(a, "--runs") == 0) runs = atoi(v);
    else if (strcmp(a, "--warmup") == 0) warmup = atoi(v);
    else if (strcmp(a, "--result") == 0) result = v;
    else if (strcmp(a, "--name") == 0) name = v;
    else if (strcmp(a, "--engine") == 0) engine = v;
    else usage();
  }
  int is64 = strcmp(result, "i64") == 0;
  if ((!is64 && strcmp(result, "i32") != 0) || runs < 1 || warmup < 0) usage();

  void *h = dlopen(lib, RTLD_NOW | RTLD_LOCAL);
  if (!h) {
    fprintf(stderr, "bench-native: dlopen: %s\n", dlerror());
    return 1;
  }

  if (selftest) {
    selftest_fn st = (selftest_fn)dlsym(h, "bench_selftest");
    if (!st) {
      printf("{\"lib\":");
      json_str(lib);
      printf(",\"selftest\":null}\n");
      return 0;
    }
    uint32_t failures = st();
    printf("{\"lib\":");
    json_str(lib);
    printf(",\"selftest\":{\"failures\":%" PRIu32 "}}\n", failures);
    return failures ? 1 : 0;
  }

  void *sym = dlsym(h, "bench_run");
  if (!sym) {
    fprintf(stderr, "bench-native: %s does not export bench_run\n", lib);
    return 1;
  }
  int64_t init_ns = -1;
  init_fn init = (init_fn)dlsym(h, "bench_init");
  if (init) {
    int64_t t0 = now_ns();
    int rc = init();
    init_ns = now_ns() - t0;
    if (rc != 0) {
      fprintf(stderr, "bench-native: bench_init returned %d\n", rc);
      return 1;
    }
  }

  uint64_t first = 0;
  for (int i = 0; i < warmup; i++) first = is64 ? ((run64_fn)sym)(n) : ((run32_fn)sym)(n);

  int64_t *times = calloc((size_t)runs, sizeof *times), *sorted = calloc((size_t)runs, sizeof *sorted);
  uint64_t checksum = 0;
  for (int i = 0; i < runs; i++) {
    int64_t t0 = now_ns();
    uint64_t c = is64 ? ((run64_fn)sym)(n) : ((run32_fn)sym)(n);
    times[i] = now_ns() - t0;
    if ((i == 0 && warmup > 0 && c != first) || (i > 0 && c != checksum)) {
      fprintf(stderr, "bench-native: %s: checksum changed between calls (%" PRIu64 " then %" PRIu64 ")\n", lib,
              i == 0 ? first : checksum, c);
      return 1;
    }
    checksum = c;
  }
  memcpy(sorted, times, (size_t)runs * sizeof *times);
  qsort(sorted, (size_t)runs, sizeof *sorted, cmp_i64);
  int64_t median = runs % 2 ? sorted[runs / 2] : (sorted[runs / 2 - 1] + sorted[runs / 2]) / 2;

  printf("{\"name\":");
  json_str(name);
  printf(",\"engine\":");
  json_str(engine);
  printf(",\"file\":");
  json_str(lib);
  printf(",\"n\":%" PRIu32 ",\"result\":\"%s\",\"checksum\":\"%" PRIu64 "\"", n, is64 ? "i64" : "i32", checksum);
  printf(",\"warmup\":%d,\"runs\":%d,\"times_ns\":[", warmup, runs);
  for (int i = 0; i < runs; i++) printf("%s%" PRId64, i ? "," : "", times[i]);
  printf("],\"median_ns\":%" PRId64 ",\"min_ns\":%" PRId64 ",\"max_ns\":%" PRId64, median, sorted[0],
         sorted[runs - 1]);
  if (init_ns >= 0) printf(",\"init_ns\":%" PRId64, init_ns);
  printf("}\n");
  return 0;
}
