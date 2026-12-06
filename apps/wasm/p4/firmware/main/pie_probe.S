/* pie_probe.S — the call into a probe of the `pie` command (pie_probe.c), and the landing pad after a trap.
 *
 * uint32_t pie_call(fn, a0, a1, a2): saves ra, sp, gp, tp and s0-s11 in pie_ctx, calls fn(a0, a1, a2), and restores
 * them all, so a probe may use every register (sp included, if it puts it back before returning). If the probe traps,
 * isa_trap_entry (isa_probe.S) records the trap and resumes at pie_pad, which restores the same registers from pie_ctx
 * and returns 0xDEAD0000.
 */
    .text
    .globl pie_call
    .type pie_call, @function
    .balign 4
pie_call:
    la    t0, pie_ctx
    sw    ra, 0(t0)
    sw    sp, 4(t0)
    sw    gp, 8(t0)
    sw    tp, 12(t0)
    sw    s0, 16(t0)
    sw    s1, 20(t0)
    sw    s2, 24(t0)
    sw    s3, 28(t0)
    sw    s4, 32(t0)
    sw    s5, 36(t0)
    sw    s6, 40(t0)
    sw    s7, 44(t0)
    sw    s8, 48(t0)
    sw    s9, 52(t0)
    sw    s10, 56(t0)
    sw    s11, 60(t0)
    mv    t1, a0
    mv    a0, a1
    mv    a1, a2
    mv    a2, a3
    jalr  ra, 0(t1)
    j     pie_restore

    .globl pie_pad
    .type pie_pad, @function
    .balign 4
pie_pad:
    lui   a0, 0xdead0
pie_restore:
    la    t0, pie_ctx
    lw    ra, 0(t0)
    lw    sp, 4(t0)
    lw    gp, 8(t0)
    lw    tp, 12(t0)
    lw    s0, 16(t0)
    lw    s1, 20(t0)
    lw    s2, 24(t0)
    lw    s3, 28(t0)
    lw    s4, 32(t0)
    lw    s5, 36(t0)
    lw    s6, 40(t0)
    lw    s7, 44(t0)
    lw    s8, 48(t0)
    lw    s9, 52(t0)
    lw    s10, 56(t0)
    lw    s11, 60(t0)
    ret

    .bss
    .balign 4
pie_ctx:
    .space 64
