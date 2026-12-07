/* image.c — the image engine: a game's code image (runtime/gb_image.h) from the SD card, checked, placed in the code
 * cache and run by the dispatcher as the game's program.
 *
 *   code cache   CC_BYTES of PSRAM taken from the heap (64 KB aligned) and mapped a second time with esp_mmu_map. The
 *                PSRAM heap is read/write only for the CPU (a PMP entry, cpu_region_protect.c); no PMP entry covers
 *                the alias, so machine mode may write and execute it. Code is written through the alias, written back
 *                from the data caches and invalidated in the instruction caches. (From the lab's p4jit.c, GBRV-004
 *                design doc 03 §6.)
 *   one image    the running game's: loading another replaces it. The caller detaches the old program from the
 *                machine first (G.prog, its lookup cache), because its code and tables are overwritten.
 */
#include "image.h"

#include <inttypes.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

#include "esp_cache.h"
#include "esp_heap_caps.h"
#include "esp_mmu_map.h"
#include "esp_timer.h"
#include "gb_abi.h"
#include "gb_image.h"
#include "sdcard.h"

#define CC_BYTES (2u << 20) /* the largest image so far: SML2, 1.34 MB of code with RVC */
#define CC_ALIGN 64u        /* the cache line: esp_cache_msync M2C needs whole lines */
#define MAX_FILE (8u << 20)
static uint8_t *cc_back; /* the heap block (never touched through this address after init) */
static uint8_t *cc_base; /* the executable alias */
static esp_paddr_t cc_paddr;
static esp_err_t cc_err = ESP_FAIL;

static esp_err_t cc_init(void) {
  mmu_target_t target;
  cc_back = heap_caps_aligned_alloc(0x10000, CC_BYTES, MALLOC_CAP_SPIRAM);
  if (!cc_back) return ESP_ERR_NO_MEM;
  esp_err_t e = esp_mmu_vaddr_to_paddr(cc_back, &cc_paddr, &target);
  if (e != ESP_OK) return e;
  if (target != MMU_TARGET_PSRAM0) return ESP_ERR_INVALID_STATE;
  /* no dirty line of the heap address may be written back over code later */
  e = esp_cache_msync(cc_back, CC_BYTES, ESP_CACHE_MSYNC_FLAG_DIR_C2M | ESP_CACHE_MSYNC_FLAG_INVALIDATE);
  if (e != ESP_OK) return e;
  void *alias = NULL;
  /* The caps only choose a virtual range (on the P4 one PSRAM range serves instruction and data buses) and EXEC may
   * not be combined with WRITE or 8BIT (esp_mmu_map.c s_mem_caps_check: "invalid caps"). Whether the CPU may execute
   * the alias is decided by the PMP, not by this call: map it as data. */
  e = esp_mmu_map(cc_paddr, CC_BYTES, MMU_TARGET_PSRAM0, MMU_MEM_CAP_READ | MMU_MEM_CAP_WRITE | MMU_MEM_CAP_8BIT | MMU_MEM_CAP_32BIT,
                  ESP_MMU_MMAP_FLAG_PADDR_SHARED, &alias);
  if (e != ESP_OK) return e;
  cc_base = alias;
  return ESP_OK;
}

/* write back the data caches and invalidate the instruction caches of both cores for [cc_base, cc_base + n) */
static esp_err_t cc_sync(uint32_t n) {
  uint32_t len = (n + CC_ALIGN - 1) & ~(CC_ALIGN - 1);
  esp_err_t e = esp_cache_msync(cc_base, len, ESP_CACHE_MSYNC_FLAG_DIR_C2M | ESP_CACHE_MSYNC_FLAG_TYPE_DATA);
  if (e == ESP_OK) e = esp_cache_msync(cc_base, len, ESP_CACHE_MSYNC_FLAG_DIR_M2C | ESP_CACHE_MSYNC_FLAG_TYPE_INST);
  __asm__ volatile("fence.i" ::: "memory");
  return e;
}

/* ------------------------------------------------------------------ the loaded image */
static struct {
  int loaded;
  char name[64], info[192];
  uint32_t crc32, code_len, nregions, nblocks, nrelocs, file_bytes, load_ms;
  gb_block_ent *ents;
  gb_bank_blocks *banks;
  gb_program prog;
} cur;
static char why[200]; /* the last refusal */

void img_init(void) {
  cc_err = cc_init();
  printf("image: code cache %s: %u bytes at %p (heap block %p, paddr 0x%08" PRIx32 ")\n", esp_err_to_name(cc_err),
         (unsigned)CC_BYTES, cc_base, cc_back, (uint32_t)cc_paddr);
}

void img_unload(void) {
  heap_caps_free(cur.ents);
  heap_caps_free(cur.banks);
  memset(&cur, 0, sizeof cur);
}

typedef struct {
  const char *want; /* the image named after the game */
  int n, want_found;
  char first[64];
} pick_t;
static void count_one(const char *name, uint32_t size, void *arg) {
  pick_t *c = arg;
  if (!c->n++) snprintf(c->first, sizeof c->first, "%s", name);
  if (c->want && !strcmp(name, c->want)) c->want_found = 1;
}

const char *img_load(uint32_t rom_crc, uint32_t nbanks, const char *game, const char *name, const gb_program **prog) {
  *prog = NULL;
  img_unload();
  if (cc_err != ESP_OK) return snprintf(why, sizeof why, "no code cache (%s)", esp_err_to_name(cc_err)), why;
  char pick[64];
  if (!name) { /* the image named after the game, else the only one */
    pick_t c = {game, 0, 0, ""};
    int n = sd_image_list(rom_crc, count_one, &c);
    if (n < 0) return "no SD card";
    if (c.want_found) snprintf(pick, sizeof pick, "%s", game);
    else if (c.n == 1) snprintf(pick, sizeof pick, "%s", c.first);
    else if (c.n == 0) return "no image for this ROM on the card";
    else return "several images and none named after the game: choose one with `image use NAME`";
    name = pick;
  }
  int64_t t0 = esp_timer_get_time();
  uint8_t *file = NULL;
  int size = sd_image_read(rom_crc, name, &file, MAX_FILE);
  if (size < 0) return snprintf(why, sizeof why, "cannot read image %s", name), why;
  gbi_image im;
  const char *err = gbi_open(&im, file, (uint32_t)size);
  static char abi[1024];
  if (!err) {
    if (gbi_abi(abi, sizeof abi) >= sizeof abi) err = "this runtime's ABI string is too long";
    else err = gbi_check_abi(&im, abi, why, sizeof why);
  }
  if (!err) err = gbi_check_rom(&im, rom_crc, nbanks);
  if (!err && im.code_len > CC_BYTES) err = "the code is larger than the code cache";
  gb_block_ent *ents = NULL;
  gb_bank_blocks *banks = NULL;
  if (!err) {
    ents = heap_caps_malloc(sizeof *ents * (im.nblocks ? im.nblocks : 1), MALLOC_CAP_SPIRAM);
    banks = heap_caps_calloc(im.nbanks, sizeof *banks, MALLOC_CAP_SPIRAM);
    if (!ents || !banks) err = "out of memory for the block tables";
  }
  if (!err) {
    uint32_t syms[] = {
#define SYM(n) (uint32_t)(uintptr_t)n,
        GB_ABI_SYMS(SYM)
#undef SYM
    };
    gbi_relocate(&im, cc_base, (uint32_t)(uintptr_t)cc_base, syms);
    if (cc_sync(im.code_len) != ESP_OK) err = "the caches did not sync";
  }
  if (err) {
    if (err != why) snprintf(why, sizeof why, "%s", err);
    heap_caps_free(ents);
    heap_caps_free(banks);
    free(file);
    return why;
  }
  gbi_blocks(&im, (uintptr_t)cc_base, ents, banks);
  cur.loaded = 1;
  snprintf(cur.name, sizeof cur.name, "%s", name);
  gbi_info(&im, cur.info, sizeof cur.info);
  cur.crc32 = rom_crc;
  cur.code_len = im.code_len;
  cur.nregions = im.nregions;
  cur.nblocks = im.nblocks;
  cur.nrelocs = im.nrelocs;
  cur.file_bytes = (uint32_t)size;
  cur.ents = ents;
  cur.banks = banks;
  cur.prog.name = cur.name;
  cur.prog.rom_crc32 = rom_crc;
  cur.prog.nbanks = im.nbanks;
  cur.prog.banks = banks;
  free(file);
  cur.load_ms = (uint32_t)((esp_timer_get_time() - t0) / 1000);
  *prog = &cur.prog;
  return NULL;
}

const char *img_name(void) { return cur.loaded ? cur.name : NULL; }

void img_print(const char *refused) {
  if (cur.loaded)
    printf("#IMAGE {\"ev\":\"loaded\",\"name\":\"%s\",\"crc32\":\"%08" PRIx32 "\",\"file\":%" PRIu32 ",\"code\":%" PRIu32
           ",\"regions\":%" PRIu32 ",\"blocks\":%" PRIu32 ",\"relocs\":%" PRIu32 ",\"at\":\"%p\",\"ms\":%" PRIu32
           ",\"info\":\"%s\"}\n",
           cur.name, cur.crc32, cur.file_bytes, cur.code_len, cur.nregions, cur.nblocks, cur.nrelocs, cc_base,
           cur.load_ms, cur.info);
  else printf("#IMAGE {\"ev\":\"none\",\"why\":\"%s\"}\n", refused ? refused : "no image loaded");
}

static void print_one(const char *name, uint32_t size, void *arg) {
  printf("%s %" PRIu32 "%s\n", name, size, cur.loaded && !strcmp(name, cur.name) ? " (loaded)" : "");
}

int img_list(uint32_t rom_crc) { return sd_image_list(rom_crc, print_one, NULL); }
