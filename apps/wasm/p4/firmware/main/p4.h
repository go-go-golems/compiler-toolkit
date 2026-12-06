/* p4.h — what the parts of the p4wasm firmware share. */
#pragma once

#include <stdint.h>

/* 64-bit mcycle (0xB00/0xB80) and minstret (0xB02/0xB82) of the calling core */
uint64_t p4_cycles(void);
uint64_t p4_instret(void);

/* Runs fn(arg) on core 1 (the worker task, 32 KB of internal stack, priority 5) and waits for it. The console runs
 * on core 0. */
void p4_on_core1(void (*fn)(void *), void *arg);

/* Console commands: argv[0] is the command. Each prints its reply; the console adds "#OK <command>". */
void isa_cmd(int argc, char **argv);
void bench_cmd(int argc, char **argv);
void exec_cmd(int argc, char **argv);
void mmu_cmd(int argc, char **argv);
void engine_cmd(int argc, char **argv); /* engines build only (engines.c) */

/* Called by app_main in this order, before anything maps PSRAM with esp_mmu_map (see mmu_grow.c): */
void p4_mmu_init(void);
void bench_init(void); /* reserves the benchmarks' arrays' virtual range and maps PSRAM there */
void mmu_reserve(void);
void exec_init(void);
void engines_init(void); /* engines build only */

/* maps n 64 KB pages at vaddr to the physical PSRAM pages paddrs[] (paddrs must be in internal RAM) */
void p4_map_pages(uint32_t vaddr, const uint32_t *paddrs, uint32_t n);
