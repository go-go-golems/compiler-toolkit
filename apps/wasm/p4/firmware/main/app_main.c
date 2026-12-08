/* app_main.c — p4wasm, the firmware of CTK-007 phase R0 on the PicoCalc's ESP32-P4: a console on UART0 whose
 * commands probe the ISA, time native benchmarks, run code delivered at run time and grow a memory through the MMU.
 *
 *   info                     firmware build, chip, clocks (configured and measured), caches, PSRAM, heap
 *   isa                      isa_probe.c
 *   bench ...                bench.c
 *   exec HEX [A0 [A1]]       exec.c
 *   pie HEX DOFF DLEN ...    pie_probe.c: PIE code with a data buffer, on core 1, under a trap handler
 *   mmu info|grow|test|reset mmu_grow.c
 *   w ...                    wasmrt.c: load, instantiate and run code images of CTK-007's RV32 backend
 *
 * Every reply ends with "#OK <command>"; machine-readable lines start with "#JSON ", errors with "#ERR ". After boot
 * the firmware prints "#READY p4wasm".
 */
#include <inttypes.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

#include "console.h"
#include "esp_app_desc.h"
#include "esp_chip_info.h"
#include "esp_heap_caps.h"
#include "esp_private/esp_clk.h"
#include "esp_psram.h"
#include "esp_system.h"
#include "esp_timer.h"
#include "freertos/FreeRTOS.h"
#include "freertos/queue.h"
#include "freertos/semphr.h"
#include "freertos/task.h"
#include "p4.h"
#include "sdkconfig.h"

#ifndef P4_ENGINES
#define P4_ENGINES 0
#endif
#ifndef P4_NATIVE_BENCH
#define P4_NATIVE_BENCH 0
#endif

#define CSR_READ(n) ({ uint32_t v_; __asm__ volatile("csrr %0, " #n : "=r"(v_)); v_; })

uint64_t p4_cycles(void) {
  uint32_t hi, lo, hi2;
  do {
    hi = CSR_READ(0xB80);
    lo = CSR_READ(0xB00);
    hi2 = CSR_READ(0xB80);
  } while (hi != hi2);
  return (uint64_t)hi << 32 | lo;
}

uint64_t p4_instret(void) {
  uint32_t hi, lo, hi2;
  do {
    hi = CSR_READ(0xB82);
    lo = CSR_READ(0xB02);
    hi2 = CSR_READ(0xB82);
  } while (hi != hi2);
  return (uint64_t)hi << 32 | lo;
}

/* ------------------------------------------------------------------ the worker on core 1 */
typedef struct {
  void (*fn)(void *);
  void *arg;
} job_t;
static QueueHandle_t jobs;
static SemaphoreHandle_t done;

static void worker(void *unused) {
  for (;;) {
    job_t j;
    if (xQueueReceive(jobs, &j, portMAX_DELAY) != pdTRUE) continue;
    j.fn(j.arg);
    xSemaphoreGive(done);
  }
}

void p4_on_core1(void (*fn)(void *), void *arg) {
  job_t j = {fn, arg};
  xQueueSend(jobs, &j, portMAX_DELAY);
  xSemaphoreTake(done, portMAX_DELAY);
}

/* ------------------------------------------------------------------ info */
static void measure_clock(void *arg) {
  uint64_t *hz = arg;
  int64_t t0 = esp_timer_get_time();
  uint64_t c0 = p4_cycles();
  while (esp_timer_get_time() - t0 < 200000) {
  }
  int64_t t1 = esp_timer_get_time();
  uint64_t c1 = p4_cycles();
  *hz = (c1 - c0) * 1000000ull / (uint64_t)(t1 - t0);
}

static void info_cmd(void) {
  const esp_app_desc_t *d = esp_app_get_description();
  char sha[17];
  esp_app_get_elf_sha256(sha, sizeof sha);
  esp_chip_info_t chip;
  esp_chip_info(&chip);
  uint64_t hz0 = 0, hz1 = 0;
  measure_clock(&hz0);
  p4_on_core1(measure_clock, &hz1);
  printf("#JSON {\"fw\":{\"project\":\"%s\",\"version\":\"%s\",\"date\":\"%s\",\"time\":\"%s\",\"idf\":\"%s\","
         "\"elf_sha256\":\"%s\",\"native_bench\":%s,\"engines\":%s},",
         d->project_name, d->version, d->date, d->time, d->idf_ver, sha, P4_NATIVE_BENCH ? "true" : "false",
         P4_ENGINES ? "true" : "false");
  printf("\"chip\":{\"model\":%d,\"revision\":%u,\"cores\":%u},", (int)chip.model, (unsigned)chip.revision,
         (unsigned)chip.cores);
  printf("\"cpu_hz\":%" PRIu32 ",\"measured_hz_core0\":%" PRIu64 ",\"measured_hz_core1\":%" PRIu64 ",",
         (uint32_t)esp_clk_cpu_freq(), hz0, hz1);
  printf("\"cache\":{\"l1i_bytes\":%d,\"l1d_bytes\":%d,\"l2_bytes\":%d,\"l2_line\":%d},",
#ifdef CONFIG_CACHE_L1_ICACHE_SIZE
         CONFIG_CACHE_L1_ICACHE_SIZE,
#else
         -1,
#endif
#ifdef CONFIG_CACHE_L1_DCACHE_SIZE
         CONFIG_CACHE_L1_DCACHE_SIZE,
#else
         -1,
#endif
         CONFIG_CACHE_L2_CACHE_SIZE, CONFIG_CACHE_L2_CACHE_LINE_SIZE);
  printf("\"psram\":{\"bytes\":%u,\"mhz\":%d,\"xip\":%s},", (unsigned)esp_psram_get_size(), CONFIG_SPIRAM_SPEED,
#if CONFIG_SPIRAM_XIP_FROM_PSRAM
         "true"
#else
         "false"
#endif
  );
  printf("\"heap\":{\"internal_free\":%u,\"psram_free\":%u,\"psram_largest\":%u},\"freertos_hz\":%d}\n",
         (unsigned)heap_caps_get_free_size(MALLOC_CAP_INTERNAL), (unsigned)heap_caps_get_free_size(MALLOC_CAP_SPIRAM),
         (unsigned)heap_caps_get_largest_free_block(MALLOC_CAP_SPIRAM), CONFIG_FREERTOS_HZ);
}

__attribute__((weak)) void p4_extra_init(void);
__attribute__((weak)) int p4_extra_command(int argc, char **argv);

/* ------------------------------------------------------------------ the console */
static void handle(char *line) {
  char *argv[80]; /* `w call` carries a function's arguments */
  int argc = 0;
  for (char *t = strtok(line, " \t"); t && argc < 80; t = strtok(NULL, " \t")) argv[argc++] = t;
  if (!argc) return;
  const char *c = argv[0];
  if (!strcmp(c, "info"))
    info_cmd();
  else if (!strcmp(c, "isa"))
    isa_cmd(argc, argv);
  else if (!strcmp(c, "bench"))
    bench_cmd(argc, argv);
  else if (!strcmp(c, "exec"))
    exec_cmd(argc, argv);
  else if (!strcmp(c, "pie"))
    pie_cmd(argc, argv);
  else if (!strcmp(c, "mmu"))
    mmu_cmd(argc, argv);
  else if (!strcmp(c, "w"))
    wasmrt_cmd(argc, argv);
#if P4_ENGINES
  else if (!strcmp(c, "engine"))
    engine_cmd(argc, argv);
#endif
  else if (!strcmp(c, "reboot")) {
    printf("#OK reboot\n");
    fflush(stdout);
    esp_restart();
  } else if (!(p4_extra_command && p4_extra_command(argc, argv)))
    printf("#ERR unknown command: %s (info, isa, bench, exec, pie, mmu, w, reboot)\n", c);
  printf("#OK %s\n", c);
}

void app_main(void) {
  /* before anything maps PSRAM with esp_mmu_map (mmu_grow.c): the benchmarks' arrays, then the growth window */
  p4_mmu_init();
  bench_init();
  mmu_reserve();
  wasmrt_reserve();
  exec_init();
#if P4_ENGINES
  engines_init();
#endif
  wasmrt_init();
  jobs = xQueueCreate(1, sizeof(job_t));
  done = xSemaphoreCreateBinary();
  xTaskCreatePinnedToCore(worker, "worker", 32768, NULL, 5, NULL, 1);
  if (p4_extra_init) p4_extra_init();
  console_start(handle);
  const esp_app_desc_t *d = esp_app_get_description();
  printf("#READY p4wasm %s %s %s\n", d->version, d->date, d->time);
}
