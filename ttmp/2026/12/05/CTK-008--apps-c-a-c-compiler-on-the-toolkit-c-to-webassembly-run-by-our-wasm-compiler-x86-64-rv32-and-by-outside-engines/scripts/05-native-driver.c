/* 05-native-driver.c — load a benchmark's shared object (made by apps/wasm's x86-64 backend), instantiate it
   (bench_init) and print bench_run(n) once, as a decimal. No timing: the checksum is all that is compared.

     05-native-driver LIB.so N i32|i64 */
#include <dlfcn.h>
#include <inttypes.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

int main(int argc, char **argv) {
  if (argc != 4) {
    fprintf(stderr, "usage: %s LIB.so N i32|i64\n", argv[0]);
    return 2;
  }
  void *h = dlopen(argv[1], RTLD_NOW | RTLD_LOCAL);
  if (!h) {
    fprintf(stderr, "dlopen: %s\n", dlerror());
    return 1;
  }
  int (*init)(void) = (int (*)(void))dlsym(h, "bench_init");
  void *run = dlsym(h, "bench_run");
  if (!run) {
    fprintf(stderr, "no bench_run in %s\n", argv[1]);
    return 1;
  }
  if (init && init() != 0) {
    fprintf(stderr, "bench_init failed\n");
    return 1;
  }
  uint32_t n = (uint32_t)strtoul(argv[2], 0, 10);
  if (strcmp(argv[3], "i64") == 0) printf("%" PRId64 "\n", (int64_t)((uint64_t(*)(uint32_t))run)(n));
  else printf("%" PRId32 "\n", (int32_t)((uint32_t(*)(uint32_t))run)(n));
  return 0;
}
