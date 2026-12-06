// pie-table.ts — the PIE instruction table (src/pie-ops.ts) and its test fixture (test/fixtures/pie-gas.json), derived
// from ESP-IDF's GNU as with `-march=rv32imafc_zicsr_zifencei_xesppie` and checked against it.
//
//   node --conditions=ctk-source tools/pie-table.ts [--check]
//
// For every mnemonic of the subset (SUBSET below: the PIE instructions whose semantics CTK-009 measured on the chip,
// src/pie.ts), with its operand kinds (q: q0-q7; x: an x register of PIE's 4-bit field, x8-x15 and x24-x31; i: an
// immediate), the tool assembles operand variants and finds:
//   - the immediates `as` accepts (every value in -4096..4095): their range and step;
//   - which instruction bit each operand bit lands in (one variant per bit, compared with the all-zero form);
//   - match = the all-zero form, mask = every bit no operand uses.
// Then it assembles 24 random operand sets per mnemonic, compares each word with the table's encoding, and records
// word and `objdump -d -M no-aliases` text in the fixture, which the unit tests check without the toolchain.
// With --check nothing is written; exit 1 if the table or the fixture differs from what the toolchain gives.
import { execFileSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { toolchainBinDir } from './toolchain.ts';

const T6 = ['s8', 'u8', 's16', 'u16', 's32', 'u32'];
const T4 = ['s8', 'u8', 's16', 'u16'];
const SUBSET: [string, string][] = [
  ['esp.zero.q', 'q'],
  ...['andq', 'orq', 'xorq'].map((o): [string, string] => [`esp.${o}`, 'qqq']),
  ['esp.notq', 'qq'],
  ...['vadd', 'vsub', 'vmin', 'vmax'].flatMap((o) => T6.map((t): [string, string] => [`esp.${o}.${t}`, 'qqq'])),
  ...T4.map((t): [string, string] => [`esp.vmul.${t}`, 'qqq']),
  ['esp.vmul.s16.s8xs8', 'qqqq'],
  ['esp.vmul.s32.s16xs16', 'qqqq'],
  ...['eq', 'lt', 'gt'].flatMap((c) => T6.map((t): [string, string] => [`esp.vcmp.${c}.${t}`, 'qqq'])),
  ...['8', '16', '32'].map((w): [string, string] => [`esp.vabs.${w}`, 'qq']),
  ['esp.vsl.32', 'qq'],
  ['esp.vsr.s32', 'qq'],
  ['esp.vsr.u32', 'qq'],
  ...['vsld', 'vsrd'].flatMap((o) => ['8', '16', '32'].map((w): [string, string] => [`esp.${o}.${w}`, 'qqq'])),
  ...['vsadds', 'vssubs'].flatMap((o) => T4.map((t): [string, string] => [`esp.${o}.${t}`, 'qqx'])),
  ...T6.map((t): [string, string] => [`esp.vsat.${t}`, 'qqxx']),
  ['esp.vclamp.s16', 'qqi'],
  ...T4.map((t): [string, string] => [`esp.vext.${t}`, 'qqq']),
  ...['vzip', 'vunzip'].flatMap((o) => ['8', '16', '32'].map((w): [string, string] => [`esp.${o}.${w}`, 'qq'])),
  ['esp.src.q', 'qqq'],
  ['esp.srci.2q', 'qqi'],
  ['esp.slci.2q', 'qqi'],
  ...['8', '16', '32'].flatMap((w) => [[`esp.movi.${w}.a`, 'qxi'], [`esp.movi.${w}.q`, 'qxi']] as [string, string][]),
  ...['sar', 'sar.bytes', 'cfg', 'fft.bit.width'].flatMap((r) => [[`esp.movx.r.${r}`, 'x'], [`esp.movx.w.${r}`, 'x']] as [string, string][]),
  ['esp.vld.128.ip', 'qxi'],
  ['esp.vld.128.xp', 'qxx'],
  ['esp.vst.128.ip', 'qxi'],
  ['esp.vst.128.xp', 'qxx'],
  ['esp.ld.128.usar.ip', 'qxi'],
  ['esp.ld.128.usar.xp', 'qxx'],
  ...['vld.l.64', 'vld.h.64', 'vst.l.64', 'vst.h.64'].map((o): [string, string] => [`esp.${o}.ip`, 'qxi']),
  ...['8', '16', '32'].map((w): [string, string] => [`esp.vldbc.${w}.ip`, 'qxi']),
  ...T4.map((t): [string, string] => [`esp.vldext.${t}.ip`, 'qqxi']),
];

const XNAMES = ['zero', 'ra', 'sp', 'gp', 'tp', 't0', 't1', 't2', 's0', 's1', 'a0', 'a1', 'a2', 'a3', 'a4', 'a5', 'a6', 'a7', 's2', 's3', 's4', 's5', 's6', 's7', 's8', 's9', 's10', 's11', 't3', 't4', 't5', 't6'];
const xOfField = (f: number) => (f < 8 ? 8 + f : 16 + f);
const BIN = toolchainBinDir();
const tool = (t: string) => join(BIN, `riscv32-esp-elf-${t}`);
const dir = mkdtempSync(join(tmpdir(), 'rv32-pie-'));
const here = dirname(fileURLToPath(import.meta.url));
const check = process.argv.includes('--check');

/** assemble lines; the words, null for a line `as` rejects */
function asm(lines: string[]): (number | null)[] {
  const src = join(dir, 't.S'), obj = join(dir, 't.o'), bin = join(dir, 't.bin');
  const bad = new Set<number>();
  const run = (ls: string[]) => {
    writeFileSync(src, `.text\n${ls.join('\n')}\n`);
    execFileSync(tool('as'), ['-march=rv32imafc_zicsr_zifencei_xesppie', src, '-o', obj], { stdio: 'pipe', maxBuffer: 1 << 28 });
  };
  try {
    run(lines);
  } catch (e) {
    for (const m of String((e as { stderr?: Buffer }).stderr ?? '').matchAll(/t\.S:(\d+): Error/g)) bad.add(Number(m[1]) - 2);
    run(lines.filter((_, i) => !bad.has(i)));
  }
  execFileSync(tool('objcopy'), ['-O', 'binary', '-j', '.text', obj, bin]);
  const b = readFileSync(bin);
  let k = 0;
  return lines.map((_, i) => (bad.has(i) ? null : b.readUInt32LE(4 * k++)));
}
function objdump(lines: string[]): string[] {
  const src = join(dir, 'd.S'), obj = join(dir, 'd.o');
  writeFileSync(src, `.text\n${lines.join('\n')}\n`);
  execFileSync(tool('as'), ['-march=rv32imafc_zicsr_zifencei_xesppie', src, '-o', obj], { stdio: 'pipe' });
  const out: string[] = [];
  for (const l of execFileSync(tool('objdump'), ['-d', '-M', 'no-aliases', obj], { encoding: 'utf8', maxBuffer: 1 << 28 }).split('\n')) {
    const m = /^\s*[0-9a-f]+:\t[0-9a-f ]+\t(.*)$/.exec(l);
    if (m) out.push(m[1]!.trim());
  }
  return out;
}

export interface Operand { k: 'q' | 'x' | 'i'; bits: number[]; lo?: number; step?: number }
const text = (name: string, ops: string[]) => `${name} ${ops.join(', ')}`;
const show = (k: string, v: number) => (k === 'q' ? `q${v}` : k === 'x' ? XNAMES[v]! : String(v));

function derive(name: string, kinds: string): { match: number; mask: number; operands: Operand[] } {
  const ks = [...kinds];
  const zero = ks.map((k) => (k === 'x' ? 8 : 0));
  const line = (vals: number[]) => text(name, ks.map((k, j) => show(k, vals[j]!)));
  const operands: Operand[] = ks.map((k) => ({ k: k as Operand['k'], bits: [] }));
  const nbits: number[] = ks.map((k) => (k === 'q' ? 3 : k === 'x' ? 4 : 0));
  // immediates: the accepted values, a range lo..hi with a step, 2^n values, lo = 0 or lo = -2^(n-1) * step
  for (let j = 0; j < ks.length; j++) {
    if (ks[j] !== 'i') continue;
    const cand = Array.from({ length: 8192 }, (_, i) => i - 4096);
    const words = asm(cand.map((v) => line(zero.map((z, i) => (i === j ? v : z)))));
    const ok = cand.filter((_, i) => words[i] !== null);
    if (!ok.length) throw new Error(`${name}: no immediate accepted`);
    const lo = ok[0]!, hi = ok[ok.length - 1]!;
    const step = ok.length > 1 ? ok[1]! - ok[0]! : 1;
    const count = (hi - lo) / step + 1;
    if (ok.length !== count || ok.some((v, i) => v !== lo + i * step)) throw new Error(`${name}: immediates not a range: ${ok.slice(0, 8)}`);
    const n = Math.log2(count);
    if (!Number.isInteger(n) || (lo !== 0 && lo !== -(count / 2) * step)) throw new Error(`${name}: range ${lo}..${hi} step ${step}`);
    operands[j]!.lo = lo;
    operands[j]!.step = step;
    nbits[j] = n;
  }
  const base = asm([line(zero)])[0];
  if (base == null) throw new Error(`${name}: the all-zero form does not assemble: ${line(zero)}`);
  // one variant per operand bit: q 1 << b, x the register of field 1 << b, an immediate step << b (lo for the sign)
  const variants: { j: number; b: number; vals: number[] }[] = [];
  ks.forEach((k, j) => {
    const o = operands[j]!;
    for (let b = 0; b < nbits[j]!; b++) {
      const v = k === 'q' ? 1 << b : k === 'x' ? xOfField(1 << b) : o.lo! < 0 && b === nbits[j]! - 1 ? o.lo! : o.step! * 2 ** b;
      variants.push({ j, b, vals: zero.map((z, i) => (i === j ? v : z)) });
    }
  });
  const words = asm(variants.map((v) => line(v.vals)));
  variants.forEach((v, i) => {
    const w = words[i];
    if (w == null) throw new Error(`${name}: variant does not assemble: ${line(v.vals)}`);
    const d = (w ^ base) >>> 0;
    if (d === 0 || (d & (d - 1)) !== 0) throw new Error(`${name}: operand ${v.j} bit ${v.b} changes ${d.toString(16)}`);
    operands[v.j]!.bits[v.b] = 31 - Math.clz32(d);
  });
  let used = 0;
  for (const o of operands) for (const b of o.bits) used |= 1 << b;
  if ((base & used) !== 0) throw new Error(`${name}: the all-zero form sets operand bits`);
  return { match: base >>> 0, mask: ~used >>> 0, operands };
}

// the encoder the table implies (src/pie.ts has the package's; this one checks the table independently)
function encode(match: number, operands: Operand[], args: number[]): number {
  let w = match;
  operands.forEach((o, j) => {
    const a = args[j]!;
    const v = o.k === 'q' ? a : o.k === 'x' ? (a < 16 ? a - 8 : a - 16) : (a / o.step!) & ((1 << o.bits.length) - 1);
    o.bits.forEach((bit, b) => {
      if ((v >> b) & 1) w |= 1 << bit;
    });
  });
  return w >>> 0;
}

let seed = 0x9e3779b9;
const rnd = () => {
  seed ^= seed << 13;
  seed ^= seed >>> 17;
  seed ^= seed << 5;
  return seed >>> 0;
};
const table: [string, number, number, Operand[]][] = [];
const samples: [string, number[], number, string][] = [];
let bad = 0;
for (const [name, kinds] of SUBSET) {
  const t = derive(name, kinds);
  table.push([name, t.match, t.mask, t.operands]);
  const sets: number[][] = [];
  for (let s = 0; s < 24; s++)
    sets.push(t.operands.map((o) => {
      if (o.k === 'q') return rnd() % 8;
      if (o.k === 'x') return xOfField(rnd() % 16);
      const n = o.bits.length, lo = o.lo!, count = 2 ** n;
      return lo + (rnd() % count) * o.step!;
    }));
  const lines = sets.map((a) => text(name, [...kinds].map((k, j) => show(k, a[j]!))));
  const words = asm(lines);
  const ok = sets.filter((_, i) => words[i] != null);
  const okLines = lines.filter((_, i) => words[i] != null);
  const okWords = words.filter((w): w is number => w != null);
  if (ok.length < 8) throw new Error(`${name}: only ${ok.length} of 24 samples assemble`);
  const dis = objdump(okLines);
  ok.forEach((a, i) => {
    const mine = encode(t.match, t.operands, a);
    if (mine !== okWords[i]) {
      bad++;
      console.log(`DIFF ${okLines[i]}: as ${okWords[i]!.toString(16)}, table ${mine.toString(16)}`);
    }
    samples.push([name, a, okWords[i]!, dis[i]!]);
  });
}
const opsFile = join(here, '../src/pie-ops.ts');
const fixFile = join(here, '../test/fixtures/pie-gas.json');
const version = execFileSync(tool('as'), ['--version'], { encoding: 'utf8' }).split('\n')[0];
const ts = [
  `// pie-ops.ts — generated by tools/pie-table.ts from ${version} with -march=..._xesppie; do not edit.`,
  '// One entry per PIE instruction of the measured subset: [mnemonic, match, mask, operands in assembler order]. An',
  "// operand is a q register ('q', 3 bits), an x register of PIE's 4-bit field ('x': x8-x15 are 0-7, x24-x31 8-15)",
  "// or an immediate ('i': value / step in two's complement when lo < 0); bits[b] is the instruction bit of value bit b.",
  "export interface PieOperandDef { readonly k: 'q' | 'x' | 'i'; readonly bits: readonly number[]; readonly lo?: number; readonly step?: number }",
  'export type PieOpDef = readonly [name: string, match: number, mask: number, operands: readonly PieOperandDef[]];',
  'export const PIE_OPS: readonly PieOpDef[] = [',
  ...table.map(([n, m, k, o]) => `  ['${n}', 0x${m.toString(16).padStart(8, '0')}, 0x${k.toString(16).padStart(8, '0')}, [${o.map((x) => `{ k: '${x.k}', bits: [${x.bits.join(', ')}]${x.lo !== undefined ? `, lo: ${x.lo}, step: ${x.step}` : ''} }`).join(', ')}]],`),
  '];',
  '',
].join('\n');
const fix = JSON.stringify({ as: version, samples }, null, 0).replace(/\],\[/g, '],\n[');
if (check) {
  const same = readFileSync(opsFile, 'utf8') === ts && readFileSync(fixFile, 'utf8') === fix + '\n';
  console.log(`${table.length} instructions, ${samples.length} samples, ${bad} differ; table and fixture ${same ? 'up to date' : 'DIFFER from the toolchain'}`);
  if (!same) bad++;
} else {
  writeFileSync(opsFile, ts);
  writeFileSync(fixFile, fix + '\n');
  console.log(`${table.length} instructions, ${samples.length} samples, ${bad} differ; wrote src/pie-ops.ts and test/fixtures/pie-gas.json`);
}
rmSync(dir, { recursive: true, force: true });
process.exit(bad ? 1 : 0);
