// wasi-host.c — runs a WASI command natively: a module compiled by apps/wasm's x86-64 backend into a shared object
// (ctkw_module_desc), linked with apps/wasm's runtime (libctkwasm). It provides the functions of
// wasi_snapshot_preview1 that ctk-c's C library imports, instantiates the module and calls its `_start`.
//
//   ctkc-wasi MODULE.so ARGV0 [ARG…]      the program's argv is ARGV0 ARG…; its environment is empty
//
// stdin, stdout and stderr are the process's. proc_exit ends the process with the program's code; a trap prints
// `wasm trap: MESSAGE` on stderr and exits with 134 (as the interpreter's and wazero's runners do), so that every
// engine reports the same outcome. Host functions check every pointer the module passes against its memory's size.
//
// Modelled on apps/wasm/src/native/host.c (the spec-test host): the same dlopen, descriptor and ctkw_* calls.

#define _GNU_SOURCE
#include "runtime.h"

#include <dlfcn.h>
#include <errno.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <time.h>
#include <unistd.h>

// WASI errno values (preview1)
enum { W_SUCCESS = 0, W_BADF = 8, W_FAULT = 21, W_INVAL = 28, W_IO = 29, W_NOSYS = 52, W_SPIPE = 70 };

static ctkw_instance *inst;
static int nargs;
static char **args;

/** the module's memory at [addr, addr + len), or null when that is out of bounds */
static uint8_t *mem(uint32_t addr, uint64_t len) {
  ctkw_memory *m = inst ? inst->memory : 0;
  if (!m || (uint64_t)addr + len > m->size) return 0;
  return m->base + addr;
}

static int put32(uint32_t addr, uint32_t v) {
  uint8_t *p = mem(addr, 4);
  if (!p) return 0;
  memcpy(p, &v, 4);
  return 1;
}

static int get32(uint32_t addr, uint32_t *v) {
  uint8_t *p = mem(addr, 4);
  if (!p) return 0;
  memcpy(v, p, 4);
  return 1;
}

// ------------------------------------------------------------------ the functions
static int32_t args_sizes_get(uint32_t pcount, uint32_t psize) {
  uint32_t size = 0;
  for (int i = 0; i < nargs; i++) size += (uint32_t)strlen(args[i]) + 1;
  return put32(pcount, (uint32_t)nargs) && put32(psize, size) ? W_SUCCESS : W_FAULT;
}

static int32_t args_get(uint32_t pv, uint32_t pbuf) {
  for (int i = 0; i < nargs; i++) {
    size_t n = strlen(args[i]) + 1;
    uint8_t *d = mem(pbuf, n);
    if (!d || !put32(pv + 4 * (uint32_t)i, pbuf)) return W_FAULT;
    memcpy(d, args[i], n);
    pbuf += (uint32_t)n;
  }
  return W_SUCCESS;
}

static int32_t environ_sizes_get(uint32_t pcount, uint32_t psize) {
  return put32(pcount, 0) && put32(psize, 0) ? W_SUCCESS : W_FAULT;
}

static int32_t environ_get(uint32_t pv, uint32_t pbuf) {
  (void)pv;
  (void)pbuf;
  return W_SUCCESS;
}

/** fd_write and fd_read: the iovecs ({buf, len}, 8 bytes each) moved through write(2) and read(2) */
static int32_t fd_write(uint32_t fd, uint32_t iovs, uint32_t n, uint32_t pwritten) {
  if (fd != 1 && fd != 2) return W_BADF;
  uint32_t total = 0;
  for (uint32_t i = 0; i < n; i++) {
    uint32_t buf, len;
    if (!get32(iovs + 8 * i, &buf) || !get32(iovs + 8 * i + 4, &len)) return W_FAULT;
    uint8_t *p = mem(buf, len);
    if (!p) return W_FAULT;
    for (uint32_t done = 0; done < len;) {
      ssize_t w = write((int)fd, p + done, len - done);
      if (w < 0) {
        if (errno == EINTR) continue;
        return W_IO;
      }
      done += (uint32_t)w;
    }
    total += len;
  }
  return put32(pwritten, total) ? W_SUCCESS : W_FAULT;
}

static int32_t fd_read(uint32_t fd, uint32_t iovs, uint32_t n, uint32_t pread) {
  if (fd != 0) return W_BADF;
  uint32_t total = 0;
  for (uint32_t i = 0; i < n; i++) {
    uint32_t buf, len;
    if (!get32(iovs + 8 * i, &buf) || !get32(iovs + 8 * i + 4, &len)) return W_FAULT;
    uint8_t *p = mem(buf, len);
    if (!p) return W_FAULT;
    ssize_t r;
    do r = read(0, p, len);
    while (r < 0 && errno == EINTR);
    if (r < 0) return W_IO;
    total += (uint32_t)r;
    if ((uint32_t)r < len) break; // a short read: what there is now
  }
  return put32(pread, total) ? W_SUCCESS : W_FAULT;
}

static int32_t fd_close(uint32_t fd) { return fd <= 2 ? W_SUCCESS : W_BADF; }

static int32_t fd_seek(uint32_t fd, int64_t off, uint32_t whence, uint32_t pnew) {
  (void)off;
  (void)whence;
  (void)pnew;
  return fd <= 2 ? W_SPIPE : W_BADF;
}

static int32_t fd_fdstat_get(uint32_t fd, uint32_t p) {
  if (fd > 2) return W_BADF;
  uint8_t *d = mem(p, 24);
  if (!d) return W_FAULT;
  memset(d, 0, 24);
  d[0] = 2; // character device
  uint64_t all = 0xffffffffu;
  memcpy(d + 8, &all, 8);
  memcpy(d + 16, &all, 8);
  return W_SUCCESS;
}

static void proc_exit(uint32_t code) { _exit((int)code); }

static int32_t clock_time_get(uint32_t id, uint64_t precision, uint32_t p) {
  (void)precision;
  clockid_t c = id == 0 ? CLOCK_REALTIME : id == 1 ? CLOCK_MONOTONIC : id == 2 ? CLOCK_PROCESS_CPUTIME_ID : CLOCK_THREAD_CPUTIME_ID;
  struct timespec ts;
  if (id > 3) return W_INVAL;
  if (clock_gettime(c, &ts)) return W_INVAL;
  uint64_t ns = (uint64_t)ts.tv_sec * 1000000000u + (uint64_t)ts.tv_nsec;
  uint8_t *d = mem(p, 8);
  if (!d) return W_FAULT;
  memcpy(d, &ns, 8);
  return W_SUCCESS;
}

/** deterministic, as in the interpreter's host (src/wasi.ts): programs must not depend on it */
static int32_t random_get(uint32_t p, uint32_t len) {
  uint8_t *d = mem(p, len);
  if (!d) return W_FAULT;
  uint32_t x = 0x9e3779b9u;
  for (uint32_t i = 0; i < len; i++) {
    x ^= x << 13;
    x ^= x >> 17;
    x ^= x << 5;
    d[i] = (uint8_t)x;
  }
  return W_SUCCESS;
}

static int32_t sched_yield_(void) { return W_SUCCESS; }

// ------------------------------------------------------------------ the module wasi_snapshot_preview1
static const uint8_t I32 = CTKW_I32;
static const uint8_t P_II[] = {CTKW_I32, CTKW_I32}, P_IIII[] = {CTKW_I32, CTKW_I32, CTKW_I32, CTKW_I32},
                     P_ILII[] = {CTKW_I32, CTKW_I64, CTKW_I32, CTKW_I32}, P_ILI[] = {CTKW_I32, CTKW_I64, CTKW_I32},
                     NONE[] = {0};

typedef struct {
  const char *name;
  void *code;
  ctkw_type type;
  ctkw_func func;
} host_func;

static host_func wasi[] = {
    {"args_sizes_get", (void *)args_sizes_get, {2, 1, P_II, &I32}},
    {"args_get", (void *)args_get, {2, 1, P_II, &I32}},
    {"environ_sizes_get", (void *)environ_sizes_get, {2, 1, P_II, &I32}},
    {"environ_get", (void *)environ_get, {2, 1, P_II, &I32}},
    {"fd_write", (void *)fd_write, {4, 1, P_IIII, &I32}},
    {"fd_read", (void *)fd_read, {4, 1, P_IIII, &I32}},
    {"fd_close", (void *)fd_close, {1, 1, &I32, &I32}},
    {"fd_seek", (void *)fd_seek, {4, 1, P_ILII, &I32}},
    {"fd_fdstat_get", (void *)fd_fdstat_get, {2, 1, P_II, &I32}},
    {"proc_exit", (void *)proc_exit, {1, 0, &I32, NONE}},
    {"clock_time_get", (void *)clock_time_get, {3, 1, P_ILI, &I32}},
    {"random_get", (void *)random_get, {2, 1, P_II, &I32}},
    {"sched_yield", (void *)sched_yield_, {0, 1, NONE, &I32}},
};

static ctkw_func *lookup(const ctkw_import *im) {
  static const char W[] = "wasi_snapshot_preview1";
  if (im->kind != CTKW_FUNC || im->module_len != sizeof W - 1 || memcmp(im->module, W, sizeof W - 1)) return 0;
  for (size_t i = 0; i < sizeof wasi / sizeof *wasi; i++) {
    host_func *h = &wasi[i];
    if (im->name_len == strlen(h->name) && !memcmp(im->name, h->name, im->name_len)) return &h->func;
  }
  return 0;
}

int main(int argc, char **argv) {
  if (argc < 3) {
    fprintf(stderr, "usage: %s MODULE.so ARGV0 [ARG…]\n", argv[0]);
    return 2;
  }
  nargs = argc - 2;
  args = argv + 2;
  for (size_t i = 0; i < sizeof wasi / sizeof *wasi; i++) {
    host_func *h = &wasi[i];
    h->func.code = h->code;
    h->func.type = &h->type;
    h->func.typeid = ctkw_type_id(&h->type);
  }
  void *so = dlopen(argv[1], RTLD_NOW | RTLD_LOCAL);
  if (!so) {
    fprintf(stderr, "ctkc-wasi: dlopen: %s\n", dlerror());
    return 2;
  }
  const ctkw_module *m = dlsym(so, "ctkw_module_desc");
  if (!m) {
    fprintf(stderr, "ctkc-wasi: no ctkw_module_desc in %s\n", argv[1]);
    return 2;
  }
  ctkw_extern *imports = calloc(m->nimports + 1, sizeof *imports);
  for (uint64_t i = 0; i < m->nimports; i++) {
    ctkw_func *f = lookup(&m->imports[i]);
    if (!f) {
      fprintf(stderr, "ctkc-wasi: unknown import %.*s.%.*s\n", (int)m->imports[i].module_len, m->imports[i].module,
              (int)m->imports[i].name_len, m->imports[i].name);
      return 2;
    }
    imports[i].kind = CTKW_FUNC;
    imports[i].ptr = f;
  }
  char err[512];
  int r = ctkw_instantiate(m, imports, &inst, err, sizeof err);
  free(imports);
  if (r != CTKW_OK) {
    fprintf(stderr, "ctkc-wasi: instantiation failed: %s\n", err);
    return r == CTKW_TRAPPED ? 134 : 2;
  }
  ctkw_extern start;
  if (!ctkw_export(inst, "_start", 6, &start) || start.kind != CTKW_FUNC) {
    fprintf(stderr, "ctkc-wasi: the module exports no function _start\n");
    return 2;
  }
  uint64_t slots[1] = {0};
  int code = ctkw_call(start.ptr, slots);
  if (code) {
    fprintf(stderr, "wasm trap: %s\n", ctkw_trap_message(code));
    return 134;
  }
  return 0; // _start returned without proc_exit: as wasmtime and wazero, exit 0
}
