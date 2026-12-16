// runtime.h — the native runtime of apps/wasm's compiled modules (x86-64 Linux), and the ABI between the runtime and
// compiled code. The layout of the module descriptor, the context, the function object and the table must match
// packages/backend's src/abi.ts and src/x64/module.ts; the reference document of ticket CTK-006 describes them in prose
// ("The native runtime ABI"). Every descriptor field is 8 bytes.

#ifndef CTKW_RUNTIME_H
#define CTKW_RUNTIME_H

#include <stddef.h>
#include <stdint.h>

#define CTKW_ABI_VERSION 4
#define CTKW_PAGE 65536ull

/* Byte offsets in the context header, shared with packages/backend/src/abi.ts. */
#define CTX_MEMBASE 0
#define CTX_MEMSIZE 8
#define CTX_MEMORY 16
#define CTX_INSTANCE 24

enum { CTKW_FUNC = 0, CTKW_TABLE = 1, CTKW_MEMORY = 2, CTKW_GLOBAL = 3, CTKW_TAG = 4 };
enum {
  CTKW_TRAP_UNREACHABLE = 1,
  CTKW_TRAP_DIV_BY_ZERO = 2,
  CTKW_TRAP_OVERFLOW = 3,
  CTKW_TRAP_INVALID_CONVERSION = 4,
  CTKW_TRAP_MEMORY_OOB = 5,
  CTKW_TRAP_UNDEFINED_ELEMENT = 6,
  CTKW_TRAP_UNINITIALIZED_ELEMENT = 7,
  CTKW_TRAP_INDIRECT_TYPE = 8,
  CTKW_TRAP_STACK = 9,
  CTKW_TRAP_TABLE_OOB = 10,
  CTKW_TRAP_NULL_EXCEPTION = 11,
  CTKW_TRAP_ALLOCATION = 12,
};
/** value type codes, as in the binary format */
enum { CTKW_I32 = 0x7f, CTKW_I64 = 0x7e, CTKW_F32 = 0x7d, CTKW_F64 = 0x7c, CTKW_V128 = 0x7b, CTKW_FUNCREF = 0x70, CTKW_EXTERNREF = 0x6f, CTKW_EXNREF = 0x69 };
/** constant expression opcodes; CTKW_C_V128's value is the address of the constant's 16 bytes */
enum { CTKW_C_I32 = 0x41, CTKW_C_I64 = 0x42, CTKW_C_F32 = 0x43, CTKW_C_F64 = 0x44, CTKW_C_REF_NULL = 0xd0, CTKW_C_REF_FUNC = 0xd2, CTKW_C_GLOBAL_GET = 0x23, CTKW_C_V128 = 0xfd };

// ------------------------------------------------------------------ the descriptor (static data of a compiled module)
/** the descriptor's feature bits. CTKW_F_NOTHROW_IMPORTS: the module was compiled for imports that cannot throw (apps/wasm's
 * `importsThrow: false`): its code tests for a pending exception only where its own throws can reach, so the runtime
 * links only host functions to it (a ctkw_func with no `inst`), which cannot throw */
enum { CTKW_F_BULK_MEMORY = 1, CTKW_F_C_EXPORTS = 2, CTKW_F_NOTHROW_IMPORTS = 4 };
typedef struct { uint64_t op, value; } ctkw_const;
typedef struct { uint64_t nparams, nresults; const uint8_t *params, *results; const char *canonical; } ctkw_type;
typedef struct {
  uint64_t module_len;
  const char *module;
  uint64_t name_len;
  const char *name;
  uint64_t kind;
  uint64_t a, b, c; // func: a = type index; table: a = elem type, b = min, c = max; memory: b = min, c = max; global: a = type, b = mutable
} ctkw_import;
typedef struct { uint64_t name_len; const char *name; uint64_t kind, index; } ctkw_export_desc;
typedef struct { uint64_t elem, min, max; } ctkw_tabledecl;
typedef struct { uint64_t type, mutable_; ctkw_const init; } ctkw_globaldecl;
typedef struct { uint64_t mode, table; ctkw_const offset; uint64_t count; const ctkw_const *items; uint64_t elemtype; } ctkw_elemseg;
typedef struct { uint64_t mode, memory; ctkw_const offset; uint64_t len; const uint8_t *bytes; } ctkw_dataseg;

typedef struct ctkw_module {
  uint64_t abi_version;
  uint64_t ctx_size;
  uint8_t *ctx;
  uint64_t ntypes;
  const ctkw_type *types;
  uint64_t nimports;
  const ctkw_import *imports;
  uint64_t nfuncs; // defined
  void *const *code;
  const uint64_t *functype;
  void (*const *array)(uint64_t *);
  uint64_t ntables; // defined
  const ctkw_tabledecl *tables;
  uint64_t nmems; // defined (0 or 1)
  uint64_t mem_min, mem_max;
  uint64_t nglobals; // defined
  const ctkw_globaldecl *globals;
  uint64_t nexports;
  const ctkw_export_desc *exports;
  uint64_t nelems;
  const ctkw_elemseg *elems;
  uint64_t ndatas;
  const ctkw_dataseg *datas;
  int64_t start;
  uint64_t features; // bit 0: bulk memory instantiation, bit 1: raw C exports, bit 2: imports must not throw (CTKW_F_*)
  uint64_t off_import_funcs, off_tables, off_globals, off_typeids, off_funcobjs;
  void *text_start, *text_end;
  uint64_t nimport_funcs, nimport_tables, nimport_mems, nimport_globals;
  const char *name;
  uint64_t ntags;
  const uint64_t *tag_types;
  uint64_t nimport_tags;
} ctkw_module;

// ------------------------------------------------------------------ runtime objects
struct ctkw_instance;
/** a function: what import slots, table elements and funcrefs point to (48 bytes, abi.ts FUNC) */
typedef struct ctkw_func {
  void *code;       // internal calling convention (SysV + r15 = membase + results in memory when more than one)
  uint8_t *membase; // what r15 must hold
  uint64_t typeid;  // canonical, process-wide
  void (*array)(uint64_t *slots);
  struct ctkw_instance *inst;
  const ctkw_type *type;
} ctkw_func;

typedef struct ctkw_table {
  uint64_t *elems; // ctkw_func* for funcref; host value + 1 for externref; 0 is null
  uint32_t size, max;
  uint64_t elemtype;
  uint32_t cap;
} ctkw_table;

typedef struct ctkw_memory {
  uint8_t *base; // 8 GiB reserved
  uint64_t size; // bytes
  uint64_t max_pages;
  int has_max;
  uint64_t **mirrors; // the memsize slots of the contexts that use this memory
  size_t nmirrors;
} ctkw_memory;

/** a global: ptr points to its value, 8 bytes (i32 and f32 in the low half), or 16 for a v128 (16-byte aligned) */
typedef struct ctkw_global {
  uint64_t *ptr;
  uint64_t type, mutable_;
} ctkw_global;

typedef struct { uint64_t typeid; const ctkw_type *type; } ctkw_tag;
typedef struct ctkw_exception ctkw_exception;
typedef struct { int kind; void *ptr; } ctkw_extern;

typedef struct ctkw_instance {
  const ctkw_module *mod;
  uint8_t *ctx;
  ctkw_memory *memory;
  ctkw_table **tables; // the table index space
  ctkw_global *globals; // the global index space
  ctkw_tag **tags;
  ctkw_func **funcs;    // the function index space
  uint64_t **elem_refs;
  uint64_t *elem_len;
  int *data_dropped;
  struct ctkw_instance *next;
} ctkw_instance;

// ------------------------------------------------------------------ the API for hosts
enum { CTKW_OK = 0, CTKW_LINK_ERROR = 1, CTKW_TRAPPED = 2, CTKW_ERROR = 3, CTKW_EXCEPTION = 4 };
int ctkw_instantiate(const ctkw_module *m, const ctkw_extern *imports, ctkw_instance **out, char *err, size_t errlen);
int ctkw_export(ctkw_instance *inst, const char *name, size_t len, ctkw_extern *out);
/** call f with arguments in slots (results written back); returns 0, CTKW_UNCAUGHT, or a trap code */
enum { CTKW_UNCAUGHT = -1 };
int ctkw_call(ctkw_func *f, uint64_t *slots);
const char *ctkw_trap_message(int code);
uint64_t ctkw_type_id(const ctkw_type *t);
ctkw_memory *ctkw_memory_new(uint64_t min, uint64_t max, int has_max);
ctkw_table *ctkw_table_new(uint64_t elemtype, uint32_t min, uint32_t max);
/** instantiate a module that imports nothing; the benchmark driver's bench_init jumps here */
int ctkw_init_standalone(const ctkw_module *m);

// ------------------------------------------------------------------ called by compiled code (SysV)
void ctkw_trap(int code) __attribute__((noreturn));
int32_t ctkw_memory_grow(uint8_t *ctx, uint32_t n);
void ctkw_memory_fill(uint8_t *ctx, uint32_t d, uint32_t val, uint32_t n);
void ctkw_memory_copy(uint8_t *ctx, uint32_t d, uint32_t s, uint32_t n);
void ctkw_memory_init(uint8_t *ctx, uint32_t seg, uint32_t d, uint32_t s, uint32_t n);
void ctkw_data_drop(uint8_t *ctx, uint32_t seg);
uint64_t ctkw_table_get(uint8_t *ctx, uint32_t t, uint32_t i);
void ctkw_table_set(uint8_t *ctx, uint32_t t, uint32_t i, uint64_t r);
uint32_t ctkw_table_size(uint8_t *ctx, uint32_t t);
int32_t ctkw_table_grow(uint8_t *ctx, uint32_t t, uint64_t r, uint32_t n);
void ctkw_table_fill(uint8_t *ctx, uint32_t t, uint32_t i, uint64_t r, uint32_t n);
void ctkw_table_copy(uint8_t *ctx, uint32_t dst, uint32_t src, uint32_t d, uint32_t s, uint32_t n);
void ctkw_table_init(uint8_t *ctx, uint32_t t, uint32_t seg, uint32_t d, uint32_t s, uint32_t n);
void ctkw_elem_drop(uint8_t *ctx, uint32_t seg);
ctkw_exception *ctkw_exn_new(uint8_t *ctx, uint32_t tag);
ctkw_exception *ctkw_exn_pending(uint8_t *ctx);
void ctkw_exn_raise(uint8_t *ctx, ctkw_exception *exception);
void ctkw_exn_clear(uint8_t *ctx, uint32_t retain);
uint32_t ctkw_exn_match(uint8_t *ctx, ctkw_exception *exception, uint32_t tag);
typedef void (*ctkw_tail_adapter)(uint64_t *slots, const ctkw_func *func);
uint64_t *ctkw_tail_direct(uint8_t *ctx, uint32_t func, ctkw_tail_adapter adapter);
uint64_t *ctkw_tail_indirect(uint8_t *ctx, uint32_t table, uint32_t sig, uint32_t index, ctkw_tail_adapter adapter);
void ctkw_tail_invoke(ctkw_func *func, uint64_t *slots);
/** this thread's retained exception records (references compiled code may hold) now, and at most so far */
void ctkw_exn_stats(uint64_t *retained, uint64_t *peak);

#endif
