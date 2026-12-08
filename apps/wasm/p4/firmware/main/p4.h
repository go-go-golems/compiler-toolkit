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
/* Host modules for `w host NAME` (wasmrt.c; CTK-019): a component may define p4_host_module, which returns the
 * functions of module NAME (and their number in *n), or NULL. A function's sig is wasmrt's ("ii:i": i32 i32 -> i32;
 * I for i64, f, F); it receives the arguments as 64-bit slots and writes its results to r. Inside one,
 * p4_wasm_mem gives the running command's memory (trapping when [p, p + n) is out of bounds), and p4_wasm_exit ends
 * the command as proc_exit does. */
typedef struct {
  const char *name, *sig;
  void (*fn)(const char *sig, const uint64_t *a, uint64_t *r);
} p4_hostfn_t;
const p4_hostfn_t *p4_host_module(const char *name, uint32_t *n);
uint8_t *p4_wasm_mem(uint32_t p, uint32_t n);
void p4_wasm_exit(uint32_t code);
/* A component may also define these (weak in app_main.c): p4_extra_init runs at boot before the console starts;
 * p4_extra_command gets every console line app_main.c does not know and returns 1 when it handled it. */
void p4_extra_init(void);
int p4_extra_command(int argc, char **argv);
