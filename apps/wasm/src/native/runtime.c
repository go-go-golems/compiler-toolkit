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
    "call stack exhausted", "out of bounds table access", "null exception",
};
const char *ctkw_trap_message(int code) {
  return code > 0 && code < (int)(sizeof MESSAGES / sizeof *MESSAGES) ? MESSAGES[code] : "trap";
}

static __thread sigjmp_buf *current_jmp;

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

int ctkw_call(ctkw_func *f, uint64_t *slots) {
  install();
  sigjmp_buf jb;
  sigjmp_buf *saved = current_jmp;
  int code = sigsetjmp(jb, 1);
  if (code) {
    current_jmp = saved;
    return code;
  }
  current_jmp = &jb;
  f->array(slots);
  current_jmp = saved;
  return 0;
}

// ------------------------------------------------------------------ exception handling
//
// An exception is a tag and a payload of n values (n = the tag type's parameter count), either being built (begin,
// arg…, go) or pending. A throw makes it pending and jumps to a handler in the same function, or returns: a caller
// tests ctkw_eh_pending after every call (the translator emits that test). So an exception crosses frames by returning,
// exactly as apps/c's setjmp/longjmp does — no unwind tables and no shadow stack. The state is the thread's, so an
// exception crosses instances (a module throws, its importer catches), and an exnref may outlive the handler that took
// it: exceptions are never freed.
typedef struct ctkw_exn {
  ctkw_tag *tag;
  uint32_t nargs;
  uint64_t args[];
} ctkw_exn;

static uint32_t ntag_ids = 1;
static __thread ctkw_exn *eh_building;
static __thread ctkw_exn *eh_pending;

/** a fresh tag: the id is what two tags are compared by (an import is the exporter's tag, so it keeps its id) */
static ctkw_tag *tag_new(const ctkw_type *type, uint64_t typeid, uint64_t reckey) {
  ctkw_tag *t = calloc(1, sizeof *t);
  if (!t) abort();
  t->id = ntag_ids++;
  t->type = type;
  t->typeid = typeid;
  t->reckey = reckey;
  return t;
}

void ctkw_eh_begin(uint8_t *ctx, uint32_t tag) {
  ctkw_tag *t = inst_of(ctx)->tags[tag];
  uint64_t n = t->type->nparams ? t->type->nparams : 1;
  ctkw_exn *e = calloc(1, sizeof *e + n * sizeof *e->args);
  if (!e) abort();
  e->tag = t;
  e->nargs = (uint32_t)t->type->nparams;
  eh_building = e;
}

void ctkw_eh_arg(uint8_t *ctx, uint32_t slot, uint64_t v) {
  (void)ctx;
  if (eh_building && slot < eh_building->nargs) eh_building->args[slot] = v;
}

void ctkw_eh_go(uint8_t *ctx) {
  (void)ctx;
  eh_pending = eh_building;
  eh_building = 0;
}

uint32_t ctkw_eh_pending(uint8_t *ctx) {
  (void)ctx;
  return eh_pending != 0;
}

uint64_t ctkw_eh_take(uint8_t *ctx) {
  (void)ctx;
  ctkw_exn *e = eh_pending;
  eh_pending = 0;
  return (uint64_t)(uintptr_t)e;
}

void ctkw_eh_throw_ref(uint8_t *ctx, uint64_t exn) {
  (void)ctx;
  if (!exn) ctkw_trap(CTKW_TRAP_NULL_EXN);
  eh_pending = (ctkw_exn *)(uintptr_t)exn;
}

uint32_t ctkw_eh_tag_of(uint8_t *ctx, uint64_t exn) {
  (void)ctx;
  if (!exn) ctkw_trap(CTKW_TRAP_NULL_EXN);
  return ((ctkw_exn *)(uintptr_t)exn)->tag->id;
}

uint32_t ctkw_eh_tag_id(uint8_t *ctx, uint32_t tag) { return inst_of(ctx)->tags[tag]->id; }

uint32_t ctkw_eh_get_i32(uint8_t *ctx, uint64_t exn, uint32_t slot) {
  (void)ctx;
  return (uint32_t)((ctkw_exn *)(uintptr_t)exn)->args[slot];
}

uint64_t ctkw_eh_get_i64(uint8_t *ctx, uint64_t exn, uint32_t slot) {
  (void)ctx;
  return ((ctkw_exn *)(uintptr_t)exn)->args[slot];
}

uint32_t ctkw_eh_has_pending(void) { return eh_pending != 0; }
void ctkw_eh_clear(void) {
  eh_building = 0;
  eh_pending = 0;
}

// ------------------------------------------------------------------ canonical types
static struct { uint64_t np, nr; const uint8_t *p, *r; } types[1 << 16];
static uint64_t ntypes;

uint64_t ctkw_type_id(const ctkw_type *t) {
  for (uint64_t i = 0; i < ntypes; i++)
    if (types[i].np == t->nparams && types[i].nr == t->nresults && !memcmp(types[i].p, t->params, t->nparams) &&
        !memcmp(types[i].r, t->results, t->nresults))
      return i + 1;
  if (ntypes == sizeof types / sizeof *types) abort();
  types[ntypes].np = t->nparams;
  types[ntypes].nr = t->nresults;
  types[ntypes].p = t->params;
  types[ntypes].r = t->results;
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
  in->elem_refs = calloc(m->nelems + 1, sizeof *in->elem_refs);
  in->elem_len = calloc(m->nelems + 1, sizeof *in->elem_len);
  in->data_dropped = calloc(m->ndatas + 1, sizeof *in->data_dropped);
  uint64_t nimport_tags = 0;
  for (uint64_t i = 0; i < m->nimports; i++)
    if (m->imports[i].kind == CTKW_TAG) nimport_tags++;
  in->tags = calloc(nimport_tags + m->ntags + 1, sizeof *in->tags);

  // imports
  uint64_t fi = 0, ti = 0, gi = 0, tgi = 0;
  for (uint64_t i = 0; i < m->nimports; i++) {
    const ctkw_import *im = &m->imports[i];
    const ctkw_extern *ex = &imports[i];
    if (!ex->ptr) FAIL(CTKW_LINK_ERROR, "unknown import %.*s.%.*s", (int)im->module_len, im->module, (int)im->name_len, im->name);
    if ((uint64_t)ex->kind != im->kind) FAIL(CTKW_LINK_ERROR, "incompatible import type: %.*s.%.*s", (int)im->module_len, im->module, (int)im->name_len, im->name);
    switch (im->kind) {
    case CTKW_FUNC: {
      ctkw_func *f = ex->ptr;
      if (f->typeid != ctkw_type_id(&m->types[im->a])) FAIL(CTKW_LINK_ERROR, "incompatible import type: function %.*s", (int)im->name_len, im->name);
      in->funcs[fi] = f;
      *slot(ctx, m->off_import_funcs + 8 * fi) = (uint64_t)(uintptr_t)f;
      fi++;
      break;
    }
    case CTKW_TABLE: {
      ctkw_table *t = ex->ptr;
      if (t->elemtype != im->a || !limits_match(t->size, t->max, t->max != UINT32_MAX, im->b, im->c))
        FAIL(CTKW_LINK_ERROR, "incompatible import type: table %.*s", (int)im->name_len, im->name);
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
    case CTKW_GLOBAL: {
      ctkw_global *g = ex->ptr;
      if (g->type != im->a || g->mutable_ != im->b) FAIL(CTKW_LINK_ERROR, "incompatible import type: global %.*s", (int)im->name_len, im->name);
      in->globals[gi] = *g;
      *slot(ctx, m->off_globals + 8 * gi) = (uint64_t)(uintptr_t)g->ptr;
      gi++;
      break;
    }
    case CTKW_TAG: {
      // a tag is compared by its type: its shape and the rec group it came from (module.ts FuncType.rec)
      ctkw_tag *t = ex->ptr;
      if (t->typeid != ctkw_type_id(&m->types[im->a]) || t->reckey != im->c)
        FAIL(CTKW_LINK_ERROR, "incompatible import type: tag %.*s", (int)im->name_len, im->name);
      in->tags[tgi++] = t;
      break;
    }
    }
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
  for (uint64_t i = 0; i < m->ntags; i++) {
    const ctkw_tagdecl *d = &m->tags[i];
    in->tags[tgi++] = tag_new(&m->types[d->type], ctkw_type_id(&m->types[d->type]), d->reckey);
  }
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
  if (m->features & 1) {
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
  *out = in;
  if (m->start >= 0) {
    int code = run_start(in, (uint64_t)m->start);
    if (code) FAIL(CTKW_TRAPPED, "%s", ctkw_trap_message(code));
    // an exception nobody caught in the start function fails the instantiation
    if (ctkw_eh_has_pending()) {
      uint32_t tag = ctkw_eh_tag_of(0, ctkw_eh_take(0));
      ctkw_eh_clear();
      FAIL(CTKW_TRAPPED, "uncaught exception (tag %u)", tag);
    }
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
      break;
    case CTKW_MEMORY:
      out->ptr = in->memory;
      break;
    case CTKW_GLOBAL:
      out->ptr = &in->globals[e->index];
      break;
    case CTKW_TAG:
      out->ptr = in->tags[e->index];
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
