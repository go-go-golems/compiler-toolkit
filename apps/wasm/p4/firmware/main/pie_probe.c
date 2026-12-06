/* pie_probe.c — the `pie` command: run host-assembled code that uses PIE (Espressif's 128-bit vector extension,
 * `xesppie`) on core 1, with a data buffer in and out, under a trap handler (CTK-009 S4, the PIE probe).
 *
 *   pie HEX DOFF DLEN [REPS [SLEN]]
 *
 * HEX is the code followed by its input data (little-endian bytes as hex). On core 1 (the worker task, where compiled
 * Wasm code runs) the command clears the first max(len, DOFF + DLEN) bytes of exec.c's code page, copies HEX there,
 * writes the data cache back and invalidates the instruction cache, then calls the code REPS times (default 1) as
 *
 *   uint32_t f(uint8_t *data, uint8_t *sram, uint32_t rep)
 *
 * data = page + DOFF (PSRAM, through the cache), sram = a 1 KB internal-RAM buffer (64-byte aligned, zeroed before the
 * first call), rep = 0, 1, ... It prints the result, the cycles of each call measured around it (mcycle), the trap if
 * one was taken, PIE's state CSR (0x7F2) before and after, the DLEN data bytes and the first SLEN bytes of sram.
 *
 * PIE is enabled the way ESP-IDF does it for any task: the first PIE instruction of a task traps and the handler
 * (components/riscv/vectors.S -> rtos_save_pie_coproc) makes the task PIE's owner on this core. This file executes
 * esp.zero.q q0 for that before masking interrupts, and checks the state CSR afterwards (a task switch in between
 * would turn PIE off again). Then mstatus.MIE = 0 and mtvec = isa_trap_entry for the calls, so an exception (an
 * illegal instruction, a misaligned access) is recorded instead of reaching the panic handler; isa_probe.S's handler
 * resumes at pie_pad (pie_probe.S), which restores the caller's registers and returns 0xDEAD0000.
 */
#include <inttypes.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

#include "esp_cache.h"
#include "esp_err.h"
#include "p4.h"

extern uint32_t pie_call(void *fn, void *a0, void *a1, uint32_t a2);
extern char pie_pad[];

#define MAX_BLOB 2048u
#define MAX_REPS 16u
#define SRAM_BYTES 1024u
#define NO_TRAP 0xFFFFFFFFu

static uint8_t blob[MAX_BLOB];
static uint8_t pie_sram[SRAM_BYTES] __attribute__((aligned(64)));

typedef struct {
  uint32_t len, doff, dlen, reps;
  uint8_t *page;
  esp_err_t sync;
  uint32_t result, cause, tval, epc, state0, state1, ran;
  uint64_t cycles[MAX_REPS];
} pie_job_t;

static void pie_job(void *arg) {
  pie_job_t *j = arg;
  uint32_t n = j->len > j->doff + j->dlen ? j->len : j->doff + j->dlen;
  n = (n + 127) & ~127u;
  memset(j->page, 0, n);
  memcpy(j->page, blob, j->len);
  memset(pie_sram, 0, sizeof pie_sram);
  j->sync = esp_cache_msync(j->page, n, ESP_CACHE_MSYNC_FLAG_DIR_C2M | ESP_CACHE_MSYNC_FLAG_TYPE_DATA);
  if (j->sync == ESP_OK)
    j->sync = esp_cache_msync(j->page, n, ESP_CACHE_MSYNC_FLAG_DIR_M2C | ESP_CACHE_MSYNC_FLAG_TYPE_INST);
  __asm__ volatile("fence.i" ::: "memory");
  if (j->sync != ESP_OK) return;
  uint32_t mst = 0, st = 0;
  for (int tries = 0; tries < 4; tries++) {
    __asm__ volatile("esp.zero.q q0" ::: "memory"); /* traps once per task: ESP-IDF enables PIE for this task */
    __asm__ volatile("csrrci %0, mstatus, 8" : "=r"(mst)::"memory");
    __asm__ volatile("csrr %0, 0x7f2" : "=r"(st));
    if (st & 3) break;
    if (mst & 8) __asm__ volatile("csrsi mstatus, 8" ::: "memory");
  }
  j->state0 = st;
  uint32_t old;
  isa_trap.cause = NO_TRAP;
  isa_trap.tval = isa_trap.epc = 0;
  isa_trap.resume = (uint32_t)pie_pad;
  __asm__ volatile("csrr %0, mtvec" : "=r"(old));
  __asm__ volatile("csrw mtvec, %0" ::"r"(((uint32_t)isa_trap_entry & ~0x3Fu) | (old & 0x3Fu)) : "memory");
  j->ran = 0;
  for (uint32_t r = 0; r < j->reps; r++) {
    uint64_t c0 = p4_cycles();
    j->result = pie_call(j->page, j->page + j->doff, pie_sram, r);
    uint64_t c1 = p4_cycles();
    j->cycles[r] = c1 - c0;
    j->ran = r + 1;
    if (isa_trap.cause != NO_TRAP) break;
  }
  __asm__ volatile("csrw mtvec, %0" ::"r"(old) : "memory");
  __asm__ volatile("csrr %0, 0x7f2" : "=r"(j->state1));
  if (mst & 8) __asm__ volatile("csrsi mstatus, 8" ::: "memory");
  j->cause = isa_trap.cause;
  j->tval = isa_trap.tval;
  j->epc = isa_trap.epc;
}

static void hex_out(const uint8_t *p, uint32_t n) {
  for (uint32_t i = 0; i < n; i++) printf("%02x", p[i]);
}

void pie_cmd(int argc, char **argv) {
  uint32_t cap = 0;
  uint8_t *page = exec_page(&cap);
  if (!page) {
    printf("#ERR pie: no code page\n");
    return;
  }
  if (argc < 4 || strlen(argv[1]) % 2 || strlen(argv[1]) / 2 > MAX_BLOB) {
    printf("#ERR pie: pie HEX DOFF DLEN [REPS [SLEN]] (HEX at most %u bytes)\n", MAX_BLOB);
    return;
  }
  static pie_job_t j;
  memset(&j, 0, sizeof j);
  j.len = strlen(argv[1]) / 2;
  j.doff = strtoul(argv[2], NULL, 0);
  j.dlen = strtoul(argv[3], NULL, 0);
  j.reps = argc > 4 ? strtoul(argv[4], NULL, 0) : 1;
  uint32_t slen = argc > 5 ? strtoul(argv[5], NULL, 0) : 0;
  if (j.doff + j.dlen > cap || j.doff % 16 || j.reps < 1 || j.reps > MAX_REPS || slen > SRAM_BYTES) {
    printf("#ERR pie: DOFF must be 16-aligned, DOFF + DLEN <= %" PRIu32 ", 1 <= REPS <= %u, SLEN <= %u\n", cap,
           MAX_REPS, SRAM_BYTES);
    return;
  }
  for (uint32_t i = 0; i < j.len; i++) {
    char h[3] = {argv[1][2 * i], argv[1][2 * i + 1], 0};
    blob[i] = (uint8_t)strtoul(h, NULL, 16);
  }
  j.page = page;
  p4_on_core1(pie_job, &j);
  if (j.sync != ESP_OK) {
    printf("#ERR pie: cache sync: %s\n", esp_err_to_name(j.sync));
    return;
  }
  int trapped = j.cause != NO_TRAP;
  printf("#JSON {\"pie\":true,\"core\":1,\"bytes\":%" PRIu32 ",\"doff\":%" PRIu32 ",\"dlen\":%" PRIu32
         ",\"reps\":%" PRIu32 ",\"ran\":%" PRIu32 ",\"result\":\"0x%08" PRIx32 "\",\"trapped\":%s,",
         j.len, j.doff, j.dlen, j.reps, j.ran, j.result, trapped ? "true" : "false");
  if (trapped)
    printf("\"mcause\":\"0x%08" PRIx32 "\",\"mtval\":\"0x%08" PRIx32 "\",\"mepc_off\":%" PRId32 ",", j.cause, j.tval,
           (int32_t)(j.epc - (uint32_t)page));
  printf("\"pie_state_before\":%" PRIu32 ",\"pie_state_after\":%" PRIu32 ",\"cycles\":[", j.state0, j.state1);
  for (uint32_t r = 0; r < j.ran; r++) printf("%s%" PRIu64, r ? "," : "", j.cycles[r]);
  printf("],\"data\":\"");
  hex_out(page + j.doff, j.dlen);
  printf("\",\"sram\":\"");
  hex_out(pie_sram, slen);
  printf("\"}\n");
}
