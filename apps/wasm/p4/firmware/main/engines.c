/* engines.c — the `engine` command of the engines build (P4_ENGINES): phase 0's benchmark modules on WAMR (AOT and
 * fast interpreter) and wasm3, timed as bench.c times the native code.
 *
 *   engine list                          the embedded modules and their sizes
 *   engine ENGINE NAME N [W [R]]         ENGINE is wamr-aot, wamr-interp or wasm3: load NAME's module, instantiate it,
 *                                        call bench_run(N) W times untimed, then R times timed (mcycle), on core 1
 *
 * The modules are embedded in the firmware (main/CMakeLists.txt): NAME.wasm as built by `p4.ts wasm-build` with phase
 * 0's flags, and NAME.aot, wamrc's output for it. Each is copied to a PSRAM buffer before loading, because WAMR and
 * wasm3 may write into the buffer they load from.
 *
 * Memory. Every linear memory is in PSRAM: WAMR runs with our allocator (Alloc_With_Allocator, built with
 * WASM_MEM_ALLOC_WITH_USAGE=1), which puts Alloc_For_LinearMemory in PSRAM (16-byte aligned) and everything else in
 * plain malloc, whose ESP-IDF policy (CONFIG_SPIRAM_MALLOC_ALWAYSINTERNAL=4096) puts blocks above 4 KB in PSRAM and
 * smaller ones in internal RAM. wasm3 allocates everything with malloc, so the same policy applies to it, linear
 * memory included (always above 4 KB). Each engine's own stack (WAMR's exec env, wasm3's runtime stack) is 64 KB, so
 * it is in PSRAM too.
 *
 * Threads. WAMR's ESP-IDF port calls pthread_self() when it calls into a module (wasm_exec_env_set_thread_info), and
 * ESP-IDF's pthread_self() asserts in a task that pthread did not create. So each `engine` command runs on a pthread
 * pinned to core 1 (64 KB of internal stack, priority 5, as the worker task), created and joined per command; the
 * worker task stays idle meanwhile.
 *
 * Executable memory for WAMR's AOT code. WAMR's ESP-IDF port asks heap_caps_malloc for MALLOC_CAP_EXEC, which the P4
 * does not offer with CONFIG_ESP_SYSTEM_PMP_IDRAM_SPLIT (gb-riscv32's sdkconfig, kept). Instead of changing WAMR or
 * the memory protection, the link wraps three of WAMR's platform functions (-Wl,--wrap): os_mmap with MMAP_PROT_EXEC
 * allocates from a 1 MB arena of PSRAM mapped a second time with esp_mmu_map (exec.c's code page, larger: no PMP
 * entry covers the alias, so it is executable); os_munmap returns arena blocks; os_icache_flush, empty in WAMR's port,
 * writes the data caches back and invalidates the instruction caches over the arena, then fence.i. So AOT code runs
 * from PSRAM through the caches, as the native code (XIP) and our compiler's code will.
 */
#include <inttypes.h>
#include <stdbool.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

#include "esp_cache.h"
#include "esp_cpu.h"
#include "esp_err.h"
#include "esp_heap_caps.h"
#include "esp_mmu_map.h"
#include "esp_pthread.h"
#include "esp_timer.h"
#include <pthread.h>
#include "p4.h"
#include "platform_api_vmcore.h"
#include "wasm3.h"
#include "wasm_export.h"

/* ------------------------------------------------------------------ the embedded modules */
#define MODS(X)                                                                                                       \
  X(fib) X(sieve) X(matmul) X(nbody) X(mandelbrot) X(fannkuch) X(sha256) X(chacha20) X(crc32) X(quicksort)            \
  X(xorshift64) X(jacobi2d) X(binary_trees)
#define DECL(n)                                                                                                       \
  extern const uint8_t _binary_##n##_wasm_start[], _binary_##n##_wasm_end[], _binary_##n##_aot_start[],              \
      _binary_##n##_aot_end[];
MODS(DECL)
typedef struct {
  const char *name;
  const uint8_t *wasm, *wasm_end, *aot, *aot_end;
} mod_t;
#define ROW(n) {#n, _binary_##n##_wasm_start, _binary_##n##_wasm_end, _binary_##n##_aot_start, _binary_##n##_aot_end},
static const mod_t mods[] = {MODS(ROW)};
#define NMODS (sizeof mods / sizeof mods[0])

/* ------------------------------------------------------------------ executable arena for WAMR's AOT code */
#define XA_BYTES 0x100000u
static uint8_t *xa_back, *xa_base;
static size_t xa_top, xa_peak;
static int xa_live;
static esp_paddr_t xa_paddr;
static esp_err_t xa_err = ESP_FAIL;

static esp_err_t xa_init(void) {
  mmu_target_t target;
  xa_back = heap_caps_aligned_alloc(0x10000, XA_BYTES, MALLOC_CAP_SPIRAM);
  if (!xa_back) return ESP_ERR_NO_MEM;
  esp_err_t e = esp_mmu_vaddr_to_paddr(xa_back, &xa_paddr, &target);
  if (e != ESP_OK) return e;
  if (target != MMU_TARGET_PSRAM0) return ESP_ERR_INVALID_STATE;
  e = esp_cache_msync(xa_back, XA_BYTES, ESP_CACHE_MSYNC_FLAG_DIR_C2M | ESP_CACHE_MSYNC_FLAG_INVALIDATE);
  if (e != ESP_OK) return e;
  void *alias = NULL;
  e = esp_mmu_map(xa_paddr, XA_BYTES, MMU_TARGET_PSRAM0,
                  MMU_MEM_CAP_READ | MMU_MEM_CAP_WRITE | MMU_MEM_CAP_8BIT | MMU_MEM_CAP_32BIT,
                  ESP_MMU_MMAP_FLAG_PADDR_SHARED, &alias);
  if (e != ESP_OK) return e;
  xa_base = alias;
  return ESP_OK;
}

void *__real_os_mmap(void *hint, size_t size, int prot, int flags, os_file_handle file);
void __real_os_munmap(void *addr, size_t size);

void *__wrap_os_mmap(void *hint, size_t size, int prot, int flags, os_file_handle file) {
  if (!(prot & MMAP_PROT_EXEC)) return __real_os_mmap(hint, size, prot, flags, file);
  size_t at = (xa_top + 63) & ~(size_t)63;
  if (!xa_base || at + size > XA_BYTES) return NULL;
  xa_top = at + size;
  if (xa_top > xa_peak) xa_peak = xa_top;
  xa_live++;
  memset(xa_base + at, 0, size);
  return xa_base + at;
}

void __wrap_os_munmap(void *addr, size_t size) {
  uint8_t *p = addr;
  if (xa_base && p >= xa_base && p < xa_base + XA_BYTES) {
    if (--xa_live == 0) xa_top = 0; /* a bump allocator: the arena is reused once every block is returned */
    return;
  }
  __real_os_munmap(addr, size);
}

static uint32_t xa_sync_cycles;
void __wrap_os_icache_flush(void *start, size_t len) {
  (void)start;
  (void)len;
  uint64_t c0 = p4_cycles();
  size_t n = (xa_top + 127) & ~(size_t)127;
  if (n) {
    esp_cache_msync(xa_base, n, ESP_CACHE_MSYNC_FLAG_DIR_C2M | ESP_CACHE_MSYNC_FLAG_TYPE_DATA);
    esp_cache_msync(xa_base, n, ESP_CACHE_MSYNC_FLAG_DIR_M2C | ESP_CACHE_MSYNC_FLAG_TYPE_INST);
  }
  __asm__ volatile("fence.i" ::: "memory");
  xa_sync_cycles = (uint32_t)(p4_cycles() - c0);
}

/* ------------------------------------------------------------------ WAMR's allocator */
static void *w_malloc(mem_alloc_usage_t u, unsigned size) {
  return u == Alloc_For_LinearMemory ? heap_caps_aligned_alloc(16, size, MALLOC_CAP_SPIRAM) : malloc(size);
}
static void *w_realloc(mem_alloc_usage_t u, bool full_size_mmaped, void *p, unsigned size) {
  (void)full_size_mmaped;
  if (u != Alloc_For_LinearMemory) return realloc(p, size);
  void *q = heap_caps_aligned_alloc(16, size, MALLOC_CAP_SPIRAM);
  if (q && p) {
    size_t old = heap_caps_get_allocated_size(p);
    memcpy(q, p, old < size ? old : size);
    heap_caps_free(p);
  }
  return q;
}
static void w_free(mem_alloc_usage_t u, void *p) {
  (void)u;
  heap_caps_free(p);
}

static bool wamr_ready;
static bool wamr_init(void) {
  if (wamr_ready) return true;
  RuntimeInitArgs a;
  memset(&a, 0, sizeof a);
  a.mem_alloc_type = Alloc_With_Allocator;
  a.mem_alloc_option.allocator.malloc_func = (void *)w_malloc;
  a.mem_alloc_option.allocator.realloc_func = (void *)w_realloc;
  a.mem_alloc_option.allocator.free_func = (void *)w_free;
  wamr_ready = wasm_runtime_full_init(&a);
  return wamr_ready;
}

void engines_init(void) {
  xa_err = xa_init();
  printf("engines: %u modules; AOT code arena %s: %u bytes at %p (heap block %p, paddr 0x%08" PRIx32 ")\n",
         (unsigned)NMODS, esp_err_to_name(xa_err), (unsigned)XA_BYTES, xa_base, xa_back, (uint32_t)xa_paddr);
}

/* ------------------------------------------------------------------ one benchmark on one engine */
#define MAX_RUNS 32
#define ENGINE_STACK (64 * 1024)
enum { WAMR_AOT, WAMR_INTERP, WASM3 };

typedef struct {
  int engine;
  const mod_t *mod;
  uint32_t n;
  int warmup, runs;
  bool i64;
  /* results */
  char err[160];
  uint64_t checksum;
  bool agree;
  uint64_t cycles[MAX_RUNS];
  int64_t load_us, inst_us;
  uint32_t module_bytes, mem_base, mem_bytes, code_bytes, sync_cycles;
  size_t internal_free, psram_free;
  int core;
} job_t;

static bool record(job_t *j, int i, uint64_t r) {
  if (i == 0)
    j->checksum = r;
  else if (r != j->checksum)
    j->agree = false;
  return true;
}

static void run_wamr(job_t *j) {
  const uint8_t *src = j->engine == WAMR_AOT ? j->mod->aot : j->mod->wasm;
  const uint8_t *end = j->engine == WAMR_AOT ? j->mod->aot_end : j->mod->wasm_end;
  uint32_t size = (uint32_t)(end - src);
  j->module_bytes = size;
  if (!wamr_init()) {
    snprintf(j->err, sizeof j->err, "wasm_runtime_full_init failed");
    return;
  }
  uint8_t *buf = heap_caps_malloc(size, MALLOC_CAP_SPIRAM);
  if (!buf) {
    snprintf(j->err, sizeof j->err, "no memory for the module (%" PRIu32 " bytes)", size);
    return;
  }
  memcpy(buf, src, size);
  char err[128] = "";
  wasm_module_t m = NULL;
  wasm_module_inst_t inst = NULL;
  wasm_exec_env_t env = NULL;
  int64_t t0 = esp_timer_get_time();
  m = wasm_runtime_load(buf, size, err, sizeof err);
  int64_t t1 = esp_timer_get_time();
  if (!m) {
    snprintf(j->err, sizeof j->err, "load: %s", err);
    goto out;
  }
  inst = wasm_runtime_instantiate(m, ENGINE_STACK, 0, err, sizeof err);
  int64_t t2 = esp_timer_get_time();
  if (!inst) {
    snprintf(j->err, sizeof j->err, "instantiate: %s", err);
    goto out;
  }
  j->load_us = t1 - t0;
  j->inst_us = t2 - t1;
  j->code_bytes = (uint32_t)xa_top;
  j->sync_cycles = j->engine == WAMR_AOT ? xa_sync_cycles : 0;
  wasm_memory_inst_t mem = wasm_runtime_get_default_memory(inst);
  if (mem) {
    j->mem_base = (uint32_t)(uintptr_t)wasm_memory_get_base_address(mem);
    /* WAMR shrinks a memory that never grows to one "page" of the size it needs: pages x bytes per page */
    j->mem_bytes = (uint32_t)(wasm_memory_get_cur_page_count(mem) * wasm_memory_get_bytes_per_page(mem));
  }
  wasm_function_inst_t f = wasm_runtime_lookup_function(inst, "bench_run");
  if (!f) {
    snprintf(j->err, sizeof j->err, "no export bench_run");
    goto out;
  }
  env = wasm_runtime_create_exec_env(inst, ENGINE_STACK);
  if (!env) {
    snprintf(j->err, sizeof j->err, "create_exec_env failed");
    goto out;
  }
  j->internal_free = heap_caps_get_free_size(MALLOC_CAP_INTERNAL);
  j->psram_free = heap_caps_get_free_size(MALLOC_CAP_SPIRAM);
  for (int i = 0; i < j->warmup + j->runs; i++) {
    uint32_t argv[2] = {j->n, 0};
    uint64_t c0 = p4_cycles();
    bool ok = wasm_runtime_call_wasm(env, f, 1, argv);
    uint64_t c1 = p4_cycles();
    if (!ok) {
      snprintf(j->err, sizeof j->err, "call %d: %s", i, wasm_runtime_get_exception(inst));
      goto out;
    }
    uint64_t r = j->i64 ? ((uint64_t)argv[1] << 32 | argv[0]) : argv[0];
    record(j, i, r);
    if (i >= j->warmup) j->cycles[i - j->warmup] = c1 - c0;
  }
out:
  if (env) wasm_runtime_destroy_exec_env(env);
  if (inst) wasm_runtime_deinstantiate(inst);
  if (m) wasm_runtime_unload(m);
  heap_caps_free(buf);
}

static void run_wasm3(job_t *j) {
  uint32_t size = (uint32_t)(j->mod->wasm_end - j->mod->wasm);
  j->module_bytes = size;
  uint8_t *buf = heap_caps_malloc(size, MALLOC_CAP_SPIRAM);
  if (!buf) {
    snprintf(j->err, sizeof j->err, "no memory for the module");
    return;
  }
  memcpy(buf, j->mod->wasm, size);
  IM3Environment env = m3_NewEnvironment();
  IM3Runtime rt = env ? m3_NewRuntime(env, ENGINE_STACK, NULL) : NULL;
  IM3Module m = NULL;
  M3Result r = rt ? NULL : "m3_NewEnvironment/m3_NewRuntime failed";
  int64_t t0 = esp_timer_get_time();
  if (!r) r = m3_ParseModule(env, &m, buf, size);
  int64_t t1 = esp_timer_get_time();
  if (!r) r = m3_LoadModule(rt, m); /* the runtime owns the module from here, even on failure */
  int64_t t2 = esp_timer_get_time();
  IM3Function f = NULL;
  if (!r) r = m3_FindFunction(&f, rt, "bench_run");
  if (r) {
    snprintf(j->err, sizeof j->err, "%s", r);
    goto out;
  }
  j->load_us = t1 - t0;
  j->inst_us = t2 - t1;
  size_t msize = 0;
  uint8_t *mbase = m3_GetMemory(m, &msize, 0);
  j->mem_base = (uint32_t)(uintptr_t)mbase;
  j->mem_bytes = (uint32_t)msize;
  j->internal_free = heap_caps_get_free_size(MALLOC_CAP_INTERNAL);
  j->psram_free = heap_caps_get_free_size(MALLOC_CAP_SPIRAM);
  for (int i = 0; i < j->warmup + j->runs; i++) {
    uint64_t c0 = p4_cycles();
    r = m3_CallV(f, j->n);
    uint64_t c1 = p4_cycles();
    if (r) {
      M3ErrorInfo info;
      m3_GetErrorInfo(rt, &info);
      snprintf(j->err, sizeof j->err, "call %d: %s %s", i, r, info.message ? info.message : "");
      goto out;
    }
    uint64_t v = 0;
    if (j->i64) {
      r = m3_GetResultsV(f, &v);
    } else {
      uint32_t v32 = 0;
      r = m3_GetResultsV(f, &v32);
      v = v32;
    }
    if (r) {
      snprintf(j->err, sizeof j->err, "results: %s", r);
      goto out;
    }
    record(j, i, v);
    if (i >= j->warmup) j->cycles[i - j->warmup] = c1 - c0;
  }
out:
  if (rt) m3_FreeRuntime(rt);
  if (env) m3_FreeEnvironment(env);
  heap_caps_free(buf);
}

static void *run_job(void *arg) {
  job_t *j = arg;
  j->core = esp_cpu_get_core_id();
  if (j->engine == WASM3)
    run_wasm3(j);
  else
    run_wamr(j);
  return NULL;
}

/* run_job on a pthread pinned to core 1 (see Threads above) */
static bool on_core1_pthread(job_t *j) {
  esp_pthread_cfg_t cfg = esp_pthread_get_default_config();
  cfg.stack_size = 64 * 1024;
  cfg.prio = 5;
  cfg.pin_to_core = 1;
  cfg.thread_name = "engine";
  if (esp_pthread_set_cfg(&cfg) != ESP_OK) return false;
  pthread_t t;
  if (pthread_create(&t, NULL, run_job, j) != 0) return false;
  pthread_join(t, NULL);
  return true;
}

static const char *engine_names[] = {"wamr-aot", "wamr-interp", "wasm3"};

void engine_cmd(int argc, char **argv) {
  if (argc >= 2 && !strcmp(argv[1], "list")) {
    printf("#JSON {\"engines\":[\"wamr-aot\",\"wamr-interp\",\"wasm3\"],\"arena\":\"%s\",\"modules\":[",
           esp_err_to_name(xa_err));
    for (unsigned i = 0; i < NMODS; i++)
      printf("%s{\"name\":\"%s\",\"wasm_bytes\":%u,\"aot_bytes\":%u}", i ? "," : "", mods[i].name,
             (unsigned)(mods[i].wasm_end - mods[i].wasm), (unsigned)(mods[i].aot_end - mods[i].aot));
    printf("]}\n");
    return;
  }
  if (argc < 4) {
    printf("#ERR usage: engine list | engine wamr-aot|wamr-interp|wasm3 NAME N [WARMUP [RUNS]]\n");
    return;
  }
  static job_t j;
  memset(&j, 0, sizeof j);
  j.engine = -1;
  for (int e = 0; e < 3; e++)
    if (!strcmp(argv[1], engine_names[e])) j.engine = e;
  for (unsigned i = 0; i < NMODS; i++)
    if (!strcmp(argv[2], mods[i].name)) j.mod = &mods[i];
  if (j.engine < 0 || !j.mod) {
    printf("#ERR engine: unknown engine or benchmark: %s %s\n", argv[1], argv[2]);
    return;
  }
  if (j.engine == WAMR_AOT && xa_err != ESP_OK) {
    printf("#ERR engine: no executable arena (%s)\n", esp_err_to_name(xa_err));
    return;
  }
  j.n = (uint32_t)strtoul(argv[3], NULL, 0);
  j.warmup = argc > 4 ? atoi(argv[4]) : 1;
  j.runs = argc > 5 ? atoi(argv[5]) : 5;
  if (j.runs < 1) j.runs = 1;
  if (j.runs > MAX_RUNS) j.runs = MAX_RUNS;
  if (j.warmup < 0) j.warmup = 0;
  j.i64 = !strcmp(j.mod->name, "xorshift64");
  j.agree = true;
  if (!on_core1_pthread(&j)) {
    printf("#ERR engine: cannot create the pthread on core 1\n");
    return;
  }
  if (j.err[0]) {
    printf("#ERR engine %s %s: %s\n", engine_names[j.engine], j.mod->name, j.err);
    return;
  }
  printf("#JSON {\"engine\":\"%s\",\"bench\":\"%s\",\"n\":%" PRIu32 ",\"warmup\":%d,\"runs\":%d,", engine_names[j.engine],
         j.mod->name, j.n, j.warmup, j.runs);
  if (j.i64)
    printf("\"checksum\":\"0x%016" PRIx64 "\",", j.checksum);
  else
    printf("\"checksum\":\"0x%08" PRIx32 "\",", (uint32_t)j.checksum);
  printf("\"cycles\":[");
  for (int i = 0; i < j.runs; i++) printf("%s%" PRIu64, i ? "," : "", j.cycles[i]);
  printf("],\"module_bytes\":%" PRIu32 ",\"load_us\":%" PRId64 ",\"instantiate_us\":%" PRId64
         ",\"memory_base\":\"0x%08" PRIx32 "\",\"memory_bytes\":%" PRIu32 ",\"aot_code_bytes\":%" PRIu32
         ",\"aot_sync_cycles\":%" PRIu32 ",\"internal_free\":%u,\"psram_free\":%u,\"core\":%d,\"checksums_agree\":%s}\n",
         j.module_bytes, j.load_us, j.inst_us, j.mem_base, j.mem_bytes, j.engine == WAMR_AOT ? j.code_bytes : 0,
         j.sync_cycles, (unsigned)j.internal_free, (unsigned)j.psram_free, j.core, j.agree ? "true" : "false");
}
