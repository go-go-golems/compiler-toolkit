/* isa_probe.S — the probes of the ISA probe (isa_probe.c), and the trap handler that catches what they raise.
 *
 * Every probed instruction is emitted with .insn and its machine encoding, so ESP-IDF's -march
 * (rv32imafc_zicsr_zifencei_xesppie) does not matter. The encodings come from the IDF assembler with every extension
 * enabled (ticket CTK-007 scripts/40-isa-probe-encodings.sh), except where noted; scripts/41-isa-probe-verify.sh
 * disassembles this file's object with that -march to check that each .insn is the instruction named beside it.
 *
 * A probe is a leaf function uint32_t probe(uint32_t a, uint32_t b) (a0, a1). It may clobber a0-a7, t0-t6 and fa0-fa2;
 * the trap handler clobbers t5 and t6. Probes that move sp or touch s0/s1 first copy sp, ra, s0, s1 into a5, a4, a2,
 * a3, so that the landing pad isa_pad_sp can restore them after a trap.
 *
 * The trap handler is entered through mtvec while isa_probe.c has interrupts masked on this core (mstatus.MIE = 0).
 * On the P4 (CLIC) an exception jumps to mtvec[31:6] << 6, so the handler is 64-byte aligned. It records mcause, mtval
 * and mepc in isa_trap and resumes at isa_trap.resume, a landing pad that returns 0xDEAD0000 to the caller.
 */
    .option norvc
    .option norelax

    /* In internal RAM (.iram1.*): a 64-byte alignment inside .flash.text would move the section's start from
     * 0x48000020 to 0x48000040, and ESP-IDF's linker script for XIP from PSRAM then fails with ".flash.text VMA
     * overlaps section .flash_rodata_dummy". */
    .section .iram1.p4_isa_trap, "ax"
    .globl isa_trap_entry
    .balign 64
isa_trap_entry:
    csrr  t6, mcause
    la    t5, isa_trap
    sw    t6, 0(t5)
    csrr  t6, mtval
    sw    t6, 4(t5)
    csrr  t6, mepc
    sw    t6, 8(t5)
    lw    t6, 12(t5)
    csrw  mepc, t6
    mret

    .text
    .globl isa_pad_ret
    .balign 4
isa_pad_ret:
    lui   a0, 0xdead0
    ret

    .globl isa_pad_sp
    .balign 4
isa_pad_sp:
    mv    sp, a5
    mv    ra, a4
    mv    s0, a2
    mv    s1, a3
    lui   a0, 0xdead0
    ret

/* a0 = op(a0, a1): one 32-bit instruction */
.macro P32 name, word
    .globl probe_\name
    .balign 4
probe_\name:
    .insn 4, \word
    ret
.endm

/* a0 = op(a0, a1): one 16-bit instruction */
.macro P16 name, half
    .globl probe_\name
    .balign 4
probe_\name:
    .insn 2, \half
    ret
.endm

/* ---- controls */
    P32 add,      0x00b50533   /* add a0,a0,a1: must execute */
    P16 c_unimp,  0x0000       /* the defined illegal 16-bit instruction: must trap with mcause 2 */

/* ---- Zba */
    P32 sh1add,   0x20b52533
    P32 sh2add,   0x20b54533
    P32 sh3add,   0x20b56533
/* ---- Zbb */
    P32 andn,     0x40b57533
    P32 orn,      0x40b56533
    P32 xnor,     0x40b54533
    P32 clz,      0x60051513
    P32 ctz,      0x60151513
    P32 cpop,     0x60251513
    P32 max,      0x0ab56533
    P32 maxu,     0x0ab57533
    P32 min,      0x0ab54533
    P32 minu,     0x0ab55533
    P32 sext_b,   0x60451513   /* hand-encoded (the assembler compresses it with Zcb): clz's with imm 0x604 */
    P32 sext_h,   0x60551513   /* imm 0x605 */
    P32 zext_h,   0x08054533   /* pack a0,a0,zero */
    P32 rol,      0x60b51533
    P32 ror,      0x60b55533
    P32 rori,     0x60855513   /* rori a0,a0,8 */
    P32 orc_b,    0x28755513
    P32 rev8,     0x69855513
/* ---- Zbs */
    P32 bclr,     0x48b51533
    P32 bclri,    0x48551513   /* bit 5 */
    P32 bext,     0x48b55533
    P32 bexti,    0x48555513
    P32 binv,     0x68b51533
    P32 binvi,    0x68551513
    P32 bset,     0x28b51533
    P32 bseti,    0x28551513
/* ---- Zbc */
    P32 clmul,    0x0ab51533
    P32 clmulh,   0x0ab53533
    P32 clmulr,   0x0ab52533
/* ---- Zbkb */
    P32 pack,     0x08b54533
    P32 packh,    0x08b57533
    P32 brev8,    0x68755513
    P32 zip,      0x08f51513
    P32 unzip,    0x08f55513
/* ---- Zicond */
    P32 czero_eqz, 0x0eb55533
    P32 czero_nez, 0x0eb57533
/* ---- Zcb: 16-bit; the loads and stores take the buffer's address in a0 */
    P16 c_zext_b, 0x9d61
    P16 c_sext_b, 0x9d65
    P16 c_zext_h, 0x9d69
    P16 c_sext_h, 0x9d6d
    P16 c_not,    0x9d75
    P16 c_mul,    0x9d4d       /* c.mul a0,a1 */
    P16 c_lbu,    0x8148       /* c.lbu a0,1(a0) */
    P16 c_lhu,    0x8528       /* c.lhu a0,2(a0) */
    P16 c_lh,     0x8568       /* c.lh a0,2(a0) */

    .globl probe_c_sb
    .balign 4
probe_c_sb:                    /* c.sb a1,3(a0); a0 = lbu 3(a0) */
    .insn 2, 0x896c
    lbu   a0, 3(a0)
    ret

    .globl probe_c_sh
    .balign 4
probe_c_sh:                    /* c.sh a1,2(a0); a0 = lhu 2(a0) */
    .insn 2, 0x8d2c
    lhu   a0, 2(a0)
    ret

/* ---- Zcmp: they move sp and touch ra, s0, s1 */
.macro SAVE_SP
    mv    a5, sp
    mv    a4, ra
    mv    a2, s0
    mv    a3, s1
.endm

    /* cm.push {ra},-16; cm.pop {ra},16. Returns (old sp - sp after push) | (stored ra != ra) << 8
     * | (sp after pop != old sp) << 9: 16 when both work. */
    .globl probe_cm_push_pop
    .balign 4
probe_cm_push_pop:
    SAVE_SP
    .insn 2, 0xb842            /* cm.push {ra},-16 */
    sub   a0, a5, sp
    lw    a1, 12(sp)
    .insn 2, 0xba42            /* cm.pop {ra},16 */
    xor   a1, a1, a4
    snez  a1, a1
    slli  a1, a1, 8
    or    a0, a0, a1
    xor   a1, a5, sp
    snez  a1, a1
    slli  a1, a1, 9
    or    a0, a0, a1
    mv    sp, a5
    mv    ra, a4
    ret

    /* A call to a function that does cm.push {ra,s0-s1},-32, changes s0 and s1, and returns with
     * cm.popret {ra,s0-s1},32. Returns 0x55 | (s0 changed) << 8 | (s1 changed) << 9 | (sp changed) << 10: 0x55. */
    .globl probe_cm_popret
    .balign 4
probe_cm_popret:
    SAVE_SP
    jal   ra, 1f
    li    a0, 0x55
    xor   a1, s0, a2
    snez  a1, a1
    slli  a1, a1, 8
    or    a0, a0, a1
    xor   a1, s1, a3
    snez  a1, a1
    slli  a1, a1, 9
    or    a0, a0, a1
    xor   a1, sp, a5
    snez  a1, a1
    slli  a1, a1, 10
    or    a0, a0, a1
    mv    sp, a5
    mv    ra, a4
    mv    s0, a2
    mv    s1, a3
    ret
1:  .insn 2, 0xb866            /* cm.push {ra,s0-s1},-32 */
    li    s0, 0x1234
    li    s1, 0x5678
    .insn 2, 0xbe66            /* cm.popret {ra,s0-s1},32 */

    /* cm.mva01s s0,s1 (a0 = s0, a1 = s1): hand-encoded 0xac66 (binutils 2.43 lacks it). Returns 0 when it works. */
    .globl probe_cm_mva01s
    .balign 4
probe_cm_mva01s:
    SAVE_SP
    .insn 2, 0xac66
    xor   a0, a0, a2
    xor   a1, a1, a3
    or    a0, a0, a1
    ret

    /* cm.mvsa01 s0,s1 (s0 = a0, s1 = a1): hand-encoded 0xac26. Returns s0 | s1 << 8, then restores them. */
    .globl probe_cm_mvsa01
    .balign 4
probe_cm_mvsa01:
    SAVE_SP
    .insn 2, 0xac26
    slli  a1, s1, 8
    or    a0, s0, a1
    mv    s0, a2
    mv    s1, a3
    ret

/* ---- Zcmt: its CSR, jvt (0x017) */
    .globl probe_csr_jvt
    .balign 4
probe_csr_jvt:
    .insn 4, 0x01702573        /* csrrs a0,0x017,zero */
    ret

/* ---- Zfa (single precision): operands as bit patterns in a0, a1 (moved to fa1, fa2); result from fa0 */
.macro PF2 name, word
    .globl probe_\name
    .balign 4
probe_\name:
    fmv.w.x fa1, a0
    fmv.w.x fa2, a1
    .insn 4, \word
    fmv.x.w a0, fa0
    ret
.endm
/* the same with an integer result in a0 */
.macro PFX name, word
    .globl probe_\name
    .balign 4
probe_\name:
    fmv.w.x fa1, a0
    fmv.w.x fa2, a1
    .insn 4, \word
    ret
.endm
    PF2 fli_1,      0xf0180553  /* fli.s fa0,1.0 */
    PF2 fli_quarter, 0xf0140553 /* fli.s fa0,0.25 */
    PF2 fli_inf,    0xf01f0553  /* fli.s fa0,inf */
    PF2 fminm,      0x28c5a553  /* fminm.s fa0,fa1,fa2 */
    PF2 fmaxm,      0x28c5b553  /* fmaxm.s fa0,fa1,fa2 */
    PF2 fround,     0x4045b553  /* fround.s fa0,fa1,rup */
    PF2 froundnx,   0x4055a553  /* froundnx.s fa0,fa1,rdn */
    PFX fleq,       0xa0c5c553  /* fleq.s a0,fa1,fa2 */
    PFX fltq,       0xa0c5d553  /* fltq.s a0,fa1,fa2 */
/* ---- Zfhmin: fcvt.s.h fa0,fa1 (hand-encoded: funct7 0x20, rs2 2, rm 0); the half in a0's low 16 bits, NaN-boxed */
    PF2 fcvt_s_h,   0x40258553

/* ---- A (in ESP-IDF's -march; a sanity check): amoadd.w t0,a1,(a0); returns the new word + the old one */
    .globl probe_amoadd
    .balign 4
probe_amoadd:
    .insn 4, 0x00b522af        /* amoadd.w t0,a1,(a0) */
    lw    a0, 0(a0)
    add   a0, a0, t0
    ret

/* ---- CSRs: a0 = the CSR (csrrs a0,csr,zero) */
.macro PCSR name, csr
    .globl probe_csr_\name
    .balign 4
probe_csr_\name:
    csrr  a0, \csr
    ret
.endm
    PCSR misa,      0x301
    PCSR mvendorid, 0xf11
    PCSR marchid,   0xf12
    PCSR mimpid,    0xf13
    PCSR mhartid,   0xf14
    PCSR mcycle,    0xb00
    PCSR cycle,     0xc00
    PCSR time,      0xc01
    PCSR instret,   0xc02
    PCSR lp_start0, 0x7c6
    PCSR lp_end0,   0x7c7
    PCSR lp_count0, 0x7c8
    PCSR lp_start1, 0x7c9
    PCSR lp_end1,   0x7ca
    PCSR lp_count1, 0x7cb
    PCSR hwlp_state, 0x7f1

/* ---- hardware loops (Xesploop, part of IDF's xesppie). The loop body runs from the instruction after the setup to
 * the end label, inclusive. Each returns how often the body's last instruction ran | LOOP0_COUNT afterwards << 16. */

    /* esp.lp.setupi 0,10,+8 (0x00a2502b): count 10 from the immediate */
    .globl probe_lp_setupi
    .balign 4
probe_lp_setupi:
    li    a0, 0
    .insn 4, 0x00a2502b
    addi  a1, a1, 1
    addi  a0, a0, 1            /* end */
    csrr  t0, 0x7c8
    slli  t0, t0, 16
    or    a0, a0, t0
    ret

    /* esp.lp.setup 0,a1,+8 (0x0045c02b): count from a1 */
    .globl probe_lp_setup
    .balign 4
probe_lp_setup:
    li    a0, 0
    .insn 4, 0x0045c02b
    addi  a2, a2, 1
    addi  a0, a0, 1            /* end */
    csrr  t0, 0x7c8
    slli  t0, t0, 16
    or    a0, a0, t0
    ret

    /* esp.lp.starti 0,+12 (0x0060002b); esp.lp.endi 0,+12 (0x0060102b); esp.lp.counti 0,5 (0x0050302b) */
    .globl probe_lp_manual
    .balign 4
probe_lp_manual:
    li    a0, 0
    .insn 4, 0x0060002b
    .insn 4, 0x0060102b
    .insn 4, 0x0050302b
    addi  a2, a2, 1            /* start */
    addi  a0, a0, 1            /* end */
    csrr  t0, 0x7c8
    slli  t0, t0, 16
    or    a0, a0, t0
    ret

    /* the loop CSRs written directly: start, end, then count = 4 */
    .globl probe_lp_csr
    .balign 4
probe_lp_csr:
    li    a0, 0
    la    t0, 1f
    csrw  0x7c6, t0
    la    t0, 2f
    csrw  0x7c7, t0
    li    t0, 4
    csrw  0x7c8, t0
1:  addi  a2, a2, 1
2:  addi  a0, a0, 1
    csrr  t0, 0x7c8
    slli  t0, t0, 16
    or    a0, a0, t0
    ret

    /* cycles of 1000 iterations of a two-instruction body: hardware loop (esp.lp.setup 0,a1,+8) ... */
    .globl probe_lp_time_hw
    .balign 4
probe_lp_time_hw:
    li    a1, 1000
    csrr  t0, 0xb00
    .insn 4, 0x0045c02b
    addi  a2, a2, 1
    addi  a3, a3, 1            /* end */
    csrr  t1, 0xb00
    sub   a0, t1, t0
    ret

    /* ... and the same body with a counter and a branch */
    .globl probe_lp_time_br
    .balign 4
probe_lp_time_br:
    li    a1, 1000
    csrr  t0, 0xb00
1:  addi  a2, a2, 1
    addi  a3, a3, 1
    addi  a1, a1, -1
    bnez  a1, 1b
    csrr  t1, 0xb00
    sub   a0, t1, t0
    ret

/* ---- misaligned loads and stores (CTK-007 R3): Wasm accesses may be misaligned and the RV32 backend emits plain
 * lw/lh/lhu/sw/sh/flw/fsw for them. a0 = an address with the misalignment under test (isa_probe.c's BUF_S1, BUF_P1,
 * BUF_P62, BUF_P63); a store writes a1 and reads the bytes back one by one. */
.macro RD4 /* a0 = the four bytes at 0(a0), little-endian */
    lbu   t0, 0(a0)
    lbu   t1, 1(a0)
    lbu   t2, 2(a0)
    lbu   t3, 3(a0)
    slli  t1, t1, 8
    slli  t2, t2, 16
    slli  t3, t3, 24
    or    t0, t0, t1
    or    t2, t2, t3
    or    a0, t0, t2
.endm
    .globl probe_mis_lw
    .balign 4
probe_mis_lw:
    lw    a0, 0(a0)
    ret
    .globl probe_mis_lh
    .balign 4
probe_mis_lh:
    lh    a0, 0(a0)
    ret
    .globl probe_mis_lhu
    .balign 4
probe_mis_lhu:
    lhu   a0, 0(a0)
    ret
    .globl probe_mis_flw
    .balign 4
probe_mis_flw:
    flw   fa0, 0(a0)
    fmv.x.w a0, fa0
    ret
    .globl probe_mis_sw
    .balign 4
probe_mis_sw:
    sw    a1, 0(a0)
    RD4
    ret
    .globl probe_mis_sh
    .balign 4
probe_mis_sh:
    sh    a1, 0(a0)
    lbu   t0, 0(a0)
    lbu   t1, 1(a0)
    slli  t1, t1, 8
    or    a0, t0, t1
    ret
    .globl probe_mis_fsw
    .balign 4
probe_mis_fsw:
    fmv.w.x fa0, a1
    fsw   fa0, 0(a0)
    RD4
    ret
