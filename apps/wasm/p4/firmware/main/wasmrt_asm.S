/* wasmrt_asm.S — the assembly of the RV32 Wasm runtime (wasmrt.c): the entry from C into compiled code, the trap entry
 * that leaves it (a longjmp), and the stub of host functions. The ABI is CTK-007's reference/02-the-rv32-runtime-abi.md:
 * s9 = the context, s10 = memlimit, s11 = membase (pinned, not callee-saved in compiled code); t5/t6 scratch; the
 * internal convention puts the legal values of the parameters in a0-a7 / fa0-fa7 by class, then in stack words at
 * sp + 4k; results the same way (stack results at the caller's sp + 4k).
 *
 * uint32_t ctkw_enter(ctkw_call_t *c)
 *   c->code is the entry (a function object's code), c->ctx its context, c->obj the object (in t6 at the call, as the
 *   calling sequence through function objects leaves it, for host functions); c->x[8], c->f[8] the argument registers and
 *   c->stack[c->nstack] the argument words. Saves ra, s0-s11 and fs0-fs11 in its frame (the jump buffer), links the
 *   frame into ctkw_jb, reserves the outgoing area (nstack words, 16-aligned), sets s9/s10/s11, calls; then stores
 *   a0-a7, fa0-fa7 and the area's words back into c and returns 0. A trap (__ctkw_trap) returns the trap code instead,
 *   from the innermost ctkw_enter's frame.
 *
 * __ctkw_trap: reached by `tail` from compiled code (t6 = the trap code, t5 = an element index) or from C through
 *   ctkw_trap_c(code, index); records both in ctkw_trap_info and unwinds to the innermost ctkw_enter.
 *
 * ctkw_host_entry: the code of every host function object. The calling sequence leaves the function object in t6;
 *   the stub saves a0-a7 and fa0-fa7 in its frame and calls ctkw_host_dispatch(obj, regs, stack) (regs: x[8] then
 *   f[8]; stack: the caller's argument words), which may rewrite regs and stack words with the results.
 */
    .section .text.wasmrt, "ax"

#define C_CODE   0
#define C_CTX    4
#define C_NSTACK 8
#define C_OBJ    12
#define C_X      16
#define C_F      48
#define C_STACK  80

#define F_RA    0
#define F_S     4
#define F_FS    52
#define F_PREV  100
#define F_C     104
#define FRAME   112

    .globl ctkw_enter
    .type ctkw_enter, @function
    .balign 4
ctkw_enter:
    addi  sp, sp, -FRAME
    sw    ra, F_RA(sp)
    sw    s0, F_S+0(sp)
    sw    s1, F_S+4(sp)
    sw    s2, F_S+8(sp)
    sw    s3, F_S+12(sp)
    sw    s4, F_S+16(sp)
    sw    s5, F_S+20(sp)
    sw    s6, F_S+24(sp)
    sw    s7, F_S+28(sp)
    sw    s8, F_S+32(sp)
    sw    s9, F_S+36(sp)
    sw    s10, F_S+40(sp)
    sw    s11, F_S+44(sp)
    fsw   fs0, F_FS+0(sp)
    fsw   fs1, F_FS+4(sp)
    fsw   fs2, F_FS+8(sp)
    fsw   fs3, F_FS+12(sp)
    fsw   fs4, F_FS+16(sp)
    fsw   fs5, F_FS+20(sp)
    fsw   fs6, F_FS+24(sp)
    fsw   fs7, F_FS+28(sp)
    fsw   fs8, F_FS+32(sp)
    fsw   fs9, F_FS+36(sp)
    fsw   fs10, F_FS+40(sp)
    fsw   fs11, F_FS+44(sp)
    sw    a0, F_C(sp)
    la    t0, ctkw_jb
    lw    t1, 0(t0)
    sw    t1, F_PREV(sp)
    sw    sp, 0(t0)
    mv    s0, a0                /* s0 = c, s1 = the frame: both callee-saved for compiled code */
    mv    s1, sp
    lw    t0, C_NSTACK(s0)      /* the outgoing area: nstack words, 16-aligned */
    slli  t0, t0, 2
    addi  t0, t0, 15
    andi  t0, t0, -16
    sub   sp, sp, t0
    lw    t0, C_NSTACK(s0)
    addi  t1, s0, C_STACK
    mv    t2, sp
1:  beqz  t0, 2f
    lw    t3, 0(t1)
    sw    t3, 0(t2)
    addi  t1, t1, 4
    addi  t2, t2, 4
    addi  t0, t0, -1
    j     1b
2:  lw    t5, C_CODE(s0)
    lw    s9, C_CTX(s0)
    lw    s11, 0(s9)            /* membase */
    lw    s10, 8(s9)            /* memlimit */
    flw   fa0, C_F+0(s0)
    flw   fa1, C_F+4(s0)
    flw   fa2, C_F+8(s0)
    flw   fa3, C_F+12(s0)
    flw   fa4, C_F+16(s0)
    flw   fa5, C_F+20(s0)
    flw   fa6, C_F+24(s0)
    flw   fa7, C_F+28(s0)
    lw    a0, C_X+0(s0)
    lw    a1, C_X+4(s0)
    lw    a2, C_X+8(s0)
    lw    a3, C_X+12(s0)
    lw    a4, C_X+16(s0)
    lw    a5, C_X+20(s0)
    lw    a6, C_X+24(s0)
    lw    a7, C_X+28(s0)
    lw    t6, C_OBJ(s0)
    jalr  t5
    sw    a0, C_X+0(s0)
    sw    a1, C_X+4(s0)
    sw    a2, C_X+8(s0)
    sw    a3, C_X+12(s0)
    sw    a4, C_X+16(s0)
    sw    a5, C_X+20(s0)
    sw    a6, C_X+24(s0)
    sw    a7, C_X+28(s0)
    fsw   fa0, C_F+0(s0)
    fsw   fa1, C_F+4(s0)
    fsw   fa2, C_F+8(s0)
    fsw   fa3, C_F+12(s0)
    fsw   fa4, C_F+16(s0)
    fsw   fa5, C_F+20(s0)
    fsw   fa6, C_F+24(s0)
    fsw   fa7, C_F+28(s0)
    lw    t0, C_NSTACK(s0)      /* the stack words back (results that did not fit in registers) */
    addi  t1, s0, C_STACK
    mv    t2, sp
3:  beqz  t0, 4f
    lw    t3, 0(t2)
    sw    t3, 0(t1)
    addi  t1, t1, 4
    addi  t2, t2, 4
    addi  t0, t0, -1
    j     3b
4:  sub   t0, s1, sp            /* sp as compiled code returned it: report a mismatch (it would be a backend bug) */
    la    t1, ctkw_sp_delta
    sw    t0, 0(t1)
    mv    sp, s1
    li    a0, 0
ctkw_unwind:                    /* sp = an ctkw_enter frame, a0 = what that ctkw_enter returns */
    la    t0, ctkw_jb
    lw    t1, F_PREV(sp)
    sw    t1, 0(t0)
    lw    ra, F_RA(sp)
    lw    s0, F_S+0(sp)
    lw    s1, F_S+4(sp)
    lw    s2, F_S+8(sp)
    lw    s3, F_S+12(sp)
    lw    s4, F_S+16(sp)
    lw    s5, F_S+20(sp)
    lw    s6, F_S+24(sp)
    lw    s7, F_S+28(sp)
    lw    s8, F_S+32(sp)
    lw    s9, F_S+36(sp)
    lw    s10, F_S+40(sp)
    lw    s11, F_S+44(sp)
    flw   fs0, F_FS+0(sp)
    flw   fs1, F_FS+4(sp)
    flw   fs2, F_FS+8(sp)
    flw   fs3, F_FS+12(sp)
    flw   fs4, F_FS+16(sp)
    flw   fs5, F_FS+20(sp)
    flw   fs6, F_FS+24(sp)
    flw   fs7, F_FS+28(sp)
    flw   fs8, F_FS+32(sp)
    flw   fs9, F_FS+36(sp)
    flw   fs10, F_FS+40(sp)
    flw   fs11, F_FS+44(sp)
    addi  sp, sp, FRAME
    ret
    .size ctkw_enter, . - ctkw_enter

    .globl __ctkw_trap
    .type __ctkw_trap, @function
    .balign 4
__ctkw_trap:
    la    t0, ctkw_trap_info
    sw    t6, 0(t0)
    sw    t5, 4(t0)
    la    t0, ctkw_jb
    lw    t1, 0(t0)
    beqz  t1, 5f                /* a trap outside ctkw_enter: a runtime bug */
    mv    sp, t1
    mv    a0, t6
    j     ctkw_unwind
5:  call  ctkw_trap_outside     /* aborts */
    .size __ctkw_trap, . - __ctkw_trap

    .globl ctkw_trap_c
    .type ctkw_trap_c, @function
    .balign 4
ctkw_trap_c:                    /* void ctkw_trap_c(uint32_t code, uint32_t index), never returns */
    mv    t6, a0
    mv    t5, a1
    j     __ctkw_trap
    .size ctkw_trap_c, . - ctkw_trap_c

#define H_X     0
#define H_F     32
#define H_RA    76
#define HFRAME  80

    .globl ctkw_host_entry
    .type ctkw_host_entry, @function
    .balign 4
ctkw_host_entry:
    addi  sp, sp, -HFRAME
    sw    ra, H_RA(sp)
    sw    a0, H_X+0(sp)
    sw    a1, H_X+4(sp)
    sw    a2, H_X+8(sp)
    sw    a3, H_X+12(sp)
    sw    a4, H_X+16(sp)
    sw    a5, H_X+20(sp)
    sw    a6, H_X+24(sp)
    sw    a7, H_X+28(sp)
    fsw   fa0, H_F+0(sp)
    fsw   fa1, H_F+4(sp)
    fsw   fa2, H_F+8(sp)
    fsw   fa3, H_F+12(sp)
    fsw   fa4, H_F+16(sp)
    fsw   fa5, H_F+20(sp)
    fsw   fa6, H_F+24(sp)
    fsw   fa7, H_F+28(sp)
    mv    a0, t6
    mv    a1, sp
    addi  a2, sp, HFRAME
    call  ctkw_host_dispatch
    lw    a0, H_X+0(sp)
    lw    a1, H_X+4(sp)
    lw    a2, H_X+8(sp)
    lw    a3, H_X+12(sp)
    lw    a4, H_X+16(sp)
    lw    a5, H_X+20(sp)
    lw    a6, H_X+24(sp)
    lw    a7, H_X+28(sp)
    flw   fa0, H_F+0(sp)
    flw   fa1, H_F+4(sp)
    flw   fa2, H_F+8(sp)
    flw   fa3, H_F+12(sp)
    flw   fa4, H_F+16(sp)
    flw   fa5, H_F+20(sp)
    flw   fa6, H_F+24(sp)
    flw   fa7, H_F+28(sp)
    lw    ra, H_RA(sp)
    addi  sp, sp, HFRAME
    ret
    .size ctkw_host_entry, . - ctkw_host_entry
