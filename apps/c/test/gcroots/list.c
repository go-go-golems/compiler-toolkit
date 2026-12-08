/* A conservative mark-and-sweep collector that finds its roots on the shadow stack, as MicroPython's does (CTK-024),
   and a program whose only references to its objects are local variables: values live across calls, never stored in
   memory by the program itself. Every allocation collects first. A freed block is poisoned (0xdeadbeef in every word)
   and reused first, so an object the scan missed is noticed: its contents change under the program.

   Built with -fgc-roots=gc_collect the scan sees every value live across a call that may collect, and the program
   prints the sums below. Without it, those values are in Wasm locals (registers, natively) and the scan finds none. */
#include <stdint.h>
#include <stdio.h>
#include <string.h>

#define BLOCKS 256
#define WORDS 4 /* a block: 16 bytes */
static uintptr_t heap[BLOCKS][WORDS];
static unsigned char used[BLOCKS], marked[BLOCKS];
static uintptr_t *stack_top;
static int collections, freed;

static int block_of(uintptr_t w) {
  uintptr_t lo = (uintptr_t)heap, hi = (uintptr_t)(heap + BLOCKS);
  if (w < lo || w >= hi) return -1;
  return (int)((w - lo) / sizeof heap[0]); /* a pointer into a block counts */
}

static void mark(int b) {
  if (b < 0 || !used[b] || marked[b]) return;
  marked[b] = 1;
  for (int i = 0; i < WORDS; i++) mark(block_of(heap[b][i]));
}

#ifdef WRAPPED_COLLECTOR
/* the collector as a small wrapper around the scan (PR #22 review): the optimizer would inline it into its callers,
   and the call to gc_collect, which -fgc-roots names, would no longer exist */
__attribute__((noinline)) static void gc_scan(void);
void gc_collect(void) { gc_scan(); }
static void gc_scan(void) {
#else
void gc_collect(void) {
#endif
  /* the scan starts here; the array fills this frame (16 bytes, the stack's alignment), so no word of an older,
     deeper frame (a callee's slot area, still holding its pointers) is left between it and the caller's frame */
  volatile uintptr_t here[16 / sizeof(uintptr_t)] = {0};
  memset(marked, 0, sizeof marked);
  /* the stack as addresses (integers: the frames are different objects, which C does not let pointers compare) */
  for (uintptr_t a = (uintptr_t)here; a < (uintptr_t)stack_top; a += sizeof(uintptr_t)) mark(block_of(*(uintptr_t *)a));
  for (int b = 0; b < BLOCKS; b++)
    if (used[b] && !marked[b]) {
      used[b] = 0;
      for (int i = 0; i < WORDS; i++) heap[b][i] = 0xdeadbeef;
      freed++;
    }
  collections++;
  (void)here[0];
}

static void *gc_alloc(void) {
  gc_collect();
  for (int b = 0; b < BLOCKS; b++)
    if (!used[b]) {
      used[b] = 1;
      memset(heap[b], 0, sizeof heap[b]);
      return heap[b];
    }
  return NULL;
}

typedef struct node {
  struct node *next;
  int v;
} node;

static node *cons(int v, node *next) {
  node *n = gc_alloc();
  if (!n) return NULL;
  n->v = v;
  n->next = next;
  return n;
}

/* a list built and walked while garbage is made: head and p are the only references */
static long build_and_walk(int n) {
  node *head = NULL;
  for (int i = 0; i < n; i++) head = cons(i, head);
  long sum = 0;
  int count = 0;
  for (node *p = head; p; p = p->next) {
    sum += p->v;
    count++;
    if (count > n) return -1; /* a cycle made by a reused block */
    cons(-1, NULL); /* garbage, and a collection */
  }
  return sum * 1000 + count;
}

/* two lists at once, each extended in turn; a pair kept only in locals across the calls */
static long two_lists(int n) {
  node *a = NULL, *b = NULL;
  for (int i = 0; i < n; i++) {
    a = cons(i, a);
    b = cons(2 * i, b);
  }
  long s = 0;
  int count = 0;
  for (node *p = a, *q = b; p && q; p = p->next, q = q->next) {
    s += q->v - p->v;
    if (++count > n) return -1; /* a cycle made by a reused block */
  }
  return s;
}

/* objects that die: four held across calls, then dropped before a collection from a call with less live. The
   collection must free all four: a root word an earlier call wrote and this one left alone would keep one alive
   (safe, but a finalizer or a weak reference would never see it die; MicroPython's weakref tests notice) */
static long sink;
static int dead[4];
static int dead_freed(void) {
  node *a = cons(1, NULL);
  node *b = cons(2, a);
  node *c = cons(3, b);
  node *d = cons(4, NULL);
  sink = a->v + b->v + c->v + d->v;
  /* their blocks, as numbers below BLOCKS (never mistaken for a pointer), in memory: values live across the
     collection would take the root words the dead pointers had, which is what this tests */
  dead[0] = block_of((uintptr_t)a), dead[1] = block_of((uintptr_t)b), dead[2] = block_of((uintptr_t)c), dead[3] = block_of((uintptr_t)d);
  gc_collect();
  return !used[dead[0]] + !used[dead[1]] + !used[dead[2]] + !used[dead[3]];
}

/* the program, below the frame that records the stack's top (as MicroPython's main calls main_): a function suspended
   at a call that may collect keeps its values in a slot area of a frame of its own, which -fgc-roots enters first, so
   above the function's locals; the scan's top must be above every such frame, which a local of main is not when main
   itself holds roots */
__attribute__((noinline)) static int run(void) {
  long r1 = build_and_walk(40);
  long r2 = two_lists(30);
  int r3 = dead_freed();
  printf("build_and_walk %ld\ntwo_lists %ld\ndead freed %d (sink %ld)\n", r1, r2, r3, sink);
  printf("%s\n", r1 == 780040 && r2 == 435 && sink == 10 ? "roots kept" : "roots missed");
  return 0;
}

int main(void) {
  uintptr_t top = 0;
  stack_top = &top + 1;
  return run();
}
