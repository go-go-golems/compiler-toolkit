// pie.ts — the ESP32-P4's PIE (Espressif's 128-bit vector extension, GNU as `-march=..._xesppie`): the state, and the
// semantics of the instructions this package supports, as measured on the board (CTK-009 S4, reference
// "PIE on the ESP32-P4: semantics and costs, measured").
//
// The state: eight 128-bit registers q0-q7 (16 bytes each, byte 0 = the lowest address a 128-bit load reads, lanes
// little-endian), SAR (6 bits: the shift amount of vsl/vsr/vmul), SAR_BYTES (4 bits: the byte offset of src.q, set by
// ld.128.usar), CFG and FFT_BIT_WIDTH (kept, not interpreted).
//
// An instruction is its mnemonic and its operands in the assembler's order (`args`): q registers and x registers by
// number, immediates as written (byte offsets for the address increments, lane indices, element counts).

import { XNAMES } from './isa.ts';
import { PIE_OPS, type PieOpDef, type PieOperandDef } from './pie-ops.ts';

export interface PieState {
  /** q0..q7, 16 bytes each */
  q: Uint8Array;
  sar: number;
  sarBytes: number;
  cfg: number;
  fft: number;
}

export function pieState(): PieState {
  return { q: new Uint8Array(128), sar: 0, sarBytes: 0, cfg: 1, fft: 0 };
}

/** The memory a PIE load or store uses (the Machine's, with its permission checks). */
export interface PieMem {
  load8(addr: number): number;
  store8(addr: number, v: number): void;
  /** called once per load or store instruction with its (aligned) address, for the timing layer */
  access(addr: number, store: boolean): void;
}

const lane = (w: number, signed: boolean) => (v: number): number => (w === 4 ? (signed ? v | 0 : v >>> 0) : signed ? (v << (32 - 8 * w)) >> (32 - 8 * w) : v & ((1 << (8 * w)) - 1));

/** The lanes of q[r] as numbers (w bytes each, signed or not). */
export function lanes(s: PieState, r: number, w: number, signed: boolean): number[] {
  const out: number[] = [];
  const b = s.q, o = 16 * r, cast = lane(w, signed);
  for (let i = 0; i < 16; i += w) {
    let v = 0;
    for (let k = w - 1; k >= 0; k--) v = (v << 8) | b[o + i + k]!;
    out.push(cast(v));
  }
  return out;
}
/** Write lanes (w bytes each; the low bits of each number) into q[r]. */
export function setLanes(s: PieState, r: number, w: number, xs: readonly number[]): void {
  const o = 16 * r;
  xs.forEach((v, i) => {
    for (let k = 0; k < w; k++) s.q[o + i * w + k] = (v >>> (8 * k)) & 255;
  });
}
const clamp = (v: number, lo: number, hi: number) => (v < lo ? lo : v > hi ? hi : v);
const range = (w: number, signed: boolean): [number, number] => {
  const bits = 8 * w;
  return signed ? [-(2 ** (bits - 1)), 2 ** (bits - 1) - 1] : [0, 2 ** bits - 1];
};
/** a · b exactly (for 32-bit lanes the product can exceed 2^53) as a BigInt-free pair is not needed: lanes <= 16 bits */
const shr = (v: number, n: number) => Math.floor(v / 2 ** n);

// mnemonic suffix: .s8 .u8 .s16 .u16 .s32 .u32 -> [bytes, signed]
function typeOf(name: string): [number, boolean] {
  const m = /\.([su])(8|16|32)$/.exec(name);
  if (!m) throw new Error(`pie: no lane type in ${name}`);
  return [Number(m[2]) / 8, m[1] === 's'];
}

/**
 * Execute one PIE instruction. `x` is the machine's x registers (read and written; x0 stays 0 for the caller to
 * restore). Throws for an instruction outside the supported subset.
 */
export function pieExec(s: PieState, x: Int32Array, name: string, a: readonly number[], mem: PieMem): void {
  const op = name.slice(4); // without "esp."
  const dot = op.indexOf('.');
  const base = dot < 0 ? op : op.slice(0, dot);
  switch (base) {
    case 'zero': // zero.q
      setLanes(s, a[0]!, 4, [0, 0, 0, 0]);
      return;
    case 'andq': case 'orq': case 'xorq': {
      const p = lanes(s, a[1]!, 4, false), q = lanes(s, a[2]!, 4, false);
      setLanes(s, a[0]!, 4, p.map((v, i) => (base === 'andq' ? v & q[i]! : base === 'orq' ? v | q[i]! : v ^ q[i]!)));
      return;
    }
    case 'notq':
      setLanes(s, a[0]!, 4, lanes(s, a[1]!, 4, false).map((v) => ~v));
      return;
    case 'vadd': case 'vsub': case 'vmin': case 'vmax': {
      const [w, sg] = typeOf(op);
      const [lo, hi] = range(w, sg);
      const p = lanes(s, a[1]!, w, sg), q = lanes(s, a[2]!, w, sg);
      const f = base === 'vadd' ? (u: number, v: number) => clamp(u + v, lo, hi)
        : base === 'vsub' ? (u: number, v: number) => clamp(u - v, lo, hi)
        : base === 'vmin' ? (u: number, v: number) => Math.min(u, v) : (u: number, v: number) => Math.max(u, v);
      setLanes(s, a[0]!, w, p.map((v, i) => f(v, q[i]!)));
      return;
    }
    case 'vmul': {
      if (op === 'vmul.s32.s16xs16' || op === 'vmul.s16.s8xs8') {
        // widening: qz = products of the low half of the lanes, qv = of the high half, each >> SAR, in 2w-byte lanes
        const w = op === 'vmul.s16.s8xs8' ? 1 : 2;
        const p = lanes(s, a[2]!, w, true), q = lanes(s, a[3]!, w, true);
        const prod = p.map((v, i) => shr(v * q[i]!, s.sar));
        const half = prod.length / 2;
        setLanes(s, a[0]!, 2 * w, prod.slice(0, half));
        setLanes(s, a[1]!, 2 * w, prod.slice(half));
        return;
      }
      const [w, sg] = typeOf(op);
      const [lo, hi] = range(w, sg);
      const p = lanes(s, a[1]!, w, sg), q = lanes(s, a[2]!, w, sg);
      setLanes(s, a[0]!, w, p.map((v, i) => clamp(shr(v * q[i]!, s.sar), lo, hi)));
      return;
    }
    case 'vcmp': {
      const cmp = op.split('.')[1]!;
      const [w, sg] = typeOf(op);
      const p = lanes(s, a[1]!, w, sg), q = lanes(s, a[2]!, w, sg);
      const f = cmp === 'eq' ? (u: number, v: number) => u === v : cmp === 'gt' ? (u: number, v: number) => u > v : (u: number, v: number) => u < v;
      setLanes(s, a[0]!, w, p.map((v, i) => (f(v, q[i]!) ? -1 : 0)));
      return;
    }
    case 'vabs': {
      const w = Number(op.split('.')[1]) / 8;
      const [, hi] = range(w, true);
      void hi;
      setLanes(s, a[0]!, w, lanes(s, a[1]!, w, true).map((v) => Math.abs(v))); // wraps: abs(-128) = -128
      return;
    }
    case 'vsl': case 'vsr': { // vsl.32, vsr.s32, vsr.u32: by SAR
      const sg = op === 'vsr.s32';
      const n = s.sar & 31;
      const p = lanes(s, a[1]!, 4, sg);
      setLanes(s, a[0]!, 4, p.map((v) => (base === 'vsl' ? (n >= 32 ? 0 : v << n) : n >= 32 ? (sg && v < 0 ? -1 : 0) : sg ? v >> n : v >>> n)));
      return;
    }
    case 'vsld': case 'vsrd': { // vsld.N qu, qy, qw: each lane of qy shifted by the signed low log2(8N)+1 bits of qw's lane
      const w = Number(op.split('.')[1]) / 8, bits = w === 1 ? 4 : w === 2 ? 5 : 6;
      const p = lanes(s, a[1]!, w, true), q = lanes(s, a[2]!, w, false);
      setLanes(s, a[0]!, w, p.map((v, i) => {
        let n = (q[i]! << (32 - bits)) >> (32 - bits);
        if (base === 'vsrd') n = -n;
        return n >= 0 ? v * 2 ** n : v >> Math.min(-n, 31);
      }));
      return;
    }
    case 'vsadds': case 'vssubs': { // vsadds.T qv, qx, rs: each lane +/- the low lane-width bits of rs, saturated
      const [w, sg] = typeOf(op);
      const [lo, hi] = range(w, sg);
      const k = lane(w, sg)(x[a[2]!]!);
      setLanes(s, a[0]!, w, lanes(s, a[1]!, w, sg).map((v) => clamp(base === 'vsadds' ? v + k : v - k, lo, hi)));
      return;
    }
    case 'vsat': { // vsat.T qz, qx, rs, rt: each lane clamped to [min, max] of the low lane-width bits of rs and rt
      const [w, sg] = typeOf(op);
      const u = lane(w, sg)(x[a[2]!]!), v = lane(w, sg)(x[a[3]!]!);
      const lo = Math.min(u, v), hi = Math.max(u, v);
      setLanes(s, a[0]!, w, lanes(s, a[1]!, w, sg).map((e) => clamp(e, lo, hi)));
      return;
    }
    case 'vclamp': { // vclamp.s16 qz, qx, k: each lane clamped to [-2^k, 2^k - 1]
      const k = a[2]!;
      setLanes(s, a[0]!, 2, lanes(s, a[1]!, 2, true).map((e) => clamp(e, -(2 ** k), 2 ** k - 1)));
      return;
    }
    case 'vext': { // vext.T qz, qv, qw: the low half of qw's lanes extended into qz, the high half into qv
      const [w, sg] = typeOf(op);
      const xs = lanes(s, a[2]!, w, sg), half = xs.length / 2;
      setLanes(s, a[0]!, 2 * w, xs.slice(0, half));
      setLanes(s, a[1]!, 2 * w, xs.slice(half));
      return;
    }
    case 'vzip': case 'vunzip': { // vzip.N qa, qb: interleave the lanes of qa and qb (low halves to qa, high to qb)
      const w = Number(op.split('.')[1]) / 8;
      const p = lanes(s, a[0]!, w, false), q = lanes(s, a[1]!, w, false), n = p.length;
      let lo: number[], hi: number[];
      if (base === 'vzip') {
        const z = p.flatMap((v, i) => [v, q[i]!]);
        lo = z.slice(0, n);
        hi = z.slice(n);
      } else { // vunzip: the even lanes of {qb:qa} to qa, the odd ones to qb
        const cat = [...p, ...q];
        lo = cat.filter((_, i) => i % 2 === 0);
        hi = cat.filter((_, i) => i % 2 === 1);
      }
      setLanes(s, a[0]!, w, lo);
      setLanes(s, a[1]!, w, hi);
      return;
    }
    case 'srci': case 'slci': { // srci.2q qy, qw, k: the 32 bytes {qy:qw} (qw low) shifted right (slci: left) by k + 1 bytes
      const n = a[2]! + 1;
      const cat = new Uint8Array(32);
      cat.set(s.q.subarray(16 * a[1]!, 16 * a[1]! + 16));
      cat.set(s.q.subarray(16 * a[0]!, 16 * a[0]! + 16), 16);
      const out = new Uint8Array(32);
      if (base === 'srci') out.set(cat.subarray(n));
      else out.set(cat.subarray(0, 32 - n), n);
      s.q.set(out.subarray(0, 16), 16 * a[1]!);
      s.q.set(out.subarray(16), 16 * a[0]!);
      return;
    }
    case 'movi': { // movi.{8,16,32}.{a,q}
      const [, wb, dir] = op.split('.');
      const w = Number(wb) / 8, ln = a[2]!;
      if (dir === 'a') {
        x[a[1]!] = lanes(s, a[0]!, w, false)[ln]!;
      } else {
        const xs = lanes(s, a[0]!, w, false);
        xs[ln] = x[a[1]!]!;
        setLanes(s, a[0]!, w, xs);
      }
      return;
    }
    case 'movx': {
      const what = op.slice(7); // after "movx.r." / "movx.w."
      const write = op[5] === 'w';
      const get = () => (what === 'sar' ? s.sar : what === 'sar.bytes' ? s.sarBytes : what === 'cfg' ? s.cfg : what === 'fft.bit.width' ? s.fft : NaN);
      if (Number.isNaN(get())) throw new Error(`pie: ${name} is not supported`);
      if (!write) x[a[0]!] = get();
      else {
        const v = x[a[0]!]!;
        if (what === 'sar') s.sar = v & 63;
        else if (what === 'sar.bytes') s.sarBytes = v & 15;
        else if (what === 'cfg') s.cfg = v & 0x1f3; // measured: bits 0-1 and 4-8 are kept
        else s.fft = v & 15;
      }
      return;
    }
    case 'src': { // src.q qz, qw, qy: bytes SAR_BYTES.. of {qy:qw}
      const lo = s.q.slice(16 * a[1]!, 16 * a[1]! + 16), hi = s.q.slice(16 * a[2]!, 16 * a[2]! + 16);
      const cat = new Uint8Array(32);
      cat.set(lo);
      cat.set(hi, 16);
      s.q.set(cat.subarray(s.sarBytes, s.sarBytes + 16), 16 * a[0]!);
      return;
    }
    case 'vld': case 'vst': case 'vldbc': case 'ld': {
      // vld.128.ip q, r, imm / vld.128.xp q, r, rs; vst.*; vld.l.64 / vld.h.64; vldbc.N.ip; ld.128.usar.ip/.xp
      const ip = op.endsWith('.ip');
      const r = a[1]!, addr = x[r]! >>> 0, inc = ip ? a[2]! : x[a[2]!]!;
      if (op.startsWith('vld.128') || op.startsWith('ld.128.usar')) {
        const at = (addr & ~15) >>> 0;
        mem.access(at, false);
        for (let k = 0; k < 16; k++) s.q[16 * a[0]! + k] = mem.load8(at + k);
        if (op.startsWith('ld.128.usar')) s.sarBytes = addr & 15;
      } else if (op.startsWith('vst.128')) {
        const at = addr; // stores are not rounded down (measured: an unaligned vst.128 writes the 16 bytes at addr)
        mem.access(at, true);
        for (let k = 0; k < 16; k++) mem.store8(at + k, s.q[16 * a[0]! + k]!);
      } else if (op.startsWith('vld.l.64') || op.startsWith('vld.h.64')) {
        const at = (addr & ~7) >>> 0, half = op[4] === 'h' ? 8 : 0;
        mem.access(at, false);
        for (let k = 0; k < 8; k++) s.q[16 * a[0]! + half + k] = mem.load8(at + k);
      } else if (op.startsWith('vst.l.64') || op.startsWith('vst.h.64')) {
        const at = addr, half = op[4] === 'h' ? 8 : 0;
        mem.access(at, true);
        for (let k = 0; k < 8; k++) mem.store8(at + k, s.q[16 * a[0]! + half + k]!);
      } else if (base === 'vldbc') {
        const w = Number(op.split('.')[1]) / 8, at = (addr & -w) >>> 0;
        mem.access(at, false);
        const v: number[] = [];
        for (let k = 0; k < w; k++) v.push(mem.load8(at + k));
        for (let i = 0; i < 16; i++) s.q[16 * a[0]! + i] = v[i % w]!;
        // the assembler writes imm / 4 into the field for every width; the core adds field * w
        if (ip) {
          x[r] = (addr + (inc / 4) * w) | 0;
          return;
        }
      } else throw new Error(`pie: ${name} is not supported`);
      x[r] = (addr + inc) | 0;
      return;
    }
    case 'vldext': { // vldext.{s8,u8,s16,u16}.ip qu, qz, r, imm: 16 bytes, the low 8 extended into qu, the high 8 into qz
      const [w, sg] = typeOf(op.replace(/\.(ip|xp)$/, ''));
      const r = a[2]!, addr = x[r]! >>> 0, inc = op.endsWith('.ip') ? a[3]! : x[a[3]!]!;
      const at = (addr & ~15) >>> 0;
      mem.access(at, false);
      const t = pieState();
      for (let k = 0; k < 16; k++) t.q[k] = mem.load8(at + k);
      const xs = lanes(t, 0, w, sg);
      const half = xs.length / 2;
      setLanes(s, a[0]!, 2 * w, xs.slice(0, half));
      setLanes(s, a[1]!, 2 * w, xs.slice(half));
      x[r] = (addr + inc) | 0;
      return;
    }
  }
  throw new Error(`pie: ${name} is not supported`);
}

// ------------------------------------------------------------------ encoding (src/pie-ops.ts, generated from GNU as)
const popcount = (x: number): number => {
  let n = 0;
  for (x >>>= 0; x; x &= x - 1) n++;
  return n;
};
const BY_NAME = new Map<string, PieOpDef>(PIE_OPS.map((o) => [o[0], o]));
const BY_OPCODE = new Map<number, PieOpDef[]>();
for (const o of PIE_OPS) {
  const k = o[1] & 0x7f;
  if (!BY_OPCODE.has(k)) BY_OPCODE.set(k, []);
  BY_OPCODE.get(k)!.push(o);
}
for (const l of BY_OPCODE.values()) l.sort((p, q) => popcount(q[2]) - popcount(p[2]));

/** the major opcodes of the PIE instructions (0x3b, 0x5b, 0x5f) */
export const PIE_OPCODES: ReadonlySet<number> = new Set(BY_OPCODE.keys());
/** the PIE mnemonics this package encodes, decodes and executes */
export const PIE_NAMES: readonly string[] = PIE_OPS.map((o) => o[0]);
export const isPie = (op: string): boolean => BY_NAME.has(op);

function field(d: PieOperandDef, v: number, name: string): number {
  if (d.k === 'q') {
    if (!(Number.isInteger(v) && v >= 0 && v <= 7)) throw new Error(`${name}: q${v} is not a q register`);
    return v;
  }
  if (d.k === 'x') {
    if (v >= 8 && v <= 15) return v - 8;
    if (v >= 24 && v <= 31) return v - 16;
    throw new Error(`${name}: ${XNAMES[v] ?? `x${v}`} is not a PIE register (x8-x15, x24-x31)`);
  }
  const n = d.bits.length, lo = d.lo!, step = d.step!, hi = lo + (2 ** n - 1) * step;
  if (!(Number.isInteger(v) && v >= lo && v <= hi && (v - lo) % step === 0)) throw new Error(`${name}: immediate ${v} is not in ${lo}..${hi} step ${step}`);
  return (v / step) & ((1 << n) - 1);
}

/** The 32-bit encoding of a PIE instruction, byte-identical to GNU as (operands in the assembler's order). */
export function encodePie(name: string, args: readonly number[]): number {
  const o = BY_NAME.get(name);
  if (!o) throw new Error(`encode: ${name} is not a supported PIE instruction`);
  if (args.length !== o[3].length) throw new Error(`encode: ${name} takes ${o[3].length} operands, not ${args.length}`);
  let w = o[1];
  o[3].forEach((d, j) => {
    const v = field(d, args[j]!, name);
    d.bits.forEach((bit, b) => {
      if ((v >> b) & 1) w |= 1 << bit;
    });
  });
  return w >>> 0;
}

/** The supported PIE instruction `w` encodes, with its operands in the assembler's order, or null. */
export function decodePie(w: number): { name: string; args: number[] } | null {
  w >>>= 0;
  const o = BY_OPCODE.get(w & 0x7f)?.find((c) => ((w & c[2]) >>> 0) === c[1]);
  if (!o) return null;
  const args = o[3].map((d) => {
    let v = 0;
    d.bits.forEach((bit, b) => {
      v |= ((w >>> bit) & 1) << b;
    });
    if (d.k === 'q') return v;
    if (d.k === 'x') return v < 8 ? v + 8 : v + 16;
    if (d.lo! < 0 && v >= 2 ** (d.bits.length - 1)) v -= 2 ** d.bits.length;
    return v * d.step!;
  });
  return { name: o[0], args };
}

/** The operands as objdump prints them: q2, a2, and a negative immediate as its value modulo the range's size
 *  (`esp.vld.128.ip q0, a2, -16` prints `q0,a2,4080`). */
export function formatPie(name: string, args: readonly number[]): string {
  const o = BY_NAME.get(name);
  if (!o) throw new Error(`format: ${name} is not a supported PIE instruction`);
  return o[3]
    .map((d, j) => {
      const v = args[j]!;
      if (d.k === 'q') return `q${v}`;
      if (d.k === 'x') return XNAMES[v]!;
      const m = 2 ** d.bits.length * d.step!;
      return String(d.lo! < 0 ? ((v % m) + m) % m : v);
    })
    .join(',');
}

/** The operands as GNU as reads them: `q0, a2, -16`. */
export function printPie(name: string, args: readonly number[]): string {
  const o = BY_NAME.get(name);
  if (!o) throw new Error(`print: ${name} is not a supported PIE instruction`);
  return o[3].map((d, j) => (d.k === 'q' ? `q${args[j]}` : d.k === 'x' ? XNAMES[args[j]!]! : String(args[j]))).join(', ');
}

// ------------------------------------------------------------------ registers, for the timing layer
/** What an instruction reads and writes, for interlocks: x registers 0-31, q registers 32-39. `lat` is the cycles from
 *  issue until each destination can be used (measured: 2 for vmul*, PIE loads and movi.*.a, else 1); `mem` 1 for a
 *  load, 2 for a store; `bytes` the access's width (16, 8, or the vldbc element; 0 without one). SAR, SAR_BYTES and
 *  CFG are not tracked (measured: movx.w.* then a use does not stall). */
export interface PieRegs {
  srcs: number[];
  dsts: number[];
  lat: number[];
  mem: 0 | 1 | 2;
  bytes: number;
}
export function pieRegs(name: string, a: readonly number[]): PieRegs {
  const o = BY_NAME.get(name);
  if (!o) throw new Error(`${name} is not a supported PIE instruction`);
  const op = name.slice(4), base = op.split('.')[0]!, ks = o[3].map((d) => d.k);
  const reg = (j: number) => (ks[j] === 'q' ? 32 + a[j]! : a[j]!);
  const all = (k: string) => ks.flatMap((x, j) => (x === k ? [reg(j)] : []));
  const r: PieRegs = { srcs: [], dsts: [], lat: [], mem: 0, bytes: 0 };
  const dst = (v: number, lat = 1) => {
    r.dsts.push(v);
    r.lat.push(lat);
  };
  if (base === 'vld' || base === 'vst' || base === 'ld' || base === 'vldbc' || base === 'vldext') {
    const xs = all('x'), qs = all('q');
    r.srcs.push(...xs);
    r.bytes = /\.64/.test(op) ? 8 : base === 'vldbc' ? Number(op.split('.')[1]) / 8 : 16;
    if (base === 'vst') {
      r.mem = 2;
      r.srcs.push(...qs);
    } else {
      r.mem = 1;
      if (/^vld\.[lh]\.64/.test(op)) r.srcs.push(...qs); // the other half is kept
      for (const q of qs) dst(q, 2);
    }
    dst(xs[0]!); // the address register's increment
  } else if (base === 'movi') {
    if (op.endsWith('.a')) {
      r.srcs.push(reg(0));
      dst(reg(1), 2);
    } else {
      r.srcs.push(reg(0), reg(1));
      dst(reg(0));
    }
  } else if (base === 'movx') {
    if (op.startsWith('movx.r')) dst(reg(0));
    else r.srcs.push(reg(0));
  } else if (base === 'zero') dst(reg(0));
  else if (base === 'vzip' || base === 'vunzip' || base === 'srci' || base === 'slci') {
    r.srcs.push(reg(0), reg(1));
    dst(reg(0));
    dst(reg(1));
  } else if (base === 'vext') {
    r.srcs.push(reg(2));
    dst(reg(0));
    dst(reg(1));
  } else if (base === 'vmul' && ks.length === 4) {
    r.srcs.push(reg(2), reg(3));
    dst(reg(0), 2);
    dst(reg(1), 2);
  } else {
    for (let j = 1; j < ks.length; j++) if (ks[j] !== 'i') r.srcs.push(reg(j));
    dst(reg(0), base === 'vmul' ? 2 : 1);
  }
  return r;
}
