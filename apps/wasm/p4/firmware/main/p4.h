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
void pie_cmd(int argc, char **argv); /* pie_probe.c */
void mmu_cmd(int argc, char **argv);
void engine_cmd(int argc, char **argv); /* engines build only (engines.c) */
void wasmrt_cmd(int argc, char **argv);  /* `w ...`: the RV32 backend's runtime (wasmrt.c) */

/* Called by app_main in this order, before anything maps PSRAM with esp_mmu_map (see mmu_grow.c): */
void p4_mmu_init(void);
void bench_init(void); /* reserves the benchmarks' arrays' virtual range and maps PSRAM there */
void mmu_reserve(void);
void wasmrt_reserve(void); /* wasmrt.c's memory window (a reservation: before esp_mmu_map too) */
void exec_init(void);
void engines_init(void); /* engines build only */
void wasmrt_init(void);   /* after everything else that maps PSRAM: its code arena, its task, the spectest instance */

/* exec.c's code page (64 KB of PSRAM, writable and executable through an alias), or NULL; *bytes = its size */
uint8_t *exec_page(uint32_t *bytes);

/* isa_probe.S's trap handler (isa_trap_entry, 64-byte aligned) records an exception here and resumes at `resume` */
typedef struct {
  volatile uint32_t cause, tval, epc, resume;
} isa_trap_t;
extern isa_trap_t isa_trap;
extern char isa_trap_entry[];

/* maps n 64 KB pages at vaddr to the physical PSRAM pages paddrs[] (paddrs must be in internal RAM) */
void p4_map_pages(uint32_t vaddr, const uint32_t *paddrs, uint32_t n);
void p4_unmap_pages(uint32_t vaddr, uint32_t n);
