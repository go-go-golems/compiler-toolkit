/* bench.c — the `bench` command: phase 0's benchmarks (apps/wasm/bench/src), compiled natively into this firmware
 * (main/CMakeLists.txt), timed on core 1.
 *
 *   bench list                         the benchmarks, with the PSRAM range of their static arrays
 *   bench NAME N [WARMUP [RUNS]]       WARMUP untimed calls of bench_run(N) (default 1), then RUNS timed ones (default
 *                                      5); one "#JSON" line with every call's cycles, microseconds, instructions,
 *                                      L1/L2 data-cache misses and the checksum
 *
 * Cycles are mcycle on core 1, around the call only. Interrupts stay enabled (the 1 kHz FreeRTOS tick runs on core 1
 * too; masking them for a second would trip the interrupt watchdog), so a call includes about 1000 tick interrupts.
 */
#include <inttypes.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

#include "esp_cache.h"
#include "esp_err.h"
#include "esp_heap_caps.h"
#include "esp_mmu_map.h"
#include "esp_private/esp_mmu_map_private.h"
#include "esp_timer.h"
#include "p4.h"
#include "soc/cache_reg.h"
#include "soc/soc.h"

typedef uint32_t (*bench32_fn)(uint32_t);
typedef uint64_t (*bench64_fn)(uint32_t);

#if P4_NATIVE_BENCH
#define BENCHES(X)                                                                                                \
  X(fib) X(sieve) X(matmul) X(nbody) X(mandelbrot) X(fannkuch) X(sha256) X(chacha20) X(crc32) X(quicksort)         \
  X(jacobi2d) X(binary_trees)
#define D32(n) extern uint32_t bench_run_##n(uint32_t);
BENCHES(D32)
extern uint64_t bench_run_xorshift64(uint32_t);
#define T32(n) {#n, (void *)bench_run_##n, 0},
static const struct {
  const char *name;
  void *fn;
  int i64;
} benches[] = {BENCHES(T32){"xorshift64", (void *)bench_run_xorshift64, 1}};
#define NBENCH (sizeof benches / sizeof benches[0])
#else
static const struct {
  const char *name;
  void *fn;
  int i64;
} benches[1];
#define NBENCH 0
#endif

/* ------------------------------------------------------------------ the arrays, in PSRAM at P4_BENCH_BASE
 * The benchmarks' .bss is the section p4bench, linked at P4_BENCH_BASE (main/CMakeLists.txt), a virtual address
 * just past what ESP-IDF maps at boot (the firmware image and the PSRAM heap). bench_init reserves that range with
 * esp_mmu_map_reserve_block_with_caps (only safe before the first esp_mmu_map of PSRAM), allocates the same size of
 * PSRAM from the heap, maps the heap block's physical pages there with p4_map_pages, and zeroes it. The heap address
 * of the block is never used again. */
#define PAGE 0x10000u
#define MAX_BENCH_PAGES 512
static uint32_t bench_paddrs[MAX_BENCH_PAGES]; /* internal RAM: p4_map_pages reads it with the caches off */
static const char *bench_mem = "not mapped";
static uint32_t bench_base, bench_bytes, bench_heap;

void bench_init(void) {
#if P4_NATIVE_BENCH
  extern char __start_p4bench[], __stop_p4bench[];
  const mmu_mem_caps_t caps = MMU_MEM_CAP_READ | MMU_MEM_CAP_WRITE | MMU_MEM_CAP_8BIT | MMU_MEM_CAP_32BIT;
  uint32_t start = (uint32_t)__start_p4bench;
  uint32_t size = ((uint32_t)__stop_p4bench - start + PAGE - 1) & ~(PAGE - 1);
  const void *p = NULL;
  if (start != P4_BENCH_BASE || size / PAGE > MAX_BENCH_PAGES) {
    bench_mem = "the section p4bench is not where it should be, or too large";
  } else if (esp_mmu_map_reserve_block_with_caps(PAGE, caps, MMU_TARGET_PSRAM0, &p) != ESP_OK) {
    bench_mem = "no virtual range left";
  } else if ((uint32_t)p > start) {
    bench_mem = "IDF's free virtual range starts after P4_BENCH_BASE";
  } else {
    /* the first page reserved is at p; reserve up to start, then the rest of the arrays */
    uint32_t a = (uint32_t)p + PAGE;
    const void *q;
    if (a < start && esp_mmu_map_reserve_block_with_caps(start - a, caps, MMU_TARGET_PSRAM0, &q) != ESP_OK) {
      bench_mem = "could not reserve up to P4_BENCH_BASE";
    } else {
      uint32_t done = (uint32_t)p == start ? PAGE : 0;
      if (size > done && esp_mmu_map_reserve_block_with_caps(size - done, caps, MMU_TARGET_PSRAM0, &q) != ESP_OK) {
        bench_mem = "could not reserve the arrays";
      } else {
        void *h = heap_caps_aligned_alloc(PAGE, size, MALLOC_CAP_SPIRAM);
        if (!h) {
          bench_mem = "no PSRAM for the arrays";
        } else {
          esp_cache_msync(h, size, ESP_CACHE_MSYNC_FLAG_DIR_C2M | ESP_CACHE_MSYNC_FLAG_INVALIDATE);
          bench_mem = NULL;
          for (uint32_t i = 0; i < size / PAGE && !bench_mem; i++) {
            esp_paddr_t pa;
            mmu_target_t t;
            if (esp_mmu_vaddr_to_paddr((char *)h + i * PAGE, &pa, &t) != ESP_OK) bench_mem = "no paddr";
            bench_paddrs[i] = pa;
          }
          if (!bench_mem) {
            p4_map_pages(start, bench_paddrs, size / PAGE);
            memset((void *)start, 0, size);
            bench_base = start;
            bench_bytes = size;
            bench_heap = (uint32_t)h;
          }
        }
      }
    }
  }
  printf("bench: arrays %s: %u bytes at 0x%08x (first reserved page %p, heap block 0x%08x, paddr 0x%08x)\n",
         bench_mem ? bench_mem : "mapped", (unsigned)size, (unsigned)start, p, (unsigned)bench_heap,
         (unsigned)bench_paddrs[0]);
#endif
}

#define MAX_RUNS 32
typedef struct {
  int idx;
  uint32_t n, warmup, runs;
  uint64_t result[MAX_RUNS], cyc[MAX_RUNS], ins[MAX_RUNS];
  int64_t us[MAX_RUNS];
  uint32_t l1d_miss[MAX_RUNS], l2d_miss[MAX_RUNS], l1d_hit[MAX_RUNS], l2d_hit[MAX_RUNS];
  uint64_t warm_result;
} job_t;

static uint64_t call(int i, uint32_t n) {
  return benches[i].i64 ? ((bench64_fn)benches[i].fn)(n) : ((bench32_fn)benches[i].fn)(n);
}

/* the cache controller's access counters for core 1's data bus (lab calibrate.c, GBRV-003): enable, clear, read */
static void cache_counters_clear(void) {
  REG_SET_BIT(CACHE_L1_CACHE_ACS_CNT_CTRL_REG, BIT(5));
  REG_SET_BIT(CACHE_L2_CACHE_ACS_CNT_CTRL_REG, BIT(13));
  REG_SET_BIT(CACHE_L1_CACHE_ACS_CNT_CTRL_REG, BIT(21));
  REG_SET_BIT(CACHE_L2_CACHE_ACS_CNT_CTRL_REG, BIT(29));
}

static void run_job(void *arg) {
  job_t *j = arg;
  for (uint32_t w = 0; w < j->warmup; w++) j->warm_result = call(j->idx, j->n);
  for (uint32_t r = 0; r < j->runs; r++) {
    cache_counters_clear();
    int64_t t0 = esp_timer_get_time();
    uint64_t i0 = p4_instret(), c0 = p4_cycles();
    uint64_t res = call(j->idx, j->n);
    uint64_t c1 = p4_cycles(), i1 = p4_instret();
    int64_t t1 = esp_timer_get_time();
    j->l1d_hit[r] = REG_READ(CACHE_L1_DBUS1_ACS_HIT_CNT_REG);
    j->l1d_miss[r] = REG_READ(CACHE_L1_DBUS1_ACS_MISS_CNT_REG);
    j->l2d_hit[r] = REG_READ(CACHE_L2_DBUS1_ACS_HIT_CNT_REG);
    j->l2d_miss[r] = REG_READ(CACHE_L2_DBUS1_ACS_MISS_CNT_REG);
    j->result[r] = res;
    j->cyc[r] = c1 - c0;
    j->ins[r] = i1 - i0;
    j->us[r] = t1 - t0;
  }
}

static void print_u64s(const char *key, const uint64_t *v, uint32_t n) {
  printf("\"%s\":[", key);
  for (uint32_t i = 0; i < n; i++) printf("%s%" PRIu64, i ? "," : "", v[i]);
  printf("],");
}
static void print_u32s(const char *key, const uint32_t *v, uint32_t n) {
  printf("\"%s\":[", key);
  for (uint32_t i = 0; i < n; i++) printf("%s%" PRIu32, i ? "," : "", v[i]);
  printf("],");
}

void bench_cmd(int argc, char **argv) {
  if (argc < 2 || !strcmp(argv[1], "list")) {
    printf("#JSON {\"benches\":[");
    for (unsigned i = 0; i < NBENCH; i++) printf("%s\"%s\"", i ? "," : "", benches[i].name);
    printf("],\"arrays\":\"%s\",\"arrays_base\":\"0x%08x\",\"arrays_bytes\":%u,\"arrays_paddr\":\"0x%08x\"}\n",
           bench_mem ? bench_mem : "mapped", (unsigned)bench_base, (unsigned)bench_bytes, (unsigned)bench_paddrs[0]);
    return;
  }
  if (bench_mem) {
    printf("#ERR bench: the arrays are not mapped (%s)\n", bench_mem);
    return;
  }
  int idx = -1;
  for (unsigned i = 0; i < NBENCH; i++)
    if (!strcmp(argv[1], benches[i].name)) idx = (int)i;
  if (idx < 0 || argc < 3) {
    printf("#ERR bench: unknown benchmark or no n: bench NAME N [WARMUP [RUNS]]\n");
    return;
  }
  job_t *j = calloc(1, sizeof *j);
  j->idx = idx;
  j->n = strtoul(argv[2], NULL, 0);
  j->warmup = argc > 3 ? strtoul(argv[3], NULL, 0) : 1;
  j->runs = argc > 4 ? strtoul(argv[4], NULL, 0) : 5;
  if (j->runs < 1) j->runs = 1;
  if (j->runs > MAX_RUNS) j->runs = MAX_RUNS;
  p4_on_core1(run_job, j);
  int same = 1;
  for (uint32_t r = 0; r < j->runs; r++) same &= j->result[r] == j->result[0];
  if (j->warmup) same &= j->warm_result == j->result[0];
  printf("#JSON {\"bench\":\"%s\",\"n\":%" PRIu32 ",\"warmup\":%" PRIu32 ",\"runs\":%" PRIu32 ",", benches[idx].name,
         j->n, j->warmup, j->runs);
  if (benches[idx].i64)
    printf("\"checksum\":\"0x%016" PRIx64 "\",\"result\":\"i64\",", j->result[0]);
  else
    printf("\"checksum\":\"0x%08" PRIx32 "\",\"result\":\"i32\",", (uint32_t)j->result[0]);
  print_u64s("cycles", j->cyc, j->runs);
  print_u64s("instret", j->ins, j->runs);
  printf("\"us\":[");
  for (uint32_t i = 0; i < j->runs; i++) printf("%s%" PRId64, i ? "," : "", j->us[i]);
  printf("],");
  print_u32s("l1d_hit", j->l1d_hit, j->runs);
  print_u32s("l1d_miss", j->l1d_miss, j->runs);
  print_u32s("l2d_hit", j->l2d_hit, j->runs);
  print_u32s("l2d_miss", j->l2d_miss, j->runs);
  printf("\"core\":1,\"checksums_agree\":%s}\n", same ? "true" : "false");
  free(j);
}
