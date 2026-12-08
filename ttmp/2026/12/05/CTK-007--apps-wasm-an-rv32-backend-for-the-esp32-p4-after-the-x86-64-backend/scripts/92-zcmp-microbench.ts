// 92-zcmp-microbench.ts — CTK-007 R5: Zcmp's cm.push / cm.popret against the c.swsp / c.lwsp sequences our emitter
// writes, on the board (the brief: Zcmp only if a board microbenchmark shows it no slower).
//
//   node --conditions=ctk-source 92-zcmp-microbench.ts [--n N] [--dry]
//
// Each variant is f(a0 = N): a loop of N calls to a leaf that saves and restores {ra, s0-s7} (9 registers, our framed
// calls after R5's inlining) or {ra, s0-s2} (4), then returns 77. The leaf is either Zcmp (cm.push; cm.popret, written
// as .insn halfwords) or our sequence (c.addi16sp; c.swsp...; c.lwsp...; c.addi16sp; c.jr ra); `empty` is a leaf that
// only returns (the loop and call overhead). Assembled with the ESP-IDF toolchain's as (-march=rv32imac, so sw/lw on
// sp compress), run with the firmware's `exec` command (the second call's cycles: caches warm). Needs the board lease;
// --dry only assembles and prints the bytes.
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Port } from '../../../../../../apps/wasm/p4/host/serial.ts';

const bin = join(process.env['HOME']!, '.espressif/tools/riscv32-esp-elf/esp-14.2.0_20241119/riscv32-esp-elf/bin');
const args = process.argv.slice(2);
const N = args.includes('--n') ? Number(args[args.indexOf('--n') + 1]) : 100000;
const dry = args.includes('--dry');

const S = (k: number) => `s${k}`;
const swlw = (regs: string[], frame: number) => [
  `addi sp, sp, -${frame}`,
  ...regs.map((r, i) => `sw ${r}, ${4 * i}(sp)`),
  ...regs.map((r, i) => `lw ${r}, ${4 * i}(sp)`),
  `addi sp, sp, ${frame}`,
  'ret',
];
const regs9 = ['ra', ...[0, 1, 2, 3, 4, 5, 6, 7].map(S)];
const regs4 = ['ra', 's0', 's1', 's2'];
// cm.push {ra,s0-s7},-48 = 0xb8c2, cm.popret {ra,s0-s7},48 = 0xbec2 (rlist 12); {ra,s0-s2},-16 = 0xb872, 0xbe72 (rlist 7)
const variants: Record<string, string[]> = {
  empty: ['ret'],
  'zcmp-9': ['.insn 2, 0xb8c2', '.insn 2, 0xbec2'],
  'swlw-9': swlw(regs9, 48),
  'zcmp-4': ['.insn 2, 0xb872', '.insn 2, 0xbe72'],
  'swlw-4': swlw(regs4, 16),
};

function assemble(name: string, leaf: string[]): number[] {
  const src = [
    '.text', '.option rvc', '.globl f', 'f:',
    'addi sp, sp, -16', 'sw ra, 12(sp)', 'mv t0, a0',
    '1:', 'jal ra, leaf', 'addi t0, t0, -1', 'bnez t0, 1b',
    'lw ra, 12(sp)', 'addi sp, sp, 16', 'li a0, 77', 'ret',
    '.balign 4', 'leaf:', ...leaf, '',
  ].join('\n');
  const dir = mkdtempSync(join(tmpdir(), 'zcmp-'));
  writeFileSync(join(dir, `${name}.S`), src);
  execFileSync(join(bin, 'riscv32-esp-elf-as'), ['-march=rv32imac_zicsr', '-o', join(dir, `${name}.o`), join(dir, `${name}.S`)]);
  execFileSync(join(bin, 'riscv32-esp-elf-objcopy'), ['-O', 'binary', '-j', '.text', join(dir, `${name}.o`), join(dir, `${name}.bin`)]);
  const listing = execFileSync(join(bin, 'riscv32-esp-elf-objdump'), ['-d', '-M', 'no-aliases', join(dir, `${name}.o`)]).toString();
  if (dry) console.log(listing.split('\n').filter(l => /^\s+[0-9a-f]+:/.test(l)).join('\n'));
  return [...readFileSync(join(dir, `${name}.bin`))];
}

const hex = (bytes: number[]) => bytes.map(b => b.toString(16).padStart(2, '0')).join('');
const blobs = Object.entries(variants).map(([name, leaf]) => ({ name, bytes: assemble(name, leaf) }));
if (dry) {
  for (const b of blobs) console.log(b.name, b.bytes.length, hex(b.bytes));
  process.exit(0);
}
const p = new Port();
const rows: Record<string, unknown>[] = [];
try {
  for (const b of blobs) {
    const j = Port.json(p.command(`exec ${hex(b.bytes)} ${N}`, 30_000))[0]!;
    rows.push({ name: b.name, bytes: b.bytes.length, result: j['result'], result2: j['result2'], cycles_first: j['cycles_first'], cycles_second: j['cycles_second'] });
  }
} finally {
  p.close();
}
const base = Number(rows.find(r => r['name'] === 'empty')!['cycles_second']);
console.log(`| variant | bytes | result | cycles (second call) | per call | per call above empty |`);
console.log(`|---|--:|--:|--:|--:|--:|`);
for (const r of rows) {
  const c = Number(r['cycles_second']);
  console.log(`| ${r['name']} | ${r['bytes']} | ${r['result']}/${r['result2']} | ${c} | ${(c / N).toFixed(2)} | ${((c - base) / N).toFixed(2)} |`);
}
console.log(JSON.stringify({ n: N, rows }));
