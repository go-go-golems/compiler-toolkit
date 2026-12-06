/* binary_trees: allocation and pointer chasing. Builds and walks complete binary trees allocated from a bump
 * allocator in a static arena, which is reset instead of freed. The schedule is that of the binary-trees program of
 * the Computer Language Benchmarks Game (https://benchmarksgame-team.pages.debian.net/benchmarksgame/, revised BSD
 * license; after Hans Boehm's GCBench): a stretch tree of depth D+1, a long-lived tree of depth D, then
 * 2^(D-d+4) trees of each depth d = 4, 6, ..., D. This is an independent C version, with D = 16.
 *
 * A node is two pointers: 8 bytes on wasm32, 16 bytes on x86-64, so the native build touches twice the memory. */
#include "bench.h"

#ifndef MAX_DEPTH /* -DMAX_DEPTH=... (and -DARENA_SIZE=...) pick another schedule */
#define MAX_DEPTH 16
#endif
#define MIN_DEPTH 4
#ifndef ARENA_SIZE
#define ARENA_SIZE (8u << 20)
#endif

typedef struct Node {
  struct Node *left, *right;
} Node;

static _Alignas(16) uint8_t arena[ARENA_SIZE];
static size_t arena_top;

static Node *alloc_node(void) {
  Node *p = (Node *)(arena + arena_top);
  arena_top += sizeof(Node);
  return p;
}

static Node *bottom_up(uint32_t depth) {
  Node *node = alloc_node();
  if (depth > 0) {
    node->left = bottom_up(depth - 1);
    node->right = bottom_up(depth - 1);
  } else {
    node->left = node->right = 0;
  }
  return node;
}

static uint32_t check(const Node *node) {
  return node->left ? 1 + check(node->left) + check(node->right) : 1;
}

static uint32_t round_trees(void) {
  uint32_t h = 0;
  arena_top = 0;
  h = mix32(h, check(bottom_up(MAX_DEPTH + 1)));
  arena_top = 0;
  Node *long_lived = bottom_up(MAX_DEPTH);
  size_t mark = arena_top;
  for (uint32_t d = MIN_DEPTH; d <= MAX_DEPTH; d += 2) {
    uint32_t iterations = 1u << (MAX_DEPTH - d + MIN_DEPTH), sum = 0;
    for (uint32_t i = 0; i < iterations; i++) {
      arena_top = mark;
      sum += check(bottom_up(d));
    }
    h = mix32(h, sum);
  }
  return mix32(h, check(long_lived));
}

/* n: the number of rounds of the whole schedule. */
BENCH_EXPORT uint32_t bench_run(uint32_t n) {
  uint32_t h = 0;
  for (uint32_t r = 0; r < n; r++) h = mix32(h, round_trees());
  return h;
}

#ifdef BENCH_SELFTEST
SELFTEST_EXPORT uint32_t bench_selftest(void) {
  uint32_t f = 0;
  arena_top = 0;
  EXPECT(f, check(bottom_up(10)) == (1u << 11) - 1);
  arena_top = 0;
  EXPECT(f, check(bottom_up(MAX_DEPTH + 1)) == (1u << (MAX_DEPTH + 2)) - 1);
  EXPECT(f, arena_top <= ARENA_SIZE);
  return f;
}
#endif
