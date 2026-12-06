/* malloc, calloc, realloc, free and aligned_alloc: a pseudo-random workload over many sizes with every block filled
   with a pattern and checked before it is freed or resized; on ctk-c the heap's invariants are checked after every
   phase (__ctk_heap_check: boundary tags, free-list links, no two adjacent free chunks). The output is the same on
   any allocator. */
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <stdint.h>

#ifdef __ctk_c__
int __ctk_heap_check(void);
#define CHECK(what)                                                                                                    \
  do {                                                                                                                 \
    int c_ = __ctk_heap_check();                                                                                       \
    if (c_) printf("heap check failed after %s: %d\n", what, c_);                                                     \
  } while (0)
#else
#define CHECK(what) ((void)0)
#endif

static uint32_t seed = 2463534242u;
static uint32_t rnd(void) {
  seed ^= seed << 13;
  seed ^= seed >> 17;
  seed ^= seed << 5;
  return seed;
}

#define N 512
static unsigned char *blk[N];
static size_t len[N];

/* the pattern: every 29th byte and the last one (an overlap of two blocks longer than 29 bytes shows) */
static void fill(int i) {
  for (size_t k = 0; k < len[i]; k += 29) blk[i][k] = (unsigned char)(i * 31 + k);
  if (len[i]) blk[i][len[i] - 1] = (unsigned char)(i * 31 + len[i] - 1);
}
static int ok(int i, size_t upto) {
  for (size_t k = 0; k < upto; k += 29)
    if (blk[i][k] != (unsigned char)(i * 31 + k)) return 0;
  return !upto || upto != len[i] || blk[i][upto - 1] == (unsigned char)(i * 31 + upto - 1);
}

int main(void) {
  int bad = 0;
  long ops = 0;
  for (int round = 0; round < 4; round++) {
    for (int step = 0; step < 1000; step++, ops++) {
      int i = (int)(rnd() % N);
      uint32_t r = rnd();
      size_t sz = r % 64 == 0 ? r % 70000 : r % 4 == 0 ? r % 2000 : r % 100;
      if (!blk[i]) {
        if (r % 3 == 0) {
          blk[i] = calloc(sz, 1);
          for (size_t k = 0; k < sz; k += 13)
            if (blk[i][k]) bad++;
        } else
          blk[i] = malloc(sz);
        if (!blk[i] && sz) {
          printf("out of memory at %zu\n", sz);
          return 1;
        }
        if ((uintptr_t)blk[i] % 8) bad++;
        len[i] = sz;
        fill(i);
      } else if (r % 5 == 0) {
        size_t keep = len[i] < sz ? len[i] : sz;
        unsigned char *p = realloc(blk[i], sz);
        if (!p && sz) {
          printf("realloc failed\n");
          return 1;
        }
        blk[i] = p;
        if (p && !ok(i, keep)) bad++;
        len[i] = sz;
        if (p) fill(i);
      } else {
        if (!ok(i, len[i])) bad++;
        free(blk[i]);
        blk[i] = NULL;
      }
    }
    CHECK("a round");
  }
  for (int i = 0; i < N; i++) {
    if (blk[i] && !ok(i, len[i])) bad++;
    free(blk[i]);
    blk[i] = NULL;
  }
  CHECK("freeing everything");
  for (size_t al = 16; al <= 4096; al *= 4) {
    void *p = aligned_alloc(al, 3 * al);
    printf("aligned %zu: %d\n", al, p && (uintptr_t)p % al == 0);
    free(p);
  }
  CHECK("aligned_alloc");
  void *z = malloc(0);
  free(z);
  free(NULL);
  char *s = realloc(NULL, 10);
  strcpy(s, "realloc");
  printf("%s\n", s);
  free(s);
  /* (SIZE_MAX / 2 fits a 4 GiB wasm memory on some engines; volatile, or clang drops the unused allocation and
     takes it to have succeeded) */
  void *volatile huge = malloc((size_t)-1 - 64);
  printf("huge %s\n", huge ? "allocated" : "NULL");
  void *volatile ov = calloc((size_t)-1 / 4, 8);
  printf("calloc overflow %s\n", ov ? "allocated" : "NULL");
  /* one large block, freed, then many small ones that should reuse it */
  char *large = malloc(1 << 20);
  memset(large, 1, 1 << 20);
  free(large);
  for (int i = 0; i < N; i++) blk[i] = malloc(1000);
  for (int i = 0; i < N; i++) free(blk[i]);
  CHECK("reuse");
  printf("%ld operations, %d errors\n", ops, bad);
  return 0;
}
