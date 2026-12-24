// 02-in-c.ts: the same interpreters in C, for comparison: timed on x86-64, and on the P4 cycle model as RV32 code. The C
// has no bounds checks. It needs clang with a RISC-V target, ld.lld, llvm-nm and llvm-objcopy.
// From the root: node --conditions=ctk-source ttmp/2026/12/23/CTK-GOTO-001*/scripts/02-in-c.ts
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { CycleModel, Machine as Rv32, P4_V1 } from '@go-go-golems/rv32';
import { assemble, machineOf } from '../../../../../../packages/meaning/src/code.ts';
import type { MachineOptions } from '../../../../../../packages/meaning/src/code.ts';
import { Dsp } from '../../../../../../packages/meaning/test/dsp.ts';
import { PRELUDE, interpreterInC } from './machine-c.ts';
import type { CStyle } from './machine-c.ts';
import { benchmarks } from './programs.ts';

const DIR = join(tmpdir(), 'ctk-goto-001');
mkdirSync(DIR, { recursive: true });
export const C_STYLES: CStyle[] = [
  { decode: 'each', next: 'shared' }, { decode: 'each', next: 'own' }, { decode: 'ahead', next: 'shared' }, { decode: 'ahead', next: 'own' }, { decode: 'ahead', next: 'direct' }, { decode: 'ahead', next: 'tail' },
];
const named = (s: CStyle) => `${s.decode}_${s.next}`;

export function sources(opts: MachineOptions, count: boolean) {
  const machine = machineOf(Dsp as any, opts), programs = benchmarks().map(p => ({ ...p, code: assemble(machine, p.mod.fn('f')) }));
  const c = [PRELUDE, count ? 'long long ticks;' : '',
    ...C_STYLES.map(s => { const text = interpreterInC(machine, named(s), s); return count ? text.replace(/\{ \/\/ /g, '{ ticks++; // ') : text; }),
    ...programs.map((p, k) => `const uint8_t code${k}[] __attribute__((aligned(4))) = { ${[...p.code.bytes].join(',')} };`),
  ].join('\n');
  return { machine, programs, c };
}

export function x64(opts: MachineOptions, cc = 'clang', flags = ['-O2']) {
  const rows: any[] = [];
  let ticks: number[] = [];
  for (const count of [true, false]) {
    const { programs, c } = sources(opts, count);
    const main = `
#include <stdio.h>
#include <time.h>
static double now(void) { struct timespec t; clock_gettime(CLOCK_MONOTONIC, &t); return t.tv_sec * 1e9 + t.tv_nsec; }
static cell wide[4096]; static cell *map[4096]; static int32_t r[256];
int main(void) {
${programs.flatMap((p, k) => C_STYLES.map(s => {
      const run = `${p.code.params.map((q, i) => `r[${q}] = ${p.big[i]};`).join(' ')} v = ${named(s)}(${s.decode === 'ahead' ? 'wide' : `code${k}`}, r);`;
      return `  { int32_t v; ${s.decode === 'ahead' ? `${named(s)}_decode(code${k}, sizeof code${k}, wide, r, map);` : ''} double best = 1e18;
    for (int k = 0; k < ${count ? 1 : 5}; k++) { ${count ? 'ticks = 0;' : ''} double t = now(); ${run} t = now() - t; if (t < best) best = t; }
    printf("%d %s %d %.0f %lld\\n", ${k}, "${named(s)}", v, best, ${count ? 'ticks' : '0LL'}); }`;
    })).join('\n')}
}`;
    const file = `${DIR}/x64-${count}`;
    writeFileSync(`${file}.c`, c + main);
    execFileSync(cc, [...flags, '-o', file, `${file}.c`], { stdio: 'inherit' });
    const lines = execFileSync(file).toString().trim().split('\n').map(l => l.split(' '));
    if (count) ticks = lines.map(l => +l[4]);
    else lines.forEach(([k, s, v, ns], i) => rows.push({ program: programs[+k].name, style: s, result: +v, steps: ticks[i], ns: +(+ns / ticks[i]).toFixed(2) }));
  }
  return rows;
}

/** the same C for RV32, linked where the board has flash, SRAM and PSRAM, on the cycle model */
export function p4(opts: MachineOptions) {
  const { programs, c } = sources(opts, false), counted = sources(opts, true), rows: any[] = [];
  const build = (text: string, name: string) => {
    const file = `${DIR}/${name}`;
    writeFileSync(`${file}.c`, `${text}\ncell wide[4096]; cell *map[4096]; int32_t r[256];\n`);
    writeFileSync(`${file}.ld`, `SECTIONS { . = 0x42000000; .text : { *(.text .text.* .rodata .rodata.* .srodata .srodata.*) } . = 0x48000000; .data : { *(.data .data.* .sdata .sdata.*) } .bss : { *(.bss .bss.* .sbss .sbss.* COMMON) } }`);
    execFileSync('clang', ['--target=riscv32-unknown-elf', '-march=rv32imfc', '-mabi=ilp32f', '-O2', '-ffreestanding', '-nostdlib', '-mno-relax', '-fuse-ld=lld', `-Wl,-T,${file}.ld`, '-Wl,-e,0', '-o', `${file}.elf`, `${file}.c`], { stdio: 'inherit' });
    const symbols = new Map(execFileSync('llvm-nm', [`${file}.elf`]).toString().trim().split('\n').map(l => { const [a, , n] = l.split(' '); return [n, parseInt(a, 16)]; }));
    for (const s of ['text', 'data']) execFileSync('llvm-objcopy', ['-O', 'binary', `--only-section=.${s}`, `${file}.elf`, `${file}.${s}`]);
    return { symbols, text: readFileSync(`${file}.text`), data: readFileSync(`${file}.data`) };
  };
  const machine = (b: ReturnType<typeof build>, timed: boolean) => {
    const m = new Rv32({ checks: false }), psram = new Uint8Array(1 << 20);
    psram.set(b.data);
    const code = new Uint8Array((b.text.length + 63) & ~63);
    code.set(b.text);
    m.map('code', 0x42000000, code, 'rx');
    m.map('stack', 0x4ff40000, 0x40000, 'rw');
    const mem = m.map('mem', 0x48000000, psram, 'rw') as any, cm = timed ? new CycleModel(m, P4_V1) : null, sp = 0x4ff80000 - 16;
    const call = (f: string, ...args: number[]) => { const r: any = (cm ?? m).call(b.symbols.get(f)!, args, { sp }); if (r.reason && r.reason !== 'return') throw new Error(`${f}: ${r.reason}`); return r; };
    return { call, cm, dv: new DataView(mem.bytes.buffer, mem.bytes.byteOffset), at: (s: string) => b.symbols.get(s)! };
  };
  const [plain, count] = [build(c, 'p4'), build(counted.c, 'p4-count')];
  programs.forEach((p, k) => C_STYLES.forEach(s => {
    const once = (b: typeof plain, timed: boolean) => {
      const m = machine(b, timed), from = m.at(`code${k}`);
      if (s.decode === 'ahead') m.call(`${named(s)}_decode`, from, p.code.bytes.length, m.at('wide'), m.at('r'), m.at('map'));
      p.code.params.forEach((q, i) => m.dv.setInt32(m.at('r') - 0x48000000 + 4 * q, p.small[i], true));
      const before = m.cm?.counters(), r = m.call(named(s), s.decode === 'ahead' ? m.at('wide') : from, m.at('r')), after = m.cm?.counters();
      return { m, a0: r.a0 | 0, cycles: after ? after.cycles - before!.cycles : 0, instret: after ? after.instret - before!.instret : 0 };
    };
    const n = once(count, false), steps = Number(n.m.dv.getBigInt64(n.m.at('ticks') - 0x48000000, true)), t = once(plain, true);
    rows.push({ program: p.name, style: named(s), result: t.a0, steps, cycles: +(t.cycles / steps).toFixed(1), instructions: +(t.instret / steps).toFixed(1) });
  }));
  return rows;
}
if (process.argv[1].endsWith('02-in-c.ts')) {
  for (const opts of [{}, { immediates: true, branches: true }]) {
    console.log(opts);
    console.table(x64(opts));
    console.table(p4(opts));
  }
}
