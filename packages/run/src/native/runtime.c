// runtime.c — the native runtime of apps/wasm's compiled modules (x86-64 and AArch64 Linux), built as a shared library that every
// compiled module links against (one signal handler and one table of canonical signature ids per process).
//
//   - Linear memory: 8 GiB of address space reserved PROT_NONE, the current size read-write; memory.grow is an
//     mprotect. An i32 address plus a u32 offset stays below 8 GiB, so compiled code needs no bounds checks: an
//     access out of bounds faults in the reservation.
//   - Traps: compiled code calls ctkw_trap(code); a SIGSEGV, SIGBUS or SIGFPE inside compiled code (or a stack overflow
//     there) becomes a trap in the signal handler, on an alternate stack. Either way the runtime siglongjmps back to
//     the ctkw_call that entered compiled code.
//   - Instantiation from the module descriptor: imports (checked as the spec's linking rules say), memory, tables,
//     globals, function objects, element and data segments, the start function.

#define _GNU_SOURCE
#include "runtime.h"

#include <setjmp.h>
#include <signal.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/mman.h>
#include <ucontext.h>

#define PAGE 65536ull
#define RESERVE (8ull << 30)
#define MAX_TABLE 10000000u

#define CTX_MEMBASE 0
#define CTX_MEMSIZE 8
#define CTX_MEMORY 16
#define CTX_INSTANCE 24

static inline uint64_t *slot(uint8_t *ctx, uint64_t off) { return (uint64_t *)(ctx + off); }
static inline ctkw_instance *inst_of(uint8_t *ctx) { return (ctkw_instance *)*slot(ctx, CTX_INSTANCE); }

// ------------------------------------------------------------------ traps
static const char *const MESSAGES[] = {
    "", "unreachable", "integer divide by zero", "integer overflow", "invalid conversion to integer",
    "out of bounds memory access", "undefined element", "uninitialized element", "indirect call type mismatch",
    "call stack exhausted", "out of bounds table access", "null exception reference", "out of memory",
};
const char *ctkw_trap_message(int code) {
  return code > 0 && code < (int)(sizeof MESSAGES / sizeof *MESSAGES) ? MESSAGES[code] : "trap";
}

static __thread sigjmp_buf *current_jmp;

// ------------------------------------------------------------------ exceptions
// An exception is a heap record: its tag, then its payload, one 16-byte slot per field (a v128 fills one), which the
// backends read and write directly (packages/backend's exnPayloadOffset). Most records live only while pending: a throw
// makes one, a catch by value reads its payload and frees it, an uncaught one is freed when ctkw_call returns. A catch
// that keeps a reference (catch_ref, catch_all_ref, a legacy catch whose arm can rethrow) hands the record to compiled
// code, which may keep it anywhere: in a local, a global, a table, another exception's payload. Such a record is
// *retained* (on the thread's retained list) until a collection finds it unreachable.
//
// A collection marks from the roots and frees the unmarked retained records. The roots are the globals, tables and
// element segments of every instance, the records returned to the host (kept for the process lifetime: the host
// cannot say when it lets go), the pending exception, and, while compiled code is running, the thread's native stack
// from the collection's frame up to the outermost ctkw_call (its registers saved there first) and the tail calls'
// argument slots, scanned conservatively: a word equal to a retained record's address keeps it. Compiled code keeps
// a reference only in those places (across the runtime call that collects, a live value is in a callee-saved register
// or a stack slot), so nothing live is freed; a stale word can keep a dead record until a later collection.
// A collection runs when the records retained since the last one reach a threshold (twice the survivors, at least
// 256), either inside a call (at the catch that retains) or when the outermost call returns. None runs while
// references may be held where the runtime cannot see them: a raw C export, an exnref table or global handed to the
// host, a C import that takes an exnref (`unmanaged_roots`).
struct ctkw_exception {
  ctkw_tag *tag;
  ctkw_exception *next, *work;
  uint64_t flags;
  uint64_t fields[][2];
};
_Static_assert(offsetof(ctkw_exception, fields) == 32, "exception payload offset");

// A normal entry drives a sequence of raw array entries. Each tail call returns its request through the regular
// epilogue, so the driver invokes the replacement body after the old native activation is gone.
typedef struct tail_request {
  struct tail_request *outer;
  ctkw_func *func;
  ctkw_tail_adapter adapter;
  size_t nslots, capacity;
  uint64_t slots[];
} tail_request;
// Active requests and a pending successor are disjoint from the spare list.
// Keep at most the simultaneous high-water demand across nested drivers.
// Nothing in a spare is a root. A nonlocal trap restores the driver's depth.
static __thread tail_request *tail_pending, *tail_active, *tail_spare;
static __thread size_t tail_depth;

enum { EXN_RETAINED = 1, EXN_HOST_ROOT = 2, EXN_MARKED = 4 };
enum { COLLECT_MIN = 256 };
static __thread ctkw_exception *pending_exception;
static __thread ctkw_exception *retained_exceptions;
static __thread size_t retained_count, retained_peak, collection_debt, collection_threshold = COLLECT_MIN;
// the frame of the outermost ctkw_call on this thread (0 outside one): the top of the stack a collection scans
static __thread uintptr_t stack_top;
static ctkw_instance *instances;
// Raw C exports and tables/globals handed to C can leave references in memory outside the runtime's root set.
static int unmanaged_roots;

static void mark_exception(ctkw_exception **work, uint64_t ref) {
  ctkw_exception *exn = (ctkw_exception *)(uintptr_t)ref;
  if (!exn || (exn->flags & EXN_MARKED)) return;
  exn->flags |= EXN_MARKED;
  exn->work = *work;
  *work = exn;
}

static int by_address(const void *a, const void *b) {
  uintptr_t x = *(const uintptr_t *)a, y = *(const uintptr_t *)b;
  return x < y ? -1 : x > y;
}

/** mark the retained records whose address is one of the words in [lo, hi) */
static void scan_words(ctkw_exception **work, const uintptr_t *sorted, size_t n, const uint64_t *lo, const uint64_t *hi) {
  for (const uint64_t *p = lo; p < hi; p++) {
    uintptr_t w = (uintptr_t)*p;
    if (w < sorted[0] || w > sorted[n - 1]) continue;
    if (bsearch(&w, sorted, n, sizeof *sorted, by_address)) mark_exception(work, w);
  }
}

/** the stack from this frame up to the outermost ctkw_call's; a callee of collect_exceptions, so that its whole frame,
 * the registers it saved included, lies above this one on both targets (AArch64 saves registers below its locals) */
static __attribute__((noinline)) void scan_stack(ctkw_exception **work, const uintptr_t *sorted, size_t n) {
  uintptr_t lo = (uintptr_t)__builtin_frame_address(0) & ~(uintptr_t)7;
  scan_words(work, sorted, n, (const uint64_t *)lo, (const uint64_t *)stack_top);
}

/** a collection; with `stack`, compiled code is running below (scan the stack and the tail slots); `extra` is a root */
static __attribute__((noinline)) void collect_exceptions(int stack, ctkw_exception *extra) {
  // every callee-saved register into this frame, where scan_stack sees it (Boehm's GC does the same)
  __builtin_unwind_init();
  ctkw_exception *work = NULL;
  for (ctkw_exception *exn = retained_exceptions; exn; exn = exn->next)
    if (exn->flags & EXN_HOST_ROOT) mark_exception(&work, (uintptr_t)exn);
  mark_exception(&work, (uintptr_t)pending_exception);
  mark_exception(&work, (uintptr_t)extra);
  if (stack && retained_count) {
    uintptr_t *sorted = malloc(retained_count * sizeof *sorted);
    if (sorted) {
      size_t n = 0;
      for (ctkw_exception *exn = retained_exceptions; exn; exn = exn->next) sorted[n++] = (uintptr_t)exn;
      qsort(sorted, n, sizeof *sorted, by_address);
      scan_stack(&work, sorted, n);
      for (tail_request *t = tail_pending; t; t = t->outer) scan_words(&work, sorted, n, t->slots, t->slots + t->nslots);
      for (tail_request *t = tail_active; t; t = t->outer) scan_words(&work, sorted, n, t->slots, t->slots + t->nslots);
      free(sorted);
    } else {
      // no memory to sort with: keep everything this time
      for (ctkw_exception *exn = retained_exceptions; exn; exn = exn->next) mark_exception(&work, (uintptr_t)exn);
    }
  }
  for (const ctkw_instance *in = instances; in; in = in->next) {
    const ctkw_module *m = in->mod;
    for (uint64_t i = 0; i < m->nimport_globals + m->nglobals; i++)
      if (in->globals[i].type == CTKW_EXNREF) mark_exception(&work, *in->globals[i].ptr);
    for (uint64_t i = 0; i < m->nimport_tables + m->ntables; i++) {
      const ctkw_table *table = in->tables[i];
      if (table->elemtype == CTKW_EXNREF)
        for (uint32_t j = 0; j < table->size; j++) mark_exception(&work, table->elems[j]);
    }
    for (uint64_t i = 0; i < m->nelems; i++)
      if (m->elems[i].elemtype == CTKW_EXNREF && in->elem_refs[i])
        for (uint64_t j = 0; j < in->elem_len[i]; j++) mark_exception(&work, in->elem_refs[i][j]);
  }
  while (work) {
    ctkw_exception *exn = work;
    work = exn->work;
    const ctkw_type *type = exn->tag->type;
    for (uint64_t i = 0; i < type->nparams; i++)
      if (type->params[i] == CTKW_EXNREF) mark_exception(&work, exn->fields[i][0]);
  }
  size_t live = 0;
  ctkw_exception **link = &retained_exceptions;
  while (*link) {
    ctkw_exception *exn = *link;
    if (exn->flags & EXN_MARKED) {
      exn->flags &= ~EXN_MARKED;
      link = &exn->next;
      live++;
    } else {
      *link = exn->next;
      free(exn);
    }
  }
  // a pending exception that is not retained was marked as a root, not freed: clear its mark
  if (pending_exception) pending_exception->flags &= ~EXN_MARKED;
  retained_count = live;
  collection_debt = 0;
  collection_threshold = live * 2 > COLLECT_MIN ? live * 2 : COLLECT_MIN;
}

static void clear_exception(uint32_t retain) {
  ctkw_exception *exn = pending_exception;
  pending_exception = NULL;
  if (!exn || (exn->flags & EXN_RETAINED)) return;
  if (!retain) {
    free(exn);
    return;
  }
  exn->flags |= EXN_RETAINED;
  exn->next = retained_exceptions;
  retained_exceptions = exn;
  if (++retained_count > retained_peak) retained_peak = retained_count;
  // `exn` is the catch's value, which compiled code holds next: a root of this collection
  if (++collection_debt >= collection_threshold && stack_top && !unmanaged_roots) collect_exceptions(1, exn);
}

void ctkw_exn_stats(uint64_t *retained, uint64_t *peak) {
  *retained = retained_count;
  *peak = retained_peak;
}

ctkw_exception *ctkw_exn_new(uint8_t *ctx, uint32_t index) {
  ctkw_tag *tag = inst_of(ctx)->tags[index];
  ctkw_exception *exception = calloc(1, sizeof *exception + sizeof exception->fields[0] * tag->type->nparams);
  if (!exception) ctkw_trap(CTKW_TRAP_ALLOCATION);
  exception->tag = tag;
  return exception;
}

ctkw_exception *ctkw_exn_pending(uint8_t *ctx) {
  (void)ctx;
  return pending_exception;
}

void ctkw_exn_raise(uint8_t *ctx, ctkw_exception *exception) {
  (void)ctx;
  if (!exception) ctkw_trap(CTKW_TRAP_NULL_EXCEPTION);
  pending_exception = exception;
}

void ctkw_exn_clear(uint8_t *ctx, uint32_t retain) {
  (void)ctx;
  clear_exception(retain);
}

uint32_t ctkw_exn_match(uint8_t *ctx, ctkw_exception *exception, uint32_t tag) {
  return exception->tag == inst_of(ctx)->tags[tag];
}

void ctkw_trap(int code) {
  if (!current_jmp) {
    fprintf(stderr, "ctkw: trap outside a call: %s\n", ctkw_trap_message(code));
    abort();
  }
  siglongjmp(*current_jmp, code);
}

// code ranges of compiled modules, and memory reservations, for the signal handler
#define MAX_RANGES 65536
static struct { uintptr_t lo, hi; } texts[MAX_RANGES], reserved[MAX_RANGES];
static size_t ntexts, nreserved;

static int in_ranges(uintptr_t a, size_t n, const void *ranges) {
  const struct { uintptr_t lo, hi; } *r = ranges;
  for (size_t i = 0; i < n; i++)
    if (a >= r[i].lo && a < r[i].hi) return 1;
  return 0;
}

static void handler(int sig, siginfo_t *si, void *uc_) {
  ucontext_t *uc = uc_;
#if defined(__x86_64__)
  uintptr_t pc = (uintptr_t)uc->uc_mcontext.gregs[REG_RIP];
  uintptr_t sp = (uintptr_t)uc->uc_mcontext.gregs[REG_RSP];
#elif defined(__aarch64__)
  uintptr_t pc = (uintptr_t)uc->uc_mcontext.pc;
  uintptr_t sp = (uintptr_t)uc->uc_mcontext.sp;
#else
#error "runtime.c: x86-64 or AArch64 only"
#endif
  uintptr_t addr = (uintptr_t)si->si_addr;
  if (current_jmp) {
    int code = 0;
    if (sig == SIGFPE) code = in_ranges(pc, ntexts, texts) ? CTKW_TRAP_DIV_BY_ZERO : 0;
    else if (in_ranges(addr, nreserved, reserved)) code = in_ranges(pc, ntexts, texts) ? CTKW_TRAP_MEMORY_OOB : 0;
    else if (addr + (1u << 20) > sp && addr < sp + (1u << 20)) code = CTKW_TRAP_STACK; // the stack's guard
    else if (in_ranges(pc, ntexts, texts)) code = CTKW_TRAP_MEMORY_OOB;
    if (code) siglongjmp(*current_jmp, code);
  }
  // not ours: the default action
  signal(sig, SIG_DFL);
  raise(sig);
}

static void install(void) {
  static int done;
  if (done) return;
  done = 1;
  stack_t ss;
  ss.ss_size = 1 << 18;
  ss.ss_sp = mmap(0, ss.ss_size, PROT_READ | PROT_WRITE, MAP_PRIVATE | MAP_ANONYMOUS, -1, 0);
  ss.ss_flags = 0;
  sigaltstack(&ss, 0);
  struct sigaction sa;
  memset(&sa, 0, sizeof sa);
  sa.sa_sigaction = handler;
  sa.sa_flags = SA_SIGINFO | SA_ONSTACK | SA_NODEFER;
  sigemptyset(&sa.sa_mask);
  sigaction(SIGSEGV, &sa, 0);
  sigaction(SIGBUS, &sa, 0);
  sigaction(SIGFPE, &sa, 0);
}

static size_t slot_count(uint64_t n, const uint8_t *types) {
  size_t count = 0;
  for (uint64_t i = 0; i < n; i++) count += types[i] == CTKW_V128 ? 2 : 1;
  return count;
}

static uint64_t *prepare_tail(ctkw_func *func, ctkw_tail_adapter adapter) {
  const ctkw_type *type = func->type;
  size_t n = slot_count(type->nparams, type->params);
  size_t results = slot_count(type->nresults, type->results);
  if (results > n) n = results;
  tail_request *request = tail_spare;
  if (!request || request->capacity < n) {
    // Preserve the spare on allocation failure. A trap can exit several drivers.
    tail_request *larger = malloc(sizeof *larger + n * sizeof(uint64_t));
    if (!larger) ctkw_trap(CTKW_TRAP_ALLOCATION);
    if (request) {
      tail_spare = request->outer;
      free(request);
    }
    request = larger;
    request->capacity = n;
  } else {
    tail_spare = request->outer;
  }
  request->outer = NULL;
  request->nslots = n;
  memset(request->slots, 0, n * sizeof(uint64_t));
  request->func = func;
  request->adapter = adapter;
  tail_pending = request;
  return request->slots;
}

uint64_t *ctkw_tail_direct(uint8_t *ctx, uint32_t func, ctkw_tail_adapter adapter) {
  return prepare_tail(inst_of(ctx)->funcs[func], adapter);
}

uint64_t *ctkw_tail_indirect(uint8_t *ctx, uint32_t table, uint32_t sig, uint32_t index, ctkw_tail_adapter adapter) {
  ctkw_instance *in = inst_of(ctx);
  const ctkw_table *t = in->tables[table];
  if (index >= t->size) ctkw_trap(CTKW_TRAP_UNDEFINED_ELEMENT);
  ctkw_func *func = (ctkw_func *)(uintptr_t)t->elems[index];
  if (!func) ctkw_trap(CTKW_TRAP_UNINITIALIZED_ELEMENT);
  if (func->typeid != *slot(ctx, in->mod->off_typeids + 8 * sig)) ctkw_trap(CTKW_TRAP_INDIRECT_TYPE);
  return prepare_tail(func, adapter);
}

static void discard_tail_frames(tail_request *outer) {
  while (tail_active != outer) {
    tail_request *done = tail_active;
    tail_active = done->outer;
    done->outer = tail_spare;
    tail_spare = done;
  }
}

static void release_tail_spares(void) {
  while (tail_spare) {
    tail_request *done = tail_spare;
    tail_spare = done->outer;
    free(done);
  }
}

void ctkw_tail_invoke(ctkw_func *func, uint64_t *slots) {
  tail_request *outer = tail_active;
  tail_depth++;
  func->array(slots);
  while (tail_pending) {
    tail_request *next = tail_pending;
    tail_pending = NULL;
    discard_tail_frames(outer);
    next->outer = outer;
    tail_active = next;
    if (next->func->array) next->func->array(next->slots);
    else next->adapter(next->slots, next->func);
  }
  if (tail_active != outer) {
    const ctkw_type *type = func->type;
    memcpy(slots, tail_active->slots, slot_count(type->nresults, type->results) * sizeof(uint64_t));
    discard_tail_frames(outer);
  }
  if (!--tail_depth) release_tail_spares();
}

int ctkw_call(ctkw_func *f, uint64_t *slots) {
  install();
  uintptr_t saved_top = stack_top;
  if (!stack_top) stack_top = (uintptr_t)__builtin_frame_address(0);
  sigjmp_buf jb;
  sigjmp_buf *saved = current_jmp;
  ctkw_exception *saved_exception = pending_exception;
  tail_request *saved_tail = tail_active;
  size_t saved_depth = tail_depth;
  tail_request *saved_request = tail_pending;
  // A reentrant host call must keep the suspended request visible to GC.
  if (saved_request) {
    saved_request->outer = saved_tail;
    tail_active = saved_request;
  }
  tail_pending = NULL;
  pending_exception = NULL;
  int code = sigsetjmp(jb, 1);
  if (!code) {
    current_jmp = &jb;
    ctkw_tail_invoke(f, slots);
    if (pending_exception) code = CTKW_UNCAUGHT;
  }
  free(tail_pending);
  tail_pending = saved_request;
  discard_tail_frames(saved_request ? saved_request : saved_tail);
  if (saved_request) {
    tail_active = saved_tail;
    saved_request->outer = NULL;
  }
  tail_depth = saved_depth;
  if (!tail_depth && tail_spare) release_tail_spares();
  clear_exception(0);
  pending_exception = saved_exception;
  current_jmp = saved;
  stack_top = saved_top;
  if (!code && retained_exceptions) {
    for (uint64_t i = 0, slot_index = 0; i < f->type->nresults; i++) {
      uint8_t type = f->type->results[i];
      if (type == CTKW_EXNREF && slots[slot_index])
        ((ctkw_exception *)(uintptr_t)slots[slot_index])->flags |= EXN_HOST_ROOT;
      slot_index += type == CTKW_V128 ? 2 : 1;
    }
  }
  // the outermost return: no compiled code runs, so the roots are the runtime's own
  if (!saved && !unmanaged_roots && collection_debt >= collection_threshold) collect_exceptions(0, NULL);
  return code;
}

// ------------------------------------------------------------------ canonical types
static struct { uint64_t np, nr; const uint8_t *p, *r; const char *canonical; } types[1 << 16];
static uint64_t ntypes;

uint64_t ctkw_type_id(const ctkw_type *t) {
  for (uint64_t i = 0; i < ntypes; i++) {
    if (types[i].canonical || t->canonical) {
      if (types[i].canonical && t->canonical && !strcmp(types[i].canonical, t->canonical)) return i + 1;
    } else if (types[i].np == t->nparams && types[i].nr == t->nresults &&
        !memcmp(types[i].p, t->params, t->nparams) && !memcmp(types[i].r, t->results, t->nresults)) {
      return i + 1;
    }
  }
  if (ntypes == sizeof types / sizeof *types) abort();
  types[ntypes].np = t->nparams;
  types[ntypes].nr = t->nresults;
  types[ntypes].p = t->params;
  types[ntypes].r = t->results;
  types[ntypes].canonical = t->canonical;
  return ++ntypes;
}

// ------------------------------------------------------------------ memories and tables
ctkw_memory *ctkw_memory_new(uint64_t min, uint64_t max, int has_max) {
  install();
  ctkw_memory *m = calloc(1, sizeof *m);
  m->base = mmap(0, RESERVE, PROT_NONE, MAP_PRIVATE | MAP_ANONYMOUS | MAP_NORESERVE, -1, 0);
  if (m->base == MAP_FAILED) {
    free(m);
    return 0;
  }
  if (nreserved < MAX_RANGES) {
    reserved[nreserved].lo = (uintptr_t)m->base;
    reserved[nreserved++].hi = (uintptr_t)m->base + RESERVE;
  }
  m->has_max = has_max;
  m->max_pages = has_max && max < 65536 ? max : 65536;
  if (min && mprotect(m->base, min * PAGE, PROT_READ | PROT_WRITE)) {
    munmap(m->base, RESERVE);
    free(m);
    return 0;
  }
  m->size = min * PAGE;
  return m;
}

static void memory_mirror(ctkw_memory *m, uint64_t *cell) {
  m->mirrors = realloc(m->mirrors, (m->nmirrors + 1) * sizeof *m->mirrors);
  m->mirrors[m->nmirrors++] = cell;
  *cell = m->size;
}

static int32_t memory_grow(ctkw_memory *m, uint32_t n) {
  uint64_t old = m->size / PAGE;
  if (n == 0) return (int32_t)old;
  if (old + n > m->max_pages) return -1;
  if (mprotect(m->base + m->size, (uint64_t)n * PAGE, PROT_READ | PROT_WRITE)) return -1;
  m->size += (uint64_t)n * PAGE;
  for (size_t i = 0; i < m->nmirrors; i++) *m->mirrors[i] = m->size;
  return (int32_t)old;
}

ctkw_table *ctkw_table_new(uint64_t elemtype, uint32_t min, uint32_t max) {
  ctkw_table *t = calloc(1, sizeof *t);
  t->elemtype = elemtype;
  t->size = min;
  t->max = max;
  t->cap = min ? min : 1;
  t->elems = calloc(t->cap, sizeof *t->elems);
  return t;
}

static int32_t table_grow(ctkw_table *t, uint64_t r, uint32_t n) {
  uint32_t old = t->size;
  if ((uint64_t)old + n > t->max || (uint64_t)old + n > MAX_TABLE) return -1;
  if (old + n > t->cap) {
    uint32_t cap = old + n > 2 * t->cap ? old + n : 2 * t->cap;
    uint64_t *e = realloc(t->elems, (uint64_t)cap * sizeof *e);
    if (!e) return -1;
    t->elems = e;
    t->cap = cap;
  }
  for (uint32_t i = 0; i < n; i++) t->elems[old + i] = r;
  t->size = old + n;
  return (int32_t)old;
}

// ------------------------------------------------------------------ called by compiled code
int32_t ctkw_memory_grow(uint8_t *ctx, uint32_t n) { return memory_grow(inst_of(ctx)->memory, n); }

void ctkw_memory_fill(uint8_t *ctx, uint32_t d, uint32_t val, uint32_t n) {
  ctkw_memory *m = inst_of(ctx)->memory;
  if ((uint64_t)d + n > m->size) ctkw_trap(CTKW_TRAP_MEMORY_OOB);
  memset(m->base + d, (int)(val & 255), n);
}
void ctkw_memory_copy(uint8_t *ctx, uint32_t d, uint32_t s, uint32_t n) {
  ctkw_memory *m = inst_of(ctx)->memory;
  if ((uint64_t)s + n > m->size || (uint64_t)d + n > m->size) ctkw_trap(CTKW_TRAP_MEMORY_OOB);
  memmove(m->base + d, m->base + s, n);
}
void ctkw_memory_init(uint8_t *ctx, uint32_t seg, uint32_t d, uint32_t s, uint32_t n) {
  ctkw_instance *in = inst_of(ctx);
  const ctkw_dataseg *ds = &in->mod->datas[seg];
  uint64_t len = in->data_dropped[seg] ? 0 : ds->len;
  if ((uint64_t)s + n > len || (uint64_t)d + n > in->memory->size) ctkw_trap(CTKW_TRAP_MEMORY_OOB);
  if (n) memcpy(in->memory->base + d, ds->bytes + s, n);
}
void ctkw_data_drop(uint8_t *ctx, uint32_t seg) { inst_of(ctx)->data_dropped[seg] = 1; }

uint64_t ctkw_table_get(uint8_t *ctx, uint32_t ti, uint32_t i) {
  ctkw_table *t = inst_of(ctx)->tables[ti];
  if (i >= t->size) ctkw_trap(CTKW_TRAP_TABLE_OOB);
  return t->elems[i];
}
void ctkw_table_set(uint8_t *ctx, uint32_t ti, uint32_t i, uint64_t r) {
  ctkw_table *t = inst_of(ctx)->tables[ti];
  if (i >= t->size) ctkw_trap(CTKW_TRAP_TABLE_OOB);
  t->elems[i] = r;
}
uint32_t ctkw_table_size(uint8_t *ctx, uint32_t ti) { return inst_of(ctx)->tables[ti]->size; }
int32_t ctkw_table_grow(uint8_t *ctx, uint32_t ti, uint64_t r, uint32_t n) { return table_grow(inst_of(ctx)->tables[ti], r, n); }
void ctkw_table_fill(uint8_t *ctx, uint32_t ti, uint32_t i, uint64_t r, uint32_t n) {
  ctkw_table *t = inst_of(ctx)->tables[ti];
  if ((uint64_t)i + n > t->size) ctkw_trap(CTKW_TRAP_TABLE_OOB);
  for (uint32_t k = 0; k < n; k++) t->elems[i + k] = r;
}
void ctkw_table_copy(uint8_t *ctx, uint32_t dst, uint32_t src, uint32_t d, uint32_t s, uint32_t n) {
  ctkw_instance *in = inst_of(ctx);
  ctkw_table *td = in->tables[dst], *ts = in->tables[src];
  if ((uint64_t)s + n > ts->size || (uint64_t)d + n > td->size) ctkw_trap(CTKW_TRAP_TABLE_OOB);
  memmove(td->elems + d, ts->elems + s, (uint64_t)n * sizeof *td->elems);
}
static int table_init(ctkw_instance *in, uint32_t ti, uint32_t seg, uint32_t d, uint32_t s, uint32_t n) {
  ctkw_table *t = in->tables[ti];
  uint64_t len = in->elem_refs[seg] ? in->elem_len[seg] : 0;
  if ((uint64_t)s + n > len || (uint64_t)d + n > t->size) return CTKW_TRAP_TABLE_OOB;
  if (n) memcpy(t->elems + d, in->elem_refs[seg] + s, (uint64_t)n * sizeof *t->elems);
  return 0;
}
void ctkw_table_init(uint8_t *ctx, uint32_t ti, uint32_t seg, uint32_t d, uint32_t s, uint32_t n) {
  int code = table_init(inst_of(ctx), ti, seg, d, s, n);
  if (code) ctkw_trap(code);
}
void ctkw_elem_drop(uint8_t *ctx, uint32_t seg) { inst_of(ctx)->elem_refs[seg] = 0; }

// ------------------------------------------------------------------ instantiation
static uint64_t eval_const(ctkw_instance *in, ctkw_const c) {
  switch (c.op) {
  case CTKW_C_I32:
  case CTKW_C_F32:
    return c.value & 0xffffffffu;
  case CTKW_C_I64:
  case CTKW_C_F64:
    return c.value;
  case CTKW_C_REF_NULL:
    return 0;
  case CTKW_C_REF_FUNC:
    return (uint64_t)(uintptr_t)in->funcs[c.value];
  case CTKW_C_GLOBAL_GET:
    return *in->globals[c.value].ptr;
  }
  return 0;
}

static int limits_match(uint64_t amin, uint64_t amax, int ahas, uint64_t emin, uint64_t emax) {
  if (amin < emin) return 0;
  if (emax == UINT64_MAX) return 1;
  return ahas && amax <= emax;
}

#define FAIL(code, ...)                          \
  do {                                           \
    if (err) snprintf(err, errlen, __VA_ARGS__); \
    return code;                                 \
  } while (0)

static int run_start(ctkw_instance *in, uint64_t f) {
  uint64_t slots[1] = {0};
  return ctkw_call(in->funcs[f], slots);
}

int ctkw_instantiate(const ctkw_module *m, const ctkw_extern *imports, ctkw_instance **out, char *err, size_t errlen) {
  install();
  if (m->abi_version != CTKW_ABI_VERSION) FAIL(CTKW_ERROR, "module ABI version %llu, runtime %d", (unsigned long long)m->abi_version, CTKW_ABI_VERSION);
  uint8_t *ctx = m->ctx;
  if (*slot(ctx, CTX_INSTANCE)) FAIL(CTKW_ERROR, "module already instantiated (one instance per loaded object)");
  ctkw_instance *in = calloc(1, sizeof *in);
  in->mod = m;
  in->ctx = ctx;
  uint64_t ntab = m->nimport_tables + m->ntables, nglob = m->nimport_globals + m->nglobals, nfun = m->nimport_funcs + m->nfuncs;
  in->tables = calloc(ntab + 1, sizeof *in->tables);
  in->globals = calloc(nglob + 1, sizeof *in->globals);
  in->funcs = calloc(nfun + 1, sizeof *in->funcs);
  if (m->nimport_tags || m->ntags) {
    in->tags = calloc(m->nimport_tags + m->ntags, sizeof *in->tags);
    if (!in->tags) FAIL(CTKW_ERROR, "out of memory");
  }
  in->elem_refs = calloc(m->nelems + 1, sizeof *in->elem_refs);
  in->elem_len = calloc(m->nelems + 1, sizeof *in->elem_len);
  in->data_dropped = calloc(m->ndatas + 1, sizeof *in->data_dropped);

  // imports
  uint64_t fi = 0, ti = 0, gi = 0, ei = 0;
  for (uint64_t i = 0; i < m->nimports; i++) {
    const ctkw_import *im = &m->imports[i];
    const ctkw_extern *ex = &imports[i];
    if (!ex->ptr) FAIL(CTKW_LINK_ERROR, "unknown import %.*s.%.*s", (int)im->module_len, im->module, (int)im->name_len, im->name);
    if ((uint64_t)ex->kind != im->kind) FAIL(CTKW_LINK_ERROR, "incompatible import type: %.*s.%.*s", (int)im->module_len, im->module, (int)im->name_len, im->name);
    switch (im->kind) {
    case CTKW_FUNC: {
      ctkw_func *f = ex->ptr;
      const ctkw_type *type = &m->types[im->a];
      if (f->typeid != ctkw_type_id(type)) FAIL(CTKW_LINK_ERROR, "incompatible import type: function %.*s", (int)im->name_len, im->name);
      // compiled code can throw, and this module would not see it: its code has no test after a call to an import
      if ((m->features & CTKW_F_NOTHROW_IMPORTS) && f->inst)
        FAIL(CTKW_LINK_ERROR, "import %.*s.%.*s is a function of a compiled module, which can throw; this module was compiled for imports that cannot throw (host functions only)",
             (int)im->module_len, im->module, (int)im->name_len, im->name);
      if (!f->inst)
        for (uint64_t j = 0; j < type->nparams; j++)
          if (type->params[j] == CTKW_EXNREF) unmanaged_roots = 1;
      in->funcs[fi] = f;
      *slot(ctx, m->off_import_funcs + 8 * fi) = (uint64_t)(uintptr_t)f;
      fi++;
      break;
    }
    case CTKW_TABLE: {
      ctkw_table *t = ex->ptr;
      if (t->elemtype != im->a || !limits_match(t->size, t->max, t->max != UINT32_MAX, im->b, im->c))
        FAIL(CTKW_LINK_ERROR, "incompatible import type: table %.*s", (int)im->name_len, im->name);
      if (t->elemtype == CTKW_EXNREF) unmanaged_roots = 1;
      in->tables[ti] = t;
      *slot(ctx, m->off_tables + 8 * ti) = (uint64_t)(uintptr_t)t;
      ti++;
      break;
    }
    case CTKW_MEMORY: {
      ctkw_memory *mem = ex->ptr;
      if (!limits_match(mem->size / PAGE, mem->max_pages, mem->has_max, im->b, im->c))
        FAIL(CTKW_LINK_ERROR, "incompatible import type: memory %.*s", (int)im->name_len, im->name);
      in->memory = mem;
      break;
    }
    case CTKW_TAG: {
      ctkw_tag *tag = ex->ptr;
      if (tag->typeid != ctkw_type_id(&m->types[im->a]))
        FAIL(CTKW_LINK_ERROR, "incompatible import type: tag %.*s", (int)im->name_len, im->name);
      in->tags[ei++] = tag;
      break;
    }
    case CTKW_GLOBAL: {
      ctkw_global *g = ex->ptr;
      if (g->type != im->a || g->mutable_ != im->b) FAIL(CTKW_LINK_ERROR, "incompatible import type: global %.*s", (int)im->name_len, im->name);
      if (g->type == CTKW_EXNREF) unmanaged_roots = 1;
      in->globals[gi] = *g;
      *slot(ctx, m->off_globals + 8 * gi) = (uint64_t)(uintptr_t)g->ptr;
      gi++;
      break;
    }
    }
  }
  for (uint64_t i = 0; i < m->ntags; i++) {
    const ctkw_type *type = &m->types[m->tag_types[i]];
    ctkw_tag *tag = malloc(sizeof *tag);
    if (!tag) FAIL(CTKW_ERROR, "out of memory");
    *tag = (ctkw_tag){ ctkw_type_id(type), type };
    in->tags[ei++] = tag;
  }
  // the instance is committed from here: imported tables and memories may be written by segments
  *slot(ctx, CTX_INSTANCE) = (uint64_t)(uintptr_t)in;
  if (m->nmems) {
    in->memory = ctkw_memory_new(m->mem_min, m->mem_max, m->mem_max != UINT64_MAX);
    if (!in->memory) FAIL(CTKW_ERROR, "cannot reserve linear memory");
  }
  if (in->memory) {
    *slot(ctx, CTX_MEMBASE) = (uint64_t)(uintptr_t)in->memory->base;
    *slot(ctx, CTX_MEMORY) = (uint64_t)(uintptr_t)in->memory;
    memory_mirror(in->memory, slot(ctx, CTX_MEMSIZE));
  }
  for (uint64_t i = 0; i < m->ntables; i++) {
    const ctkw_tabledecl *d = &m->tables[i];
    ctkw_table *t = ctkw_table_new(d->elem, (uint32_t)d->min, d->max == UINT64_MAX ? UINT32_MAX : (uint32_t)d->max);
    in->tables[ti] = t;
    *slot(ctx, m->off_tables + 8 * ti) = (uint64_t)(uintptr_t)t;
    ti++;
  }
  for (uint64_t i = 0; i < m->ntypes; i++) *slot(ctx, m->off_typeids + 8 * i) = ctkw_type_id(&m->types[i]);
  for (uint64_t j = 0; j < m->nfuncs; j++) {
    ctkw_func *f = (ctkw_func *)(ctx + m->off_funcobjs + sizeof(ctkw_func) * j);
    f->code = m->code[j];
    f->membase = in->memory ? in->memory->base : 0;
    f->type = &m->types[m->functype[j]];
    f->typeid = ctkw_type_id(f->type);
    f->array = m->array[j];
    f->inst = in;
    in->funcs[fi + j] = f;
  }
  for (uint64_t i = 0; i < m->nglobals; i++) {
    const ctkw_globaldecl *d = &m->globals[i];
    uint64_t *p = slot(ctx, m->off_globals + 8 * gi);
    if (d->type == CTKW_V128) {
      // a v128 global's slot holds a pointer to its 16 bytes, as an imported global's does
      uint64_t *v = aligned_alloc(16, 16);
      if (!v) FAIL(CTKW_ERROR, "out of memory");
      if (d->init.op == CTKW_C_V128) memcpy(v, (const void *)(uintptr_t)d->init.value, 16);
      else if (d->init.op == CTKW_C_GLOBAL_GET) memcpy(v, in->globals[d->init.value].ptr, 16);
      else memset(v, 0, 16);
      *p = (uint64_t)(uintptr_t)v;
      p = v;
    } else
      *p = eval_const(in, d->init);
    in->globals[gi].ptr = p;
    in->globals[gi].type = d->type;
    in->globals[gi].mutable_ = d->mutable_;
    gi++;
  }
  for (uint64_t i = 0; i < m->nelems; i++) {
    const ctkw_elemseg *e = &m->elems[i];
    in->elem_len[i] = e->count;
    in->elem_refs[i] = calloc(e->count + 1, sizeof(uint64_t));
    for (uint64_t k = 0; k < e->count; k++) in->elem_refs[i][k] = eval_const(in, e->items[k]);
  }
  if (m->features & CTKW_F_BULK_MEMORY) {
    // Wasm 2.0: each active segment is a table.init or memory.init, then dropped; a trap stops there
    for (uint64_t i = 0; i < m->nelems; i++) {
      const ctkw_elemseg *e = &m->elems[i];
      if (e->mode == 0) {
        int code = table_init(in, (uint32_t)e->table, (uint32_t)i, (uint32_t)eval_const(in, e->offset), 0, (uint32_t)e->count);
        if (code) FAIL(CTKW_TRAPPED, "%s", ctkw_trap_message(code));
      }
      if (e->mode != 1) in->elem_refs[i] = 0;
    }
    for (uint64_t i = 0; i < m->ndatas; i++) {
      const ctkw_dataseg *d = &m->datas[i];
      if (d->mode != 0) continue;
      uint64_t at = eval_const(in, d->offset) & 0xffffffffu;
      if (!in->memory || at + d->len > in->memory->size) FAIL(CTKW_TRAPPED, "out of bounds memory access");
      memcpy(in->memory->base + at, d->bytes, d->len);
      in->data_dropped[i] = 1;
    }
  } else {
    // Wasm 1.0: every segment must fit before any is written
    for (uint64_t i = 0; i < m->nelems; i++) {
      const ctkw_elemseg *e = &m->elems[i];
      uint64_t at = eval_const(in, e->offset) & 0xffffffffu;
      if (at + e->count > in->tables[e->table]->size) FAIL(CTKW_LINK_ERROR, "elements segment does not fit");
    }
    for (uint64_t i = 0; i < m->ndatas; i++) {
      const ctkw_dataseg *d = &m->datas[i];
      uint64_t at = eval_const(in, d->offset) & 0xffffffffu;
      if (!in->memory || at + d->len > in->memory->size) FAIL(CTKW_LINK_ERROR, "data segment does not fit");
    }
    for (uint64_t i = 0; i < m->nelems; i++) {
      const ctkw_elemseg *e = &m->elems[i];
      table_init(in, (uint32_t)e->table, (uint32_t)i, (uint32_t)eval_const(in, e->offset), 0, (uint32_t)e->count);
    }
    for (uint64_t i = 0; i < m->ndatas; i++) {
      const ctkw_dataseg *d = &m->datas[i];
      memcpy(in->memory->base + (eval_const(in, d->offset) & 0xffffffffu), d->bytes, d->len);
    }
  }
  if (ntexts < MAX_RANGES) {
    texts[ntexts].lo = (uintptr_t)m->text_start;
    texts[ntexts++].hi = (uintptr_t)m->text_end;
  }
  if (m->features & CTKW_F_C_EXPORTS) unmanaged_roots = 1;
  in->next = instances;
  instances = in;
  *out = in;
  if (m->start >= 0) {
    int code = run_start(in, (uint64_t)m->start);
    if (code == CTKW_UNCAUGHT) FAIL(CTKW_EXCEPTION, "uncaught WebAssembly exception");
    if (code) FAIL(CTKW_TRAPPED, "%s", ctkw_trap_message(code));
  }
  return CTKW_OK;
}

int ctkw_export(ctkw_instance *in, const char *name, size_t len, ctkw_extern *out) {
  const ctkw_module *m = in->mod;
  for (uint64_t i = 0; i < m->nexports; i++) {
    const ctkw_export_desc *e = &m->exports[i];
    if (e->name_len != len || memcmp(e->name, name, len)) continue;
    out->kind = (int)e->kind;
    switch (e->kind) {
    case CTKW_FUNC:
      out->ptr = in->funcs[e->index];
      break;
    case CTKW_TABLE:
      out->ptr = in->tables[e->index];
      if (in->tables[e->index]->elemtype == CTKW_EXNREF) unmanaged_roots = 1;
      break;
    case CTKW_MEMORY:
      out->ptr = in->memory;
      break;
    case CTKW_TAG:
      out->ptr = in->tags[e->index];
      break;
    case CTKW_GLOBAL:
      out->ptr = &in->globals[e->index];
      if (in->globals[e->index].type == CTKW_EXNREF) unmanaged_roots = 1;
      break;
    }
    return 1;
  }
  return 0;
}

int ctkw_init_standalone(const ctkw_module *m) {
  ctkw_instance *in;
  char err[256];
  int r = ctkw_instantiate(m, 0, &in, err, sizeof err);
  if (r) fprintf(stderr, "ctkw: %s: %s\n", m->name, err);
  return r;
}
