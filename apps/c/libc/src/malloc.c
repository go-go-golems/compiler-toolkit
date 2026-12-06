/* malloc.c — malloc, free, calloc, realloc, aligned_alloc: a boundary-tag allocator with segregated free lists.
 *
 * The heap runs from __heap_base (the linker puts it after the stack) to the end of linear memory, and grows with
 * memory.grow. It is a sequence of chunks; a chunk c of size S (a multiple of 16, at least 16) is
 *
 *     c+0   prev_size   the size of the chunk before c, valid only when that chunk is free
 *     c+4   head        S | CINUSE (c is allocated) | PINUSE (the chunk before c is allocated)
 *     c+8   payload     16-aligned (chunks start at 8 mod 16); a free chunk keeps its list links here
 *
 * so a chunk can always find the chunk after it (c + S) and, when that one is free, the chunk before it (c -
 * prev_size): freeing coalesces with both neighbours, and no two free chunks are ever adjacent. The last chunk is
 * the top: the untouched rest of memory, which allocations are cut from when no free chunk fits, and which grows.
 * Free chunks sit in 160 lists by size: one per 16 bytes below 1 KiB, then four per power of two. A request takes
 * the first fitting chunk of the first non-empty list at or above its size, and splits off what it does not need.
 * Only this file grows memory: the heap assumes the memory after its top is its own.
 */
#include <errno.h>
#include <stdint.h>
#include <stdlib.h>
#include <string.h>

extern unsigned char __heap_base[];

typedef struct chunk {
  size_t prev_size;
  size_t head;
  struct chunk *next, *prev;
} chunk;

#define CINUSE 1u
#define PINUSE 2u
#define FLAGS 3u
#define MIN_CHUNK 16u
#define PAGE 65536u
#define NBINS 152 /* bin_of: 64 exact bins below 1024 bytes, then 4 per power of two from 2^10 to 2^31 (64 + 22 * 4) */
#define SIZE(c) ((c)->head & ~(size_t)FLAGS)
#define AT(c, off) ((chunk *)((char *)(c) + (off)))
#define MEM(c) ((void *)((char *)(c) + 8))
#define CHUNK(p) ((chunk *)((char *)(p) - 8))

static chunk *bins[NBINS];
static chunk *first; /* the first chunk */
static chunk *top;   /* the last chunk: its size is top_size, it is never in a list */
static size_t top_size;
static size_t heap_end; /* the end of memory as the heap knows it */

static int bin_of(size_t s) {
  if (s < 1024) return (int)(s >> 4);
  int lg = 31 - __builtin_clz((unsigned)s); /* 10 … 31 */
  return 64 + (lg - 10) * 4 + (int)((s >> (lg - 2)) & 3);
}

static void unlink_chunk(chunk *c) {
  if (c->prev) c->prev->next = c->next;
  else bins[bin_of(SIZE(c))] = c->next;
  if (c->next) c->next->prev = c->prev;
}

static void insert(chunk *c) {
  int b = bin_of(SIZE(c));
  c->prev = 0;
  c->next = bins[b];
  if (c->next) c->next->prev = c;
  bins[b] = c;
}

/* make c (allocated or not) a free chunk of size s and file it; the chunk after it learns that c is free */
static void make_free(chunk *c, size_t s) {
  c->head = s | (c->head & PINUSE);
  AT(c, s)->prev_size = s;
  AT(c, s)->head &= ~(size_t)PINUSE;
  insert(c);
}

static int init(void) {
  if (first) return 1;
  uintptr_t base = ((uintptr_t)__heap_base + 15) & ~(uintptr_t)15;
  heap_end = (size_t)__builtin_wasm_memory_size(0) * PAGE;
  if (base + 64 > heap_end) {
    size_t pages = (base + 64 - heap_end + PAGE - 1) / PAGE;
    if (__builtin_wasm_memory_grow(0, pages) == (size_t)-1) return 0;
    heap_end += pages * PAGE;
  }
  first = top = (chunk *)(base + 8);
  top_size = heap_end - (base + 8) - 8; /* the last 8 bytes stay unused: chunks end at 8 mod 16 */
  top->head = top_size | PINUSE;
  return 1;
}

/* make the top at least `need` bytes */
static int grow(size_t need) {
  if (top_size >= need) return 1;
  size_t pages = (need - top_size + PAGE - 1) / PAGE;
  if (__builtin_wasm_memory_grow(0, pages) == (size_t)-1) return 0;
  heap_end += pages * PAGE;
  top_size += pages * PAGE;
  top->head = top_size | (top->head & PINUSE);
  return 1;
}

/* the chunk size for a request of n bytes (the payload is the chunk minus its 8-byte header), or 0 if too large */
static size_t chunk_size(size_t n) {
  if (n > 0x7fffffffu) return 0;
  size_t s = (n + 8 + 15) & ~(size_t)15;
  return s < MIN_CHUNK ? MIN_CHUNK : s;
}

/* c (allocated, size cs) keeps s bytes; the rest, if it can be a chunk, is freed */
static void trim(chunk *c, size_t cs, size_t s) {
  if (cs - s < MIN_CHUNK) return;
  c->head = s | (c->head & FLAGS);
  chunk *r = AT(c, s);
  r->head = (cs - s) | CINUSE | PINUSE;
  free(MEM(r));
}

void *malloc(size_t n) {
  size_t s = chunk_size(n);
  if (!s || !init()) {
    errno = ENOMEM;
    return 0;
  }
  for (int b = bin_of(s); b < NBINS; b++) {
    for (chunk *c = bins[b]; c; c = c->next) {
      size_t cs = SIZE(c);
      if (cs < s) continue;
      unlink_chunk(c);
      c->head |= CINUSE;
      AT(c, cs)->head |= PINUSE;
      trim(c, cs, s);
      return MEM(c);
    }
  }
  if (!grow(s + MIN_CHUNK)) {
    errno = ENOMEM;
    return 0;
  }
  chunk *c = top;
  c->head = s | CINUSE | (top->head & PINUSE);
  top = AT(c, s);
  top_size -= s;
  top->head = top_size | PINUSE;
  return MEM(c);
}

void free(void *p) {
  if (!p) return;
  chunk *c = CHUNK(p);
  size_t s = SIZE(c);
  chunk *next = AT(c, s);
  if (!(c->head & PINUSE)) {
    chunk *prev = AT(c, -(ptrdiff_t)c->prev_size);
    unlink_chunk(prev);
    s += c->prev_size;
    c = prev;
  }
  if (next == top) {
    top = c;
    top_size += s;
    top->head = top_size | (c->head & PINUSE);
    return;
  }
  if (!(next->head & CINUSE)) {
    unlink_chunk(next);
    s += SIZE(next);
  }
  make_free(c, s);
}

void *calloc(size_t n, size_t size) {
  if (size && n > (size_t)-1 / size) {
    errno = ENOMEM;
    return 0;
  }
  void *p = malloc(n * size);
  return p ? memset(p, 0, n * size) : 0;
}

void *realloc(void *p, size_t n) {
  if (!p) return malloc(n);
  if (!n) {
    free(p);
    return 0;
  }
  size_t s = chunk_size(n);
  if (!s) {
    errno = ENOMEM;
    return 0;
  }
  chunk *c = CHUNK(p);
  size_t cs = SIZE(c);
  if (cs >= s) {
    trim(c, cs, s);
    return p;
  }
  chunk *next = AT(c, cs);
  if (next == top && grow(s - cs + MIN_CHUNK)) {
    c->head = s | (c->head & FLAGS);
    top = AT(c, s);
    top_size -= s - cs;
    top->head = top_size | PINUSE;
    return p;
  }
  if (next != top && !(next->head & CINUSE) && cs + SIZE(next) >= s) {
    size_t total = cs + SIZE(next);
    unlink_chunk(next);
    c->head = total | (c->head & FLAGS);
    AT(c, total)->head |= PINUSE;
    trim(c, total, s);
    return p;
  }
  void *q = malloc(n);
  if (!q) return 0;
  memcpy(q, p, cs - 8);
  free(p);
  return q;
}

void *aligned_alloc(size_t align, size_t n) {
  if (align <= 16) return malloc(n);
  if (align & (align - 1)) {
    errno = EINVAL;
    return 0;
  }
  if (n > 0x7fffffffu - align) {
    errno = ENOMEM;
    return 0;
  }
  char *p = malloc(n + align + MIN_CHUNK);
  if (!p) return 0;
  uintptr_t a = ((uintptr_t)p + align - 1) & ~(uintptr_t)(align - 1);
  if (a != (uintptr_t)p && a - (uintptr_t)p < MIN_CHUNK) a += align;
  if (a != (uintptr_t)p) {
    /* the gap before a becomes a chunk of its own, which is freed */
    chunk *c = CHUNK(p);
    size_t cs = SIZE(c), gap = a - (uintptr_t)p;
    chunk *d = CHUNK((void *)a);
    d->head = (cs - gap) | CINUSE | PINUSE;
    c->head = gap | CINUSE | (c->head & PINUSE);
    free(p);
    p = (char *)a;
  }
  chunk *c = CHUNK(p);
  trim(c, SIZE(c), chunk_size(n));
  return p;
}

int posix_memalign(void **out, size_t align, size_t n) {
  if (align < sizeof(void *) || (align & (align - 1))) return EINVAL;
  void *p = aligned_alloc(align, n);
  if (!p) return ENOMEM;
  *out = p;
  return 0;
}

/* glibc's malloc_usable_size (malloc.h; CTK-011, QuickJS's qjs counts memory with it): the bytes from p to the end of
   its chunk, at least what was asked for; 0 for a null pointer */
size_t malloc_usable_size(void *p) { return p ? SIZE(CHUNK(p)) - 8 : 0; }

/* a consistency check of the whole heap, for tests: 0 when every invariant holds, else the number of the first one
   broken. Walks the chunks from the first to the top and checks every list. */
int __ctk_heap_check(void) {
  if (!first) return 0;
  size_t nfree = 0;
  int prev_used = 1;
  chunk *c = first;
  while (c != top) {
    size_t s = SIZE(c);
    if (s < MIN_CHUNK || (s & 15) || ((uintptr_t)c & 15) != 8) return 1;
    if (!!(c->head & PINUSE) != prev_used) return 2;
    int used = !!(c->head & CINUSE);
    if (!used) {
      if (!prev_used) return 3; /* two free chunks in a row */
      if (AT(c, s)->prev_size != s) return 4;
      nfree++;
    }
    prev_used = used;
    c = AT(c, s);
    if ((uintptr_t)c > heap_end) return 5;
  }
  if (!!(top->head & PINUSE) != prev_used || !prev_used) return 6;
  if ((uintptr_t)top + top_size + 8 != heap_end) return 7;
  size_t listed = 0;
  for (int b = 0; b < NBINS; b++)
    for (chunk *f = bins[b]; f; f = f->next) {
      if (bin_of(SIZE(f)) != b || (f->head & CINUSE)) return 8;
      if (f->next && f->next->prev != f) return 9;
      listed++;
    }
  return listed == nfree ? 0 : 10;
}
