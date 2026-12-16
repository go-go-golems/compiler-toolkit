// host.c — the native spec-test host: loads compiled modules (.so files), links their imports against the spectest
// module and against registered instances, and runs the commands of one spec script, read from stdin, one per line.
// Names are 'x' and their bytes in hex (they may hold any bytes, or none); values are u64 bit patterns in hex, a v128
// one token of 32 hex digits (byte 15 first: the 128-bit little-endian number).
//
//   instantiate <id> <path.so>          → ok | link <msg> | trap <code> <msg> | exception | error <msg>
//   register <id> <hexname>             → ok
//   invoke <id> <hexfield> <bits>…      → ok <bits>… | trap <code> <msg> | exception | error <msg>
//   get <id> <hexfield>                 → ok <bits> | error <msg>
//   snapshot <id> <offset> <length>    → ok <hex bytes> | error <msg> (decimal range, at most one page per reply)
//   exnstats                            → ok <retained> <peak>: the runtime's retained exception records (tests)
//
// A crash of the host (a fault outside compiled code) ends the script: the commands not answered fail.

#define _GNU_SOURCE
#include "runtime.h"

#include <dlfcn.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

#define MAX_INST 4096
static ctkw_instance *instances[MAX_INST];

typedef struct {
  char *name;
  size_t len;
  ctkw_instance *inst; // null: the spectest module
} reg_entry;
static reg_entry registry[MAX_INST];
static size_t nregistry;

// ------------------------------------------------------------------ the spectest module
static void nop(void) {}
static void nop_array(uint64_t *slots) { (void)slots; }

static uint64_t g_i32 = 666, g_i64 = 666, g_f32 = 0x4426a666, g_f64 = 0x4084d4cccccccccdull;
static ctkw_global spec_globals[4] = {
    {&g_i32, CTKW_I32, 0}, {&g_i64, CTKW_I64, 0}, {&g_f32, CTKW_F32, 0}, {&g_f64, CTKW_F64, 0}};
static ctkw_table *spec_table;
static ctkw_memory *spec_memory;

static const uint8_t P_I32[] = {CTKW_I32}, P_I64[] = {CTKW_I64}, P_F32[] = {CTKW_F32}, P_F64[] = {CTKW_F64},
                     P_I32_F32[] = {CTKW_I32, CTKW_F32}, P_F64_F64[] = {CTKW_F64, CTKW_F64}, NONE[] = {0};
static ctkw_type spec_types[7] = {
    {0, 0, NONE, NONE}, {1, 0, P_I32, NONE}, {1, 0, P_I64, NONE}, {1, 0, P_F32, NONE},
    {1, 0, P_F64, NONE}, {2, 0, P_I32_F32, NONE}, {2, 0, P_F64_F64, NONE}};
static const char *const spec_funcs[7] = {"print", "print_i32", "print_i64", "print_f32", "print_f64", "print_i32_f32", "print_f64_f64"};
static ctkw_func spec_func[7];

static void spectest_init(void) {
  spec_table = ctkw_table_new(CTKW_FUNCREF, 10, 20);
  spec_memory = ctkw_memory_new(1, 2, 1);
  for (int i = 0; i < 7; i++) {
    spec_func[i].code = (void *)nop;
    spec_func[i].array = nop_array;
    spec_func[i].type = &spec_types[i];
    spec_func[i].typeid = ctkw_type_id(&spec_types[i]);
  }
}

static int spectest_export(const char *name, size_t len, ctkw_extern *out) {
#define IS(s) (len == strlen(s) && !memcmp(name, s, len))
  static const char *const globals[4] = {"global_i32", "global_i64", "global_f32", "global_f64"};
  for (int i = 0; i < 4; i++)
    if (IS(globals[i])) {
      out->kind = CTKW_GLOBAL;
      out->ptr = &spec_globals[i];
      return 1;
    }
  for (int i = 0; i < 7; i++)
    if (IS(spec_funcs[i])) {
      out->kind = CTKW_FUNC;
      out->ptr = &spec_func[i];
      return 1;
    }
  if (IS("table")) {
    out->kind = CTKW_TABLE;
    out->ptr = spec_table;
    return 1;
  }
  if (IS("memory")) {
    out->kind = CTKW_MEMORY;
    out->ptr = spec_memory;
    return 1;
  }
  return 0;
#undef IS
}

// ------------------------------------------------------------------ commands
/** a name as 'x' and its bytes in hex (so that an empty name is a token too) */
static size_t unhex(const char *h, char *out) {
  size_t n = 0;
  if (*h == 'x') h++;
  for (; h[0] && h[1]; h += 2) {
    unsigned v;
    sscanf(h, "%2x", &v);
    out[n++] = (char)v;
  }
  out[n] = 0;
  return n;
}

static int lookup(const char *mod, size_t mlen, const char *name, size_t nlen, ctkw_extern *out) {
  for (size_t i = nregistry; i-- > 0;) {
    reg_entry *r = &registry[i];
    if (r->len != mlen || memcmp(r->name, mod, mlen)) continue;
    return r->inst ? ctkw_export(r->inst, name, nlen, out) : spectest_export(name, nlen, out);
  }
  return 0;
}

static void instantiate(int id, const char *path) {
  void *h = dlopen(path, RTLD_NOW | RTLD_LOCAL);
  if (!h) {
    printf("error dlopen: %s\n", dlerror());
    return;
  }
  const ctkw_module *m = dlsym(h, "ctkw_module_desc");
  if (!m) {
    printf("error no ctkw_module_desc in %s\n", path);
    return;
  }
  ctkw_extern *imports = calloc(m->nimports + 1, sizeof *imports);
  for (uint64_t i = 0; i < m->nimports; i++) {
    const ctkw_import *im = &m->imports[i];
    if (!lookup(im->module, im->module_len, im->name, im->name_len, &imports[i])) imports[i].ptr = 0;
  }
  ctkw_instance *in = 0;
  char err[512];
  int r = ctkw_instantiate(m, imports, &in, err, sizeof err);
  free(imports);
  if (r == CTKW_OK) {
    instances[id] = in;
    printf("ok\n");
  } else if (r == CTKW_LINK_ERROR)
    printf("link %s\n", err);
  else if (r == CTKW_TRAPPED)
    printf("trap 0 %s\n", err);
  else if (r == CTKW_EXCEPTION)
    printf("exception\n");
  else
    printf("error %s\n", err);
}

/** a v128 token (up to 32 hex digits) into two slots, the low 8 bytes first */
static void parse128(const char *tok, uint64_t *out) {
  size_t len = strlen(tok), split = len > 16 ? len - 16 : 0;
  char hi[17] = {0};
  memcpy(hi, tok, split < 16 ? split : 16);
  out[0] = strtoull(tok + split, 0, 16);
  out[1] = split ? strtoull(hi, 0, 16) : 0;
}

static void invoke(int id, const char *hexfield, char *rest) {
  ctkw_instance *in = instances[id];
  char field[4096];
  size_t len = unhex(hexfield, field);
  ctkw_extern ex;
  if (!in || !ctkw_export(in, field, len, &ex) || ex.kind != CTKW_FUNC) {
    printf("error no exported function\n");
    return;
  }
  ctkw_func *f = ex.ptr;
  // the array entry's slots: one per value, two per v128 (abi: the array entry)
  uint64_t slots[512] = {0};
  size_t n = 0, k = 0;
  for (char *tok = strtok(rest, " \n"); tok && k < 510; tok = strtok(0, " \n")) {
    if (n < f->type->nparams && f->type->params[n] == CTKW_V128) {
      parse128(tok, &slots[k]);
      k += 2;
    } else
      slots[k++] = strtoull(tok, 0, 16);
    n++;
  }
  if (n != f->type->nparams) {
    printf("error %zu arguments for %llu parameters\n", n, (unsigned long long)f->type->nparams);
    return;
  }
  int code = ctkw_call(f, slots);
  if (code == CTKW_UNCAUGHT) {
    printf("exception\n");
    return;
  }
  if (code) {
    printf("trap %d %s\n", code, ctkw_trap_message(code));
    return;
  }
  printf("ok");
  k = 0;
  for (uint64_t i = 0; i < f->type->nresults; i++)
    if (f->type->results[i] == CTKW_V128) {
      printf(" %016llx%016llx", (unsigned long long)slots[k + 1], (unsigned long long)slots[k]);
      k += 2;
    } else
      printf(" %llx", (unsigned long long)slots[k++]);
  printf("\n");
}

static void get(int id, const char *hexfield) {
  ctkw_instance *in = instances[id];
  char field[4096];
  size_t len = unhex(hexfield, field);
  ctkw_extern ex;
  if (!in || !ctkw_export(in, field, len, &ex) || ex.kind != CTKW_GLOBAL) {
    printf("error no exported global\n");
    return;
  }
  ctkw_global *g = ex.ptr;
  if (g->type == CTKW_V128)
    printf("ok %016llx%016llx\n", (unsigned long long)g->ptr[1], (unsigned long long)g->ptr[0]);
  else
    printf("ok %llx\n", (unsigned long long)*g->ptr);
}

// Check the complete remaining range on every request. The first reply lets
// a caller allocate the destination only after the host has validated it.
// Limiting each line to one page keeps temporary storage independent of the
// requested size. The instance cannot run another call during the copy.
static void snapshot(const char *args) {
  uint64_t fields[3];
  for (int i = 0; i < 3; i++) {
    char *end;
    fields[i] = strtoull(args, &end, 10);
    if (*args < '0' || *args > '9' || *end != (i == 2 ? '\n' : ' ')) {
      puts("error invalid snapshot request");
      return;
    }
    args = end + 1;
  }
  // An overflowing strtoull yields UINT64_MAX, outside either valid range.
  uint64_t id = fields[0], offset = fields[1], length = fields[2];
  ctkw_instance *in = id < MAX_INST ? instances[id] : NULL;
  ctkw_memory *mem = NULL;
  if (in) {
    for (uint64_t i = 0; i < in->mod->nexports; i++) {
      const ctkw_export_desc *ex = &in->mod->exports[i];
      if (ex->kind == CTKW_MEMORY && ex->index == 0) {
        mem = in->memory;
        break;
      }
    }
  }
  if (!mem) {
    puts("error no exported memory");
    return;
  }
  if (offset > mem->size || length > mem->size - offset) {
    puts("error snapshot outside native memory");
    return;
  }
  static const char digits[] = "0123456789abcdef";
  static char bytes[2 * CTKW_PAGE];
  size_t n = length < CTKW_PAGE ? length : CTKW_PAGE;
  for (size_t i = 0; i < n; i++) {
    uint8_t v = mem->base[offset + i];
    bytes[2 * i] = digits[v >> 4];
    bytes[2 * i + 1] = digits[v & 15];
  }
  printf("ok ");
  fwrite(bytes, 1, 2 * n, stdout);
  putchar('\n');
}

int main(void) {
  spectest_init();
  registry[nregistry].name = "spectest";
  registry[nregistry].len = 8;
  registry[nregistry++].inst = 0;
  static char line[1 << 20];
  while (fgets(line, sizeof line, stdin)) {
    char cmd[32], a[4096];
    int id, off = 0;
    if (!strcmp(line, "exnstats\n")) {
      uint64_t retained, peak;
      ctkw_exn_stats(&retained, &peak);
      printf("ok %llu %llu\n", (unsigned long long)retained, (unsigned long long)peak);
    } else if (!strncmp(line, "snapshot ", 9)) {
      snapshot(line + 9);
    } else if (sscanf(line, "%31s %d %4095s %n", cmd, &id, a, &off) < 3 || id < 0 || id >= MAX_INST) {
      printf("error bad command\n");
    } else if (!strcmp(cmd, "instantiate"))
      instantiate(id, a);
    else if (!strcmp(cmd, "register")) {
      if (nregistry < MAX_INST && instances[id]) {
        char *name = malloc(strlen(a) / 2 + 1);
        registry[nregistry].len = unhex(a, name);
        registry[nregistry].name = name;
        registry[nregistry++].inst = instances[id];
        printf("ok\n");
      } else
        printf("error no instance %d\n", id);
    } else if (!strcmp(cmd, "invoke"))
      invoke(id, a, line + off);
    else if (!strcmp(cmd, "get"))
      get(id, a);
    else
      printf("error unknown command %s\n", cmd);
    fflush(stdout);
  }
  return 0;
}
