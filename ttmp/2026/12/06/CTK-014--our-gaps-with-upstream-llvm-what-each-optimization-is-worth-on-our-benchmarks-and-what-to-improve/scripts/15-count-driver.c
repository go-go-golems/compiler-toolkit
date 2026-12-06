/* 15-count-driver.c — the counting driver of CTK-014's knockouts: loads a benchmark library (bench/README.md's
 * contract: bench_run, optional bench_init), calls bench_run(n) once inside ctk014_region and prints the checksum.
 * callgrind --toggle-collect=ctk014_region then counts exactly the instructions of that call (our compiled modules'
 * symbols carry no size, so a toggle on bench_run itself would see nothing).
 *   count-driver LIB.so N i32|i64 */
#define _GNU_SOURCE
#include <dlfcn.h>
#include <inttypes.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

typedef uint32_t (*run32_fn)(uint32_t);
typedef uint64_t (*run64_fn)(uint32_t);
typedef int (*init_fn)(void);

__attribute__((noinline)) uint64_t ctk014_region(void *fn, int is64, uint32_t n) {
  uint64_t r = is64 ? ((run64_fn)fn)(n) : (uint64_t)((run32_fn)fn)(n);
  __asm__ volatile("" : "+r"(r) : : "memory"); /* no tail call: the toggle must stay on for the whole call */
  return r;
}

int main(int argc, char **argv) {
  if (argc != 4) { fprintf(stderr, "usage: count-driver LIB.so N i32|i64\n"); return 2; }
  void *h = dlopen(argv[1], RTLD_NOW);
  if (!h) { fprintf(stderr, "dlopen: %s\n", dlerror()); return 1; }
  void *run = dlsym(h, "bench_run");
  init_fn init = (init_fn)dlsym(h, "bench_init");
  if (!run) { fprintf(stderr, "no bench_run\n"); return 1; }
  if (init && init() != 0) { fprintf(stderr, "bench_init failed\n"); return 1; }
  uint64_t r = ctk014_region(run, strcmp(argv[3], "i64") == 0, (uint32_t)strtoul(argv[2], 0, 10));
  printf("{\"checksum\": \"%" PRIu64 "\"}\n", r);
  return 0;
}
