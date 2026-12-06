/* exec.c — the `exec` command: run RV32 machine code delivered at run time, as phase R3's loader will (the path of
 * gb-riscv32's firmware/main/image.c, GBRV-006 §3.3-3.4).
 *
 *   code page   64 KB of PSRAM from the heap (64 KB aligned), mapped a second time with esp_mmu_map. The PSRAM heap is
 *               read/write only for the CPU (a PMP entry); no PMP entry covers the alias, so machine mode may write and
 *               execute it. Code is copied through the alias, the data caches are written back and the instruction
 *               caches invalidated (esp_cache_msync), then fence.i.
 *
 *   exec HEX [A0 [A1]]    copy the bytes (little-endian, as hex) to the start of the code page, call them as
 *                         uint32_t f(uint32_t a0, uint32_t a1, uint32_t (*host)(uint32_t)) twice, and print both
 *                         results and cycle counts (the first call takes the instruction-cache misses). host(x) is
 *                         exec_host, a firmware function the code may call: it returns 3 * x + 1.
 */
#include <inttypes.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

#include "esp_cache.h"
#include "esp_err.h"
#include "esp_heap_caps.h"
#include "esp_mmu_map.h"
#include "p4.h"

#define CP_BYTES 0x10000u
static uint8_t *cp_back, *cp_base;
static esp_paddr_t cp_paddr;
static esp_err_t cp_err = ESP_FAIL;

static esp_err_t cp_init(void) {
  mmu_target_t target;
  cp_back = heap_caps_aligned_alloc(0x10000, CP_BYTES, MALLOC_CAP_SPIRAM);
  if (!cp_back) return ESP_ERR_NO_MEM;
  esp_err_t e = esp_mmu_vaddr_to_paddr(cp_back, &cp_paddr, &target);
  if (e != ESP_OK) return e;
  if (target != MMU_TARGET_PSRAM0) return ESP_ERR_INVALID_STATE;
  /* no dirty line of the heap address may be written back over the code later */
  e = esp_cache_msync(cp_back, CP_BYTES, ESP_CACHE_MSYNC_FLAG_DIR_C2M | ESP_CACHE_MSYNC_FLAG_INVALIDATE);
  if (e != ESP_OK) return e;
  void *alias = NULL;
  /* EXEC may not be combined with WRITE or 8BIT (esp_mmu_map.c s_mem_caps_check); the PMP decides execution */
  e = esp_mmu_map(cp_paddr, CP_BYTES, MMU_TARGET_PSRAM0,
                  MMU_MEM_CAP_READ | MMU_MEM_CAP_WRITE | MMU_MEM_CAP_8BIT | MMU_MEM_CAP_32BIT,
                  ESP_MMU_MMAP_FLAG_PADDR_SHARED, &alias);
  if (e != ESP_OK) return e;
  cp_base = alias;
  return ESP_OK;
}

void exec_init(void) {
  cp_err = cp_init();
  printf("exec: code page %s: %u bytes at %p (heap block %p, paddr 0x%08" PRIx32 ")\n", esp_err_to_name(cp_err),
         (unsigned)CP_BYTES, cp_base, cp_back, (uint32_t)cp_paddr);
}

uint32_t exec_host(uint32_t x) { return 3 * x + 1; }

uint8_t *exec_page(uint32_t *bytes) {
  if (bytes) *bytes = CP_BYTES;
  return cp_err == ESP_OK ? cp_base : NULL;
}

typedef uint32_t (*loaded_fn)(uint32_t, uint32_t, uint32_t (*)(uint32_t));

void exec_cmd(int argc, char **argv) {
  if (cp_err != ESP_OK) {
    printf("#ERR exec: no code page (%s)\n", esp_err_to_name(cp_err));
    return;
  }
  if (argc < 2 || strlen(argv[1]) % 2 || strlen(argv[1]) / 2 > CP_BYTES) {
    printf("#ERR exec: exec HEX [A0 [A1]]\n");
    return;
  }
  size_t len = strlen(argv[1]) / 2;
  for (size_t i = 0; i < len; i++) {
    char h[3] = {argv[1][2 * i], argv[1][2 * i + 1], 0};
    cp_base[i] = (uint8_t)strtoul(h, NULL, 16);
  }
  uint32_t a0 = argc > 2 ? strtoul(argv[2], NULL, 0) : 0, a1 = argc > 3 ? strtoul(argv[3], NULL, 0) : 0;
  uint32_t n = (len + 63) & ~63u;
  uint64_t s0 = p4_cycles();
  esp_err_t e = esp_cache_msync(cp_base, n, ESP_CACHE_MSYNC_FLAG_DIR_C2M | ESP_CACHE_MSYNC_FLAG_TYPE_DATA);
  if (e == ESP_OK) e = esp_cache_msync(cp_base, n, ESP_CACHE_MSYNC_FLAG_DIR_M2C | ESP_CACHE_MSYNC_FLAG_TYPE_INST);
  __asm__ volatile("fence.i" ::: "memory");
  uint64_t s1 = p4_cycles();
  if (e != ESP_OK) {
    printf("#ERR exec: cache sync: %s\n", esp_err_to_name(e));
    return;
  }
  loaded_fn f = (loaded_fn)(void *)cp_base;
  uint64_t c0 = p4_cycles();
  uint32_t r1 = f(a0, a1, exec_host);
  uint64_t c1 = p4_cycles();
  uint32_t r2 = f(a0, a1, exec_host);
  uint64_t c2 = p4_cycles();
  printf("#JSON {\"exec\":true,\"bytes\":%u,\"at\":\"%p\",\"heap_alias\":\"%p\",\"paddr\":\"0x%08" PRIx32
         "\",\"a0\":%" PRIu32 ",\"a1\":%" PRIu32 ",\"result\":%" PRIu32 ",\"result2\":%" PRIu32
         ",\"sync_cycles\":%" PRIu64 ",\"cycles_first\":%" PRIu64 ",\"cycles_second\":%" PRIu64 "}\n",
         (unsigned)len, cp_base, cp_back, (uint32_t)cp_paddr, a0, a1, r1, r2, s1 - s0, c1 - c0, c2 - c1);
}
