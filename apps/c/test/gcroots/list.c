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

void gc_collect(void) {
  volatile uintptr_t here = 0;
  memset(marked, 0, sizeof marked);
  /* the stack as addresses (integers: the frames are different objects, which C does not let pointers compare) */
  for (uintptr_t a = (uintptr_t)&here; a < (uintptr_t)stack_top; a += sizeof(uintptr_t)) mark(block_of(*(uintptr_t *)a));
  for (int b = 0; b < BLOCKS; b++)
    if (used[b] && !marked[b]) {
      used[b] = 0;
      for (int i = 0; i < WORDS; i++) heap[b][i] = 0xdeadbeef;
      freed++;
    }
  collections++;
  (void)here;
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

int main(void) {
  uintptr_t top = 0;
  stack_top = &top + 1;
  long r1 = build_and_walk(40);
  long r2 = two_lists(30);
  printf("build_and_walk %ld\ntwo_lists %ld\n", r1, r2);
  printf("%s\n", r1 == 780040 && r2 == 435 ? "roots kept" : "roots missed");
  return 0;
}
