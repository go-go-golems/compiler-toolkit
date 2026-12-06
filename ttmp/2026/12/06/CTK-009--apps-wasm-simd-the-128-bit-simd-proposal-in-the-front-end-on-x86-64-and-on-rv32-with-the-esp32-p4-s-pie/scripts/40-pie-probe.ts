// 40-pie-probe.ts — CTK-009 S4: run PIE (xesppie) code on the ESP32-P4 with the firmware's `pie` command
// (apps/wasm/p4/firmware/main/pie_probe.c) and record what it does, raw, for offline analysis.
//
//   node --conditions=ctk-source 40-pie-probe.ts smoke                  one store, the PIE state CSR, the PIE registers' boot values
//   node --conditions=ctk-source 40-pie-probe.ts sem OUT.jsonl [--only RE] [--seed N] [--cases N]
//   node --conditions=ctk-source 40-pie-probe.ts mem OUT.jsonl          loads/stores at every alignment, post-increments, traps
//   node --conditions=ctk-source 40-pie-probe.ts time OUT.jsonl [--only RE] [--l L]
//   ... --dry: assemble only (no board)
//
// Every probe is assembled by ESP-IDF 5.4.2's GNU as with -march=rv32imafc_zicsr_zifencei_xesppie, so its bytes are the
// reference encodings. A probe is called as f(a0 = data, a1 = 1 KB of internal RAM, a2 = rep) on core 1 with
// interrupts masked (see pie_probe.c); its record is one JSON line: name, asm, the input bytes, the output bytes, the
// firmware's reply (result, cycles of each call, trap). Needs the board lease
// (/home/manuel/code/wesen/2026-12-04--gb-riscv32/tools/board-lock.sh acquire ctk-009-pie).
//
// Templates:
//   sem   per case 80 input bytes: q0 q1 q2 q3 (16 bytes each), then words for a2 a3 a4 a5; the probe loads them, runs
//         `pre` and the instruction, stores q0..q3, a2..a5, and SAR, SAR_BYTES, CFG, FFT_BIT_WIDTH (96 output bytes)
//   mem   per case: a 64-byte buffer of bytes 0x40 + i at a 16-aligned address (in PSRAM, or copied to internal RAM),
//         an address register = buffer + offset; the instruction; q0, q1, the address register and the buffer after
//   time  f(): li t0, L; loop: K copies of the body; addi t0, -1; bnez; the cycles of the third call, minus the same
//         loop with an empty body
import { execFileSync } from 'node:child_process';
import { appendFileSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Port } from '../../../../../../apps/wasm/p4/host/serial.ts';

const BIN = join(process.env['HOME']!, '.espressif/tools/riscv32-esp-elf/esp-14.2.0_20241119/riscv32-esp-elf/bin');
const MARCH = '-march=rv32imafc_zicsr_zifencei_xesppie';
const args = process.argv.slice(2);
const opt = (k: string, d: string) => (args.includes(k) ? args[args.indexOf(k) + 1]! : d);
const dry = args.includes('--dry');
const only = args.includes('--only') ? new RegExp(opt('--only', '')) : null;

// ------------------------------------------------------------------ assembling
const work = mkdtempSync(join(tmpdir(), 'pie-probe-'));
export function assemble(src: string): Uint8Array {
  const s = join(work, 'p.S'), o = join(work, 'p.o'), b = join(work, 'p.bin');
  writeFileSync(s, `.text\n.option norelax\n.globl f\nf:\n${src}\n`);
  try {
    execFileSync(join(BIN, 'riscv32-esp-elf-as'), [MARCH, '-o', o, s], { stdio: ['ignore', 'pipe', 'pipe'] });
  } catch (e) {
    throw new Error(`as: ${String((e as { stderr?: Buffer }).stderr)}\n${src}`);
  }
  execFileSync(join(BIN, 'riscv32-esp-elf-objcopy'), ['-O', 'binary', '-j', '.text', o, b]);
  return new Uint8Array(readFileSync(b));
}
const hex = (b: Uint8Array) => Buffer.from(b).toString('hex');
const unhex = (s: string) => new Uint8Array(Buffer.from(s, 'hex'));

// ------------------------------------------------------------------ the board
let port: Port | null = null;
interface Reply { result: string; trapped: boolean; mcause?: string; mtval?: string; mepc_off?: number; cycles: number[]; pie_state_before: number; pie_state_after: number; data: string; sram: string }
function run(code: Uint8Array, input: Uint8Array, dlen: number, reps = 1, slen = 0): Reply & { doff: number } {
  const doff = (code.length + 15) & ~15;
  const blob = new Uint8Array(doff + input.length);
  blob.set(code);
  blob.set(input, doff);
  if (blob.length > 2048) throw new Error(`probe too large: ${blob.length} bytes`);
  if (dry) return { result: '0x0', trapped: false, cycles: [0, 0, 0, 0], pie_state_before: 0, pie_state_after: 0, data: '00'.repeat(dlen), sram: '', doff };
  port ??= new Port();
  const lines = port.command(`pie ${hex(blob)} ${doff} ${dlen} ${reps} ${slen}`, 30_000);
  const err = lines.find((l) => l.startsWith('#ERR'));
  if (err) throw new Error(err);
  const j = Port.json(lines)[0] as unknown as Reply;
  if (!j) throw new Error(`no #JSON in reply: ${lines.join(' | ')}`);
  return { ...j, doff };
}

// ------------------------------------------------------------------ inputs
function rng(seed: number) {
  let s = seed >>> 0 || 1;
  return () => {
    s ^= s << 13; s >>>= 0; s ^= s >>> 17; s ^= s << 5; s >>>= 0;
    return s;
  };
}
const EDGE32 = [0, 1, 2, 0x7f, 0x80, 0xff, 0x7fff, 0x8000, 0xffff, 0x7fffffff, 0x80000000, 0xffffffff, 0xfffffffe, 0x01010101, 0x80808080, 0x7f7f7f7f, 0x00ff00ff, 0x7fff8000, 0x80007fff, 0x12345678];
/** 16 random bytes: uniform, or words from EDGE32, or bytes/halves from the edges */
function vec(r: () => number): number[] {
  const kind = r() % 4, out: number[] = [];
  for (let w = 0; w < 4; w++) {
    let x = kind === 0 ? r() : kind === 1 ? EDGE32[r() % EDGE32.length]! : kind === 2 ? [0, 0x7f, 0x80, 0xff, 1, 0xfe, 0x81, 0x40][r() % 8]! * 0x01010101 ^ (r() & 0x00ff00ff * (r() & 1)) : (r() & 0xffff) * ((r() & 1) ? 0x10001 : 1);
    x >>>= 0;
    for (let b = 0; b < 4; b++) out.push((x >>> (8 * b)) & 255);
  }
  return out;
}
const word = (x: number) => [x & 255, (x >>> 8) & 255, (x >>> 16) & 255, (x >>> 24) & 255];

// ------------------------------------------------------------------ sem: one instruction on q0..q3 / a2..a5
interface Sem { name: string; op: string; pre?: string; x?: (r: () => number, i: number) => number[] }
const SAR = (lo: number, hi: number) => (r: () => number, i: number) => [r(), r(), r(), lo + (i % (hi - lo + 1))];
const S6 = ['s8', 'u8', 's16', 'u16', 's32', 'u32'];
const SEMS: Sem[] = [
  { name: 'zero.q', op: 'esp.zero.q q2' },
  ...['andq', 'orq', 'xorq'].map((o) => ({ name: o, op: `esp.${o} q2, q0, q1` })),
  { name: 'notq', op: 'esp.notq q2, q0' },
  ...['vadd', 'vsub', 'vmin', 'vmax'].flatMap((o) => S6.map((t) => ({ name: `${o}.${t}`, op: `esp.${o}.${t} q2, q0, q1` }))),
  ...['vadd', 'vsub'].flatMap((o) => S6.map((t) => ({ name: `${o}.${t}/sar`, op: `esp.${o}.${t} q2, q0, q1`, pre: 'esp.movx.w.sar a5', x: SAR(0, 31) }))),
  ...['s8', 'u8', 's16', 'u16'].map((t) => ({ name: `vmul.${t}/sar0`, op: `esp.vmul.${t} q2, q0, q1`, pre: 'esp.movx.w.sar a5', x: SAR(0, 0) })),
  ...['s8', 'u8', 's16', 'u16'].map((t) => ({ name: `vmul.${t}/sar`, op: `esp.vmul.${t} q2, q0, q1`, pre: 'esp.movx.w.sar a5', x: SAR(0, 31) })),
  { name: 'vmul.s32.s16xs16/sar0', op: 'esp.vmul.s32.s16xs16 q2, q3, q0, q1', pre: 'esp.movx.w.sar a5', x: SAR(0, 0) },
  { name: 'vmul.s32.s16xs16/sar', op: 'esp.vmul.s32.s16xs16 q2, q3, q0, q1', pre: 'esp.movx.w.sar a5', x: SAR(0, 31) },
  { name: 'vmul.s16.s8xs8/sar0', op: 'esp.vmul.s16.s8xs8 q2, q3, q0, q1', pre: 'esp.movx.w.sar a5', x: SAR(0, 0) },
  ...['eq', 'gt', 'lt'].flatMap((c) => S6.map((t) => ({ name: `vcmp.${c}.${t}`, op: `esp.vcmp.${c}.${t} q2, q0, q1` }))),
  ...['8', '16', '32'].map((w) => ({ name: `vabs.${w}`, op: `esp.vabs.${w} q2, q0` })),
  { name: 'vsl.32', op: 'esp.vsl.32 q2, q0', pre: 'esp.movx.w.sar a5', x: SAR(0, 63) },
  { name: 'vsr.s32', op: 'esp.vsr.s32 q2, q0', pre: 'esp.movx.w.sar a5', x: SAR(0, 63) },
  { name: 'vsr.u32', op: 'esp.vsr.u32 q2, q0', pre: 'esp.movx.w.sar a5', x: SAR(0, 63) },
  ...['vsld', 'vsrd'].flatMap((o) => ['8', '16', '32'].map((w) => ({ name: `${o}.${w}`, op: `esp.${o}.${w} q2, q0, q1`, pre: 'esp.movx.w.sar a5', x: SAR(0, 31) }))),
  ...['vsadds', 'vssubs'].flatMap((o) => ['s8', 'u8', 's16', 'u16'].map((t) => ({ name: `${o}.${t}`, op: `esp.${o}.${t} q2, q0, a2` }))),
  ...S6.map((t) => ({ name: `vsat.${t}`, op: `esp.vsat.${t} q2, q0, a2, a3` })),
  { name: 'vclamp.s16/3', op: 'esp.vclamp.s16 q2, q0, 3' },
  { name: 'vclamp.s16/15', op: 'esp.vclamp.s16 q2, q0, 15' },
  ...['s8', 'u8', 's16', 'u16'].map((t) => ({ name: `vext.${t}`, op: `esp.vext.${t} q2, q3, q0` })),
  ...['vzip', 'vunzip'].flatMap((o) => ['8', '16', '32'].map((w) => ({ name: `${o}.${w}`, op: `esp.${o}.${w} q0, q1` }))),
  ...[0, 1, 2, 3].flatMap((l) => [{ name: `movi.32.a/${l}`, op: `esp.movi.32.a q0, a2, ${l}` }, { name: `movi.32.q/${l}`, op: `esp.movi.32.q q2, a2, ${l}` }]),
  ...[0, 1, 5, 7].flatMap((l) => [{ name: `movi.16.a/${l}`, op: `esp.movi.16.a q0, a2, ${l}` }, { name: `movi.16.q/${l}`, op: `esp.movi.16.q q2, a2, ${l}` }]),
  ...[0, 1, 6, 15].flatMap((l) => [{ name: `movi.8.a/${l}`, op: `esp.movi.8.a q0, a2, ${l}` }, { name: `movi.8.q/${l}`, op: `esp.movi.8.q q2, a2, ${l}` }]),
  { name: 'src.q', op: 'esp.src.q q2, q0, q1', pre: 'esp.movx.w.sar.bytes a5', x: SAR(0, 15) },
  ...[0, 1, 4, 15].flatMap((k) => [{ name: `srci.2q/${k}`, op: `esp.srci.2q q0, q1, ${k}` }, { name: `slci.2q/${k}`, op: `esp.slci.2q q0, q1, ${k}` }]),
  { name: 'movx.sar', op: 'esp.movx.w.sar a2\n esp.movx.r.sar a3' },
  { name: 'movx.sar.bytes', op: 'esp.movx.w.sar.bytes a2\n esp.movx.r.sar.bytes a3' },
  { name: 'movx.cfg', op: 'esp.movx.r.cfg a4\n esp.movx.w.cfg a2\n esp.movx.r.cfg a3\n esp.movx.w.cfg a4' },
];

function semProbe(s: Sem): string {
  return [
    'lw t0, 0(a0)', 'addi s0, a0, 16', 'lw t1, 4(a0)', 'add s1, a0, t1',
    '1:',
    'esp.vld.128.ip q0, s0, 16', 'esp.vld.128.ip q1, s0, 16', 'esp.vld.128.ip q2, s0, 16', 'esp.vld.128.ip q3, s0, 16',
    'lw a2, 0(s0)', 'lw a3, 4(s0)', 'lw a4, 8(s0)', 'lw a5, 12(s0)', 'addi s0, s0, 16',
    s.pre ?? '', s.op,
    'esp.vst.128.ip q0, s1, 16', 'esp.vst.128.ip q1, s1, 16', 'esp.vst.128.ip q2, s1, 16', 'esp.vst.128.ip q3, s1, 16',
    'sw a2, 0(s1)', 'sw a3, 4(s1)', 'sw a4, 8(s1)', 'sw a5, 12(s1)',
    'esp.movx.r.sar t4', 'sw t4, 16(s1)', 'esp.movx.r.sar.bytes t4', 'sw t4, 20(s1)', 'esp.movx.r.cfg t4', 'sw t4, 24(s1)',
    'esp.movx.r.fft.bit.width t4', 'sw t4, 28(s1)', 'addi s1, s1, 32',
    'addi t0, t0, -1', 'bnez t0, 1b', 'li a0, 0', 'ret',
  ].filter(Boolean).join('\n');
}

function sem(out: string): void {
  const seed = Number(opt('--seed', '1')), cases = Number(opt('--cases', '40'));
  const per = 18; // cases per command (code + 16 + 18 * 80 <= 2048)
  for (const s of SEMS) {
    if (only && !only.test(s.name)) continue;
    const r = rng(seed * 7919 + s.name.length * 31 + s.name.charCodeAt(s.name.length - 1));
    const code = assemble(semProbe(s));
    for (let base = 0; base < cases; base += per) {
      const n = Math.min(per, cases - base);
      const input: number[] = [...word(n), ...word(16 + n * 80), 0, 0, 0, 0, 0, 0, 0, 0];
      for (let i = 0; i < n; i++) {
        for (let q = 0; q < 4; q++) input.push(...vec(r));
        const xs = s.x ? s.x(r, base + i) : [r(), r(), r(), r()];
        for (const x of xs) input.push(...word(x >>> 0));
      }
      const rep = run(code, new Uint8Array(input), 16 + n * 80 + n * 96);
      const data = unhex(rep.data);
      const rec = { kind: 'sem', name: s.name, op: s.op, pre: s.pre ?? '', code: hex(code), n, input: hex(data.subarray(16, 16 + n * 80)), output: hex(data.subarray(16 + n * 80)), trapped: rep.trapped, mcause: rep.mcause, mepc_off: rep.mepc_off, result: rep.result, state: [rep.pie_state_before, rep.pie_state_after] };
      if (!dry) appendFileSync(out, JSON.stringify(rec) + '\n');
      console.log(`${s.name.padEnd(26)} cases ${base}..${base + n - 1}${rep.trapped ? ` TRAP mcause ${rep.mcause} at +${rep.mepc_off}` : ''}`);
    }
  }
}

// ------------------------------------------------------------------ mem: alignment and post-increment
interface Mem { name: string; op: string; reg: string; offsets: number[]; sram?: boolean; x?: number; pat?: number }
const OFFS = [0, 1, 2, 3, 4, 7, 8, 12, 15, 16];
const MEMS: Mem[] = [
  ...[false, true].flatMap((sram) => [
    { name: 'vld.128.ip/0', op: 'esp.vld.128.ip q0, a2, 0', reg: 'a2', offsets: OFFS, sram },
    { name: 'vst.128.ip/0', op: 'esp.vst.128.ip q1, a2, 0', reg: 'a2', offsets: OFFS, sram },
    { name: 'ld.128.usar.ip/0', op: 'esp.ld.128.usar.ip q0, a2, 0', reg: 'a2', offsets: OFFS, sram },
  ]),
  { name: 'vld.128.ip/16', op: 'esp.vld.128.ip q0, a2, 16', reg: 'a2', offsets: [0, 4, 16] },
  { name: 'vld.128.ip/-16', op: 'esp.vld.128.ip q0, a2, -16', reg: 'a2', offsets: [16, 20] },
  { name: 'vld.128.ip/2032', op: 'esp.vld.128.ip q0, a2, 2032', reg: 'a2', offsets: [0] },
  { name: 'vld.128.xp/a3=20', op: 'esp.vld.128.xp q0, a2, a3', reg: 'a2', offsets: [0, 4], x: 20 },
  { name: 'vld.128.xp/a3=-4', op: 'esp.vld.128.xp q0, a2, a3', reg: 'a2', offsets: [16], x: -4 },
  { name: 'vst.128.ip/16', op: 'esp.vst.128.ip q1, a2, 16', reg: 'a2', offsets: [0, 4] },
  { name: 'vst.128.xp/a3=20', op: 'esp.vst.128.xp q1, a2, a3', reg: 'a2', offsets: [0, 4], x: 20 },
  { name: 'vld.l.64.ip/8', op: 'esp.vld.l.64.ip q0, a2, 8', reg: 'a2', offsets: [0, 1, 4, 8, 12] },
  { name: 'vld.h.64.ip/8', op: 'esp.vld.h.64.ip q0, a2, 8', reg: 'a2', offsets: [0, 1, 4, 8, 12] },
  { name: 'vst.l.64.ip/8', op: 'esp.vst.l.64.ip q1, a2, 8', reg: 'a2', offsets: [0, 4, 8] },
  { name: 'vst.h.64.ip/8', op: 'esp.vst.h.64.ip q1, a2, 8', reg: 'a2', offsets: [0, 4, 8] },
  { name: 'vldbc.8.ip/1', op: 'esp.vldbc.8.ip q0, a2, 4', reg: 'a2', offsets: [0, 1, 2, 3, 5] },
  { name: 'vldbc.16.ip/2', op: 'esp.vldbc.16.ip q0, a2, 4', reg: 'a2', offsets: [0, 1, 2, 3, 6] },
  { name: 'vldbc.32.ip/4', op: 'esp.vldbc.32.ip q0, a2, 4', reg: 'a2', offsets: [0, 1, 2, 4, 6, 12] },
  { name: 'vldext.s8.ip', op: 'esp.vldext.s8.ip q0, q1, a2, 16', reg: 'a2', offsets: [0, 4, 8] },
  { name: 'vldext.u8.ip', op: 'esp.vldext.u8.ip q0, q1, a2, 16', reg: 'a2', offsets: [0, 4] },
  { name: 'vldext.s16.ip', op: 'esp.vldext.s16.ip q0, q1, a2, 16', reg: 'a2', offsets: [0, 4] },
  { name: 'vldext.u16.ip', op: 'esp.vldext.u16.ip q0, q1, a2, 16', reg: 'a2', offsets: [0, 4] },
  ...['s8', 'u8', 's16', 'u16'].map((t) => ({ name: `vldext.${t}.ip/neg`, op: `esp.vldext.${t}.ip q0, q1, a2, 16`, reg: 'a2', offsets: [0, 16], pat: 0xb0 })),
  { name: 'vldbc.16.ip/neg', op: 'esp.vldbc.16.ip q0, a2, 0', reg: 'a2', offsets: [0, 14], pat: 0xb0 },
  { name: 'vst.l.64.ip/odd', op: 'esp.vst.l.64.ip q1, a2, 0', reg: 'a2', offsets: [1, 3, 7, 9, 15] },
  { name: 'vst.h.64.ip/odd', op: 'esp.vst.h.64.ip q1, a2, 0', reg: 'a2', offsets: [1, 3, 7, 9, 15] },
  { name: 'vst.128.ip/odd', op: 'esp.vst.128.ip q1, a2, 0', reg: 'a2', offsets: [5, 9, 11, 13, 17, 31, 33, 47], sram: true },
  { name: 'ld.128.usar.ip/16+src.q', op: 'esp.ld.128.usar.ip q0, a2, 16\n esp.vld.128.ip q1, a2, 0\n esp.src.q q2, q0, q1', reg: 'a2', offsets: [0, 1, 5, 15] },
];
function memProbe(m: Mem): string {
  // a0 = data: [a 64-byte buffer at +0][q0 q1 initial at +64][out at +96: q0, q1, q2, reg - buffer, sar.bytes, sar, 8 pad, buffer 64]
  // with m.sram the buffer is copied to sram (a1) first and copied back after.
  const lines = [
    'addi s0, a0, 64', 'esp.vld.128.ip q0, s0, 16', 'esp.vld.128.ip q1, s0, 16', 'esp.zero.q q2',
    'li t4, 0', 'esp.movx.w.sar.bytes t4', 'esp.movx.w.sar t4',
    m.sram ? 'mv s1, a1' : 'mv s1, a0',
  ];
  if (m.sram) for (let k = 0; k < 64; k += 4) lines.push(`lw t1, ${k}(a0)`, `sw t1, ${k}(a1)`);
  lines.push(`lw t2, 128+64+32(a0)`, `add ${m.reg}, s1, t2`, `li a3, ${m.x ?? 0}`, m.op, `sub t2, ${m.reg}, s1`,
    'addi s0, a0, 96', 'esp.vst.128.ip q0, s0, 16', 'esp.vst.128.ip q1, s0, 16', 'esp.vst.128.ip q2, s0, 16',
    'sw t2, 0(s0)', 'esp.movx.r.sar.bytes t4', 'sw t4, 4(s0)', 'esp.movx.r.sar t4', 'sw t4, 8(s0)');
  for (let k = 0; k < 64; k += 4) lines.push(`lw t1, ${k}(s1)`, `sw t1, ${k + 16}(s0)`);
  lines.push('li a0, 0', 'ret');
  return lines.join('\n');
}
function mem(out: string): void {
  const r = rng(99);
  for (const m of MEMS) {
    const name = `${m.name}${m.sram ? '@sram' : ''}`;
    if (only && !only.test(name)) continue;
    const code = assemble(memProbe(m));
    for (const off of m.offsets) {
      const input = new Uint8Array(128 + 64 + 32 + 16);
      for (let i = 0; i < 64; i++) input[i] = ((m.pat ?? 0x40) + i) & 255;
      for (let i = 64; i < 96; i++) input[i] = r() & 255;
      input.set(word(off), 224);
      const rep = run(code, input, 240);
      const d = unhex(rep.data);
      const rec = { kind: 'mem', name, op: m.op, offset: off, x: m.x ?? 0, pat: m.pat ?? 0x40, code: hex(code), q0in: hex(d.subarray(64, 80)), q1in: hex(d.subarray(80, 96)), q0: hex(d.subarray(96, 112)), q1: hex(d.subarray(112, 128)), q2: hex(d.subarray(128, 144)), regDelta: new DataView(d.buffer).getInt32(144, true) - off, sarBytes: d[148], sar: d[152], buffer: hex(d.subarray(160, 224)), trapped: rep.trapped, mcause: rep.mcause, mtval: rep.mtval, mepc_off: rep.mepc_off };
      if (!dry) appendFileSync(out, JSON.stringify(rec) + '\n');
      console.log(`${name.padEnd(28)} +${String(off).padEnd(3)} ${rep.trapped ? `TRAP mcause ${rep.mcause} mtval ${rep.mtval}` : `q0 ${rec.q0} reg+${rec.regDelta} sar.bytes ${rec.sarBytes}`}`);
    }
  }
}

// ------------------------------------------------------------------ line: stores across a 64-byte cache line
// buf = sram (a1, 64-aligned) or the first 64-aligned address in data; 128 bytes of 0x40 + i written by the probe;
// q1 = 16 bytes from data+0 (input); the store at buf + OFF; then the 128 bytes copied to data + 256 (output).
function lineProbe(op: string, sram: boolean, off: number): string {
  return [
    sram ? 'mv s1, a1' : 'addi s1, a0, 63\n andi s1, s1, -64\n addi s1, s1, 64',
    'mv s0, a0', 'esp.vld.128.ip q1, s0, 0',
    'li t1, 0', '1:', 'addi t2, t1, 0x40', 'add t3, s1, t1', 'sb t2, 0(t3)', 'addi t1, t1, 1', 'li t2, 128', 'blt t1, t2, 1b',
    `addi a2, s1, ${off}`, op,
    'li t1, 0', '2:', 'add t3, s1, t1', 'lbu t2, 0(t3)', 'add t3, a0, t1', 'sb t2, 256(t3)', 'addi t1, t1, 1', 'li t2, 128', 'blt t1, t2, 2b',
    'li a0, 0', 'ret',
  ].join('\n');
}
function line(out: string): void {
  const r = rng(5);
  for (const sram of [true, false])
    for (const [op, offs] of [['esp.vst.128.ip q1, a2, 0', [49, 56, 60, 63]], ['esp.vst.l.64.ip q1, a2, 0', [57, 60, 63]], ['esp.vld.128.ip q2, a2, 0\n esp.vst.128.ip q2, a2, 0', [60]]] as const)
      for (const off of offs) {
        const q1 = Array.from({ length: 16 }, () => r() & 255);
        const code = assemble(lineProbe(op, sram, off));
        const rep = run(code, new Uint8Array(q1), 256 + 128);
        const d = unhex(rep.data);
        const rec = { kind: 'line', op, sram, offset: off, q1: hex(new Uint8Array(q1)), buffer: hex(d.subarray(256, 384)), trapped: rep.trapped, mcause: rep.mcause };
        if (!dry) appendFileSync(out, JSON.stringify(rec) + '\n');
        console.log(`${op.split('\n')[0].padEnd(28)} ${sram ? 'sram ' : 'psram'} +${off} ${rep.trapped ? 'TRAP ' + rep.mcause : rec.buffer.slice(2 * (off - 4), 2 * (off + 20))}`);
      }
}

// ------------------------------------------------------------------ time: throughput, latency, overlap
interface Time { name: string; body: string[]; setup?: string[] }
const rot = (f: (d: number, i: number) => string, k = 16): string[] => Array.from({ length: k }, (_, i) => f(4 + (i % 4), i));
const TIMES: Time[] = [
  { name: 'empty', body: [] },
  { name: 'addi x16', body: rot((_, i) => `addi a${3 + (i % 3)}, a${3 + (i % 3)}, 1`) },
  { name: 'addi dep x16', body: rot(() => 'addi a3, a3, 1') },
  { name: 'nop x16', body: rot(() => 'nop') },
  ...['vadd.s8', 'vadd.s16', 'vadd.s32', 'vadd.u32', 'vsub.s32', 'vmin.s32', 'vmax.u8', 'vcmp.eq.s32', 'vcmp.gt.s8', 'vmul.s8', 'vmul.s16', 'vmul.u16'].flatMap((o) => [
    { name: `${o} indep`, body: rot((d) => `esp.${o} q${d}, q0, q1`) },
    { name: `${o} dep`, body: rot(() => `esp.${o} q2, q2, q1`) },
  ]),
  ...['andq', 'orq', 'xorq'].flatMap((o) => [
    { name: `${o} indep`, body: rot((d) => `esp.${o} q${d}, q0, q1`) },
    { name: `${o} dep`, body: rot(() => `esp.${o} q2, q2, q1`) },
  ]),
  { name: 'notq indep', body: rot((d) => `esp.notq q${d}, q0`) },
  { name: 'notq dep', body: rot(() => 'esp.notq q2, q2') },
  { name: 'vabs.32 indep', body: rot((d) => `esp.vabs.32 q${d}, q0`) },
  { name: 'vsl.32 indep', body: rot((d) => `esp.vsl.32 q${d}, q0`) },
  { name: 'vsl.32 dep', body: rot(() => 'esp.vsl.32 q2, q2') },
  { name: 'vsr.s32 indep', body: rot((d) => `esp.vsr.s32 q${d}, q0`) },
  { name: 'vsld.8 indep', body: rot((d) => `esp.vsld.8 q${d}, q0, q1`) },
  { name: 'vmul.s32.s16xs16 indep', body: rot((d) => `esp.vmul.s32.s16xs16 q${d}, q${d === 7 ? 4 : d + 1}, q0, q1`) },
  { name: 'vext.s8 indep', body: rot((d) => `esp.vext.s8 q${d}, q${d === 7 ? 4 : d + 1}, q0`) },
  { name: 'vzip.8', body: rot(() => 'esp.vzip.8 q2, q3') },
  { name: 'vunzip.16', body: rot(() => 'esp.vunzip.16 q2, q3') },
  { name: 'src.q indep', body: rot((d) => `esp.src.q q${d}, q0, q1`) },
  { name: 'srci.2q', body: rot(() => 'esp.srci.2q q2, q3, 4') },
  { name: 'zero.q', body: rot((d) => `esp.zero.q q${d}`) },
  { name: 'vsadds.s8 indep', body: rot((d) => `esp.vsadds.s8 q${d}, q0, a3`) },
  { name: 'vsat.s32 indep', body: rot((d) => `esp.vsat.s32 q${d}, q0, a3, a4`) },
  { name: 'movi.32.a indep', body: rot((_, i) => `esp.movi.32.a q0, a${3 + (i % 3)}, ${i % 4}`) },
  { name: 'movi.32.a + add use', body: rot((_, i) => [`esp.movi.32.a q0, a3, ${i % 4}`, 'add a4, a4, a3'].join('\n')) },
  { name: 'movi.32.a + add indep', body: rot((_, i) => [`esp.movi.32.a q0, a3, ${i % 4}`, 'add a4, a4, a5'].join('\n')) },
  { name: 'movi.8.a indep', body: rot((_, i) => `esp.movi.8.a q0, a${3 + (i % 3)}, ${i % 16}`) },
  { name: 'movi.32.q indep', body: rot((d, i) => `esp.movi.32.q q${d}, a3, ${i % 4}`) },
  { name: 'movi.32.q + vadd use', body: rot((d, i) => [`esp.movi.32.q q2, a3, ${i % 4}`, `esp.vadd.s32 q${d}, q2, q1`].join('\n')) },
  { name: 'movi.32.q + vadd indep', body: rot((d, i) => [`esp.movi.32.q q2, a3, ${i % 4}`, `esp.vadd.s32 q${d}, q0, q1`].join('\n')) },
  { name: 'movi.8.q indep', body: rot((d, i) => `esp.movi.8.q q${d}, a3, ${i % 16}`) },
  { name: 'movx.w.sar', body: rot(() => 'esp.movx.w.sar a3') },
  { name: 'movx.w.sar + vsl.32', body: rot((d) => ['esp.movx.w.sar a3', `esp.vsl.32 q${d}, q0`].join('\n')) },
  { name: 'vld.128.ip', body: rot((d) => `esp.vld.128.ip q${d}, a2, 0`) },
  { name: 'vld.128.ip +16', body: rot((d) => `esp.vld.128.ip q${d}, a2, 16`), setup: ['mv s1, a2'] },
  { name: 'vld.128.xp', body: rot((d) => `esp.vld.128.xp q${d}, a2, zero`.replace('zero', 's8')), setup: ['li s8, 0'] },
  { name: 'vld + vadd use', body: rot((d) => ['esp.vld.128.ip q2, a2, 0', `esp.vadd.s32 q${d}, q2, q1`].join('\n')) },
  { name: 'vld + vadd indep', body: rot((d) => ['esp.vld.128.ip q2, a2, 0', `esp.vadd.s32 q${d}, q0, q1`].join('\n')) },
  { name: 'vst.128.ip', body: rot(() => 'esp.vst.128.ip q1, a2, 0') },
  { name: 'vadd + vst use', body: rot(() => ['esp.vadd.s32 q2, q0, q1', 'esp.vst.128.ip q2, a2, 0'].join('\n')) },
  { name: 'vld.l.64.ip', body: rot((d) => `esp.vld.l.64.ip q${d}, a2, 0`) },
  { name: 'vldbc.32.ip', body: rot((d) => `esp.vldbc.32.ip q${d}, a2, 0`) },
  { name: 'vldbc.8.ip', body: rot((d) => `esp.vldbc.8.ip q${d}, a2, 0`) },
  { name: 'vldext.s8.ip', body: rot((d) => `esp.vldext.s8.ip q${d}, q${d === 7 ? 4 : d + 1}, a2, 0`) },
  { name: 'ld.128.usar.ip', body: rot((d) => `esp.ld.128.usar.ip q${d}, a2, 0`) },
  { name: 'lw x16', body: rot((_, i) => `lw a${3 + (i % 3)}, ${4 * (i % 4)}(a2)`) },
  { name: 'sw x16', body: rot((_, i) => `sw a3, ${4 * (i % 4)}(a2)`) },
  { name: 'vadd + 1 addi', body: rot((d) => [`esp.vadd.s32 q${d}, q0, q1`, 'addi a3, a3, 1'].join('\n')) },
  { name: 'vadd + 2 addi', body: rot((d) => [`esp.vadd.s32 q${d}, q0, q1`, 'addi a3, a3, 1', 'addi a4, a4, 1'].join('\n')) },
  { name: 'vadd + 4 addi', body: rot((d) => [`esp.vadd.s32 q${d}, q0, q1`, 'addi a3, a3, 1', 'addi a4, a4, 1', 'addi a5, a5, 1', 'addi t3, t3, 1'].join('\n')) },
  { name: 'vld + 2 addi', body: rot((d) => [`esp.vld.128.ip q${d}, a2, 0`, 'addi a3, a3, 1', 'addi a4, a4, 1'].join('\n')) },
  { name: 'vadd + lw', body: rot((d, i) => [`esp.vadd.s32 q${d}, q0, q1`, `lw a3, ${4 * (i % 4)}(a2)`].join('\n')) },
  { name: 'vadd + mul', body: rot((d) => [`esp.vadd.s32 q${d}, q0, q1`, 'mul a3, a4, a5'].join('\n')) },
  // session 2
  { name: 'movi.32.q x4 same + vadd', body: rot((d) => ['esp.movi.32.q q2, a3, 0', 'esp.movi.32.q q2, a4, 1', 'esp.movi.32.q q2, a5, 2', 'esp.movi.32.q q2, t3, 3', `esp.vadd.s32 q${d}, q2, q1`].join('\n'), 4) },
  { name: 'movi.32.a x4 + add use', body: rot(() => ['esp.movi.32.a q1, a3, 0', 'esp.movi.32.a q1, a4, 1', 'esp.movi.32.a q1, a5, 2', 'esp.movi.32.a q1, t3, 3', 'add t4, a3, t3'].join('\n'), 4) },
  { name: 'sw x4 + vld same', body: rot(() => ['sw a3, 0(a2)', 'sw a4, 4(a2)', 'sw a5, 8(a2)', 'sw t3, 12(a2)', 'esp.vld.128.ip q2, a2, 0'].join('\n'), 4) },
  { name: 'sw x4 + vld other', body: rot(() => ['sw a3, 0(a2)', 'sw a4, 4(a2)', 'sw a5, 8(a2)', 'sw t3, 12(a2)', 'esp.vld.128.ip q2, s8, 0'].join('\n'), 4), setup: ['addi s8, a2, 32'] },
  { name: 'vst + vld same', body: rot(() => ['esp.vst.128.ip q1, a2, 0', 'esp.vld.128.ip q2, a2, 0'].join('\n'), 8) },
  { name: 'vst + vld other', body: rot(() => ['esp.vst.128.ip q1, a2, 0', 'esp.vld.128.ip q2, s8, 0'].join('\n'), 8), setup: ['addi s8, a2, 32'] },
  { name: 'vst + lw same', body: rot(() => ['esp.vst.128.ip q1, a2, 0', 'lw a3, 4(a2)'].join('\n'), 8) },
  { name: 'vst + lw x4 same', body: rot(() => ['esp.vst.128.ip q1, a2, 0', 'lw a3, 0(a2)', 'lw a4, 4(a2)', 'lw a5, 8(a2)', 'lw t3, 12(a2)'].join('\n'), 4) },
  { name: 'vcmp + andq use', body: rot((d) => ['esp.vcmp.gt.s32 q2, q0, q1', `esp.andq q${d}, q2, q1`].join('\n'), 8) },
  { name: 'vmul.s32.s16xs16 dep', body: rot(() => 'esp.vmul.s32.s16xs16 q2, q3, q2, q1') },
  { name: 'vext.s8 dep', body: rot(() => 'esp.vext.s8 q2, q3, q2') },
  { name: 'vsadds dep', body: rot(() => 'esp.vsadds.s8 q2, q2, a3') },
  { name: 'vsld.8 dep', body: rot(() => 'esp.vsld.8 q2, q2, q1') },
  { name: 'vzip.8 dep', body: rot(() => 'esp.vzip.8 q2, q3') },
  { name: 'src.q dep', body: rot(() => 'esp.src.q q2, q2, q1') },
  { name: 'unaligned load (usar+vld+src.q)', body: rot((d) => ['esp.ld.128.usar.ip q2, a2, 16', 'esp.vld.128.ip q3, a2, -16', `esp.src.q q${d}, q2, q3`].join('\n'), 4) },
  { name: 'unaligned load + vadd use', body: rot(() => ['esp.ld.128.usar.ip q2, a2, 16', 'esp.vld.128.ip q3, a2, -16', 'esp.src.q q4, q2, q3', 'esp.vadd.s32 q5, q4, q1'].join('\n'), 4) },
  { name: 'vldbc.32 + vadd use', body: rot((d) => ['esp.vldbc.32.ip q2, a2, 0', `esp.vadd.s32 q${d}, q2, q1`].join('\n'), 8) },
  { name: 'movx.w.sar.bytes + src.q', body: rot((d) => ['esp.movx.w.sar.bytes a3', `esp.src.q q${d}, q0, q1`].join('\n'), 8) },
  { name: 'vadd x8 + 8 addi interleaved', body: rot((d) => [`esp.vadd.s32 q${d}, q0, q1`, 'addi a3, a3, 1'].join('\n'), 8) },
  { name: 'movi.32.a + sw', body: rot((_, i) => [`esp.movi.32.a q1, a3, ${i % 4}`, `sw a3, ${4 * (i % 4)}(a2)`].join('\n'), 8) },
];
function timeProbe(t: Time, L: number): string {
  // a0 = data (16-aligned, 64 bytes of zeros) used as the load/store address a2
  return ['mv a2, a0', 'li a3, 3', 'li a4, 5', 'li a5, 7', 'li t3, 9', ...(t.setup ?? []), 'esp.zero.q q0', 'esp.zero.q q1', 'esp.zero.q q2', 'esp.zero.q q3',
    `li t0, ${L}`, '1:', ...t.body, ...(t.body.length && t.name.includes('+16') ? ['mv a2, s1'] : []), 'addi t0, t0, -1', 'bnez t0, 1b', 'li a0, 0', 'ret'].join('\n');
}
function time(out: string): void {
  const L = Number(opt('--l', '200'));
  const rows: { name: string; cycles: number; per: number; ops: number }[] = [];
  let empty = 0;
  for (const t of TIMES) {
    if (only && !only.test(t.name) && t.name !== 'empty') continue;
    const code = assemble(timeProbe(t, L));
    const rep = run(code, new Uint8Array(64), 64, 4);
    const c = Math.min(...rep.cycles.slice(1));
    if (t.name === 'empty') empty = c;
    const ops = t.body.length;
    const per = ops ? (c - empty) / (L * ops) : 0;
    rows.push({ name: t.name, cycles: c, per, ops });
    const rec = { kind: 'time', name: t.name, body: t.body, L, code: hex(code), cycles: rep.cycles, empty, perBody: per, trapped: rep.trapped, mcause: rep.mcause };
    if (!dry) appendFileSync(out, JSON.stringify(rec) + '\n');
    console.log(`${t.name.padEnd(26)} ${rep.trapped ? 'TRAP ' + rep.mcause : ''} cycles ${rep.cycles.join(',')}  per body ${per.toFixed(2)}`);
  }
}

// ------------------------------------------------------------------ smoke: the data path and the boot state
function smoke(): void {
  const code = assemble([
    'esp.movx.r.sar t4', 'sw t4, 0(a0)', 'esp.movx.r.sar.bytes t4', 'sw t4, 4(a0)', 'esp.movx.r.cfg t4', 'sw t4, 8(a0)',
    'esp.movx.r.fft.bit.width t4', 'sw t4, 12(a0)', 'csrr t1, 0x7f2', 'sw t1, 16(a0)',
    'addi s0, a0, 32', ...[1, 2, 3, 4, 5, 6, 7].map((q) => `esp.vst.128.ip q${q}, s0, 16`),
    'li t1, 0x12345678', 'sw t1, 20(a0)', 'li a0, 0x55', 'ret',
  ].join('\n'));
  const rep = run(code, new Uint8Array(0), 32 + 7 * 16, 1);
  console.log(JSON.stringify(rep));
  const d = unhex(rep.data), v = new DataView(d.buffer);
  console.log(`SAR ${v.getUint32(0, true)} SAR_BYTES ${v.getUint32(4, true)} CFG 0x${v.getUint32(8, true).toString(16)} FFT_BIT_WIDTH ${v.getUint32(12, true)} PIE_STATE(in probe) ${v.getUint32(16, true)} marker 0x${v.getUint32(20, true).toString(16)}`);
  for (let q = 1; q <= 7; q++) console.log(`q${q} ${hex(d.subarray(32 + 16 * (q - 1), 48 + 16 * (q - 1)))}`);
}

try {
  const cmd = args[0];
  if (cmd === 'smoke') smoke();
  else if (cmd === 'sem') sem(args[1]!);
  else if (cmd === 'mem') mem(args[1]!);
  else if (cmd === 'time') time(args[1]!);
  else if (cmd === 'line') line(args[1]!);
  else throw new Error('smoke | sem OUT | mem OUT | time OUT');
} finally {
  port?.close();
}
