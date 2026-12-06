/* isa_probe.c — the `isa` command: which instructions the HP core executes, and whether they compute the right result.
 *
 * Each probe (isa_probe.S) runs with interrupts masked on the probing core and with mtvec pointing at isa_trap_entry,
 * so an illegal instruction (or any other exception) is recorded in isa_trap and the probe returns 0xDEAD0000 through a
 * landing pad, instead of reaching ESP-IDF's panic handler. mtvec and mstatus.MIE are restored after each probe.
 *
 * ESP-IDF enables the FPU lazily (an F instruction traps once and its handler turns mstatus.FS on for the task), so the
 * FPU is enabled before the first probe by executing an F instruction normally; mstatus.FS is reported.
 *
 *   isa            every probe on core 0, then on core 1: one "#JSON" line per probe and core
 */
#include <inttypes.h>
#include <stdio.h>
#include <string.h>

#include "esp_heap_caps.h"
#include "p4.h"

typedef struct {
  volatile uint32_t cause, tval, epc, resume;
} isa_trap_t;
isa_trap_t isa_trap; /* used by isa_trap_entry */

extern char isa_trap_entry[], isa_pad_ret[], isa_pad_sp[];
typedef uint32_t (*probe_fn)(uint32_t a, uint32_t b);

#define P(n) extern uint32_t probe_##n(uint32_t, uint32_t);
#define PROBES(X)                                                                                                   \
  X(add) X(c_unimp) X(sh1add) X(sh2add) X(sh3add) X(andn) X(orn) X(xnor) X(clz) X(ctz) X(cpop) X(max) X(maxu)       \
  X(min) X(minu) X(sext_b) X(sext_h) X(zext_h) X(rol) X(ror) X(rori) X(orc_b) X(rev8) X(bclr) X(bclri) X(bext)      \
  X(bexti) X(binv) X(binvi) X(bset) X(bseti) X(clmul) X(clmulh) X(clmulr) X(pack) X(packh) X(brev8) X(zip) X(unzip) \
  X(czero_eqz) X(czero_nez) X(c_zext_b) X(c_sext_b) X(c_zext_h) X(c_sext_h) X(c_not) X(c_mul) X(c_lbu) X(c_lhu)     \
  X(c_lh) X(c_sb) X(c_sh) X(cm_push_pop) X(cm_popret) X(cm_mva01s) X(cm_mvsa01) X(csr_jvt) X(fli_1)                 \
  X(fli_quarter) X(fli_inf) X(fminm) X(fmaxm) X(fround) X(froundnx) X(fleq) X(fltq) X(fcvt_s_h) X(amoadd)            \
  X(csr_misa) X(csr_mvendorid) X(csr_marchid) X(csr_mimpid) X(csr_mhartid) X(csr_mcycle) X(csr_cycle) X(csr_time)  \
  X(csr_instret) X(csr_lp_start0) X(csr_lp_end0) X(csr_lp_count0) X(csr_lp_start1) X(csr_lp_end1)                  \
  X(csr_lp_count1) X(csr_hwlp_state) X(lp_setupi) X(lp_setup) X(lp_manual) X(lp_csr) X(lp_time_hw) X(lp_time_br)  \
  X(mis_lw) X(mis_lh) X(mis_lhu) X(mis_flw) X(mis_sw) X(mis_sh) X(mis_fsw)
PROBES(P)

enum { ANY, EXACT, TRAP };
/* a = the address of a fresh test buffer. The misaligned probes' buffers hold bytes 0x40, 0x41, ... (128 of them):
 * BUF_S1 is a stack buffer + 1 (SRAM), BUF_P1, BUF_P62, BUF_P63 a 64-byte aligned PSRAM buffer + 1, + 62 and + 63
 * (the last two cross a 64-byte cache line). */
enum { BUF_NONE, BUF_LOAD, BUF_WORD, BUF_S1, BUF_P1, BUF_P62, BUF_P63 };

typedef struct {
  const char *ext, *name, *insn;
  probe_fn fn;
  uint32_t a, b, expect;
  uint8_t kind, sp, buf;
} probe_t;

#define E(ext, n, insn, a, b, x) {ext, #n, insn, probe_##n, a, b, x, EXACT, 0, BUF_NONE}
#define A(ext, n, insn) {ext, #n, insn, probe_##n, 0, 0, 0, ANY, 0, BUF_NONE}
static const probe_t probes[] = {
    E("control", add, "add a0,a0,a1", 5, 7, 12),
    {"control", "c_unimp", "c.unimp (0x0000)", probe_c_unimp, 0, 0, 0, TRAP, 0, BUF_NONE},
    E("Zba", sh1add, "sh1add", 3, 100, 106),
    E("Zba", sh2add, "sh2add", 3, 100, 112),
    E("Zba", sh3add, "sh3add", 3, 100, 124),
    E("Zbb", andn, "andn", 0xF0F0F0F0, 0xFF00FF00, 0x00F000F0),
    E("Zbb", orn, "orn", 0xF0F0F0F0, 0xFF00FF00, 0xF0FFF0FF),
    E("Zbb", xnor, "xnor", 0xF0F0F0F0, 0xFF00FF00, 0xF00FF00F),
    E("Zbb", clz, "clz", 1, 0, 31),
    E("Zbb", ctz, "ctz", 0x80, 0, 7),
    E("Zbb", cpop, "cpop", 0xF0F0, 0, 8),
    E("Zbb", max, "max", 0xFFFFFFFB, 3, 3),
    E("Zbb", maxu, "maxu", 0xFFFFFFFB, 3, 0xFFFFFFFB),
    E("Zbb", min, "min", 0xFFFFFFFB, 3, 0xFFFFFFFB),
    E("Zbb", minu, "minu", 0xFFFFFFFB, 3, 3),
    E("Zbb", sext_b, "sext.b", 0x80, 0, 0xFFFFFF80),
    E("Zbb", sext_h, "sext.h", 0x8001, 0, 0xFFFF8001),
    E("Zbb", zext_h, "zext.h", 0x12348765, 0, 0x8765),
    E("Zbb", rol, "rol", 0x80000001, 4, 0x18),
    E("Zbb", ror, "ror", 0x80000001, 4, 0x18000000),
    E("Zbb", rori, "rori 8", 0x12345678, 0, 0x78123456),
    E("Zbb", orc_b, "orc.b", 0x00102000, 0, 0x00FFFF00),
    E("Zbb", rev8, "rev8", 0x11223344, 0, 0x44332211),
    E("Zbs", bclr, "bclr", 0xFF, 3, 0xF7),
    E("Zbs", bclri, "bclri 5", 0xFF, 0, 0xDF),
    E("Zbs", bext, "bext", 0x20, 5, 1),
    E("Zbs", bexti, "bexti 5", 0x20, 0, 1),
    E("Zbs", binv, "binv", 0, 31, 0x80000000),
    E("Zbs", binvi, "binvi 5", 0, 0, 0x20),
    E("Zbs", bset, "bset", 0, 0, 1),
    E("Zbs", bseti, "bseti 5", 0, 0, 0x20),
    E("Zbc", clmul, "clmul", 3, 3, 5),
    E("Zbc", clmulh, "clmulh", 0x80000000, 0x80000000, 0x40000000),
    E("Zbc", clmulr, "clmulr", 0x80000000, 0x80000000, 0x80000000),
    E("Zbkb", pack, "pack", 0x1111AAAA, 0x2222BBBB, 0xBBBBAAAA),
    E("Zbkb", packh, "packh", 0x12, 0x34, 0x3412),
    E("Zbkb", brev8, "brev8", 0x01020408, 0, 0x80402010),
    E("Zbkb", zip, "zip", 0x0000FFFF, 0, 0x55555555),
    E("Zbkb", unzip, "unzip", 0x55555555, 0, 0x0000FFFF),
    E("Zicond", czero_eqz, "czero.eqz (rs2 = 0)", 7, 0, 0),
    E("Zicond", czero_nez, "czero.nez (rs2 != 0)", 7, 1, 0),
    E("Zcb", c_zext_b, "c.zext.b", 0x12345680, 0, 0x80),
    E("Zcb", c_sext_b, "c.sext.b", 0x80, 0, 0xFFFFFF80),
    E("Zcb", c_zext_h, "c.zext.h", 0x12348765, 0, 0x8765),
    E("Zcb", c_sext_h, "c.sext.h", 0x8001, 0, 0xFFFF8001),
    E("Zcb", c_not, "c.not", 0x12345678, 0, 0xEDCBA987),
    E("Zcb", c_mul, "c.mul", 6, 7, 42),
    {"Zcb", "c_lbu", "c.lbu 1(a0)", probe_c_lbu, 0, 0, 0x82, EXACT, 0, BUF_LOAD},
    {"Zcb", "c_lhu", "c.lhu 2(a0)", probe_c_lhu, 0, 0, 0x8433, EXACT, 0, BUF_LOAD},
    {"Zcb", "c_lh", "c.lh 2(a0)", probe_c_lh, 0, 0, 0xFFFF8433, EXACT, 0, BUF_LOAD},
    {"Zcb", "c_sb", "c.sb a1,3(a0)", probe_c_sb, 0, 0x1A5, 0xA5, EXACT, 0, BUF_LOAD},
    {"Zcb", "c_sh", "c.sh a1,2(a0)", probe_c_sh, 0, 0x1BEEF, 0xBEEF, EXACT, 0, BUF_LOAD},
    {"Zcmp", "cm_push_pop", "cm.push {ra},-16; cm.pop {ra},16", probe_cm_push_pop, 0, 0, 16, EXACT, 1, BUF_NONE},
    {"Zcmp", "cm_popret", "cm.push {ra,s0-s1},-32; cm.popret {ra,s0-s1},32", probe_cm_popret, 0, 0, 0x55, EXACT, 1,
     BUF_NONE},
    {"Zcmp", "cm_mva01s", "cm.mva01s s0,s1", probe_cm_mva01s, 0, 0, 0, EXACT, 1, BUF_NONE},
    {"Zcmp", "cm_mvsa01", "cm.mvsa01 s0,s1", probe_cm_mvsa01, 0x11, 0x22, 0x2211, EXACT, 1, BUF_NONE},
    A("Zcmt", csr_jvt, "csrr jvt (0x017)"),
    E("Zfa", fli_1, "fli.s 1.0", 0, 0, 0x3F800000),
    E("Zfa", fli_quarter, "fli.s 0.25", 0, 0, 0x3E800000),
    E("Zfa", fli_inf, "fli.s inf", 0, 0, 0x7F800000),
    E("Zfa", fminm, "fminm.s 1.0, qNaN(payload 1)", 0x3F800000, 0x7FC00001, 0x7FC00000),
    E("Zfa", fmaxm, "fmaxm.s -0.0, +0.0", 0x80000000, 0x00000000, 0x00000000),
    E("Zfa", fround, "fround.s 2.25 rup", 0x40100000, 0, 0x40400000),
    E("Zfa", froundnx, "froundnx.s -2.5 rdn", 0xC0200000, 0, 0xC0400000),
    E("Zfa", fleq, "fleq.s 1.0, 1.0", 0x3F800000, 0x3F800000, 1),
    E("Zfa", fltq, "fltq.s 1.0, 2.0", 0x3F800000, 0x40000000, 1),
    E("Zfhmin", fcvt_s_h, "fcvt.s.h 1.0 (half 0x3c00)", 0xFFFF3C00, 0, 0x3F800000),
    {"A", "amoadd", "amoadd.w (5 + 3)", probe_amoadd, 0, 3, 13, EXACT, 0, BUF_WORD},
    A("csr", csr_misa, "misa"),
    A("csr", csr_mvendorid, "mvendorid"),
    A("csr", csr_marchid, "marchid"),
    A("csr", csr_mimpid, "mimpid"),
    A("csr", csr_mhartid, "mhartid"),
    A("csr", csr_mcycle, "mcycle"),
    A("csr", csr_cycle, "cycle (Zicntr)"),
    A("csr", csr_time, "time (Zicntr)"),
    A("csr", csr_instret, "instret (Zicntr)"),
    A("hwloop", csr_lp_start0, "csr 0x7c6 LOOP0_START"),
    A("hwloop", csr_lp_end0, "csr 0x7c7 LOOP0_END"),
    A("hwloop", csr_lp_count0, "csr 0x7c8 LOOP0_COUNT"),
    A("hwloop", csr_lp_start1, "csr 0x7c9 LOOP1_START"),
    A("hwloop", csr_lp_end1, "csr 0x7ca LOOP1_END"),
    A("hwloop", csr_lp_count1, "csr 0x7cb LOOP1_COUNT"),
    A("hwloop", csr_hwlp_state, "csr 0x7f1 HWLP_STATE"),
    E("hwloop", lp_setupi, "esp.lp.setupi 0,10 (body count | LOOP0_COUNT after << 16)", 0, 0, 10),
    E("hwloop", lp_setup, "esp.lp.setup 0,a1=7", 0, 7, 7),
    E("hwloop", lp_manual, "esp.lp.starti/endi/counti 0 (count 5)", 0, 0, 5),
    E("hwloop", lp_csr, "csrw 0x7c6/0x7c7/0x7c8 (count 4)", 0, 0, 4),
    A("hwloop", lp_time_hw, "cycles: 1000 x 2-insn body, esp.lp.setup"),
    A("hwloop", lp_time_br, "cycles: 1000 x same body + addi + bnez"),
#define M(n, at, insn, b, x, buf) {"misaligned", #n "_" #at, insn, probe_##n, 0, b, x, EXACT, 0, buf}
    M(mis_lw, s1, "lw at SRAM+1", 0, 0x44434241, BUF_S1),
    M(mis_lw, p1, "lw at PSRAM+1", 0, 0x44434241, BUF_P1),
    M(mis_lw, p62, "lw at PSRAM+62 (crosses a 64-byte line)", 0, 0x81807F7E, BUF_P62),
    M(mis_lh, s1, "lh at SRAM+1", 0, 0x00004241, BUF_S1),
    M(mis_lh, p63, "lh at PSRAM+63 (crosses a line)", 0, 0xFFFF807F, BUF_P63),
    M(mis_lhu, p63, "lhu at PSRAM+63 (crosses a line)", 0, 0x0000807F, BUF_P63),
    M(mis_flw, p1, "flw at PSRAM+1", 0, 0x44434241, BUF_P1),
    M(mis_flw, p62, "flw at PSRAM+62 (crosses a line)", 0, 0x81807F7E, BUF_P62),
    M(mis_sw, s1, "sw at SRAM+1", 0xA4A3A2A1, 0xA4A3A2A1, BUF_S1),
    M(mis_sw, p62, "sw at PSRAM+62 (crosses a line)", 0xA4A3A2A1, 0xA4A3A2A1, BUF_P62),
    M(mis_sh, p63, "sh at PSRAM+63 (crosses a line)", 0xB2B1, 0xB2B1, BUF_P63),
    M(mis_fsw, p62, "fsw at PSRAM+62 (crosses a line)", 0xA4A3A2A1, 0xA4A3A2A1, BUF_P62),
};
#define NPROBES (sizeof probes / sizeof probes[0])
#define NO_TRAP 0xFFFFFFFFu

typedef struct {
  uint32_t result, cause, tval, epc, fs;
} outcome_t;

static outcome_t run1(const probe_t *p) {
  static const uint8_t load_init[8] = {0x11, 0x82, 0x33, 0x84, 0x55, 0x66, 0x77, 0x88};
  uint8_t buf[16] __attribute__((aligned(16)));
  uint32_t a = p->a;
  memcpy(buf, load_init, sizeof load_init);
  if (p->buf == BUF_LOAD) a = (uint32_t)buf;
  if (p->buf == BUF_WORD) {
    uint32_t five = 5;
    memcpy(buf, &five, 4);
    a = (uint32_t)buf;
  }
  static uint8_t *psbuf;
  uint8_t sbuf[128] __attribute__((aligned(64)));
  if (p->buf >= BUF_S1) {
    if (!psbuf) psbuf = heap_caps_aligned_alloc(64, 128, MALLOC_CAP_SPIRAM);
    uint8_t *b = p->buf == BUF_S1 ? sbuf : psbuf;
    for (int i = 0; i < 128; i++) b[i] = (uint8_t)(0x40 + i);
    a = (uint32_t)b + (p->buf == BUF_P62 ? 62 : p->buf == BUF_P63 ? 63 : 1);
  }
  /* enable the FPU for this task through ESP-IDF's lazy handler before interrupts are masked */
  __asm__ volatile("fmv.w.x ft0, zero" ::: "ft0");
  outcome_t o;
  isa_trap.cause = NO_TRAP;
  isa_trap.tval = isa_trap.epc = 0;
  isa_trap.resume = (uint32_t)(p->sp ? isa_pad_sp : isa_pad_ret);
  uint32_t mst, old;
  __asm__ volatile("csrrci %0, mstatus, 8" : "=r"(mst)::"memory");
  __asm__ volatile("csrr %0, mtvec" : "=r"(old));
  __asm__ volatile("csrw mtvec, %0" ::"r"(((uint32_t)isa_trap_entry & ~0x3Fu) | (old & 0x3Fu)) : "memory");
  __asm__ volatile("csrr %0, mstatus" : "=r"(o.fs));
  o.result = p->fn(a, p->b);
  __asm__ volatile("csrw mtvec, %0" ::"r"(old) : "memory");
  if (mst & 8) __asm__ volatile("csrsi mstatus, 8" ::: "memory");
  o.fs = (o.fs >> 13) & 3;
  o.cause = isa_trap.cause;
  o.tval = isa_trap.tval;
  o.epc = isa_trap.epc;
  return o;
}

static void probe_all(void *arg) {
  int core;
  __asm__ volatile("csrr %0, mhartid" : "=r"(core));
  int pass = 0, fail = 0, trapped = 0;
  for (unsigned i = 0; i < NPROBES; i++) {
    const probe_t *p = &probes[i];
    outcome_t o = run1(p);
    if (!strncmp(p->name, "lp_time", 7)) o = run1(p); /* timing: the second run, with warm caches */
    int trap = o.cause != NO_TRAP;
    int ok = p->kind == TRAP ? trap : p->kind == EXACT ? (!trap && o.result == p->expect) : !trap;
    pass += ok;
    fail += !ok;
    trapped += trap;
    printf("#JSON {\"isa\":\"%s\",\"ext\":\"%s\",\"insn\":\"%s\",\"core\":%d,\"executed\":%s,", p->name, p->ext, p->insn,
           core, trap ? "false" : "true");
    if (trap)
      printf("\"mcause\":%" PRIu32 ",\"mtval\":\"0x%08" PRIx32 "\",\"mepc_off\":%" PRId32 ",", o.cause, o.tval,
             (int32_t)(o.epc - (uint32_t)p->fn));
    printf("\"result\":\"0x%08" PRIx32 "\",", o.result);
    if (p->kind == EXACT) printf("\"expect\":\"0x%08" PRIx32 "\",", p->expect);
    printf("\"check\":\"%s\",\"fs\":%" PRIu32 ",\"ok\":%s}\n",
           p->kind == EXACT ? "exact" : p->kind == TRAP ? "must-trap" : "executes", o.fs, ok ? "true" : "false");
  }
  printf("#JSON {\"isa_summary\":true,\"core\":%d,\"probes\":%u,\"ok\":%d,\"not_ok\":%d,\"trapped\":%d}\n", core,
         (unsigned)NPROBES, pass, fail, trapped);
}

void isa_cmd(int argc, char **argv) {
  probe_all(NULL);
  p4_on_core1(probe_all, NULL);
}
