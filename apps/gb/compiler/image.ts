// image.ts — a game's compiled regions as one code image (the format: runtime/gb_image.h), and reading one back.
//
// Each region is compiled (compile.js) and encoded alone at a nominal base far from the runtime (encode.js), so its
// layout cannot depend on where it goes; the encoder lists the places that do (relocations), whose bits the image
// stores as zeros. Regions follow each other at 4-aligned offsets. The loader (runtime/gb_image.c) fills the bits in
// for the address it puts the code at; the code it makes is then, byte for byte, each region encoded at its address.
//
//   buildImage({ rom, regions, L, game, rvc = true, onRegion }) -> { bytes: Uint8Array, stats }
//       regions: the records (frontend/records.ts); L: the gb_t layout (compiler/gb-layout-rv32.json);
//       onRegion(k, { r, enc, off }): after each region (progress, checks)
//   readImage(bytes) -> { header fields, abi, info, code, regions, blocks, relocs }   (no checks: the C loader's job)
//   abiString(L) -> the ABI string runtime/gb_image.c gbi_abi formats for the runtime this L describes
//   compilerId() -> 'gb-riscv32 0.1.0 (compiler sha256 0123456789ab, toolkit 0.1.0)'
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, dirname, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { compileRegion } from './compile.ts';
import { encode, HOST } from './rv32/encode.ts';
import { crc32 } from './frontend/records.ts';
import type { RegionRecord } from './frontend/records.ts';
import type { GbLayout } from './frontend/module.ts';
import type { Encoded } from './rv32/encode.ts';

/** a relocation's kind */
export type RelocKind = 'call' | 'hi20' | 'lo12' | 'abs32';
/** a relocation of the image: where, what kind, which runtime symbol (call), the code offset it means (the others) */
export interface ImageReloc { at: number; kind: RelocKind; sym: number; value: number }
export interface BuildOptions {
  rom: Uint8Array;
  regions: RegionRecord[];
  L: GbLayout;
  game: string;
  rvc?: boolean;
  onRegion?: (k: number, x: { r: ReturnType<typeof compileRegion>; enc: Encoded; off: number }) => void;
}
export interface ImageStats { regions: number; blocks: number; code: number; relocs: Record<RelocKind, number>; size: number }

const HERE = dirname(fileURLToPath(import.meta.url));
export const MAGIC = 'GBRVIMG\0';
export const VERSION = 1;
const HEADER = 96;
// runtime/gb_abi.h GB_ABI_SYMS, in order
export const ABI_SYMS = ['gb_read_slow', 'gb_write_slow'];
const KIND: Readonly<Record<RelocKind, number>> = { call: 1, hi20: 2, lo12: 3, abs32: 4 };
const KIND_NAME = Object.fromEntries(Object.entries(KIND).map(([k, v]) => [v, k])) as Readonly<Partial<Record<number, RelocKind>>>;
// where the regions are encoded: far (> 1 MiB) from the runtime functions' stand-ins, so no runtime call is relaxed
const NOMINAL = 0x4a000000;
const NOMINAL_SYMS = { gb_read_slow: 0x40000000, gb_write_slow: 0x40000010 };

export const abiString = (L: GbLayout) => `${Object.entries(L).map(([k, v]) => `${k}=${v}`).join(';')};syms=${ABI_SYMS.join(',')}`;

function filesUnder(dir: string): string[] {
  return readdirSync(dir)
    .sort()
    .flatMap((f) => (statSync(join(dir, f)).isDirectory() ? filesUnder(join(dir, f)) : [join(dir, f)]));
}

// the files whose path and bytes make compilerId's hash, in order: every source of the compiler
export const compilerSources = () => filesUnder(HERE).filter((f) => f.endsWith('.ts') || f.endsWith('.js') || f.endsWith('.json'));

let ID: string | undefined;
export function compilerId() {
  if (ID) return ID;
  const h = createHash('sha256');
  for (const f of compilerSources()) {
    h.update(relative(HERE, f));
    h.update(readFileSync(f));
  }
  // (two package.json files, ours and the toolkit's, resolved as an import would be: their version is a string)
  const pkg = JSON.parse(readFileSync(join(HERE, '..', 'package.json'), 'utf8')) as { version: string };
  const tk = JSON.parse(readFileSync(fileURLToPath(import.meta.resolve('@go-go-golems/compiler-toolkit/package.json')), 'utf8')) as { version: string };
  return (ID = `gb-riscv32 ${pkg.version} (compiler sha256 ${h.digest('hex').slice(0, 12)}, toolkit ${tk.version})`);
}

// the bits a relocation fills in, cleared (gb_image.c checks they are zero)
function clear(dv: DataView, at: number, kind: RelocKind) {
  if (kind === 'call') {
    dv.setUint32(at, dv.getUint32(at, true) & 0xfff, true);
    dv.setUint32(at + 4, dv.getUint32(at + 4, true) & 0xfffff, true);
  } else if (kind === 'hi20') dv.setUint32(at, dv.getUint32(at, true) & 0xfff, true);
  else if (kind === 'lo12') dv.setUint32(at, dv.getUint32(at, true) & 0xfffff, true);
  else dv.setUint32(at, 0, true);
}

export function buildImage({ rom, regions, L, game, rvc = true, onRegion }: BuildOptions): { bytes: Uint8Array; stats: ImageStats } {
  const tag = game.replace(/\W/g, '_');
  const chunks: Uint8Array[] = [];
  const regionRows: [off: number, len: number, fn: number, blocks: number][] = [];
  const blocks: [bank: number, pc: number, maxcyc: number, entry: number, region: number][] = [];
  const relocs: ImageReloc[] = [];
  let off = 0;
  regions.forEach((rec, k) => {
    const r = compileRegion(rom, rec, k, { L, tag });
    const enc = encode(r.tm, r.fns, { base: NOMINAL, syms: NOMINAL_SYMS, rvc });
    if (!enc.baseFree) throw new Error(`image: region ${k}: a runtime call was relaxed; the code cannot be moved`);
    const bytes = enc.bytes.slice();
    const dv = new DataView(bytes.buffer);
    for (const x of enc.relocs) {
      clear(dv, x.at, x.kind);
      relocs.push({ at: off + x.at, kind: x.kind, sym: x.kind === 'call' ? ABI_SYMS.indexOf(x.sym) : 0, value: x.kind === 'call' ? 0 : off + x.value });
    }
    const fn = [...enc.funcs].filter(([name]) => name === `gbrv_${tag}_r${k}`);
    if (fn.length !== 1 || enc.funcs.size !== 1) throw new Error(`image: region ${k}: expected one function gbrv_${tag}_r${k}`);
    regionRows.push([off, enc.size, off + (fn[0][1] - NOMINAL), r.group.length]);
    r.group.forEach((b, entry) => blocks.push([b.bank, b.pc, b.maxcyc, entry, k]));
    onRegion?.(k, { r, enc, off });
    chunks.push(bytes);
    off += enc.size;
    const pad = (4 - (off % 4)) % 4;
    if (pad) chunks.push(new Uint8Array(pad));
    off += pad;
  });
  blocks.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  for (let i = 1; i < blocks.length; i++)
    if (blocks[i][0] === blocks[i - 1][0] && blocks[i][1] === blocks[i - 1][1])
      throw new Error(`image: block ${blocks[i][0]}:${blocks[i][1].toString(16)} in regions ${blocks[i - 1][4]} and ${blocks[i][4]}`);
  for (const b of blocks) if (b[2] > 0xffff) throw new Error('image: a block longer than 65535 cycles');

  const enc = new TextEncoder();
  const abi = enc.encode(abiString(L));
  const info = enc.encode(`game=${game};regions=${regions.length};rvc=${rvc ? 1 : 0};compiler=${compilerId()}`);
  const layout: [name: string, n: number, size: number][] = [
    ['abi', abi.length, 1],
    ['info', info.length, 1],
    ['code', off, 1],
    ['regions', regionRows.length, 16],
    ['blocks', blocks.length, 12],
    ['relocs', relocs.length, 12],
  ];
  const at: Record<string, number> = {};
  let p = HEADER;
  for (const [name, n, size] of layout) {
    p = (p + 3) & ~3;
    at[name] = p;
    p += n * size;
  }
  const out = new Uint8Array(p);
  const dv = new DataView(out.buffer);
  out.set(enc.encode(MAGIC), 0);
  const u32 = (o: number, v: number) => dv.setUint32(o, v >>> 0, true);
  u32(8, VERSION);
  u32(12, HEADER);
  u32(16, out.length);
  u32(24, rvc ? 1 : 0);
  u32(28, crc32(rom));
  u32(32, rom.length / 0x4000);
  u32(36, at.abi), u32(40, abi.length);
  u32(44, at.info), u32(48, info.length);
  u32(52, at.code), u32(56, off);
  u32(60, at.regions), u32(64, regionRows.length);
  u32(68, at.blocks), u32(72, blocks.length);
  u32(76, at.relocs), u32(80, relocs.length);
  out.set(abi, at.abi);
  out.set(info, at.info);
  let c = at.code;
  for (const ch of chunks) {
    out.set(ch, c);
    c += ch.length;
  }
  regionRows.forEach((row, k) => row.forEach((v, i) => u32(at.regions + 16 * k + 4 * i, v)));
  blocks.forEach(([bank, pc, maxcyc, entry, region], i) => {
    const o = at.blocks + 12 * i;
    dv.setUint16(o, bank, true);
    dv.setUint16(o + 2, pc, true);
    dv.setUint16(o + 4, maxcyc, true);
    dv.setUint16(o + 6, entry, true);
    u32(o + 8, region);
  });
  relocs.forEach((x, i) => {
    const o = at.relocs + 12 * i;
    u32(o, x.at);
    out[o + 4] = KIND[x.kind];
    out[o + 5] = x.sym;
    u32(o + 8, x.value);
  });
  u32(20, crc32(out.subarray(24)));
  const count = (kind: string) => relocs.filter((x) => x.kind === kind).length;
  return {
    bytes: out,
    stats: { regions: regionRows.length, blocks: blocks.length, code: off, relocs: Object.fromEntries(Object.keys(KIND).map((k) => [k, count(k)])) as Record<RelocKind, number>, size: out.length },
  };
}

export function readImage(bytes: Uint8Array) {
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const u32 = (o: number) => dv.getUint32(o, true);
  const dec = new TextDecoder();
  const magic = dec.decode(bytes.subarray(0, 8));
  const code = bytes.subarray(u32(52), u32(52) + u32(56));
  const table = <T>(off: number, n: number, size: number, row: (o: number) => T) => Array.from({ length: n }, (_, i) => row(off + size * i));
  return {
    magic,
    version: u32(8),
    size: u32(16),
    crc32: u32(20),
    rvc: !!(u32(24) & 1),
    romCrc32: u32(28),
    nbanks: u32(32),
    abi: dec.decode(bytes.subarray(u32(36), u32(36) + u32(40))),
    info: dec.decode(bytes.subarray(u32(44), u32(44) + u32(48))),
    code,
    regions: table(u32(60), u32(64), 16, (o) => ({ off: u32(o), len: u32(o + 4), fn: u32(o + 8), blocks: u32(o + 12) })),
    blocks: table(u32(68), u32(72), 12, (o) => ({ bank: dv.getUint16(o, true), pc: dv.getUint16(o + 2, true), maxcyc: dv.getUint16(o + 4, true), entry: dv.getUint16(o + 6, true), region: u32(o + 8) })),
    relocs: table(u32(76), u32(80), 12, (o) => ({ at: u32(o), kind: KIND_NAME[bytes[o + 4]], sym: bytes[o + 5], value: u32(o + 8) })),
  };
}

export { HOST };
