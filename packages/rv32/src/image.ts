// image.ts — code images: the container a compiler writes (node on the host, later QuickJS on the P4) and a loader
// reads (the P4 firmware; here, the emulator). From GBRV-006 §3.3, generalized (design §5): code encoded for a fixed
// `link_base`, relocations by symbol so that a new runtime with moved functions still loads an image whose ABI hash
// matches, and an opaque metadata blob that the Wasm-specific layer fills.
//
// Layout, little-endian; every section 4-byte aligned:
//   header (80 bytes)
//     0  magic "RV32IMG1"         8  version (1)        12 header size (80)    16 abi_hash         20 flags
//     24 link_base                28 code_off           32 code_size           36 syms_off         40 nsyms
//     44 externs_off              48 nexterns           52 relocs_off          56 nrelocs          60 strings_off
//     64 strings_size             68 meta_off           72 meta_size           76 crc32 of bytes [80, end)
//   code       the bytes, as encoded for link_base
//   syms       { u32 name, u32 offset from link_base }       functions and tables the code defines
//   externs    { u32 name }                                    symbols the loader binds
//   relocs     { u32 at, u8 kind, u8 0, u16 0, u32 extern (0xffffffff: the code itself), i32 addend }
//   strings    names, NUL-terminated UTF-8; a name is its offset here
//   meta       opaque
// flags: bit 0 RELOCATABLE (every absolute address is a relocation: the code may load at another base).
// Relocation kinds: 1 call (auipc+jalr), 2 hi20 (lui), 3 lo12_i, 4 lo12_s, 5 pcrel (auipc+addi), 6 abs32.
import { crc32 } from './crc32.ts';
import { split } from './isa.ts';
import type { Assembled, Reloc, RelocKind } from './asm.ts';
import type { Machine, Region } from './emu.ts';

export const IMAGE_MAGIC = 'RV32IMG1';
export const IMAGE_VERSION = 1;
export const HEADER_SIZE = 80;
export const RELOCATABLE = 1;
const KINDS: RelocKind[] = ['call', 'hi20', 'lo12_i', 'lo12_s', 'pcrel', 'abs32'];
const SELF = 0xffffffff;

export class ImageError extends Error {}

export interface ImageInput {
  code: Uint8Array;
  linkBase: number;
  /** offsets from linkBase */
  symbols: Map<string, number> | Record<string, number>;
  relocs: readonly Reloc[];
  abiHash: number;
  relocatable: boolean;
  meta?: Uint8Array;
}

export interface Image {
  version: number;
  abiHash: number;
  flags: number;
  linkBase: number;
  code: Uint8Array;
  /** offsets from linkBase */
  symbols: Map<string, number>;
  externs: string[];
  relocs: Reloc[];
  meta: Uint8Array;
}

// ------------------------------------------------------------------ UTF-8 (no TextEncoder: QuickJS)
export function utf8(s: string): Uint8Array {
  const out: number[] = [];
  for (const ch of s) {
    const c = ch.codePointAt(0)!;
    if (c < 0x80) out.push(c);
    else if (c < 0x800) out.push(0xc0 | (c >> 6), 0x80 | (c & 63));
    else if (c < 0x10000) out.push(0xe0 | (c >> 12), 0x80 | ((c >> 6) & 63), 0x80 | (c & 63));
    else out.push(0xf0 | (c >> 18), 0x80 | ((c >> 12) & 63), 0x80 | ((c >> 6) & 63), 0x80 | (c & 63));
  }
  return new Uint8Array(out);
}
export function fromUtf8(b: Uint8Array): string {
  let s = '';
  for (let i = 0; i < b.length; ) {
    const c = b[i]!;
    const n = c < 0x80 ? 1 : c < 0xe0 ? 2 : c < 0xf0 ? 3 : 4;
    let v = n === 1 ? c : c & (0xff >> (n + 1));
    for (let k = 1; k < n; k++) v = (v << 6) | (b[i + k]! & 63);
    s += String.fromCodePoint(v);
    i += n;
  }
  return s;
}

/** A hash of the runtime's ABI (its entry points, layouts, conventions), as one string per item. */
export const abiHash = (items: readonly string[]): number => crc32(utf8(items.join('\n')));

const align4 = (n: number) => (n + 3) & ~3;

/** The image bytes. */
export function writeImage(inp: ImageInput): Uint8Array {
  const symbols = inp.symbols instanceof Map ? [...inp.symbols] : Object.entries(inp.symbols);
  const externs = [...new Set(inp.relocs.filter((r) => r.sym !== null).map((r) => r.sym!))].sort();
  const strings: number[] = [];
  const strOff = new Map<string, number>();
  const str = (s: string) => {
    let o = strOff.get(s);
    if (o === undefined) {
      o = strings.length;
      strOff.set(s, o);
      strings.push(...utf8(s), 0);
    }
    return o;
  };
  const meta = inp.meta ?? new Uint8Array(0);
  const codeOff = HEADER_SIZE, symsOff = align4(codeOff + inp.code.length), externsOff = symsOff + 8 * symbols.length;
  const relocsOff = externsOff + 4 * externs.length, stringsOff = relocsOff + 16 * inp.relocs.length;
  for (const [n] of symbols) str(n);
  for (const n of externs) str(n);
  const metaOff = align4(stringsOff + strings.length), total = align4(metaOff + meta.length);
  const out = new Uint8Array(total);
  const dv = new DataView(out.buffer);
  const u32 = (at: number, v: number) => dv.setUint32(at, v >>> 0, true);
  for (let i = 0; i < 8; i++) out[i] = IMAGE_MAGIC.charCodeAt(i);
  [IMAGE_VERSION, HEADER_SIZE, inp.abiHash, inp.relocatable ? RELOCATABLE : 0, inp.linkBase, codeOff, inp.code.length, symsOff, symbols.length, externsOff, externs.length, relocsOff, inp.relocs.length, stringsOff, strings.length, metaOff, meta.length].forEach((v, i) => u32(8 + 4 * i, v));
  out.set(inp.code, codeOff);
  symbols.forEach(([n, v], i) => {
    u32(symsOff + 8 * i, str(n));
    u32(symsOff + 8 * i + 4, v);
  });
  externs.forEach((n, i) => u32(externsOff + 4 * i, str(n)));
  const extIndex = new Map(externs.map((n, i) => [n, i]));
  inp.relocs.forEach((r, i) => {
    const at = relocsOff + 16 * i, k = KINDS.indexOf(r.kind);
    if (k < 0) throw new ImageError(`image: relocation kind ${r.kind}`);
    u32(at, r.at);
    out[at + 4] = k + 1;
    u32(at + 8, r.sym === null ? SELF : extIndex.get(r.sym)!);
    dv.setInt32(at + 12, r.addend | 0, true);
  });
  out.set(strings, stringsOff);
  out.set(meta, metaOff);
  u32(76, crc32(out.subarray(HEADER_SIZE)));
  return out;
}

/** The image of an assembled module: symbols as offsets, `relocatable` from `baseFree`. */
export function imageOf(a: Assembled, { abiHash, meta }: { abiHash: number; meta?: Uint8Array }): Uint8Array {
  const symbols = new Map([...a.symbols].map(([n, v]) => [n, v - a.base]));
  return writeImage({ code: a.bytes, linkBase: a.base, symbols, relocs: a.relocs, abiHash, relocatable: a.baseFree, meta });
}

/** Parse and validate image bytes (magic, version, sizes, bounds, CRC). */
export function readImage(bytes: Uint8Array): Image {
  if (bytes.length < HEADER_SIZE) throw new ImageError('image: shorter than its header');
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const u32 = (at: number) => dv.getUint32(at, true);
  for (let i = 0; i < 8; i++) if (bytes[i] !== IMAGE_MAGIC.charCodeAt(i)) throw new ImageError('image: bad magic');
  const [version, headerSize, abiHash, flags, linkBase, codeOff, codeSize, symsOff, nsyms, externsOff, nexterns, relocsOff, nrelocs, stringsOff, stringsSize, metaOff, metaSize, crc] = Array.from({ length: 18 }, (_, i) => u32(8 + 4 * i)) as number[] as [number, number, number, number, number, number, number, number, number, number, number, number, number, number, number, number, number, number];
  if (version !== IMAGE_VERSION) throw new ImageError(`image: version ${version}, expected ${IMAGE_VERSION}`);
  if (headerSize !== HEADER_SIZE) throw new ImageError(`image: header size ${headerSize}`);
  const within = (off: number, n: number, what: string) => {
    if (off < HEADER_SIZE || off + n > bytes.length) throw new ImageError(`image: ${what} outside the image`);
  };
  within(codeOff, codeSize, 'code');
  within(symsOff, 8 * nsyms, 'symbols');
  within(externsOff, 4 * nexterns, 'externs');
  within(relocsOff, 16 * nrelocs, 'relocations');
  within(stringsOff, stringsSize, 'strings');
  within(metaOff, metaSize, 'metadata');
  if (crc32(bytes.subarray(HEADER_SIZE)) !== crc) throw new ImageError('image: CRC mismatch');
  const name = (o: number) => {
    if (o >= stringsSize) throw new ImageError('image: a name outside the strings');
    let e = stringsOff + o;
    while (e < stringsOff + stringsSize && bytes[e]) e++;
    return fromUtf8(bytes.subarray(stringsOff + o, e));
  };
  const symbols = new Map<string, number>();
  for (let i = 0; i < nsyms; i++) symbols.set(name(u32(symsOff + 8 * i)), u32(symsOff + 8 * i + 4));
  const externs = Array.from({ length: nexterns }, (_, i) => name(u32(externsOff + 4 * i)));
  const relocs: Reloc[] = [];
  for (let i = 0; i < nrelocs; i++) {
    const at = relocsOff + 16 * i, k = bytes[at + 4]!, e = u32(at + 8);
    const kind = KINDS[k - 1];
    if (!kind) throw new ImageError(`image: relocation kind ${k}`);
    if (e !== SELF && e >= nexterns) throw new ImageError('image: relocation of an unknown extern');
    const off = u32(at), width = kind === 'call' || kind === 'pcrel' ? 8 : 4;
    if (off + width > codeSize) throw new ImageError('image: relocation outside the code');
    relocs.push({ at: off, kind, sym: e === SELF ? null : externs[e]!, addend: dv.getInt32(at + 12, true) });
  }
  return { version, abiHash, flags, linkBase, code: bytes.slice(codeOff, codeOff + codeSize), symbols, externs, relocs, meta: bytes.slice(metaOff, metaOff + metaSize) };
}

/**
 * Patch `code` (an image's code, in place) for loading at `base`, with externals bound by `resolve`. Loading
 * elsewhere than `linkBase` needs a relocatable image.
 */
export function relocate(img: Image, code: Uint8Array, base: number, resolve: (name: string) => number): void {
  if (base >>> 0 !== img.linkBase && !(img.flags & RELOCATABLE)) throw new ImageError(`image: linked for 0x${img.linkBase.toString(16)} and not relocatable`);
  const dv = new DataView(code.buffer, code.byteOffset, code.byteLength);
  const get = (at: number) => dv.getUint32(at, true), put = (at: number, w: number) => dv.setUint32(at, w >>> 0, true);
  const bound = new Map<string, number>();
  for (const r of img.relocs) {
    let target: number;
    if (r.sym === null) target = base + r.addend;
    else {
      let a = bound.get(r.sym);
      if (a === undefined) bound.set(r.sym, (a = resolve(r.sym) >>> 0));
      target = a + r.addend;
    }
    target >>>= 0;
    switch (r.kind) {
      case 'call': case 'pcrel': {
        const { hi, lo } = split((target - (base + r.at)) | 0);
        put(r.at, (get(r.at) & 0xfff) | (hi << 12));
        put(r.at + 4, (get(r.at + 4) & 0xfffff) | ((lo & 0xfff) << 20));
        break;
      }
      case 'hi20': put(r.at, (get(r.at) & 0xfff) | (split(target | 0).hi << 12)); break;
      case 'lo12_i': put(r.at, (get(r.at) & 0xfffff) | ((split(target | 0).lo & 0xfff) << 20)); break;
      case 'lo12_s': {
        const lo = split(target | 0).lo;
        put(r.at, (get(r.at) & 0x01fff07f) | (((lo >> 5) & 0x7f) << 25) | ((lo & 0x1f) << 7));
        break;
      }
      case 'abs32': put(r.at, target); break;
    }
  }
}

/**
 * Load image bytes into a machine: validate, check the ABI hash if given, relocate for `base` (default: link_base)
 * with externals from `resolve`, and map the code as an executable region. Returns the symbols' addresses.
 */
export function loadImage(m: Machine, bytes: Uint8Array, { base, resolve, abiHash, name = 'image' }: { base?: number; resolve: (name: string) => number; abiHash?: number; name?: string }): { image: Image; base: number; region: Region; symbols: Map<string, number> } {
  const image = readImage(bytes);
  if (abiHash !== undefined && image.abiHash !== abiHash >>> 0) throw new ImageError(`image: ABI hash 0x${image.abiHash.toString(16)}, the runtime's is 0x${(abiHash >>> 0).toString(16)}`);
  const at = (base ?? image.linkBase) >>> 0;
  const code = image.code.slice();
  relocate(image, code, at, (n) => {
    const a = resolve(n);
    if (typeof a !== 'number') throw new ImageError(`image: no address for ${n}`);
    return a;
  });
  const region = m.map(name, at, code, 'rx');
  return { image, base: at, region, symbols: new Map([...image.symbols].map(([n, v]) => [n, (at + v) >>> 0])) };
}
