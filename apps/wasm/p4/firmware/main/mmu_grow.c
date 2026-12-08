/* mmu_grow.c — can Wasm's memory.grow keep a fixed base without reserving the maximum? The `mmu` command.
 *
 * The external-memory MMU maps 64 KB pages (CONFIG_MMU_PAGE_SIZE) of PSRAM into the PSRAM virtual range
 * (0x48000000-0x4BFFFFFF on the P4). At boot, before anything calls esp_mmu_map on that range, mmu_reserve takes a
 * contiguous virtual window with esp_mmu_map_reserve_block_with_caps (a private IDF API; it moves the region's free
 * head, so it is only safe before the first esp_mmu_map there: esp_mmu_map's block list starts at the free head when
 * its first block is created). Pages are then mapped into the window one by one at chosen virtual addresses with
 * mmu_hal_map_region, the same HAL call esp_mmu_map makes (s_do_mapping), with the caches suspended and the window's
 * lines invalidated. The physical pages come from the PSRAM heap (64 KB aligned blocks); after their heap addresses are
 * written back and invalidated they are only used through the window.
 *
 *   mmu info          the window, the pages mapped, and IDF's list of mapped blocks
 *   mmu grow K        map pages until K are mapped (as memory.grow would); prints the cycles per page
 *   mmu test          grow 1 -> 4 -> 16 pages, writing a pattern after each step and checking every earlier page, and
 *                     check one page's bytes through its heap address (it is the same physical memory)
 *   mmu reset         unmap the pages and free them (the window stays reserved)
 */
#include <inttypes.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

#include "esp_attr.h"
#include "esp_cache.h"
#include "esp_err.h"
#include "esp_heap_caps.h"
#include "esp_mmu_map.h"
#include "esp_private/cache_utils.h"
#include "esp_private/esp_mmu_map_private.h"
#include "hal/cache_hal.h"
#include "hal/mmu_hal.h"
#include "p4.h"

#define PAGE 0x10000u
#define WINDOW_BYTES (4u << 20) /* 64 Wasm pages (the benchmarks' arrays take 23 MB of the 32 MB of free vaddr) */
#define MAX_PAGES (WINDOW_BYTES / PAGE)

static uint32_t win;     /* the window's first virtual address, or 0 */
static esp_err_t win_err = ESP_FAIL;
static size_t free_before;
static uint32_t npages;
static void *backing[MAX_PAGES]; /* each page's heap block */
static uint32_t paddrs[MAX_PAGES];
static uint32_t mmu_id;

/* Maps n pages at vaddr to the physical pages paddrs[] (internal RAM: the caches are suspended meanwhile), as
 * esp_mmu_map's s_do_mapping does; also used by bench.c for the benchmarks' arrays at boot. */
IRAM_ATTR NOINLINE_ATTR void p4_map_pages(uint32_t vaddr, const uint32_t *paddrs, uint32_t n) {
  uint32_t id = mmu_id, len = 0;
  spi_flash_disable_interrupts_caches_and_other_cpu();
  for (uint32_t i = 0; i < n; i++) mmu_hal_map_region(id, MMU_TARGET_PSRAM0, vaddr + i * PAGE, paddrs[i], PAGE, &len);
  cache_hal_invalidate_addr(vaddr, n * PAGE);
  spi_flash_enable_interrupts_caches_and_other_cpu();
}

/* Unmaps n pages at vaddr (wasmrt.c, when it drops its memories); the caller has written back and invalidated them. */
IRAM_ATTR NOINLINE_ATTR void p4_unmap_pages(uint32_t vaddr, uint32_t n) {
  spi_flash_disable_interrupts_caches_and_other_cpu();
  mmu_hal_unmap_region(mmu_id, vaddr, n * PAGE);
  cache_hal_invalidate_addr(vaddr, n * PAGE);
  spi_flash_enable_interrupts_caches_and_other_cpu();
}

void p4_mmu_init(void) { mmu_id = mmu_hal_get_id_from_target(MMU_TARGET_PSRAM0); }

void mmu_reserve(void) {
  esp_mmu_map_get_max_consecutive_free_block_size(MMU_MEM_CAP_READ | MMU_MEM_CAP_WRITE | MMU_MEM_CAP_8BIT |
                                                      MMU_MEM_CAP_32BIT,
                                                  MMU_TARGET_PSRAM0, &free_before);
  const void *p = NULL;
  win_err = esp_mmu_map_reserve_block_with_caps(
      WINDOW_BYTES, MMU_MEM_CAP_READ | MMU_MEM_CAP_WRITE | MMU_MEM_CAP_8BIT | MMU_MEM_CAP_32BIT, MMU_TARGET_PSRAM0, &p);
  if (win_err == ESP_OK) win = (uint32_t)p;
  printf("mmu: window %s: %u bytes at 0x%08" PRIx32 " (largest free PSRAM vaddr block before: %u bytes)\n",
         esp_err_to_name(win_err), (unsigned)WINDOW_BYTES, win, (unsigned)free_before);
}

/* maps (or unmaps, paddr == ~0) one page of the window; runs from internal RAM while the caches are suspended */
static IRAM_ATTR NOINLINE_ATTR void map_one(uint32_t id, uint32_t vaddr, uint32_t paddr) {
  spi_flash_disable_interrupts_caches_and_other_cpu();
  if (paddr == ~0u) {
    mmu_hal_unmap_region(id, vaddr, PAGE);
  } else {
    uint32_t len = 0;
    mmu_hal_map_region(id, MMU_TARGET_PSRAM0, vaddr, paddr, PAGE, &len);
  }
  cache_hal_invalidate_addr(vaddr, PAGE);
  spi_flash_enable_interrupts_caches_and_other_cpu();
}

static const char *grow_to(uint32_t k, uint64_t *cycles_per_page) {
  if (!win) return "no window";
  if (k > MAX_PAGES) return "beyond the window";
  uint64_t t0 = p4_cycles();
  uint32_t added = 0;
  while (npages < k) {
    void *b = heap_caps_aligned_alloc(PAGE, PAGE, MALLOC_CAP_SPIRAM);
    if (!b) return "no PSRAM for a page";
    esp_paddr_t pa;
    mmu_target_t t;
    if (esp_mmu_vaddr_to_paddr(b, &pa, &t) != ESP_OK || t != MMU_TARGET_PSRAM0) return "no paddr";
    /* the heap address is never used again: no dirty line of it may be written back over the page later */
    if (esp_cache_msync(b, PAGE, ESP_CACHE_MSYNC_FLAG_DIR_C2M | ESP_CACHE_MSYNC_FLAG_INVALIDATE) != ESP_OK)
      return "msync of the heap block";
    map_one(mmu_id, win + npages * PAGE, pa);
    backing[npages] = b;
    paddrs[npages] = pa;
    npages++;
    added++;
  }
  if (cycles_per_page) *cycles_per_page = added ? (p4_cycles() - t0) / added : 0;
  return NULL;
}

static uint32_t pattern(uint32_t page, uint32_t word) { return 0x9E3779B9u * (page * (PAGE / 4) + word + 1) ^ page; }

static void fill(uint32_t page) {
  volatile uint32_t *w = (volatile uint32_t *)(win + page * PAGE);
  for (uint32_t i = 0; i < PAGE / 4; i++) w[i] = pattern(page, i);
}

static uint32_t check(uint32_t page) { /* returns the number of wrong words */
  volatile uint32_t *w = (volatile uint32_t *)(win + page * PAGE);
  uint32_t bad = 0;
  for (uint32_t i = 0; i < PAGE / 4; i++) bad += w[i] != pattern(page, i);
  return bad;
}

static void reset(void) {
  for (uint32_t i = 0; i < npages; i++) {
    esp_cache_msync((void *)(win + i * PAGE), PAGE, ESP_CACHE_MSYNC_FLAG_DIR_C2M | ESP_CACHE_MSYNC_FLAG_INVALIDATE);
    map_one(mmu_id, win + i * PAGE, ~0u);
    heap_caps_free(backing[i]);
    backing[i] = NULL;
  }
  npages = 0;
}

static void info(void) {
  printf("#JSON {\"mmu_window\":\"0x%08" PRIx32 "\",\"bytes\":%u,\"reserve\":\"%s\",\"free_before\":%u,\"pages\":%" PRIu32
         ",\"page_bytes\":%u,\"first_paddr\":\"0x%08" PRIx32 "\"}\n",
         win, (unsigned)WINDOW_BYTES, esp_err_to_name(win_err), (unsigned)free_before, npages, (unsigned)PAGE,
         npages ? paddrs[0] : 0);
  esp_mmu_map_dump_mapped_blocks(stdout);
}

static void test(void) {
  static const uint32_t steps[] = {1, 4, 16};
  reset();
  const char *err = NULL;
  uint32_t bad_total = 0;
  for (unsigned s = 0; s < sizeof steps / sizeof steps[0] && !err; s++) {
    uint32_t before = npages;
    uint64_t cpp = 0;
    err = grow_to(steps[s], &cpp);
    if (err) break;
    for (uint32_t p = before; p < npages; p++) fill(p);
    uint32_t bad = 0;
    for (uint32_t p = 0; p < npages; p++) bad += check(p);
    bad_total += bad;
    int contiguous = 1;
    for (uint32_t p = 1; p < npages; p++) {
      esp_paddr_t pa;
      mmu_target_t t;
      /* the MMU itself says where each window page goes */
      if (esp_mmu_vaddr_to_paddr((void *)(win + p * PAGE), &pa, &t) != ESP_OK || pa != paddrs[p]) contiguous = 0;
    }
    printf("#JSON {\"mmu_grow\":%" PRIu32 ",\"from\":%" PRIu32 ",\"base\":\"0x%08" PRIx32 "\",\"cycles_per_page\":%" PRIu64
           ",\"bad_words\":%" PRIu32 ",\"mmu_agrees\":%s}\n",
           npages, before, win, cpp, bad, contiguous ? "true" : "false");
  }
  if (err) {
    printf("#ERR mmu test: %s\n", err);
    return;
  }
  /* the window's page 3 and its heap block are the same physical memory: write back through the window, invalidate
   * the heap address, then read the pattern through the heap address */
  uint32_t probe_page = 3, bad_alias = 0;
  esp_cache_msync((void *)(win + probe_page * PAGE), PAGE, ESP_CACHE_MSYNC_FLAG_DIR_C2M);
  esp_cache_msync(backing[probe_page], PAGE, ESP_CACHE_MSYNC_FLAG_DIR_M2C);
  volatile uint32_t *h = backing[probe_page];
  for (uint32_t i = 0; i < PAGE / 4; i++) bad_alias += h[i] != pattern(probe_page, i);
  esp_cache_msync(backing[probe_page], PAGE, ESP_CACHE_MSYNC_FLAG_DIR_M2C); /* drop the heap address's clean lines */
  /* physical pages are not contiguous; the window is */
  uint32_t phys_contig = 1;
  for (uint32_t p = 1; p < npages; p++) phys_contig &= paddrs[p] == paddrs[p - 1] + PAGE;
  printf("#JSON {\"mmu_test\":true,\"pages\":%" PRIu32 ",\"bad_words\":%" PRIu32 ",\"alias_page\":%" PRIu32
         ",\"alias_bad_words\":%" PRIu32 ",\"physically_contiguous\":%s,\"paddrs\":[",
         npages, bad_total, probe_page, bad_alias, phys_contig ? "true" : "false");
  for (uint32_t p = 0; p < npages; p++) printf("%s\"0x%08" PRIx32 "\"", p ? "," : "", paddrs[p]);
  printf("]}\n");
}

void mmu_cmd(int argc, char **argv) {
  const char *op = argc > 1 ? argv[1] : "info";
  if (!strcmp(op, "info")) {
    info();
  } else if (!strcmp(op, "grow") && argc > 2) {
    uint64_t cpp = 0;
    const char *err = grow_to(strtoul(argv[2], NULL, 0), &cpp);
    if (err) printf("#ERR mmu grow: %s\n", err);
    printf("#JSON {\"mmu_pages\":%" PRIu32 ",\"cycles_per_page\":%" PRIu64 "}\n", npages, cpp);
  } else if (!strcmp(op, "test")) {
    test();
  } else if (!strcmp(op, "reset")) {
    reset();
    printf("#JSON {\"mmu_pages\":0}\n");
  } else {
    printf("#ERR mmu: mmu info|grow K|test|reset\n");
  }
}
