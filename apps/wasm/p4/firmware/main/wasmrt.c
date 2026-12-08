/* wasmrt.c — the runtime and loader of CTK-007's RV32 backend on the P4 (phase R3): it loads a code image made by
 * apps/wasm/src/rv32/compile.ts (compileRv32Image), relocates it, instantiates it from the image's JSON
 * metadata and runs its exports. The contract is reference/02-the-rv32-runtime-abi.md; packages/backend/src/rv32/emu.ts
 * is the same runtime on the host's emulator, and this file follows it function by function.
 *
 * Where things live:
 *   code          a 1 MiB PSRAM arena mapped a second time with esp_mmu_map (exec.c's executable alias); images are
 *                 copied there 128-byte aligned, relocated in place, then synced (data write-back, instruction
 *                 invalidate, fence.i)
 *   contexts      internal SRAM (function objects and defined globals are inside the context), table objects too;
 *                 element arrays in SRAM up to 16 KiB, else PSRAM
 *   memories      one MMU window reserved at boot (wasmrt_reserve, before any esp_mmu_map of PSRAM); each memory has a
 *                 fixed-base slot of it (its declared maximum up to its minimum + 256 pages; without a maximum its
 *                 minimum + 16 pages; just its minimum when the window is short) and its pages are mapped on demand
 *                 from PSRAM heap blocks; a memory that outgrows its slot moves to a new one (mem_move: the same
 *                 physical pages mapped again, every context's membase updated, as the ABI allows)
 *   the stack     a dedicated task on core 1 with a static 64 KiB stack in internal RAM runs every `w` command;
 *                 stackLimit = its bottom + 16 KiB (room for C runtime functions, host functions, helpers, interrupts)
 *   bookkeeping   PSRAM (cJSON's tree included), freed by `w reset`
 *
 * Images are bound by name: __ctkw_ctx to the instance's context, __ctkw_trap and the __ctkw_* runtime functions to
 * this file, the 37 helpers to the firmware's libgcc (the ROM's soft-float) and newlib's libm. A trap (compiled code's
 * `tail __ctkw_trap`, or ctkw_trap_c from a runtime function) unwinds to the innermost ctkw_enter (wasmrt_asm.S).
 *
 * Console: `w SUBCOMMAND ...` (app_main.c); every reply ends with "#OK w".
 *   w info                     window, arena, instances, heap; the ABI hash
 *   w reset                    drop every instance, memory, table and image; recreate the spectest instance (id 0)
 *   w up N                     the next image is N bytes
 *   w put OFF BASE64           bytes of it at OFF
 *   w inst [REF...]            instantiate the uploaded image; import k comes from REF k = INST:EXPORT (an instance id
 *                              and an export index) or "-" (unresolved); prints "#I id us code ctx pages",
 *                              "#LINK id message", "#TRAP id code index" or "#ERR id message"; every `w inst` takes an id
 *   w call ID EXP [HEX...]     call export EXP (#index or a name) of instance ID with Wasm values as hex bits;
 *                              prints "#R hex..." or "#TRAP code index"
 *   w get ID EXP               an exported global's bits: "#R hex"
 *   w bench ID EXP N [W [R]]   W untimed calls of EXP(N), then R timed ones (mcycle); one "#JSON" line as bench.c's
 *   w mem ID OFF LEN           LEN bytes of the instance's memory at OFF, as hex
 *   w wasi [xHEX...]           a WASI instance for a ctk-c command, its arguments hex-encoded: "#WASI id" (CTK-008 C3,
 *                              see the WASI section); `w call` then prints the program's output as "#O FD TEXT" lines
 *                              and "#EXIT CODE" when it calls proc_exit
 *   w wasi-in HEX...           bytes for the command's fd 0
 *   w wasi-root PATH           the command's file system (CTK-019): PATH (a directory of the firmware's VFS, such as an
 *                              SD card's /sd/doom) is preopened as fd 3 under the name "/"; without it, none
 *   w host NAME                an instance of the host module NAME (p4_host_module, p4.h; Doom's firmware has ctk_dg):
 *                              "#HOST id"; its exports are the module's functions in its order
 *   w load PATH                the next image is the file PATH (instead of w up and w put)
 */
#include <inttypes.h>
#include <errno.h>
#include <fcntl.h>
#include <math.h>
#include <stddef.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/stat.h>
#include <unistd.h>
#undef R_OK /* access()'s flag (unistd.h); R_OK below is this file's own */

#include "cJSON.h"
#include "esp_cache.h"
#include "esp_err.h"
#include "esp_heap_caps.h"
#include "esp_mmu_map.h"
#include "esp_private/esp_mmu_map_private.h"
#include "esp_rom_crc.h"
#include "esp_timer.h"
#include "freertos/FreeRTOS.h"
#include "freertos/queue.h"
#include "freertos/semphr.h"
#include "freertos/task.h"
#include "p4.h"

/* ------------------------------------------------------------------ the ABI (packages/backend/src/rv32/abi.ts) */
enum { CTX_MEMBASE, CTX_MEMSIZE, CTX_MEMLIMIT, CTX_MEMORY, CTX_INSTANCE, CTX_STACKLIMIT, CTX_HEADER_BYTES = 32 };
enum { FO_CODE, FO_CTX, FO_TYPEID, FO_ARRAY, FO_INSTANCE, FO_TYPE, FO_BYTES = 24 };
enum { TB_ELEMS, TB_SIZE, TB_MAX, TB_BYTES = 16 };
enum { T_UNREACHABLE = 1, T_DIV0, T_OVERFLOW, T_CONV, T_MEM_OOB, T_UNDEF_ELEM, T_UNINIT_ELEM, T_SIG, T_STACK, T_TABLE_OOB };
static const char *const ABI_ITEMS = "ctk-wasm-rv32\nabi 1\nilp32f\ns9 ctx, s10 memlimit, s11 membase";

#define PAGE 0x10000u
#define CODE_ARENA (1u << 20)
#define WSTACK_BYTES (64 * 1024)
#define STACK_RESERVE (16 * 1024)
#define HEADROOM_PAGES 16
#define MAX_HEADROOM 256
#define MAX_TABLE 10000000u
#define MAX_STACK_WORDS 96
#define MAX_VALUES 64
#define WINDOW_MAX (24u << 20)

/* ------------------------------------------------------------------ the assembly (wasmrt_asm.S) */
typedef struct {
  uint32_t code, ctx, nstack, obj;
  uint32_t x[8], f[8];
  uint32_t stack[MAX_STACK_WORDS];
} ctkw_call_t;
_Static_assert(__builtin_offsetof(ctkw_call_t, x) == 16 && __builtin_offsetof(ctkw_call_t, stack) == 80, "asm offsets");
extern uint32_t ctkw_enter(ctkw_call_t *c);
extern void __ctkw_trap(void);
extern void ctkw_trap_c(uint32_t code, uint32_t index) __attribute__((noreturn));
extern void ctkw_host_entry(void);
uint32_t ctkw_jb;            /* the innermost ctkw_enter frame, or 0 */
uint32_t ctkw_trap_info[2];  /* code, index of the last trap */
int32_t ctkw_sp_delta;       /* sp before the call minus sp after it, as ctkw_enter saw it */

void ctkw_trap_outside(void) {
  printf("#ERR wasmrt: a trap outside ctkw_enter (code %" PRIu32 ")\n", ctkw_trap_info[0]);
  abort();
}

/* ------------------------------------------------------------------ bookkeeping allocations (freed by w reset) */
#define PS (MALLOC_CAP_SPIRAM | MALLOC_CAP_8BIT)
#define IN (MALLOC_CAP_INTERNAL | MALLOC_CAP_8BIT)
static void **allocs;
static uint32_t nallocs, capallocs;

#define INTERNAL_KEEP (96 * 1024) /* internal RAM left to the system: past it, contexts and tables go to PSRAM */
static void *ralloc(size_t n, uint32_t caps) {
  if (caps == IN && heap_caps_get_free_size(MALLOC_CAP_INTERNAL) < n + INTERNAL_KEEP) caps = PS;
  void *p = heap_caps_aligned_calloc(16, 1, n ? n : 1, caps);
  if (!p && caps == IN) p = heap_caps_aligned_calloc(16, 1, n ? n : 1, PS);
  if (!p) return NULL;
  if (nallocs == capallocs) {
    uint32_t cap = capallocs ? 2 * capallocs : 1024;
    void **a = heap_caps_realloc(allocs, cap * sizeof *a, PS);
    if (!a) {
      heap_caps_free(p);
      return NULL;
    }
    allocs = a;
    capallocs = cap;
  }
  allocs[nallocs++] = p;
  return p;
}
static char *rstrdup(const char *s) {
  char *d = ralloc(strlen(s) + 1, PS);
  if (d) strcpy(d, s);
  return d;
}

static void *cj_malloc(size_t n) { return heap_caps_malloc(n, PS); }
static void cj_free(void *p) { heap_caps_free(p); }

/* ------------------------------------------------------------------ types: "params:results", one letter per value */
static char **types;
static uint32_t ntypes, captypes;
static char vt_of(const char *s) {
  if (!s) return '?';
  if (!strcmp(s, "i32")) return 'i';
  if (!strcmp(s, "i64")) return 'I';
  if (!strcmp(s, "f32")) return 'f';
  if (!strcmp(s, "f64")) return 'F';
  if (!strcmp(s, "funcref")) return 'r';
  if (!strcmp(s, "externref")) return 'e';
  return '?';
}
static const char *vt_name(char c) {
  switch (c) {
    case 'i': return "i32";
    case 'I': return "i64";
    case 'f': return "f32";
    case 'F': return "f64";
    case 'r': return "funcref";
    case 'e': return "externref";
  }
  return "?";
}
/* the interned signature and its canonical id (1-based) */
static const char *type_intern(const char *sig, uint32_t *id) {
  for (uint32_t i = 0; i < ntypes; i++)
    if (!strcmp(types[i], sig)) {
      if (id) *id = i + 1;
      return types[i];
    }
  if (ntypes == captypes) {
    uint32_t cap = captypes ? 2 * captypes : 256;
    char **t = heap_caps_realloc(types, cap * sizeof *t, PS);
    if (!t) return NULL;
    types = t;
    captypes = cap;
  }
  char *s = heap_caps_malloc(strlen(sig) + 1, PS);
  if (!s) return NULL;
  strcpy(s, sig);
  types[ntypes++] = s;
  if (id) *id = ntypes;
  return s;
}
static uint32_t type_id(const char *sig) {
  uint32_t id = 0;
  type_intern(sig, &id);
  return id;
}
static void types_free(void) {
  for (uint32_t i = 0; i < ntypes; i++) heap_caps_free(types[i]);
  ntypes = 0;
}
/* "[i32 f64] -> [i32]" */
static void type_text(const char *sig, char *out, size_t n) {
  size_t k = 0;
  k += snprintf(out + k, n - k, "[");
  int first = 1, res = 0;
  for (const char *p = sig; *p && k < n; p++) {
    if (*p == ':') {
      k += snprintf(out + k, n - k, "] -> [");
      first = 1;
      res = 1;
      continue;
    }
    k += snprintf(out + k, n - k, "%s%s", first ? "" : " ", vt_name(*p));
    first = 0;
  }
  if (k < n) snprintf(out + k, n - k, "]");
  (void)res;
}

/* ------------------------------------------------------------------ the internal calling convention */
static int is64(char t) { return t == 'I' || t == 'F'; }
/* place the values of `types` (up to ':' or the end) into c's registers and stack words; returns the stack words */
static int place(const char *t, const uint64_t *vals, ctkw_call_t *c) {
  int xi = 0, fi = 0, k = 0;
  for (int i = 0; t[i] && t[i] != ':'; i++) {
    uint32_t w[2] = {(uint32_t)vals[i], (uint32_t)(vals[i] >> 32)};
    for (int j = 0; j < (is64(t[i]) ? 2 : 1); j++) {
      if (t[i] == 'f' && fi < 8)
        c->f[fi++] = w[j];
      else if (t[i] != 'f' && xi < 8)
        c->x[xi++] = w[j];
      else if (k < MAX_STACK_WORDS)
        c->stack[k++] = w[j];
      else
        return -1;
    }
  }
  return k;
}
/* the stack words the values of `t` need */
static int stack_words(const char *t) {
  int xi = 0, fi = 0, k = 0;
  for (int i = 0; t[i] && t[i] != ':'; i++)
    for (int j = 0; j < (is64(t[i]) ? 2 : 1); j++) {
      if (t[i] == 'f' && fi < 8)
        fi++;
      else if (t[i] != 'f' && xi < 8)
        xi++;
      else
        k++;
    }
  return k;
}
/* read the values of `t` from registers x[], f[] and stack words */
static void unplace(const char *t, const uint32_t *x, const uint32_t *f, const uint32_t *stack, uint64_t *vals) {
  int xi = 0, fi = 0, k = 0;
  for (int i = 0; t[i] && t[i] != ':'; i++) {
    uint32_t w[2] = {0, 0};
    for (int j = 0; j < (is64(t[i]) ? 2 : 1); j++) {
      if (t[i] == 'f' && fi < 8)
        w[j] = f[fi++];
      else if (t[i] != 'f' && xi < 8)
        w[j] = x[xi++];
      else
        w[j] = stack[k++];
    }
    vals[i] = (uint64_t)w[1] << 32 | w[0];
  }
}
static const char *results_of(const char *sig) {
  const char *p = strchr(sig, ':');
  return p ? p + 1 : "";
}
static int nparams(const char *sig) {
  const char *p = strchr(sig, ':');
  return p ? (int)(p - sig) : (int)strlen(sig);
}

/* ------------------------------------------------------------------ runtime objects */
typedef struct {
  uint32_t base;  /* the slot's first virtual address (fixed) */
  uint32_t pages; /* mapped */
  uint32_t max;   /* declared maximum (65536 when absent) */
  uint32_t slot;  /* pages of virtual space reserved: growth beyond it fails */
  int has_max;
  void **blocks; /* the PSRAM heap blocks behind the pages */
  uint32_t nblocks, capblocks;
  uint32_t **ctxs; /* every context that uses the memory: membase, memsize, memlimit */
  uint32_t nctx, capctx;
} wr_mem_t;

typedef struct {
  uint32_t *obj; /* the ABI's table object: elems, size, max */
  char elem;     /* 'r' funcref, 'e' externref */
  uint32_t max;  /* 0xffffffff when absent */
  uint32_t cap;
} wr_table_t;

typedef struct {
  uint32_t *addr;
  char type;
  uint8_t mut;
} wr_global_t;

typedef struct {
  char *name;
  char kind; /* 'f' func, 't' table, 'm' memory, 'g' global */
  uint32_t index;
} wr_export_t;

typedef struct {
  int id, ok;
  uint32_t *ctx;
  uint32_t ctx_bytes;
  uint8_t *code;
  uint32_t code_bytes;
  int v2;
  uint32_t ntypes;
  const char **types;
  uint32_t nfuncs;
  uint32_t **funcs; /* function objects, imported first */
  uint32_t ntables;
  wr_table_t **tables;
  wr_mem_t *mem;
  uint32_t nglobals;
  wr_global_t *globals;
  uint32_t nexports;
  wr_export_t *exports;
  uint32_t nelems;
  uint32_t **elems; /* NULL: dropped */
  uint32_t *elen;
  uint32_t ndatas;
  uint8_t **datas; /* NULL: dropped */
  uint32_t *dlen;
} wr_inst_t;

static wr_inst_t **insts; /* by id; 0 is the spectest instance */
static uint32_t ninsts, capinsts;
static wr_mem_t **mems;
static uint32_t nmems, capmems;
static uint32_t *host_ctx;
static uint32_t wr_stack_limit;
static uint32_t wr_abi_hash;
static uint32_t host_calls;
static uint32_t moves; /* memories moved to a larger slot (mem_move) since the last w reset */

/* the window */
static uint32_t win_base, win_pages, win_next;
static esp_err_t win_err = ESP_FAIL;
static uint32_t win_paddrs[64]; /* internal RAM: p4_map_pages reads it with the caches off */

/* the code arena */
static uint8_t *arena, *arena_back;
static uint32_t arena_next;
static esp_err_t arena_err = ESP_FAIL;

/* the upload buffer */
static uint8_t *up_buf;
static uint32_t up_cap, up_len;

static int push_ptr(void ***arr, uint32_t *n, uint32_t *cap, void *p) {
  if (*n == *cap) {
    uint32_t c = *cap ? 2 * *cap : 16;
    void **a = heap_caps_realloc(*arr, c * sizeof *a, PS);
    if (!a) return -1;
    *arr = a;
    *cap = c;
  }
  (*arr)[(*n)++] = p;
  return 0;
}

/* ------------------------------------------------------------------ memories */
static void mem_bind(uint32_t *ctx, wr_mem_t *m) {
  uint32_t size = m ? m->pages * PAGE : 0;
  ctx[CTX_MEMBASE] = m ? m->base : 0;
  ctx[CTX_MEMSIZE] = size;
  ctx[CTX_MEMLIMIT] = size >= 8 ? size - 7 : 0;
  ctx[CTX_MEMORY] = (uint32_t)m;
}

/* map n more pages at the end of m, zeroed; 0 or -1 */
static int mem_add_pages(wr_mem_t *m, uint32_t n) {
  if (!n) return 0;
  uint8_t *blk = heap_caps_aligned_alloc(PAGE, n * PAGE, MALLOC_CAP_SPIRAM);
  if (!blk) return -1;
  if (push_ptr(&m->blocks, &m->nblocks, &m->capblocks, blk)) {
    heap_caps_free(blk);
    return -1;
  }
  /* the heap address is never used again: no dirty line of it may be written back over the pages later */
  esp_cache_msync(blk, n * PAGE, ESP_CACHE_MSYNC_FLAG_DIR_C2M | ESP_CACHE_MSYNC_FLAG_INVALIDATE);
  for (uint32_t i = 0; i < n; i += 64) {
    uint32_t k = n - i < 64 ? n - i : 64;
    for (uint32_t j = 0; j < k; j++) {
      esp_paddr_t pa;
      mmu_target_t t;
      if (esp_mmu_vaddr_to_paddr(blk + (i + j) * PAGE, &pa, &t) != ESP_OK || t != MMU_TARGET_PSRAM0) return -1;
      win_paddrs[j] = pa;
    }
    p4_map_pages(m->base + (m->pages + i) * PAGE, win_paddrs, k);
  }
  memset((void *)(m->base + m->pages * PAGE), 0, n * PAGE);
  m->pages += n;
  for (uint32_t i = 0; i < m->nctx; i++) mem_bind(m->ctxs[i], m);
  return 0;
}

/* m outgrew its slot: move it to a new slot of the window with room for `need` pages (and headroom when there is
 * space), mapping the same physical pages there. The ABI allows it: every context's membase is updated, and compiled
 * code reloads s11 after memory.grow and after every call through a function object. The old slot's virtual space is
 * not reused until w reset. 0 or -1 (no room: the grow fails). */
static int mem_move(wr_mem_t *m, uint32_t need) {
  uint32_t slot = need + HEADROOM_PAGES;
  if (slot > m->max) slot = m->max;
  if (win_next + slot > win_pages) slot = need;
  if (win_next + slot > win_pages) return -1;
  uint32_t base = win_base + win_next * PAGE;
  /* the caches hold lines by virtual address: the old addresses' dirty lines go to PSRAM first */
  if (m->pages)
    esp_cache_msync((void *)m->base, m->pages * PAGE, ESP_CACHE_MSYNC_FLAG_DIR_C2M | ESP_CACHE_MSYNC_FLAG_INVALIDATE);
  for (uint32_t i = 0; i < m->pages; i += 64) {
    uint32_t k = m->pages - i < 64 ? m->pages - i : 64;
    for (uint32_t j = 0; j < k; j++) {
      esp_paddr_t pa;
      mmu_target_t t;
      if (esp_mmu_vaddr_to_paddr((void *)(m->base + (i + j) * PAGE), &pa, &t) != ESP_OK) return -1;
      win_paddrs[j] = pa;
    }
    p4_map_pages(base + i * PAGE, win_paddrs, k);
  }
  if (m->pages) p4_unmap_pages(m->base, m->pages);
  win_next += slot;
  m->base = base;
  m->slot = slot;
  moves++;
  for (uint32_t i = 0; i < m->nctx; i++) mem_bind(m->ctxs[i], m);
  return 0;
}

static wr_mem_t *mem_new(uint32_t min, int has_max, uint32_t max, const char **why) {
  if (win_err != ESP_OK) {
    *why = "no memory window";
    return NULL;
  }
  if (!has_max || max > 65536) max = 65536;
  /* the slot: room to grow to the declared maximum, up to MAX_HEADROOM pages more than the minimum; without a maximum
   * HEADROOM_PAGES more; just the minimum when the window is short (memory.grow then fails, as the spec allows) */
  uint32_t want = has_max ? (max - min < MAX_HEADROOM ? max : min + MAX_HEADROOM) : min + HEADROOM_PAGES;
  if (want < min) want = min;
  if (want < 1) want = 1;
  uint32_t slot = want;
  if (win_next + slot > win_pages) slot = min ? min : 1;
  if (win_next + slot > win_pages) {
    *why = "the memory window is full";
    return NULL;
  }
  wr_mem_t *m = ralloc(sizeof *m, PS);
  if (!m || push_ptr((void ***)&mems, &nmems, &capmems, m)) {
    *why = "out of memory";
    return NULL;
  }
  m->base = win_base + win_next * PAGE;
  m->max = max;
  m->has_max = has_max;
  m->slot = slot;
  win_next += slot;
  if (mem_add_pages(m, min)) {
    *why = "no PSRAM for the memory's pages";
    return NULL;
  }
  return m;
}

static int mem_use(wr_mem_t *m, uint32_t *ctx) {
  if (push_ptr((void ***)&m->ctxs, &m->nctx, &m->capctx, ctx)) return -1;
  mem_bind(ctx, m);
  return 0;
}

static void mems_free(void) {
  for (uint32_t i = 0; i < nmems; i++) {
    wr_mem_t *m = mems[i];
    if (m->pages) {
      esp_cache_msync((void *)m->base, m->pages * PAGE, ESP_CACHE_MSYNC_FLAG_DIR_C2M | ESP_CACHE_MSYNC_FLAG_INVALIDATE);
      p4_unmap_pages(m->base, m->pages);
    }
    for (uint32_t b = 0; b < m->nblocks; b++) heap_caps_free(m->blocks[b]);
    heap_caps_free(m->blocks);
    heap_caps_free(m->ctxs);
  }
  nmems = 0;
  win_next = 0;
}

/* ------------------------------------------------------------------ tables */
static uint32_t *elems_alloc(uint32_t cap) { return ralloc(4 * cap, 4 * cap <= 16384 ? IN : PS); }

static wr_table_t *table_new(char elem, uint32_t min, int has_max, uint32_t max) {
  if (min > MAX_TABLE) return NULL;
  wr_table_t *t = ralloc(sizeof *t, PS);
  if (!t) return NULL;
  t->obj = ralloc(TB_BYTES, IN);
  t->cap = min > 4 ? min : 4;
  uint32_t *e = elems_alloc(t->cap);
  if (!t->obj || !e) return NULL;
  t->elem = elem;
  t->max = has_max ? max : 0xffffffffu;
  t->obj[TB_ELEMS] = (uint32_t)e;
  t->obj[TB_SIZE] = min;
  t->obj[TB_MAX] = t->max;
  return t;
}
static uint32_t tsize(const wr_table_t *t) { return t->obj[TB_SIZE]; }
static uint32_t *telems(const wr_table_t *t) { return (uint32_t *)t->obj[TB_ELEMS]; }

static uint32_t table_grow(wr_table_t *t, uint32_t n, uint32_t init) {
  uint32_t old = tsize(t);
  if ((uint64_t)old + n > t->max || (uint64_t)old + n > MAX_TABLE) return 0xffffffffu;
  if (old + n > t->cap) {
    uint32_t cap = old + n > 2 * t->cap ? old + n : 2 * t->cap;
    uint32_t *e = elems_alloc(cap);
    if (!e) return 0xffffffffu;
    memcpy(e, telems(t), 4 * old);
    t->obj[TB_ELEMS] = (uint32_t)e;
    t->cap = cap;
  }
  for (uint32_t i = 0; i < n; i++) telems(t)[old + i] = init;
  t->obj[TB_SIZE] = old + n;
  return old;
}

/* ------------------------------------------------------------------ globals */
static uint64_t global_read(const wr_global_t *g) {
  uint64_t v = g->addr[0];
  if (is64(g->type)) v |= (uint64_t)g->addr[1] << 32;
  return v;
}
static void global_write(const wr_global_t *g, uint64_t v) {
  g->addr[0] = (uint32_t)v;
  if (is64(g->type)) g->addr[1] = (uint32_t)(v >> 32);
}

/* ------------------------------------------------------------------ instances */
static wr_inst_t *inst_get(uint32_t id) { return id < ninsts && insts[id] && insts[id]->ok ? insts[id] : NULL; }

static const wr_export_t *export_find(const wr_inst_t *in, const char *what) {
  if (what[0] == '#') {
    uint32_t i = strtoul(what + 1, NULL, 10);
    return i < in->nexports ? &in->exports[i] : NULL;
  }
  for (uint32_t i = 0; i < in->nexports; i++)
    if (!strcmp(in->exports[i].name, what)) return &in->exports[i];
  return NULL;
}

/* call function object obj with args (bits); results into res; 0, or a trap code */
static ctkw_call_t callbuf; /* internal RAM; calls from the host never nest */
static uint32_t wr_call(uint32_t *obj, const uint64_t *args, uint64_t *res, const char **err) {
  const char *sig = (const char *)obj[FO_TYPE];
  ctkw_call_t *c = &callbuf;
  memset(c, 0, offsetof(ctkw_call_t, stack));
  c->code = obj[FO_CODE];
  c->ctx = obj[FO_CTX];
  c->obj = (uint32_t)obj;
  int ka = place(sig, args, c), kr = stack_words(results_of(sig));
  if (ka < 0 || kr > MAX_STACK_WORDS) {
    *err = "too many values for the call buffer";
    return 0;
  }
  c->nstack = ka > kr ? ka : kr;
  ctkw_sp_delta = -1;
  uint32_t trap = ctkw_enter(c);
  if (trap) return trap;
  if (ctkw_sp_delta != (int32_t)((4 * c->nstack + 15) & ~15u)) {
    *err = "sp changed across the call (a backend bug)";
    return 0;
  }
  unplace(results_of(sig), c->x, c->f, c->stack, res);
  return 0;
}

/* host functions: the spectest module's print functions do nothing (they count their calls) */
typedef void (*wr_hostfn)(const char *sig, const uint64_t *args, uint64_t *res);
static void host_print(const char *sig, const uint64_t *args, uint64_t *res) { host_calls++; }

void ctkw_host_dispatch(uint32_t *obj, uint32_t *regs, uint32_t *stack) {
  const char *sig = (const char *)obj[FO_TYPE];
  uint64_t args[MAX_VALUES], res[MAX_VALUES];
  unplace(sig, regs, regs + 8, stack, args);
  memset(res, 0, sizeof res);
  ((wr_hostfn)obj[FO_ARRAY])(sig, args, res);
  /* results: registers by class, then the caller's stack words */
  ctkw_call_t tmp;
  memset(&tmp, 0, sizeof tmp);
  const char *r = results_of(sig);
  int k = place(r, res, &tmp);
  for (int i = 0; i < 8; i++) regs[i] = tmp.x[i], regs[8 + i] = tmp.f[i];
  for (int i = 0; i < k; i++) stack[i] = tmp.stack[i];
}

static uint32_t *host_func(const char *sig, wr_hostfn fn) {
  uint32_t *f = ralloc(FO_BYTES, IN);
  const char *s = type_intern(sig, NULL);
  if (!f || !s) return NULL;
  f[FO_CODE] = (uint32_t)ctkw_host_entry;
  f[FO_CTX] = (uint32_t)host_ctx;
  f[FO_TYPEID] = type_id(s);
  f[FO_ARRAY] = (uint32_t)fn;
  f[FO_TYPE] = (uint32_t)s;
  return f;
}

/* ------------------------------------------------------------------ the runtime functions (ilp32f, context first) */
#define INST(ctx) ((wr_inst_t *)(ctx)[CTX_INSTANCE])
static uint32_t msize(const wr_inst_t *in) { return in->mem ? in->mem->pages * PAGE : 0; }

uint32_t __ctkw_memory_grow(uint32_t *ctx, uint32_t n) {
  wr_mem_t *m = INST(ctx)->mem;
  if (!m) return 0xffffffffu;
  uint32_t old = m->pages;
  if (!n) return old;
  if ((uint64_t)old + n > m->max) return 0xffffffffu;
  if ((uint64_t)old + n > m->slot && mem_move(m, old + n)) return 0xffffffffu;
  return mem_add_pages(m, n) ? 0xffffffffu : old;
}
void __ctkw_memory_fill(uint32_t *ctx, uint32_t d, uint32_t val, uint32_t n) {
  wr_inst_t *in = INST(ctx);
  if ((uint64_t)d + n > msize(in)) ctkw_trap_c(T_MEM_OOB, 0);
  memset((void *)(in->mem->base + d), (int)(val & 255), n);
}
void __ctkw_memory_copy(uint32_t *ctx, uint32_t d, uint32_t s, uint32_t n) {
  wr_inst_t *in = INST(ctx);
  uint32_t size = msize(in);
  if ((uint64_t)s + n > size || (uint64_t)d + n > size) ctkw_trap_c(T_MEM_OOB, 0);
  memmove((void *)(in->mem->base + d), (const void *)(in->mem->base + s), n);
}
void __ctkw_memory_init(uint32_t *ctx, uint32_t seg, uint32_t d, uint32_t s, uint32_t n) {
  wr_inst_t *in = INST(ctx);
  uint32_t len = in->datas[seg] ? in->dlen[seg] : 0;
  if ((uint64_t)s + n > len || (uint64_t)d + n > msize(in)) ctkw_trap_c(T_MEM_OOB, 0);
  if (n) memcpy((void *)(in->mem->base + d), in->datas[seg] + s, n);
}
void __ctkw_data_drop(uint32_t *ctx, uint32_t seg) {
  wr_inst_t *in = INST(ctx);
  in->datas[seg] = NULL;
  in->dlen[seg] = 0;
}
uint32_t __ctkw_table_get(uint32_t *ctx, uint32_t t, uint32_t i) {
  wr_table_t *tb = INST(ctx)->tables[t];
  if (i >= tsize(tb)) ctkw_trap_c(T_TABLE_OOB, 0);
  return telems(tb)[i];
}
void __ctkw_table_set(uint32_t *ctx, uint32_t t, uint32_t i, uint32_t r) {
  wr_table_t *tb = INST(ctx)->tables[t];
  if (i >= tsize(tb)) ctkw_trap_c(T_TABLE_OOB, 0);
  telems(tb)[i] = r;
}
uint32_t __ctkw_table_size(uint32_t *ctx, uint32_t t) { return tsize(INST(ctx)->tables[t]); }
uint32_t __ctkw_table_grow(uint32_t *ctx, uint32_t t, uint32_t init, uint32_t n) {
  return table_grow(INST(ctx)->tables[t], n, init);
}
void __ctkw_table_fill(uint32_t *ctx, uint32_t t, uint32_t i, uint32_t r, uint32_t n) {
  wr_table_t *tb = INST(ctx)->tables[t];
  if ((uint64_t)i + n > tsize(tb)) ctkw_trap_c(T_TABLE_OOB, 0);
  for (uint32_t k = 0; k < n; k++) telems(tb)[i + k] = r;
}
void __ctkw_table_copy(uint32_t *ctx, uint32_t td, uint32_t ts, uint32_t d, uint32_t s, uint32_t n) {
  wr_inst_t *in = INST(ctx);
  wr_table_t *a = in->tables[td], *b = in->tables[ts];
  if ((uint64_t)s + n > tsize(b) || (uint64_t)d + n > tsize(a)) ctkw_trap_c(T_TABLE_OOB, 0);
  memmove(telems(a) + d, telems(b) + s, 4 * n);
}
void __ctkw_table_init(uint32_t *ctx, uint32_t t, uint32_t e, uint32_t d, uint32_t s, uint32_t n) {
  wr_inst_t *in = INST(ctx);
  wr_table_t *tb = in->tables[t];
  uint32_t len = in->elems[e] ? in->elen[e] : 0;
  if ((uint64_t)s + n > len || (uint64_t)d + n > tsize(tb)) ctkw_trap_c(T_TABLE_OOB, 0);
  if (n) memcpy(telems(tb) + d, in->elems[e] + s, 4 * n);
}
void __ctkw_elem_drop(uint32_t *ctx, uint32_t e) {
  wr_inst_t *in = INST(ctx);
  in->elems[e] = NULL;
  in->elen[e] = 0;
}

/* ------------------------------------------------------------------ the names an image binds */
extern long long __divdi3(long long, long long);
extern unsigned long long __udivdi3(unsigned long long, unsigned long long);
extern long long __moddi3(long long, long long);
extern unsigned long long __umoddi3(unsigned long long, unsigned long long);
extern int __clzsi2(unsigned);
extern int __ctzsi2(unsigned);
extern int __popcountsi2(unsigned);
extern double __adddf3(double, double);
extern double __subdf3(double, double);
extern double __muldf3(double, double);
extern double __divdf3(double, double);
extern int __eqdf2(double, double);
extern int __nedf2(double, double);
extern int __ltdf2(double, double);
extern int __ledf2(double, double);
extern int __gtdf2(double, double);
extern int __gedf2(double, double);
extern int __unorddf2(double, double);
extern double __extendsfdf2(float);
extern float __truncdfsf2(double);
extern int __fixdfsi(double);
extern unsigned __fixunsdfsi(double);
extern double __floatsidf(int);
extern double __floatunsidf(unsigned);
extern long long __fixdfdi(double);
extern unsigned long long __fixunsdfdi(double);
extern double __floatdidf(long long);
extern double __floatundidf(unsigned long long);
extern long long __fixsfdi(float);
extern unsigned long long __fixunssfdi(float);
extern float __floatdisf(long long);
extern float __floatundisf(unsigned long long);

#define SYM(n) {#n, (const void *)n}
static const struct {
  const char *name;
  const void *addr;
} bindings[] = {
    {"__ctkw_trap", (const void *)__ctkw_trap},
    SYM(__ctkw_memory_grow), SYM(__ctkw_memory_fill), SYM(__ctkw_memory_copy), SYM(__ctkw_memory_init),
    SYM(__ctkw_data_drop), SYM(__ctkw_table_get), SYM(__ctkw_table_set), SYM(__ctkw_table_size),
    SYM(__ctkw_table_grow), SYM(__ctkw_table_fill), SYM(__ctkw_table_copy), SYM(__ctkw_table_init),
    SYM(__ctkw_elem_drop),
    /* helpers (packages/backend/src/rv32/legal/helpers.ts): libgcc (on the P4 mostly its ROM copy) and newlib's libm */
    SYM(__divdi3), SYM(__udivdi3), SYM(__moddi3), SYM(__umoddi3), SYM(__clzsi2), SYM(__ctzsi2), SYM(__popcountsi2),
    SYM(__adddf3), SYM(__subdf3), SYM(__muldf3), SYM(__divdf3), SYM(__eqdf2), SYM(__nedf2), SYM(__ltdf2),
    SYM(__ledf2), SYM(__gtdf2), SYM(__gedf2), SYM(__unorddf2), SYM(__extendsfdf2), SYM(__truncdfsf2), SYM(__fixdfsi),
    SYM(__fixunsdfsi), SYM(__floatsidf), SYM(__floatunsidf), SYM(__fixdfdi), SYM(__fixunsdfdi), SYM(__floatdidf),
    SYM(__floatundidf), SYM(__fixsfdi), SYM(__fixunssfdi), SYM(__floatdisf), SYM(__floatundisf), SYM(sqrt),
    SYM(floor), SYM(ceil), SYM(trunc), SYM(nearbyint),
};
#define NBINDINGS (sizeof bindings / sizeof bindings[0])

/* ------------------------------------------------------------------ image parsing and relocation */
static uint32_t rd32(const uint8_t *p) { return p[0] | p[1] << 8 | p[2] << 16 | (uint32_t)p[3] << 24; }
static void wr32(uint8_t *p, uint32_t w) {
  p[0] = w;
  p[1] = w >> 8;
  p[2] = w >> 16;
  p[3] = w >> 24;
}

typedef struct {
  const uint8_t *b;
  uint32_t len;
  uint32_t abi, flags, link, code_off, code_size, syms_off, nsyms, ext_off, next, rel_off, nrel, str_off, str_size,
      meta_off, meta_size, crc;
} wr_image_t;

static const char *image_parse(const uint8_t *b, uint32_t len, wr_image_t *im) {
  if (len < 80) return "image: shorter than its header";
  if (memcmp(b, "RV32IMG1", 8)) return "image: bad magic";
  if (rd32(b + 8) != 1) return "image: version is not 1";
  if (rd32(b + 12) != 80) return "image: header size is not 80";
  uint32_t f[16]; /* header words at 16..79: abi hash, flags, link base, code, symbols, externs, relocations, strings,
                   * metadata (offset and size or count each), CRC-32 */
  for (int i = 0; i < 16; i++) f[i] = rd32(b + 16 + 4 * i);
  im->abi = f[0], im->flags = f[1], im->link = f[2], im->code_off = f[3], im->code_size = f[4], im->syms_off = f[5];
  im->nsyms = f[6], im->ext_off = f[7], im->next = f[8], im->rel_off = f[9], im->nrel = f[10], im->str_off = f[11];
  im->str_size = f[12], im->meta_off = f[13], im->meta_size = f[14], im->crc = f[15];
  im->b = b;
  im->len = len;
#define WITHIN(off, n) ((off) >= 80 && (uint64_t)(off) + (n) <= len)
  if (!WITHIN(im->code_off, im->code_size)) return "image: code outside the image";
  if (!WITHIN(im->syms_off, 8ull * im->nsyms)) return "image: symbols outside the image";
  if (!WITHIN(im->ext_off, 4ull * im->next)) return "image: externs outside the image";
  if (!WITHIN(im->rel_off, 16ull * im->nrel)) return "image: relocations outside the image";
  if (!WITHIN(im->str_off, im->str_size)) return "image: strings outside the image";
  if (!WITHIN(im->meta_off, im->meta_size)) return "image: metadata outside the image";
#undef WITHIN
  if (esp_rom_crc32_le(0, b + 80, len - 80) != im->crc) return "image: CRC mismatch";
  if (im->abi != wr_abi_hash) return "image: ABI hash mismatch";
  return NULL;
}
static const char *image_str(const wr_image_t *im, uint32_t off) {
  if (off >= im->str_size) return "";
  const char *s = (const char *)im->b + im->str_off + off;
  return memchr(s, 0, im->str_size - off) ? s : "";
}

static uint32_t bind_name(const char *n, uint32_t *ctx) {
  if (!strcmp(n, "__ctkw_ctx")) return (uint32_t)ctx;
  for (unsigned i = 0; i < NBINDINGS; i++)
    if (!strcmp(bindings[i].name, n)) return (uint32_t)bindings[i].addr;
  return 0;
}

/* code (already copied to `base`) patched for base, with externals bound; NULL or an error */
static const char *relocate(const wr_image_t *im, uint8_t *code, uint32_t base, uint32_t *ctx, char *err, size_t errn) {
  if (base != im->link && !(im->flags & 1)) return "image: linked for another address and not relocatable";
  uint32_t *ext = heap_caps_malloc(4 * (im->next ? im->next : 1), PS);
  if (!ext) return "out of memory";
  for (uint32_t e = 0; e < im->next; e++) {
    const char *n = image_str(im, rd32(im->b + im->ext_off + 4 * e));
    ext[e] = bind_name(n, ctx);
    if (!ext[e]) {
      snprintf(err, errn, "image: no address for %s", n);
      heap_caps_free(ext);
      return err;
    }
  }
  const char *bad = NULL;
  for (uint32_t r = 0; r < im->nrel && !bad; r++) {
    const uint8_t *p = im->b + im->rel_off + 16 * r;
    uint32_t at = rd32(p), kind = p[4], e = rd32(p + 8);
    int32_t addend = (int32_t)rd32(p + 12);
    uint32_t width = kind == 1 || kind == 5 ? 8 : 4;
    if ((uint64_t)at + width > im->code_size) {
      bad = "image: relocation outside the code";
      break;
    }
    if (e != 0xffffffffu && e >= im->next) {
      bad = "image: relocation of an unknown extern";
      break;
    }
    uint32_t target = (e == 0xffffffffu ? base : ext[e]) + (uint32_t)addend;
    uint8_t *w = code + at;
    switch (kind) {
      case 1:   /* call: auipc + jalr */
      case 5: { /* pcrel: auipc + addi */
        int32_t k = (int32_t)(target - (base + at));
        int32_t lo = (int32_t)((uint32_t)k << 20) >> 20;
        uint32_t hi = ((uint32_t)(k - lo) >> 12) & 0xfffff;
        wr32(w, (rd32(w) & 0xfff) | hi << 12);
        wr32(w + 4, (rd32(w + 4) & 0xfffff) | ((uint32_t)lo & 0xfff) << 20);
        break;
      }
      case 2: { /* hi20 */
        int32_t k = (int32_t)target, lo = (int32_t)((uint32_t)k << 20) >> 20;
        wr32(w, (rd32(w) & 0xfff) | (((uint32_t)(k - lo) >> 12) & 0xfffff) << 12);
        break;
      }
      case 3: { /* lo12_i */
        int32_t lo = (int32_t)(target << 20) >> 20;
        wr32(w, (rd32(w) & 0xfffff) | ((uint32_t)lo & 0xfff) << 20);
        break;
      }
      case 4: { /* lo12_s */
        uint32_t lo = (uint32_t)((int32_t)(target << 20) >> 20);
        wr32(w, (rd32(w) & 0x01fff07f) | ((lo >> 5) & 0x7f) << 25 | (lo & 0x1f) << 7);
        break;
      }
      case 6: /* abs32 */
        wr32(w, target);
        break;
      default:
        bad = "image: unknown relocation kind";
    }
  }
  heap_caps_free(ext);
  return bad;
}

static esp_err_t code_sync(void *p, uint32_t n) {
  n = (n + 127) & ~127u;
  esp_err_t e = esp_cache_msync(p, n, ESP_CACHE_MSYNC_FLAG_DIR_C2M | ESP_CACHE_MSYNC_FLAG_TYPE_DATA);
  if (e == ESP_OK) e = esp_cache_msync(p, n, ESP_CACHE_MSYNC_FLAG_DIR_M2C | ESP_CACHE_MSYNC_FLAG_TYPE_INST);
  __asm__ volatile("fence.i" ::: "memory");
  return e;
}

/* ------------------------------------------------------------------ metadata (cJSON) */
static cJSON *jget(const cJSON *o, const char *k) { return cJSON_GetObjectItemCaseSensitive(o, k); }
static uint32_t jnum(const cJSON *o, const char *k) {
  const cJSON *v = jget(o, k);
  return cJSON_IsNumber(v) ? (uint32_t)v->valuedouble : 0;
}
static const char *jstr(const cJSON *o, const char *k) {
  const cJSON *v = jget(o, k);
  return cJSON_IsString(v) ? v->valuestring : "";
}
static uint32_t jat(const cJSON *a, int i) {
  const cJSON *v = cJSON_GetArrayItem(a, i);
  return cJSON_IsNumber(v) ? (uint32_t)v->valuedouble : 0;
}
/* limits {min, max?} */
static void jlimits(const cJSON *l, uint32_t *min, int *has_max, uint32_t *max) {
  *min = jnum(l, "min");
  const cJSON *m = jget(l, "max");
  *has_max = cJSON_IsNumber(m);
  *max = *has_max ? (uint32_t)m->valuedouble : 0;
}
static int limits_match(uint32_t amin, int ahas, uint32_t amax, uint32_t emin, int ehas, uint32_t emax) {
  return amin >= emin && (!ehas || (ahas && amax <= emax));
}

/* a constant expression [op, "decimal"] */
static uint64_t eval_const(const cJSON *e, const wr_inst_t *in) {
  int op = (int)jat(e, 0);
  const cJSON *sv = cJSON_GetArrayItem(e, 1);
  const char *s = cJSON_IsString(sv) ? sv->valuestring : "0";
  switch (op) {
    case 0x41: return (uint32_t)strtoll(s, NULL, 10);
    case 0x42: return s[0] == '-' ? (uint64_t)strtoll(s, NULL, 10) : strtoull(s, NULL, 10);
    case 0x43: return (uint32_t)strtoull(s, NULL, 10);
    case 0x44: return strtoull(s, NULL, 10);
    case 0xd0: return 0;
    case 0xd2: {
      uint32_t i = strtoul(s, NULL, 10);
      return i < in->nfuncs ? (uint32_t)in->funcs[i] : 0;
    }
    case 0x23: {
      uint32_t i = strtoul(s, NULL, 10);
      return i < in->nglobals ? global_read(&in->globals[i]) : 0;
    }
  }
  return 0;
}

static int b64val(int c) {
  if (c >= 'A' && c <= 'Z') return c - 'A';
  if (c >= 'a' && c <= 'z') return c - 'a' + 26;
  if (c >= '0' && c <= '9') return c - '0' + 52;
  if (c == '+') return 62;
  if (c == '/') return 63;
  return -1;
}
/* decodes base64 (with or without padding) into out (room for cap bytes); the byte count or -1 */
static int b64dec(const char *s, uint8_t *out, uint32_t cap) {
  uint32_t n = 0, acc = 0;
  int bits = 0;
  for (; *s && *s != '='; s++) {
    int v = b64val((unsigned char)*s);
    if (v < 0) return -1;
    acc = acc << 6 | (uint32_t)v;
    bits += 6;
    if (bits >= 8) {
      bits -= 8;
      if (n >= cap) return -1;
      out[n++] = (uint8_t)(acc >> bits);
    }
  }
  return (int)n;
}

/* ------------------------------------------------------------------ instantiation (emu.ts instantiate) */
enum { R_OK, R_LINK, R_TRAP, R_ERR };
typedef struct {
  char msg[400];
  uint32_t trap, index;
} wr_result_t;

#define FAIL(kind, ...)                                       \
  do {                                                        \
    snprintf(res->msg, sizeof res->msg, __VA_ARGS__);         \
    rc = (kind);                                              \
    goto out;                                                 \
  } while (0)

static const char *kind_name(char k) {
  return k == 'f' ? "func" : k == 't' ? "table" : k == 'm' ? "memory" : k == 'g' ? "global" : "?";
}

static int instantiate(wr_inst_t *in, const uint8_t *img, uint32_t len, int nref, char **refs, wr_result_t *res) {
  int rc = R_OK;
  wr_image_t im;
  cJSON *meta = NULL;
  const char *e = image_parse(img, len, &im);
  if (e) FAIL(R_ERR, "%s", e);
  meta = cJSON_ParseWithLength((const char *)img + im.meta_off, im.meta_size);
  if (!meta) FAIL(R_ERR, "image: the metadata is not JSON");
  in->v2 = cJSON_IsTrue(jget(meta, "v2"));
  const cJSON *jctx = jget(meta, "ctx");

  /* types */
  const cJSON *jtypes = jget(meta, "types");
  in->ntypes = cJSON_GetArraySize(jtypes);
  in->types = ralloc(sizeof(char *) * (in->ntypes ? in->ntypes : 1), PS);
  if (!in->types) FAIL(R_ERR, "out of memory");
  for (uint32_t i = 0; i < in->ntypes; i++) {
    const cJSON *t = cJSON_GetArrayItem(jtypes, i), *v;
    char sig[2 * MAX_VALUES + 2];
    int k = 0;
    cJSON_ArrayForEach(v, jget(t, "params")) if (k < MAX_VALUES) sig[k++] = vt_of(v->valuestring);
    sig[k++] = ':';
    int r0 = k;
    cJSON_ArrayForEach(v, jget(t, "results")) if (k - r0 < MAX_VALUES) sig[k++] = vt_of(v->valuestring);
    sig[k] = 0;
    if (!(in->types[i] = type_intern(sig, NULL))) FAIL(R_ERR, "out of memory");
  }

  /* imports: resolved and checked before anything else is allocated */
  const cJSON *jimports = jget(meta, "imports");
  int nimports = cJSON_GetArraySize(jimports);
  if (nimports != nref) FAIL(R_ERR, "the module has %d imports, %d given", nimports, nref);
  const cJSON *jfuncs = jget(meta, "funcs"), *jglobals = jget(meta, "globals"), *jtables = jget(meta, "tables");
  in->nfuncs = cJSON_GetArraySize(jfuncs);
  uint32_t nIF = 0, nIG = 0, nIT = 0;
  const cJSON *im_;
  cJSON_ArrayForEach(im_, jimports) {
    const char *k = jstr(im_, "kind");
    nIF += !strcmp(k, "func");
    nIG += !strcmp(k, "global");
    nIT += !strcmp(k, "table");
  }
  in->nglobals = nIG + cJSON_GetArraySize(jglobals);
  in->ntables = nIT + cJSON_GetArraySize(jtables);
  in->funcs = ralloc(sizeof(uint32_t *) * (in->nfuncs + 1), PS);
  in->globals = ralloc(sizeof(wr_global_t) * (in->nglobals + 1), PS);
  in->tables = ralloc(sizeof(wr_table_t *) * (in->ntables + 1), PS);
  if (!in->funcs || !in->globals || !in->tables) FAIL(R_ERR, "out of memory");
  uint32_t fi = 0, gi = 0, ti = 0;
  for (int k = 0; k < nimports; k++) {
    const cJSON *j = cJSON_GetArrayItem(jimports, k);
    const char *mod = jstr(j, "module"), *name = jstr(j, "name"), *kind = jstr(j, "kind");
    uint32_t sid = 0, xi = 0;
    wr_inst_t *src = NULL;
    if (strcmp(refs[k], "-") && sscanf(refs[k], "%" SCNu32 ":%" SCNu32, &sid, &xi) == 2) src = inst_get(sid);
    if (!src || xi >= src->nexports) FAIL(R_LINK, "unknown import %s.%s", mod, name);
    const wr_export_t *ex = &src->exports[xi];
    if (ex->kind != kind[0]) FAIL(R_LINK, "incompatible import type: %s.%s is a %s", mod, name, kind_name(ex->kind));
    if (ex->kind == 'f') {
      uint32_t *obj = src->funcs[ex->index];
      uint32_t ty = jnum(j, "type");
      if (ty >= in->ntypes) FAIL(R_ERR, "image: import %d has type %" PRIu32, k, ty);
      const char *have = (const char *)obj[FO_TYPE], *want = in->types[ty];
      if (strcmp(have, want)) {
        char a[96], b[96];
        type_text(have, a, sizeof a);
        type_text(want, b, sizeof b);
        FAIL(R_LINK, "incompatible import type: %s.%s is %s, not %s", mod, name, a, b);
      }
      in->funcs[fi++] = obj;
    } else if (ex->kind == 't') {
      wr_table_t *t = src->tables[ex->index];
      uint32_t emin, emax;
      int ehas;
      jlimits(jget(j, "limits"), &emin, &ehas, &emax);
      if (t->elem != vt_of(jstr(j, "elem")) ||
          !limits_match(tsize(t), t->max != 0xffffffffu, t->max, emin, ehas, emax))
        FAIL(R_LINK, "incompatible import type: table %s.%s", mod, name);
      in->tables[ti++] = t;
    } else if (ex->kind == 'm') {
      wr_mem_t *m = src->mem;
      uint32_t emin, emax;
      int ehas;
      jlimits(jget(j, "limits"), &emin, &ehas, &emax);
      if (!m || !limits_match(m->pages, m->has_max, m->max, emin, ehas, emax))
        FAIL(R_LINK, "incompatible import type: memory %s.%s", mod, name);
      in->mem = m;
    } else {
      const wr_global_t *g = &src->globals[ex->index];
      const cJSON *jg = jget(j, "global");
      if (g->type != vt_of(jstr(jg, "type")) || g->mut != cJSON_IsTrue(jget(jg, "mutable")))
        FAIL(R_LINK, "incompatible import type: global %s.%s", mod, name);
      in->globals[gi++] = *g;
    }
  }

  /* the context */
  in->ctx_bytes = jnum(jctx, "size");
  if (in->ctx_bytes < CTX_HEADER_BYTES) FAIL(R_ERR, "image: context of %" PRIu32 " bytes", in->ctx_bytes);
  uint32_t *ctx = in->ctx = ralloc(in->ctx_bytes, IN);
  if (!ctx) FAIL(R_ERR, "out of memory for the context");
  ctx[CTX_STACKLIMIT] = wr_stack_limit;
  ctx[CTX_INSTANCE] = (uint32_t)in;

  /* the code: copied into the arena, relocated there, synced */
  if (arena_err != ESP_OK) FAIL(R_ERR, "no code arena");
  uint32_t at = (arena_next + 127) & ~127u;
  if (at + im.code_size > CODE_ARENA) FAIL(R_ERR, "out of code space (%" PRIu32 " bytes used)", arena_next);
  in->code = arena + at;
  in->code_bytes = im.code_size;
  memcpy(in->code, img + im.code_off, im.code_size);
  e = relocate(&im, in->code, (uint32_t)in->code, ctx, res->msg, sizeof res->msg);
  if (e == res->msg) {
    rc = R_ERR;
    goto out;
  }
  if (e) FAIL(R_ERR, "%s", e);
  if (code_sync(in->code, im.code_size) != ESP_OK) FAIL(R_ERR, "cache sync of the code failed");
  arena_next = at + im.code_size;

  /* function objects of the defined functions */
  uint32_t *fsym = heap_caps_calloc(in->nfuncs + 1, 4, PS);
  if (!fsym) FAIL(R_ERR, "out of memory");
  for (uint32_t s = 0; s < im.nsyms; s++) {
    const char *n = image_str(&im, rd32(img + im.syms_off + 8 * s));
    char *end;
    if (n[0] != 'f' || !n[1]) continue;
    unsigned long i = strtoul(n + 1, &end, 10);
    if (*end || i >= in->nfuncs) continue;
    fsym[i] = rd32(img + im.syms_off + 8 * s + 4) | 0x80000000u; /* bit 31: present */
  }
  const cJSON *jfo = jget(jctx, "funcObjs");
  for (uint32_t i = nIF; i < in->nfuncs; i++) {
    const cJSON *fd = cJSON_GetArrayItem(jfuncs, i);
    if (!(fsym[i] & 0x80000000u)) {
      heap_caps_free(fsym);
      FAIL(R_ERR, "the image has no f%" PRIu32, i);
    }
    uint32_t *f = (uint32_t *)((uint8_t *)ctx + jat(jfo, i - nIF));
    const char *sig = in->types[jnum(fd, "type")];
    f[FO_CODE] = (uint32_t)in->code + (fsym[i] & 0x7fffffffu);
    f[FO_CTX] = (uint32_t)ctx;
    f[FO_TYPEID] = type_id(sig);
    f[FO_INSTANCE] = (uint32_t)in;
    f[FO_TYPE] = (uint32_t)sig;
    in->funcs[i] = f;
  }
  heap_caps_free(fsym);
  const cJSON *jti = jget(jctx, "typeids"), *jif = jget(jctx, "importFuncs");
  for (uint32_t i = 0; i < in->ntypes; i++) ctx[jat(jti, i) / 4] = type_id(in->types[i]);
  for (uint32_t i = 0; i < nIF; i++) ctx[jat(jif, i) / 4] = (uint32_t)in->funcs[i];

  /* tables, memory, globals */
  const cJSON *jt;
  cJSON_ArrayForEach(jt, jtables) {
    uint32_t min, max;
    int has;
    jlimits(jget(jt, "limits"), &min, &has, &max);
    if (!(in->tables[ti++] = table_new(vt_of(jstr(jt, "elem")), min, has, max)))
      FAIL(R_ERR, "out of memory for a table of %" PRIu32 " elements", min);
  }
  const cJSON *jtb = jget(jctx, "tables");
  for (uint32_t i = 0; i < in->ntables; i++) ctx[jat(jtb, i) / 4] = (uint32_t)in->tables[i]->obj;
  const cJSON *jmem = jget(meta, "mem");
  if (!cJSON_IsTrue(jget(meta, "memImported")) && cJSON_IsObject(jmem)) {
    uint32_t min, max;
    int has;
    const char *why = "";
    jlimits(jmem, &min, &has, &max);
    if (!(in->mem = mem_new(min, has, max, &why))) FAIL(R_ERR, "memory of %" PRIu32 " pages: %s", min, why);
  }
  if (in->mem) {
    if (mem_use(in->mem, ctx)) FAIL(R_ERR, "out of memory");
  } else
    mem_bind(ctx, NULL);
  const cJSON *jgl = jget(jctx, "globals");
  for (uint32_t i = 0; i < nIG; i++) ctx[jat(jgl, i) / 4] = (uint32_t)in->globals[i].addr;
  const cJSON *jg;
  cJSON_ArrayForEach(jg, jglobals) {
    wr_global_t *g = &in->globals[gi];
    g->addr = (uint32_t *)((uint8_t *)ctx + jat(jgl, gi));
    g->type = vt_of(jstr(jg, "type"));
    g->mut = cJSON_IsTrue(jget(jg, "mutable"));
    global_write(g, eval_const(jget(jg, "init"), in)); /* may read the globals before it */
    gi++;
  }

  /* exports */
  const cJSON *jexports = jget(meta, "exports"), *jx;
  in->nexports = cJSON_GetArraySize(jexports);
  in->exports = ralloc(sizeof(wr_export_t) * (in->nexports + 1), PS);
  if (!in->exports) FAIL(R_ERR, "out of memory");
  uint32_t xi = 0;
  cJSON_ArrayForEach(jx, jexports) {
    wr_export_t *x = &in->exports[xi++];
    x->name = rstrdup(jstr(jx, "name"));
    x->kind = jstr(jx, "kind")[0];
    x->index = jnum(jx, "index");
    if (!x->name) FAIL(R_ERR, "out of memory");
  }

  /* element and data segments' contents */
  const cJSON *jelems = jget(meta, "elems"), *jdatas = jget(meta, "datas");
  in->nelems = cJSON_GetArraySize(jelems);
  in->ndatas = cJSON_GetArraySize(jdatas);
  in->elems = ralloc(sizeof(uint32_t *) * (in->nelems + 1), PS);
  in->elen = ralloc(4 * (in->nelems + 1), PS);
  in->datas = ralloc(sizeof(uint8_t *) * (in->ndatas + 1), PS);
  in->dlen = ralloc(4 * (in->ndatas + 1), PS);
  if (!in->elems || !in->elen || !in->datas || !in->dlen) FAIL(R_ERR, "out of memory");
  for (uint32_t i = 0; i < in->nelems; i++) {
    const cJSON *items = jget(cJSON_GetArrayItem(jelems, i), "items"), *it;
    uint32_t n = cJSON_GetArraySize(items), k = 0;
    if (!(in->elems[i] = ralloc(4 * (n + 1), PS))) FAIL(R_ERR, "out of memory");
    cJSON_ArrayForEach(it, items) in->elems[i][k++] = (uint32_t)eval_const(it, in);
    in->elen[i] = n;
  }
  for (uint32_t i = 0; i < in->ndatas; i++) {
    const char *s = jstr(cJSON_GetArrayItem(jdatas, i), "bytes");
    uint32_t cap = strlen(s) / 4 * 3 + 3;
    if (!(in->datas[i] = ralloc(cap, PS))) FAIL(R_ERR, "out of memory for a data segment");
    int n = b64dec(s, in->datas[i], cap);
    if (n < 0) FAIL(R_ERR, "image: a data segment is not base64");
    in->dlen[i] = (uint32_t)n;
  }

  /* segments: Wasm 2.0 in order, trapping; Wasm 1.0 checks everything first */
  if (in->v2) {
    for (uint32_t i = 0; i < in->nelems; i++) {
      const cJSON *s = cJSON_GetArrayItem(jelems, i);
      const char *mode = jstr(s, "mode");
      if (!strcmp(mode, "active")) {
        wr_table_t *t = in->tables[jnum(s, "table")];
        uint32_t d = (uint32_t)eval_const(jget(s, "offset"), in), n = in->elen[i];
        if ((uint64_t)d + n > tsize(t)) {
          res->trap = T_TABLE_OOB;
          FAIL(R_TRAP, "out of bounds table access");
        }
        memcpy(telems(t) + d, in->elems[i], 4 * n);
      }
      if (strcmp(mode, "passive")) in->elems[i] = NULL, in->elen[i] = 0;
    }
    for (uint32_t i = 0; i < in->ndatas; i++) {
      const cJSON *s = cJSON_GetArrayItem(jdatas, i);
      if (strcmp(jstr(s, "mode"), "active")) continue;
      uint32_t d = (uint32_t)eval_const(jget(s, "offset"), in), n = in->dlen[i];
      if (!in->mem || (uint64_t)d + n > msize(in)) {
        res->trap = T_MEM_OOB;
        FAIL(R_TRAP, "out of bounds memory access");
      }
      memcpy((void *)(in->mem->base + d), in->datas[i], n);
      in->datas[i] = NULL;
      in->dlen[i] = 0;
    }
  } else {
    for (uint32_t i = 0; i < in->nelems; i++) {
      const cJSON *s = cJSON_GetArrayItem(jelems, i);
      uint64_t d = (uint32_t)eval_const(jget(s, "offset"), in);
      if (d + in->elen[i] > tsize(in->tables[jnum(s, "table")])) FAIL(R_LINK, "elements segment does not fit");
    }
    for (uint32_t i = 0; i < in->ndatas; i++) {
      uint64_t d = (uint32_t)eval_const(jget(cJSON_GetArrayItem(jdatas, i), "offset"), in);
      if (!in->mem || d + in->dlen[i] > msize(in)) FAIL(R_LINK, "data segment does not fit");
    }
    for (uint32_t i = 0; i < in->nelems; i++) {
      const cJSON *s = cJSON_GetArrayItem(jelems, i);
      uint32_t d = (uint32_t)eval_const(jget(s, "offset"), in);
      memcpy(telems(in->tables[jnum(s, "table")]) + d, in->elems[i], 4 * in->elen[i]);
    }
    for (uint32_t i = 0; i < in->ndatas; i++) {
      uint32_t d = (uint32_t)eval_const(jget(cJSON_GetArrayItem(jdatas, i), "offset"), in);
      memcpy((void *)(in->mem->base + d), in->datas[i], in->dlen[i]);
    }
  }

  /* the start function */
  const cJSON *js = jget(meta, "start");
  if (cJSON_IsNumber(js)) {
    uint32_t si = (uint32_t)js->valuedouble;
    uint64_t none[1];
    const char *err = NULL;
    uint32_t t = wr_call(in->funcs[si], none, none, &err);
    if (err) FAIL(R_ERR, "start: %s", err);
    if (t) {
      res->trap = t;
      res->index = ctkw_trap_info[1];
      FAIL(R_TRAP, "start trapped");
    }
  }
  in->ok = 1;
out:
  cJSON_Delete(meta);
  return rc;
}

/* ------------------------------------------------------------------ WASI preview1 for ctk-c's commands (CTK-008 C3)
 * `w wasi [xHEX...]` creates an instance (it takes the next id) whose exports are the WASI functions that ctk-c's C
 * library imports, in WASI_FUNCS' order, and sets the program's arguments (each one hex-encoded after an "x", so empty
 * arguments and spaces survive the console's tokenizer); `w wasi-in HEX` appends bytes to what fd 0 reads. The
 * functions use the memory of the instance that `w call` is running (calls from the host never nest), so a command
 * runs as `w wasi ...`, then `w inst` with its wasi_snapshot_preview1 imports resolved to that instance, then
 * `w call ID _start`. fd_write sends fd 1 and 2 to the console as "#O FD TEXT" lines (bytes outside printable ASCII,
 * and the backslash, as \xHH; at most WASI_LINE bytes a line); proc_exit unwinds like a trap with code WASI_EXIT,
 * which `w call` prints as "#EXIT CODE". environ is empty; clock_time_get is esp_timer's microseconds. */
#define WASI_EXIT 100
#define WASI_LINE 192
static wr_inst_t *wasi_cur; /* the instance `w call` runs */
static char **wasi_argv;    /* ralloc'd: freed by w reset */
static uint32_t wasi_argc, wasi_argbytes;
static uint8_t *wasi_in; /* not ralloc'd: kept across w reset, emptied by w wasi */
static uint32_t wasi_in_len, wasi_in_cap, wasi_in_pos;
static uint32_t wasi_out_bytes;

static uint8_t *wasi_mem(uint32_t p, uint32_t n) {
  wr_inst_t *in = wasi_cur;
  if (!in || !in->mem || (uint64_t)p + n > msize(in)) ctkw_trap_c(T_MEM_OOB, 0);
  return (uint8_t *)in->mem->base + p;
}
static uint32_t wasi_rd32(uint32_t p) {
  uint32_t v;
  memcpy(&v, wasi_mem(p, 4), 4);
  return v;
}
static void wasi_wr32(uint32_t p, uint32_t v) { memcpy(wasi_mem(p, 4), &v, 4); }

static void wasi_out(uint32_t fd, const uint8_t *b, uint32_t n) {
  static char line[16 + 4 * WASI_LINE];
  while (n) {
    int k = snprintf(line, sizeof line, "#O %" PRIu32 " ", fd);
    uint32_t i = 0;
    for (; i < n && i < WASI_LINE; i++) {
      uint8_t c = b[i];
      if (c >= 0x20 && c < 0x7f && c != '\\')
        line[k++] = (char)c;
      else
        k += snprintf(line + k, sizeof line - k, "\\x%02x", c);
    }
    line[k] = 0;
    puts(line);
    b += i;
    n -= i;
    wasi_out_bytes += i;
  }
}

static int wasi_file(uint32_t fd); /* the VFS descriptor of WASI descriptor fd (a file), or -1 */
#define WASI_MAXFD 16
/* each file's mode, for fd_fdstat_get and fd_fdstat_set_flags (CTK-018: wasi-libc's isatty, fcntl and fdopen ask) */
#define WASI_MODE_READ 1
#define WASI_MODE_WRITE 2
#define WASI_MODE_APPEND 4  /* fdflags.append: every write goes to the end (set at path_open or later) */
#define WASI_MODE_NONBLOCK 8 /* fdflags.nonblock: kept for fd_fdstat_get only (files never block) */
static uint8_t wasi_fdmode[WASI_MAXFD];
static uint32_t wasi_errno(int e);
static void wasi_fd_write(const char *sig, const uint64_t *a, uint64_t *r) {
  uint32_t fd = a[0], iovs = a[1], n = a[2], pn = a[3], total = 0;
  int vfd = wasi_file(fd);
  if (vfd >= 0) {
    if (wasi_fdmode[fd - 4] & WASI_MODE_APPEND) lseek(vfd, 0, SEEK_END);
    for (uint32_t i = 0; i < n; i++) {
      uint32_t p = wasi_rd32(iovs + 8 * i), l = wasi_rd32(iovs + 8 * i + 4);
      ssize_t w = l ? write(vfd, wasi_mem(p, l), l) : 0;
      if (w < 0) {
        r[0] = wasi_errno(errno);
        return;
      }
      total += (uint32_t)w;
      if ((uint32_t)w < l) break;
    }
    wasi_wr32(pn, total);
    r[0] = 0;
    return;
  }
  if (fd != 1 && fd != 2) {
    r[0] = 8; /* badf */
    return;
  }
  for (uint32_t i = 0; i < n; i++) {
    uint32_t p = wasi_rd32(iovs + 8 * i), l = wasi_rd32(iovs + 8 * i + 4);
    if (l) wasi_out(fd, wasi_mem(p, l), l);
    total += l;
  }
  wasi_wr32(pn, total);
  r[0] = 0;
}
static void wasi_fd_read(const char *sig, const uint64_t *a, uint64_t *r) {
  uint32_t fd = a[0], iovs = a[1], n = a[2], pn = a[3], total = 0;
  int vfd = wasi_file(fd);
  if (vfd >= 0) {
    for (uint32_t i = 0; i < n; i++) {
      uint32_t p = wasi_rd32(iovs + 8 * i), l = wasi_rd32(iovs + 8 * i + 4);
      ssize_t got = l ? read(vfd, wasi_mem(p, l), l) : 0;
      if (got < 0) {
        r[0] = wasi_errno(errno);
        return;
      }
      total += (uint32_t)got;
      if ((uint32_t)got < l) break;
    }
    wasi_wr32(pn, total);
    r[0] = 0;
    return;
  }
  if (fd != 0) {
    r[0] = 8;
    return;
  }
  for (uint32_t i = 0; i < n && wasi_in_pos < wasi_in_len; i++) {
    uint32_t p = wasi_rd32(iovs + 8 * i), l = wasi_rd32(iovs + 8 * i + 4);
    if (l > wasi_in_len - wasi_in_pos) l = wasi_in_len - wasi_in_pos;
    memcpy(wasi_mem(p, l), wasi_in + wasi_in_pos, l);
    wasi_in_pos += l;
    total += l;
  }
  wasi_wr32(pn, total);
  r[0] = 0;
}
static void wasi_proc_exit(const char *sig, const uint64_t *a, uint64_t *r) { ctkw_trap_c(WASI_EXIT, (uint32_t)a[0]); }
static void wasi_args_sizes_get(const char *sig, const uint64_t *a, uint64_t *r) {
  wasi_wr32(a[0], wasi_argc);
  wasi_wr32(a[1], wasi_argbytes);
  r[0] = 0;
}
static void wasi_args_get(const char *sig, const uint64_t *a, uint64_t *r) {
  uint32_t at = a[1];
  for (uint32_t i = 0; i < wasi_argc; i++) {
    uint32_t l = strlen(wasi_argv[i]) + 1;
    wasi_wr32(a[0] + 4 * i, at);
    memcpy(wasi_mem(at, l), wasi_argv[i], l);
    at += l;
  }
  r[0] = 0;
}
static void wasi_environ_sizes_get(const char *sig, const uint64_t *a, uint64_t *r) {
  wasi_wr32(a[0], 0);
  wasi_wr32(a[1], 0);
  r[0] = 0;
}
static void wasi_environ_get(const char *sig, const uint64_t *a, uint64_t *r) { r[0] = 0; }
static void wasi_clock_time_get(const char *sig, const uint64_t *a, uint64_t *r) {
  uint64_t ns = (uint64_t)esp_timer_get_time() * 1000;
  memcpy(wasi_mem(a[2], 8), &ns, 8);
  r[0] = 0;
}
/* The file system (CTK-019): `w wasi-root PATH` makes PATH the preopened directory, fd 3, named "/". A path is relative
 * to it (absolute paths and ".." components are refused with ENOTCAPABLE), so a command sees nothing else. Files are
 * the VFS's (FAT on an SD card): fds 4 and up, WASI_MAXFD of them; closed by `w wasi` and `w reset`. */
static char wasi_root[128];
static int wasi_fds[WASI_MAXFD]; /* VFS descriptor + 1 for WASI descriptors 4..; 0 when free */

static int wasi_file(uint32_t fd) { return fd >= 4 && fd < 4 + WASI_MAXFD && wasi_fds[fd - 4] ? wasi_fds[fd - 4] - 1 : -1; }
static void wasi_close_all(void) {
  for (int i = 0; i < WASI_MAXFD; i++)
    if (wasi_fds[i]) {
      close(wasi_fds[i] - 1);
      wasi_fds[i] = 0;
    }
}
static uint32_t wasi_errno(int e) {
  switch (e) {
  case EACCES: return 2;
  case EBADF: return 8;
  case EEXIST: return 20;
  case EINVAL: return 28;
  case EISDIR: return 31;
  case EMFILE: case ENFILE: return 33;
  case ENOENT: return 44;
  case ENOMEM: return 48;
  case ENOSPC: return 51;
  case ENOTDIR: return 54;
  case ENOTEMPTY: return 55;
  case ENOTSUP: return 58;
  case EROFS: return 69;
  case ESPIPE: return 70;
  default: return 29; /* io */
  }
}
/* the VFS path of the WASI path at [p, p + n), relative to dirfd (which must be 3); 0 or a WASI errno */
static uint32_t wasi_path(uint32_t dirfd, uint32_t p, uint32_t n, char *out, size_t cap) {
  if (dirfd != 3 || !wasi_root[0]) return 8;
  const char *s = (const char *)wasi_mem(p, n);
  if (!n || s[0] == '/' || memchr(s, 0, n)) return n ? 76 : 44;
  for (uint32_t i = 0; i < n;) { /* no ".." component */
    uint32_t j = i;
    while (j < n && s[j] != '/') j++;
    if (j - i == 2 && s[i] == '.' && s[i + 1] == '.') return 76;
    i = j + 1;
  }
  if (strlen(wasi_root) + 1 + n + 1 > cap) return 37; /* nametoolong */
  snprintf(out, cap, "%s/%.*s", wasi_root, (int)n, s);
  return 0;
}
static void wasi_fd_prestat_get(const char *sig, const uint64_t *a, uint64_t *r) {
  if (a[0] != 3 || !wasi_root[0]) {
    r[0] = 8;
    return;
  }
  uint8_t *b = wasi_mem(a[1], 8);
  memset(b, 0, 8); /* tag 0: a directory */
  b[4] = 1;        /* its name's length: "/" */
  r[0] = 0;
}
static void wasi_fd_prestat_dir_name(const char *sig, const uint64_t *a, uint64_t *r) {
  if (a[0] != 3 || !wasi_root[0]) {
    r[0] = 8;
    return;
  }
  if (a[2] >= 1) *wasi_mem(a[1], 1) = '/';
  r[0] = 0;
}
/* path_open(dirfd, dirflags, path, len, oflags, rights_base, rights_inheriting, fdflags, *fd) */
static void wasi_path_open(const char *sig, const uint64_t *a, uint64_t *r) {
  char full[300];
  uint32_t e = wasi_path(a[0], a[2], a[3], full, sizeof full);
  if (e) {
    r[0] = e;
    return;
  }
  uint32_t oflags = a[4], fdflags = a[7];
  uint64_t rights = a[5];
  int rd = (rights & (1u << 1)) != 0, wr = (rights & (1u << 6)) != 0;
  if (oflags & 2) { /* O_DIRECTORY: not supported here */
    r[0] = 58;
    return;
  }
  int fl = (rd && wr) ? O_RDWR : wr ? O_WRONLY : O_RDONLY;
  if (oflags & 1) fl |= O_CREAT;
  if (oflags & 4) fl |= O_EXCL;
  if (oflags & 8) fl |= O_TRUNC;
  if (fdflags & 1) fl |= O_APPEND;
  int k = 0;
  while (k < WASI_MAXFD && wasi_fds[k]) k++;
  if (k == WASI_MAXFD) {
    r[0] = 33;
    return;
  }
  int vfd = open(full, fl, 0666);
  if (vfd < 0) {
    r[0] = wasi_errno(errno);
    return;
  }
  wasi_fds[k] = vfd + 1;
  wasi_fdmode[k] = (rd ? WASI_MODE_READ : 0) | (wr ? WASI_MODE_WRITE : 0) | (fdflags & 1 ? WASI_MODE_APPEND : 0) | (fdflags & 4 ? WASI_MODE_NONBLOCK : 0);
  wasi_wr32(a[8], 4 + k);
  r[0] = 0;
}
static void wasi_fd_close(const char *sig, const uint64_t *a, uint64_t *r) {
  int vfd = wasi_file(a[0]);
  if (vfd < 0) {
    r[0] = a[0] <= 3 ? 0 : 8;
    return;
  }
  wasi_fds[a[0] - 4] = 0;
  r[0] = close(vfd) ? wasi_errno(errno) : 0;
}
/* fd_seek(fd, offset (i64), whence, *newoffset (u64)) */
static void wasi_fd_seek(const char *sig, const uint64_t *a, uint64_t *r) {
  int vfd = wasi_file(a[0]);
  if (vfd < 0) {
    r[0] = a[0] <= 2 ? 70 : 8;
    return;
  }
  if (a[2] > 2) {
    r[0] = 28;
    return;
  }
  off_t o = lseek(vfd, (off_t)(int64_t)a[1], a[2] == 0 ? SEEK_SET : a[2] == 1 ? SEEK_CUR : SEEK_END);
  if (o < 0) {
    r[0] = wasi_errno(errno);
    return;
  }
  uint64_t v = (uint64_t)o;
  memcpy(wasi_mem(a[3], 8), &v, 8);
  r[0] = 0;
}
static void wasi_path_unlink_file(const char *sig, const uint64_t *a, uint64_t *r) {
  char full[300];
  uint32_t e = wasi_path(a[0], a[1], a[2], full, sizeof full);
  r[0] = e ? e : unlink(full) ? wasi_errno(errno) : 0;
}
static void wasi_path_create_directory(const char *sig, const uint64_t *a, uint64_t *r) {
  char full[300];
  uint32_t e = wasi_path(a[0], a[1], a[2], full, sizeof full);
  r[0] = e ? e : mkdir(full, 0777) ? wasi_errno(errno) : 0;
}
static void wasi_path_remove_directory(const char *sig, const uint64_t *a, uint64_t *r) {
  char full[300];
  uint32_t e = wasi_path(a[0], a[1], a[2], full, sizeof full);
  r[0] = e ? e : rmdir(full) ? wasi_errno(errno) : 0;
}
/* fd_fdstat_get(fd, *fdstat) (CTK-018: wasi-libc's isatty, which chooses stdio's buffering, and fcntl's F_GETFL): 24
 * bytes, the filetype (u8), the fdflags (u16 at 2), the base and inheriting rights (u64 at 8 and 16), as wasmtime and
 * apps/c's hosts give them: the standard streams are character devices that read (0) or write (1, 2) and poll, with
 * no seek, so not ttys to isatty; the preopened directory has every right; a file every right but reading or writing
 * when it was not opened for it */
#define WASI_RIGHT_FD_READ (1ull << 1)
#define WASI_RIGHT_FD_WRITE (1ull << 6)
#define WASI_RIGHT_FD_READDIR (1ull << 14)
#define WASI_RIGHT_POLL (1ull << 27)
#define WASI_RIGHTS_ALL ((1ull << 30) - 1)
static void wasi_fd_fdstat_get(const char *sig, const uint64_t *a, uint64_t *r) {
  uint32_t fd = a[0];
  uint8_t ft;
  uint16_t flags = 0;
  uint64_t rights;
  if (fd <= 2) {
    ft = 2; /* character_device */
    rights = (fd == 0 ? WASI_RIGHT_FD_READ : WASI_RIGHT_FD_WRITE) | WASI_RIGHT_POLL;
  } else if (fd == 3 && wasi_root[0]) {
    ft = 3; /* directory */
    rights = WASI_RIGHTS_ALL;
  } else if (wasi_file(fd) >= 0) {
    uint8_t m = wasi_fdmode[fd - 4];
    ft = 4; /* regular_file */
    rights = WASI_RIGHTS_ALL;
    if (!(m & WASI_MODE_READ)) rights &= ~(WASI_RIGHT_FD_READ | WASI_RIGHT_FD_READDIR);
    if (!(m & WASI_MODE_WRITE)) rights &= ~WASI_RIGHT_FD_WRITE;
    flags = (m & WASI_MODE_APPEND ? 1 : 0) | (m & WASI_MODE_NONBLOCK ? 4 : 0);
  } else {
    r[0] = 8; /* badf */
    return;
  }
  uint8_t *b = wasi_mem(a[1], 24);
  memset(b, 0, 24);
  b[0] = ft;
  memcpy(b + 2, &flags, 2);
  memcpy(b + 8, &rights, 8);
  memcpy(b + 16, &rights, 8);
  r[0] = 0;
}
/* fd_fdstat_set_flags(fd, fdflags) (fcntl's F_SETFL, fdopen(fd, "a"), ioctl FIONBIO): as wasmtime, only a file's, only
 * append and nonblock; the sync flags are refused */
static void wasi_fd_fdstat_set_flags(const char *sig, const uint64_t *a, uint64_t *r) {
  uint32_t fd = a[0], fl = a[1];
  if (wasi_file(fd) < 0) {
    r[0] = 8;
    return;
  }
  if (fl & (2 | 8 | 16)) {
    r[0] = 28; /* inval */
    return;
  }
  uint8_t *m = &wasi_fdmode[fd - 4];
  *m = (*m & (WASI_MODE_READ | WASI_MODE_WRITE)) | (fl & 1 ? WASI_MODE_APPEND : 0) | (fl & 4 ? WASI_MODE_NONBLOCK : 0);
  r[0] = 0;
}
/* path_rename(fd, old, oldlen, newfd, new, newlen) */
static void wasi_path_rename(const char *sig, const uint64_t *a, uint64_t *r) {
  char from[300], to[300];
  uint32_t e = wasi_path(a[0], a[1], a[2], from, sizeof from);
  if (!e) e = wasi_path(a[3], a[4], a[5], to, sizeof to);
  r[0] = e ? e : rename(from, to) ? wasi_errno(errno) : 0;
}

static const struct {
  const char *name, *sig;
  wr_hostfn fn;
} WASI_FUNCS[] = {
    {"fd_write", "iiii:i", wasi_fd_write},
    {"fd_read", "iiii:i", wasi_fd_read},
    {"proc_exit", "i:", wasi_proc_exit},
    {"args_sizes_get", "ii:i", wasi_args_sizes_get},
    {"args_get", "ii:i", wasi_args_get},
    {"environ_sizes_get", "ii:i", wasi_environ_sizes_get},
    {"environ_get", "ii:i", wasi_environ_get},
    {"clock_time_get", "iIi:i", wasi_clock_time_get},
    /* CTK-019: the file calls (host/wasi.ts's WASI_FUNCS lists the same names in the same order) */
    {"fd_prestat_get", "ii:i", wasi_fd_prestat_get},
    {"fd_prestat_dir_name", "iii:i", wasi_fd_prestat_dir_name},
    {"path_open", "iiiiiIIii:i", wasi_path_open},
    {"fd_close", "i:i", wasi_fd_close},
    {"fd_seek", "iIii:i", wasi_fd_seek},
    {"path_unlink_file", "iii:i", wasi_path_unlink_file},
    {"path_create_directory", "iii:i", wasi_path_create_directory},
    {"path_remove_directory", "iii:i", wasi_path_remove_directory},
    {"path_rename", "iiiiii:i", wasi_path_rename},
    /* CTK-018: what wasi-libc's stdio and fcntl call besides */
    {"fd_fdstat_get", "ii:i", wasi_fd_fdstat_get},
    {"fd_fdstat_set_flags", "ii:i", wasi_fd_fdstat_set_flags},
};
#define WASI_NFUNCS (sizeof WASI_FUNCS / sizeof WASI_FUNCS[0])

static int hexval(char c) { return c >= '0' && c <= '9' ? c - '0' : c >= 'a' && c <= 'f' ? c - 'a' + 10 : c >= 'A' && c <= 'F' ? c - 'A' + 10 : -1; }
/* decode HEX into out (room for strlen(hex) / 2 bytes); the length, or -1 */
static int hexdec(const char *hex, uint8_t *out) {
  size_t n = strlen(hex);
  if (n % 2) return -1;
  for (size_t i = 0; i < n; i += 2) {
    int h = hexval(hex[i]), l = hexval(hex[i + 1]);
    if (h < 0 || l < 0) return -1;
    out[i / 2] = (uint8_t)(h << 4 | l);
  }
  return (int)(n / 2);
}

static void cmd_wasi(int argc, char **argv) {
  wr_inst_t *in = ralloc(sizeof *in, PS);
  uint32_t id = ninsts;
  if (!in || !(in->exports = ralloc(sizeof(wr_export_t) * WASI_NFUNCS, PS)) ||
      !(in->funcs = ralloc(sizeof(uint32_t *) * WASI_NFUNCS, PS)) || !(wasi_argv = ralloc(sizeof(char *) * argc, PS))) {
    printf("#ERR out of memory\n");
    return;
  }
  for (uint32_t i = 0; i < WASI_NFUNCS; i++) {
    in->exports[i].name = (char *)WASI_FUNCS[i].name;
    in->exports[i].kind = 'f';
    in->exports[i].index = i;
    if (!(in->funcs[i] = host_func(WASI_FUNCS[i].sig, WASI_FUNCS[i].fn))) {
      printf("#ERR out of memory\n");
      return;
    }
  }
  in->nexports = in->nfuncs = WASI_NFUNCS;
  wasi_argc = wasi_argbytes = 0;
  for (int k = 2; k < argc; k++) {
    const char *h = argv[k];
    char *a = h[0] == 'x' ? ralloc(strlen(h) / 2 + 1, PS) : NULL;
    int n = a ? hexdec(h + 1, (uint8_t *)a) : -1;
    if (n < 0) {
      printf("#ERR w wasi: an argument is x followed by its bytes in hex\n");
      wasi_argc = 0;
      return;
    }
    a[n] = 0;
    wasi_argv[wasi_argc++] = a;
    wasi_argbytes += n + 1;
  }
  wasi_in_len = wasi_in_pos = 0;
  wasi_out_bytes = 0;
  wasi_close_all();
  in->id = (int)id;
  in->ok = 1;
  if (push_ptr((void ***)&insts, &ninsts, &capinsts, in)) {
    printf("#ERR out of memory\n");
    return;
  }
  printf("#WASI %" PRIu32 "\n", id);
}

/* `w host NAME`: an instance whose exports are the functions of the host module NAME (p4_host_module, a weak symbol:
 * none without Doom's component) */
__attribute__((weak)) const p4_hostfn_t *p4_host_module(const char *name, uint32_t *n);
static void cmd_host(int argc, char **argv) {
  uint32_t n = 0;
  const p4_hostfn_t *fs = argc > 2 && p4_host_module ? p4_host_module(argv[2], &n) : NULL;
  if (!fs) {
    printf("#ERR w host: no host module %s\n", argc > 2 ? argv[2] : "(none)");
    return;
  }
  wr_inst_t *in = ralloc(sizeof *in, PS);
  uint32_t id = ninsts;
  if (!in || !(in->exports = ralloc(sizeof(wr_export_t) * n, PS)) || !(in->funcs = ralloc(sizeof(uint32_t *) * n, PS))) {
    printf("#ERR out of memory\n");
    return;
  }
  for (uint32_t i = 0; i < n; i++) {
    in->exports[i].name = (char *)fs[i].name;
    in->exports[i].kind = 'f';
    in->exports[i].index = i;
    if (!(in->funcs[i] = host_func(fs[i].sig, (wr_hostfn)fs[i].fn))) {
      printf("#ERR out of memory\n");
      return;
    }
  }
  in->nexports = in->nfuncs = n;
  in->id = (int)id;
  in->ok = 1;
  if (push_ptr((void ***)&insts, &ninsts, &capinsts, in)) {
    printf("#ERR out of memory\n");
    return;
  }
  printf("#HOST %" PRIu32 "\n", id);
}

/* for host modules: the running command's memory at [p, p + n) (a trap when out of bounds), and its end */
uint8_t *p4_wasm_mem(uint32_t p, uint32_t n) { return wasi_mem(p, n); }
void p4_wasm_exit(uint32_t code) { ctkw_trap_c(WASI_EXIT, code); }

static void cmd_wasi_in(int argc, char **argv) {
  for (int k = 2; k < argc; k++) {
    uint32_t n = strlen(argv[k]) / 2;
    if (wasi_in_len + n > wasi_in_cap) {
      uint32_t cap = wasi_in_len + n + 4096;
      uint8_t *b = heap_caps_realloc(wasi_in, cap, PS);
      if (!b) {
        printf("#ERR no room for stdin\n");
        return;
      }
      wasi_in = b;
      wasi_in_cap = cap;
    }
    int got = hexdec(argv[k], wasi_in + wasi_in_len);
    if (got < 0) {
      printf("#ERR w wasi-in HEX\n");
      return;
    }
    wasi_in_len += got;
  }
}

/* ------------------------------------------------------------------ the spectest instance (id 0), reset */
static uint32_t *global_cell(char type, uint64_t v) {
  uint32_t *c = ralloc(8, IN);
  if (c) {
    c[0] = (uint32_t)v;
    c[1] = (uint32_t)(v >> 32);
  }
  return c;
}

static int spectest_new(void) {
  wr_inst_t *in = ralloc(sizeof *in, PS);
  if (!in) return -1;
  static const struct {
    const char *name;
    char kind;
    char type;
    uint64_t value;
    const char *sig;
  } ex[] = {
      {"global_i32", 'g', 'i', 666, NULL},
      {"global_i64", 'g', 'I', 666, NULL},
      {"global_f32", 'g', 'f', 0x4426a666, NULL},
      {"global_f64", 'g', 'F', 0x4084d4cccccccccdull, NULL},
      {"table", 't', 0, 0, NULL},
      {"memory", 'm', 0, 0, NULL},
      {"print", 'f', 0, 0, ":"},
      {"print_i32", 'f', 0, 0, "i:"},
      {"print_i64", 'f', 0, 0, "I:"},
      {"print_f32", 'f', 0, 0, "f:"},
      {"print_f64", 'f', 0, 0, "F:"},
      {"print_i32_f32", 'f', 0, 0, "if:"},
      {"print_f64_f64", 'f', 0, 0, "FF:"},
  };
  const uint32_t n = sizeof ex / sizeof ex[0];
  in->exports = ralloc(sizeof(wr_export_t) * n, PS);
  in->funcs = ralloc(sizeof(uint32_t *) * n, PS);
  in->globals = ralloc(sizeof(wr_global_t) * n, PS);
  in->tables = ralloc(sizeof(wr_table_t *), PS);
  if (!in->exports || !in->funcs || !in->globals || !in->tables) return -1;
  const char *why = "";
  for (uint32_t i = 0; i < n; i++) {
    wr_export_t *x = &in->exports[i];
    x->name = (char *)ex[i].name;
    x->kind = ex[i].kind;
    if (ex[i].kind == 'g') {
      x->index = in->nglobals;
      wr_global_t *g = &in->globals[in->nglobals++];
      g->type = ex[i].type;
      g->mut = 0;
      if (!(g->addr = global_cell(g->type, ex[i].value))) return -1;
    } else if (ex[i].kind == 'f') {
      x->index = in->nfuncs;
      if (!(in->funcs[in->nfuncs++] = host_func(ex[i].sig, host_print))) return -1;
    } else if (ex[i].kind == 't') {
      x->index = 0;
      if (!(in->tables[0] = table_new('r', 10, 1, 20))) return -1;
      in->ntables = 1;
    } else {
      x->index = 0;
      if (!(in->mem = mem_new(1, 1, 2, &why))) return -1;
    }
  }
  in->nexports = n;
  in->ok = 1;
  in->id = 0;
  ninsts = 0;
  return push_ptr((void ***)&insts, &ninsts, &capinsts, in);
}

static void reset_all(void) {
  mems_free();
  for (uint32_t i = 0; i < nallocs; i++) heap_caps_free(allocs[i]);
  nallocs = 0;
  ninsts = 0;
  types_free();
  arena_next = 0;
  host_calls = 0;
  moves = 0;
  wasi_cur = NULL; /* the WASI state that lives in ralloc'd memory */
  wasi_argv = NULL;
  wasi_argc = wasi_argbytes = 0;
  wasi_close_all();
  wasi_root[0] = 0;
  host_ctx = ralloc(CTX_HEADER_BYTES, IN);
  if (host_ctx) host_ctx[CTX_STACKLIMIT] = wr_stack_limit;
  if (!host_ctx || spectest_new()) printf("#ERR wasmrt: the spectest instance could not be created\n");
}

/* ------------------------------------------------------------------ commands */
static void print_vals(const char *types, const uint64_t *v) {
  printf("#R");
  for (int i = 0; types[i] && types[i] != ':'; i++) {
    if (is64(types[i]))
      printf(" %016" PRIx64, v[i]);
    else
      printf(" %08" PRIx32, (uint32_t)v[i]);
  }
  printf("\n");
}

static void cmd_inst(int argc, char **argv) {
  wr_inst_t *in = ralloc(sizeof *in, PS);
  uint32_t id = ninsts;
  if (!in || push_ptr((void ***)&insts, &ninsts, &capinsts, in)) {
    printf("#ERR %" PRIu32 " out of memory\n", id);
    return;
  }
  in->id = (int)id;
  static wr_result_t res;
  memset(&res, 0, sizeof res);
  int64_t t0 = esp_timer_get_time();
  int rc = instantiate(in, up_buf, up_len, argc - 2, argv + 2, &res);
  int64_t t1 = esp_timer_get_time();
  if (rc == R_OK)
    printf("#I %" PRIu32 " %" PRId64 " %" PRIu32 " %" PRIu32 " %" PRIu32 "\n", id, t1 - t0, in->code_bytes, in->ctx_bytes,
           in->mem ? in->mem->pages : 0);
  else if (rc == R_LINK)
    printf("#LINK %" PRIu32 " %s\n", id, res.msg);
  else if (rc == R_TRAP)
    printf("#TRAP %" PRIu32 " %" PRIu32 " %" PRIu32 "\n", id, res.trap, res.index);
  else
    printf("#ERR %" PRIu32 " %s\n", id, res.msg);
}

static const wr_export_t *export_arg(const char *ids, const char *exs, wr_inst_t **inp) {
  wr_inst_t *in = inst_get(strtoul(ids, NULL, 10));
  if (!in) {
    printf("#ERR no instance %s\n", ids);
    return NULL;
  }
  const wr_export_t *ex = export_find(in, exs);
  if (!ex) printf("#ERR no export %s\n", exs);
  *inp = in;
  return ex;
}

static void cmd_call(int argc, char **argv) {
  wr_inst_t *in;
  const wr_export_t *ex = argc > 3 ? export_arg(argv[2], argv[3], &in) : NULL;
  if (argc <= 3) printf("#ERR w call ID EXPORT [HEX...]\n");
  if (!ex) return;
  if (ex->kind != 'f') {
    printf("#ERR %s is not a function\n", argv[3]);
    return;
  }
  uint32_t *obj = in->funcs[ex->index];
  const char *sig = (const char *)obj[FO_TYPE];
  int np = nparams(sig);
  if (argc - 4 != np || np > MAX_VALUES) {
    printf("#ERR %s takes %d values, %d given\n", argv[3], np, argc - 4);
    return;
  }
  uint64_t args[MAX_VALUES], res[MAX_VALUES];
  for (int i = 0; i < np; i++) args[i] = strtoull(argv[4 + i], NULL, 16);
  const char *err = NULL;
  wasi_cur = in;
  uint32_t t = wr_call(obj, args, res, &err);
  if (err)
    printf("#ERR %s\n", err);
  else if (t == WASI_EXIT)
    printf("#EXIT %" PRIu32 "\n", ctkw_trap_info[1]);
  else if (t)
    printf("#TRAP %" PRIu32 " %" PRIu32 "\n", t, ctkw_trap_info[1]);
  else
    print_vals(results_of(sig), res);
}

static void cmd_get(int argc, char **argv) {
  wr_inst_t *in;
  const wr_export_t *ex = argc > 3 ? export_arg(argv[2], argv[3], &in) : NULL;
  if (argc <= 3) printf("#ERR w get ID EXPORT\n");
  if (!ex) return;
  if (ex->kind != 'g') {
    printf("#ERR %s is not a global\n", argv[3]);
    return;
  }
  const wr_global_t *g = &in->globals[ex->index];
  uint64_t v = global_read(g);
  char t[2] = {g->type, 0};
  print_vals(t, &v);
}

#define MAX_RUNS 32
static void cmd_bench(int argc, char **argv) {
  wr_inst_t *in;
  const wr_export_t *ex = argc > 4 ? export_arg(argv[2], argv[3], &in) : NULL;
  if (argc <= 4) printf("#ERR w bench ID EXPORT N [WARMUP [RUNS]]\n");
  if (!ex) return;
  uint32_t *obj = ex->kind == 'f' ? in->funcs[ex->index] : NULL;
  const char *sig = obj ? (const char *)obj[FO_TYPE] : "";
  if (strcmp(sig, "i:i") && strcmp(sig, "i:I")) {
    printf("#ERR %s is not a function [i32] -> [i32] or [i64]\n", argv[3]);
    return;
  }
  uint64_t n = strtoul(argv[4], NULL, 0), r[1] = {0}, warm = 0;
  uint32_t w = argc > 5 ? strtoul(argv[5], NULL, 0) : 1, runs = argc > 6 ? strtoul(argv[6], NULL, 0) : 5;
  if (runs < 1) runs = 1;
  if (runs > MAX_RUNS) runs = MAX_RUNS;
  static uint64_t res[MAX_RUNS], cyc[MAX_RUNS], ins[MAX_RUNS];
  static int64_t us[MAX_RUNS];
  const char *err = NULL;
  for (uint32_t k = 0; k < w; k++) {
    uint32_t t = wr_call(obj, &n, r, &err);
    if (err) {
      printf("#ERR %s\n", err);
      return;
    }
    if (t) {
      printf("#TRAP %" PRIu32 " %" PRIu32 "\n", t, ctkw_trap_info[1]);
      return;
    }
    warm = r[0];
  }
  for (uint32_t k = 0; k < runs; k++) {
    int64_t t0 = esp_timer_get_time();
    uint64_t i0 = p4_instret(), c0 = p4_cycles();
    uint32_t t = wr_call(obj, &n, r, &err);
    uint64_t c1 = p4_cycles(), i1 = p4_instret();
    int64_t t1 = esp_timer_get_time();
    if (t || err) {
      if (err)
        printf("#ERR %s\n", err);
      else
        printf("#TRAP %" PRIu32 " %" PRIu32 "\n", t, ctkw_trap_info[1]);
      return;
    }
    res[k] = r[0];
    cyc[k] = c1 - c0;
    ins[k] = i1 - i0;
    us[k] = t1 - t0;
  }
  int same = 1;
  for (uint32_t k = 0; k < runs; k++) same &= res[k] == res[0];
  if (w) same &= warm == res[0];
  int core;
  __asm__ volatile("csrr %0, mhartid" : "=r"(core));
  printf("#JSON {\"bench\":\"%s\",\"engine\":\"ours\",\"instance\":%d,\"n\":%" PRIu64 ",\"warmup\":%" PRIu32
         ",\"runs\":%" PRIu32 ",",
         ex->name, in->id, n, w, runs);
  if (sig[2] == 'I')
    printf("\"checksum\":\"0x%016" PRIx64 "\",\"result\":\"i64\",", res[0]);
  else
    printf("\"checksum\":\"0x%08" PRIx32 "\",\"result\":\"i32\",", (uint32_t)res[0]);
  printf("\"cycles\":[");
  for (uint32_t k = 0; k < runs; k++) printf("%s%" PRIu64, k ? "," : "", cyc[k]);
  printf("],\"instret\":[");
  for (uint32_t k = 0; k < runs; k++) printf("%s%" PRIu64, k ? "," : "", ins[k]);
  printf("],\"us\":[");
  for (uint32_t k = 0; k < runs; k++) printf("%s%" PRId64, k ? "," : "", us[k]);
  printf("],\"code_bytes\":%" PRIu32 ",\"code_at\":\"%p\",\"memory_base\":\"0x%08" PRIx32 "\",\"memory_pages\":%" PRIu32
         ",\"core\":%d,\"checksums_agree\":%s}\n",
         in->code_bytes, in->code, in->mem ? in->mem->base : 0, in->mem ? in->mem->pages : 0, core,
         same ? "true" : "false");
}

static void cmd_mem(int argc, char **argv) {
  wr_inst_t *in = argc > 4 ? inst_get(strtoul(argv[2], NULL, 10)) : NULL;
  if (!in || !in->mem) {
    printf("#ERR w mem ID OFF LEN (an instance with a memory)\n");
    return;
  }
  uint32_t off = strtoul(argv[3], NULL, 0), len = strtoul(argv[4], NULL, 0);
  if ((uint64_t)off + len > msize(in) || len > 1024) {
    printf("#ERR out of range\n");
    return;
  }
  printf("#R ");
  for (uint32_t i = 0; i < len; i++) printf("%02x", ((const uint8_t *)in->mem->base)[off + i]);
  printf("\n");
}

static void cmd_info(void) {
  printf("#JSON {\"wasmrt\":true,\"abi_hash\":\"0x%08" PRIx32 "\",\"window\":\"0x%08" PRIx32 "\",\"window_pages\":%" PRIu32
         ",\"window_used\":%" PRIu32 ",\"window_err\":\"%s\",\"arena\":\"%p\",\"arena_bytes\":%u,\"arena_used\":%" PRIu32
         ",\"arena_err\":\"%s\",\"instances\":%" PRIu32 ",\"memories\":%" PRIu32 ",\"types\":%" PRIu32
         ",\"stack_limit\":\"0x%08" PRIx32 "\",\"host_calls\":%" PRIu32 ",\"moves\":%" PRIu32 ",\"internal_free\":%u,\"psram_free\":%u}\n",
         wr_abi_hash, win_base, win_pages, win_next, esp_err_to_name(win_err), arena, (unsigned)CODE_ARENA, arena_next,
         esp_err_to_name(arena_err), ninsts, nmems, ntypes, wr_stack_limit, host_calls, moves,
         (unsigned)heap_caps_get_free_size(MALLOC_CAP_INTERNAL), (unsigned)heap_caps_get_free_size(MALLOC_CAP_SPIRAM));
}

static void dispatch(int argc, char **argv) {
  const char *c = argc > 1 ? argv[1] : "info";
  if (!strcmp(c, "info")) {
    cmd_info();
  } else if (!strcmp(c, "reset")) {
    reset_all();
    cmd_info();
  } else if (!strcmp(c, "up") && argc > 2) {
    uint32_t n = strtoul(argv[2], NULL, 0);
    if (n > up_cap) {
      uint8_t *b = heap_caps_realloc(up_buf, n, PS);
      if (!b) {
        printf("#ERR no room for %" PRIu32 " bytes\n", n);
        return;
      }
      up_buf = b;
      up_cap = n;
    }
    up_len = n;
  } else if (!strcmp(c, "put") && argc > 3) {
    uint32_t off = strtoul(argv[2], NULL, 0);
    int n = off <= up_len ? b64dec(argv[3], up_buf + off, up_len - off) : -1;
    if (n < 0) printf("#ERR put: bad base64 or beyond the image\n");
  } else if (!strcmp(c, "inst")) {
    cmd_inst(argc, argv);
  } else if (!strcmp(c, "call")) {
    cmd_call(argc, argv);
  } else if (!strcmp(c, "get")) {
    cmd_get(argc, argv);
  } else if (!strcmp(c, "bench")) {
    cmd_bench(argc, argv);
  } else if (!strcmp(c, "mem")) {
    cmd_mem(argc, argv);
  } else if (!strcmp(c, "wasi")) {
    cmd_wasi(argc, argv);
  } else if (!strcmp(c, "wasi-in")) {
    cmd_wasi_in(argc, argv);
  } else if (!strcmp(c, "wasi-root")) {
    struct stat st;
    if (argc < 3 || strlen(argv[2]) >= sizeof wasi_root || stat(argv[2], &st) || !S_ISDIR(st.st_mode))
      printf("#ERR w wasi-root: %s is not a directory\n", argc > 2 ? argv[2] : "(none)");
    else
      strcpy(wasi_root, argv[2]);
  } else if (!strcmp(c, "host")) {
    cmd_host(argc, argv);
  } else if (!strcmp(c, "load") && argc > 2) {
    FILE *f = fopen(argv[2], "rb");
    long n = -1;
    if (f && !fseek(f, 0, SEEK_END)) n = ftell(f);
    uint8_t *b = n > 0 && (uint32_t)n > up_cap ? heap_caps_realloc(up_buf, n, PS) : up_buf;
    if (!f || n <= 0 || !b) {
      printf("#ERR w load: %s: cannot read it\n", argv[2]);
    } else {
      up_buf = b;
      if ((uint32_t)n > up_cap) up_cap = n;
      fseek(f, 0, SEEK_SET);
      up_len = fread(up_buf, 1, n, f) == (size_t)n ? (uint32_t)n : 0;
      if (up_len) printf("#LOAD %" PRIu32 "\n", up_len);
      else printf("#ERR w load: %s: short read\n", argv[2]);
    }
    if (f) fclose(f);
  } else {
    printf("#ERR w: info|reset|up N|put OFF B64|inst REF...|call ID EXP HEX...|get ID EXP|bench ID EXP N W R|mem ID OFF LEN|wasi xHEX...|wasi-in HEX|wasi-root PATH|host NAME|load PATH\n");
  }
}

/* ------------------------------------------------------------------ the task on core 1 */
typedef struct {
  int argc;
  char **argv;
} wjob_t;
static StaticTask_t wtcb;
static StackType_t wstack[WSTACK_BYTES]; /* internal RAM (.bss) */
static QueueHandle_t wq;
static SemaphoreHandle_t wdone;

static void wtask(void *arg) {
  for (;;) {
    wjob_t j;
    if (xQueueReceive(wq, &j, portMAX_DELAY) != pdTRUE) continue;
    dispatch(j.argc, j.argv);
    xSemaphoreGive(wdone);
  }
}

void wasmrt_cmd(int argc, char **argv) {
  if (!wq) {
    printf("#ERR wasmrt is not initialized\n");
    return;
  }
  wjob_t j = {argc, argv};
  xQueueSend(wq, &j, portMAX_DELAY);
  xSemaphoreTake(wdone, portMAX_DELAY);
}

/* ------------------------------------------------------------------ boot */
#define CAPS (MMU_MEM_CAP_READ | MMU_MEM_CAP_WRITE | MMU_MEM_CAP_8BIT | MMU_MEM_CAP_32BIT)

/* the memory window: called by app_main after mmu_reserve and before anything calls esp_mmu_map (mmu_grow.c) */
void wasmrt_reserve(void) {
  size_t largest = 0;
  esp_mmu_map_get_max_consecutive_free_block_size(CAPS, MMU_TARGET_PSRAM0, &largest);
  /* leave 4 MiB of virtual space for what esp_mmu_map maps later (exec.c's page, the code arena, WAMR's arena) */
  size_t want = largest > (6u << 20) ? largest - (4u << 20) : 0;
  if (want > WINDOW_MAX) want = WINDOW_MAX;
  want &= ~(size_t)(PAGE - 1);
  const void *p = NULL;
  win_err = want ? esp_mmu_map_reserve_block_with_caps(want, CAPS, MMU_TARGET_PSRAM0, &p) : ESP_ERR_NO_MEM;
  if (win_err == ESP_OK) {
    win_base = (uint32_t)p;
    win_pages = want / PAGE;
  }
  printf("wasmrt: memory window %s: %u bytes at 0x%08" PRIx32 " (largest free block %u)\n", esp_err_to_name(win_err),
         (unsigned)want, win_base, (unsigned)largest);
}

static esp_err_t arena_init(void) {
  arena_back = heap_caps_aligned_alloc(PAGE, CODE_ARENA, MALLOC_CAP_SPIRAM);
  if (!arena_back) return ESP_ERR_NO_MEM;
  esp_paddr_t pa, pa_last;
  mmu_target_t t;
  if (esp_mmu_vaddr_to_paddr(arena_back, &pa, &t) != ESP_OK || t != MMU_TARGET_PSRAM0) return ESP_ERR_INVALID_STATE;
  if (esp_mmu_vaddr_to_paddr(arena_back + CODE_ARENA - PAGE, &pa_last, &t) != ESP_OK || pa_last != pa + CODE_ARENA - PAGE)
    return ESP_ERR_INVALID_SIZE; /* not physically contiguous */
  esp_err_t e = esp_cache_msync(arena_back, CODE_ARENA, ESP_CACHE_MSYNC_FLAG_DIR_C2M | ESP_CACHE_MSYNC_FLAG_INVALIDATE);
  if (e != ESP_OK) return e;
  void *alias = NULL;
  e = esp_mmu_map(pa, CODE_ARENA, MMU_TARGET_PSRAM0, CAPS, ESP_MMU_MMAP_FLAG_PADDR_SHARED, &alias);
  if (e != ESP_OK) return e;
  arena = alias;
  return ESP_OK;
}

void wasmrt_init(void) {
  wr_abi_hash = esp_rom_crc32_le(0, (const uint8_t *)ABI_ITEMS, strlen(ABI_ITEMS));
  cJSON_Hooks hooks = {cj_malloc, cj_free};
  cJSON_InitHooks(&hooks);
  arena_err = arena_init();
  wr_stack_limit = (uint32_t)wstack + STACK_RESERVE;
  wq = xQueueCreate(1, sizeof(wjob_t));
  wdone = xSemaphoreCreateBinary();
  xTaskCreateStaticPinnedToCore(wtask, "wasm", WSTACK_BYTES, NULL, 5, wstack, &wtcb, 1);
  reset_all();
  printf("wasmrt: code arena %s at %p (heap block %p); stack %p-%p, limit 0x%08" PRIx32 "; ABI hash 0x%08" PRIx32 "\n",
         esp_err_to_name(arena_err), arena, arena_back, wstack, wstack + WSTACK_BYTES, wr_stack_limit, wr_abi_hash);
}
