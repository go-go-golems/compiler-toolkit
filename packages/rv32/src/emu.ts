// emu.ts — an RV32IMFC + Zicsr emulator: RV32IM, RV32F exact (f32.ts), compressed instructions through their 32-bit
// expansion (decode.ts), memory regions with permissions, host hooks at addresses and on ecall/ebreak, counters, and
// optional ilp32f calling-convention checks. The execution core is Typed's rv32-interp.ts (CTK-005).
//
//   const m = new Machine();
//   m.map('code', 0x48000000, bytes, 'rx'); m.map('ram', 0x4ff00000, 1 << 20, 'rw');
//   m.hook(0x4fc00000, (m) => m.ret(m.x[10] * 2));      // a host function: called with jal/call, returns with ret()
//   m.onEcall = (m) => { ... };                          // pc is already past the ecall
//   const r = m.call(0x48000000, [1, 2], { sp: 0x50000000 });   // r.reason 'return', r.a0, r.a1, r.fa0
//
// After each step, `lastPc`, `lastSize`, `lastWord` (the 32-bit instruction, expanded), `lastAddr` (the load/store
// address, or -1) and `pc` (the next one) describe what was executed: a timing layer (the cycle model) runs step()
// and reads them. A fault (an illegal instruction, an access outside the regions or against their permissions)
// throws Rv32Fault with the pc.
import { expandC } from './decode.ts';
import { PIE_OPCODES, decodePie, pieExec, pieState, type PieMem, type PieState } from './pie.ts';
import { CALLEE_SAVED_X, CALLEE_SAVED_F, CALLER_SAVED_X } from './isa.ts';
import { fadd, fsub, fmul, fdiv, fsqrt, fma, fminmax, fcompare, fclass, toInt, fromInt, takeFlags } from './f32.ts';

export class Rv32Fault extends Error {
  declare pc: number;
  constructor(message: string, pc: number) {
    super(`${message} at 0x${(pc >>> 0).toString(16)}`);
    this.pc = pc >>> 0;
  }
}

export interface Region {
  name: string;
  base: number;
  /** base + size */
  end: number;
  bytes: Uint8Array;
  view: DataView;
  read: boolean;
  write: boolean;
  exec: boolean;
}

export type Hook = (m: Machine) => void;

export interface Counters {
  /** instructions executed (hooks not included) */
  insts: number;
  /** of which compressed */
  c16: number;
  loads: number;
  stores: number;
  /** conditional branches, and those taken */
  branches: number;
  taken: number;
  /** jal and jalr */
  jumps: number;
  /** jumps that link ra, and `jalr zero, 0(ra)` */
  calls: number;
  returns: number;
  ecalls: number;
  ebreaks: number;
  hooks: number;
  /** F instructions other than flw/fsw */
  fp: number;
  /** M instructions */
  muldiv: number;
  /** loads and stores not aligned to their width */
  misaligned: number;
}

export interface CallResult {
  reason: string;
  steps: number;
  a0: number;
  a1: number;
  fa0: number;
}

/** The return address `call` gives the callee: no region contains it. */
export const RETURN_ADDRESS = 0xfffffffc;
const RET_WORD = 0x00008067;

// RVC expansion, shared by every machine: -1 = not computed yet
const rvc = new Int32Array(65536).fill(-1);
function expand(h: number): number {
  let w = rvc[h]!;
  if (w === -1) w = rvc[h] = expandC(h) | 0;
  return w;
}

function mulhu(a: number, b: number): number {
  const al = a & 0xffff, ah = a >>> 16, bl = b & 0xffff, bh = b >>> 16;
  const ll = al * bl, lh = al * bh, hl = ah * bl;
  const mid = (ll >>> 16) + (lh & 0xffff) + (hl & 0xffff);
  return (ah * bh + (lh >>> 16) + (hl >>> 16) + Math.floor(mid / 65536)) | 0;
}

const NONE: Region = { name: '', base: 0, end: 0, bytes: new Uint8Array(0), view: new DataView(new ArrayBuffer(0)), read: false, write: false, exec: false };

export class Machine {
  declare x: Int32Array;
  declare f: Uint32Array;
  declare fcsr: number;
  declare pc: number;
  declare regions: Region[];
  declare counters: Counters;
  declare hooks: Map<number, Hook>;
  declare onEcall: Hook | null;
  declare onEbreak: Hook | null;
  /** CSRs other than fflags/frm/fcsr and the counters: return the old value; `value` is null for a read only. */
  declare onCsr: ((m: Machine, csr: number, value: number | null) => number) | null;
  /** ilp32f checks at every call and return: sp 16-byte aligned, ra the one pushed, callee-saved preserved. */
  declare checks: boolean;
  /** x registers the checks do not require to be preserved (registers a runtime pins and updates, e.g. s9-s11) */
  declare pinned: ReadonlySet<number>;
  /** what reads of cycle/mcycle return (a timing layer sets it); the instruction count if null */
  declare cycleSource: (() => number) | null;
  declare stopped: string | null;
  /** PIE's state (the ESP32-P4's vector extension, pie.ts) when the machine was made with `pie: true`, else null:
   *  then a PIE instruction is an illegal instruction */
  declare pie: PieState | null;
  declare lastPc: number;
  declare lastSize: number;
  declare lastWord: number;
  declare lastAddr: number;
  declare private dr: Region;
  declare private cr: Region;
  declare private off: number;
  declare private frames: { ret: number; x: number[]; f: number[] }[];

  constructor({ checks = false, pinned = [], pie = false }: { checks?: boolean; pinned?: readonly number[]; pie?: boolean } = {}) {
    this.x = new Int32Array(32);
    this.f = new Uint32Array(32);
    this.fcsr = 0;
    this.pc = 0;
    this.regions = [];
    this.counters = { insts: 0, c16: 0, loads: 0, stores: 0, branches: 0, taken: 0, jumps: 0, calls: 0, returns: 0, ecalls: 0, ebreaks: 0, hooks: 0, fp: 0, muldiv: 0, misaligned: 0 };
    this.hooks = new Map();
    this.onEcall = null;
    this.onEbreak = null;
    this.onCsr = null;
    this.checks = checks;
    this.pinned = new Set(pinned);
    this.cycleSource = null;
    this.stopped = null;
    this.pie = pie ? pieState() : null;
    this.lastPc = 0;
    this.lastSize = 0;
    this.lastWord = 0;
    this.lastAddr = -1;
    this.dr = NONE;
    this.cr = NONE;
    this.off = 0;
    this.frames = [];
  }

  /** Map a region: `init` is its size (zero-filled) or its initial bytes (copied). `perm` is a subset of "rwx". */
  map(name: string, base: number, init: number | Uint8Array, perm = 'rw'): Region {
    base >>>= 0;
    const bytes = typeof init === 'number' ? new Uint8Array(init) : init.slice();
    const end = base + bytes.length;
    if (end > 0x100000000) throw new Error(`emu: region ${name} beyond 4 GiB`);
    for (const r of this.regions) if (base < r.end && r.base < end) throw new Error(`emu: region ${name} overlaps ${r.name}`);
    const r: Region = { name, base, end, bytes, view: new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength), read: perm.includes('r'), write: perm.includes('w'), exec: perm.includes('x') };
    this.regions.push(r);
    return r;
  }

  region(addr: number): Region | undefined {
    addr >>>= 0;
    return this.regions.find((r) => addr >= r.base && addr < r.end);
  }

  /** A host function at `addr`: when the pc reaches it, `fn` runs instead of an instruction (and returns with ret). */
  hook(addr: number, fn: Hook): void {
    if (addr & 1) throw new Error('emu: a hook at an odd address');
    this.hooks.set(addr >>> 0, fn);
  }

  /** Return from a hook to ra, with a0 (and a1) if given. */
  ret(a0?: number, a1?: number): void {
    if (a0 !== undefined) this.x[10] = a0;
    if (a1 !== undefined) this.x[11] = a1;
    if (this.checks) this.checkReturn(this.x[1]! & -2, true);
    this.pc = (this.x[1]! & -2) >>> 0;
  }

  stop(reason: string): void {
    this.stopped = reason;
  }

  /** How many calls the checks have open (0 without checks): what `unwind` takes. */
  get depth(): number {
    return this.frames.length;
  }
  /** Forget the open calls above `depth` (a longjmp out of them, e.g. after a trap); the registers are the caller's. */
  unwind(depth: number): void {
    this.frames.length = Math.min(this.frames.length, depth);
  }

  /** Remove a region (e.g. a linear memory that moved). */
  unmap(r: Region): void {
    const i = this.regions.indexOf(r);
    if (i < 0) throw new Error(`emu: ${r.name} is not a region of this machine`);
    this.regions.splice(i, 1);
    if (this.dr === r) this.dr = NONE;
    if (this.cr === r) this.cr = NONE;
  }

  /** Change a region's size in place (same base; the bytes kept, new ones zero), e.g. for a linear memory that grows. */
  resize(r: Region, size: number): void {
    if (!this.regions.includes(r)) throw new Error(`emu: ${r.name} is not a region of this machine`);
    const end = r.base + size;
    if (end > 0x100000000) throw new Error(`emu: region ${r.name} beyond 4 GiB`);
    for (const q of this.regions) if (q !== r && r.base < q.end && q.base < end) throw new Error(`emu: region ${r.name} would overlap ${q.name}`);
    const bytes = new Uint8Array(size);
    bytes.set(r.bytes.subarray(0, Math.min(size, r.bytes.length)));
    r.bytes = bytes;
    r.view = new DataView(bytes.buffer);
    r.end = end;
  }

  // ------------------------------------------------------------------ memory, as the program sees it
  private data(addr: number, width: number, write: boolean): DataView {
    let r = this.dr;
    if (!(addr >= r.base && addr + width <= r.end)) {
      const found = this.regions.find((q) => addr >= q.base && addr + width <= q.end);
      if (!found) throw new Rv32Fault(`${write ? 'store' : 'load'} of ${width} bytes at 0x${addr.toString(16)} outside memory`, this.pc);
      this.dr = r = found;
    }
    if (write ? !r.write : !r.read) throw new Rv32Fault(`${write ? 'store to' : 'load from'} ${r.name} (0x${addr.toString(16)}) not permitted`, this.pc);
    if (addr & (width - 1)) this.counters.misaligned++;
    this.off = addr - r.base;
    this.lastAddr = addr;
    return r.view;
  }
  load8(addr: number): number { return this.data(addr >>> 0, 1, false).getUint8(this.off); }
  load16(addr: number): number { return this.data(addr >>> 0, 2, false).getUint16(this.off, true); }
  load32(addr: number): number { return this.data(addr >>> 0, 4, false).getInt32(this.off, true); }
  store8(addr: number, v: number): void { this.data(addr >>> 0, 1, true).setUint8(this.off, v & 255); }
  store16(addr: number, v: number): void { this.data(addr >>> 0, 2, true).setUint16(this.off, v & 0xffff, true); }
  store32(addr: number, v: number): void { this.data(addr >>> 0, 4, true).setInt32(this.off, v | 0, true); }

  /** Host access, ignoring permissions: a copy of `n` bytes at `addr`, or `bytes` written at `addr`. */
  read(addr: number, n: number): Uint8Array {
    const r = this.region(addr);
    if (!r || addr + n > r.end) throw new Error(`emu: read of ${n} bytes at 0x${(addr >>> 0).toString(16)} outside memory`);
    return r.bytes.slice(addr - r.base, addr - r.base + n);
  }
  write(addr: number, bytes: Uint8Array): void {
    const r = this.region(addr);
    if (!r || addr + bytes.length > r.end) throw new Error(`emu: write of ${bytes.length} bytes at 0x${(addr >>> 0).toString(16)} outside memory`);
    r.bytes.set(bytes, addr - r.base);
  }
  /** A NUL-terminated string at `addr` (bytes as Latin-1). */
  readString(addr: number, max = 4096): string {
    let s = '';
    for (let i = 0; i < max; i++) {
      const c = this.read(addr + i, 1)[0]!;
      if (!c) break;
      s += String.fromCharCode(c);
    }
    return s;
  }

  // ------------------------------------------------------------------ running
  /** Run until a hook or handler stops, the callee of `call` returns, or `limit` instructions. The reason. */
  run(limit = Infinity): string {
    this.stopped = null;
    for (let n = 0; ; n++) {
      if (this.pc === RETURN_ADDRESS) return (this.stopped = 'return');
      if (n >= limit) return (this.stopped = 'limit');
      this.step();
      if (this.stopped !== null) return this.stopped;
    }
  }

  /**
   * Call the function at `entry` as an ilp32f caller would: integer arguments in a0-a7, `fargs` (bit patterns) in
   * fa0-fa7, ra a return address no region contains, sp as given (default: unchanged). Runs until it returns.
   */
  call(entry: number, args: readonly number[] = [], { fargs = [], sp, limit = Infinity }: { fargs?: readonly number[]; sp?: number; limit?: number } = {}): CallResult {
    const steps0 = this.counters.insts;
    this.enter(entry, args, { fargs, sp });
    const reason = this.run(limit);
    return { reason, steps: this.counters.insts - steps0, a0: this.x[10]!, a1: this.x[11]!, fa0: this.f[10]! };
  }

  /** The setup of `call` without running: registers, ra = RETURN_ADDRESS, pc = entry (for a driver of `step`). */
  enter(entry: number, args: readonly number[] = [], { fargs = [], sp }: { fargs?: readonly number[]; sp?: number } = {}): void {
    args.forEach((v, i) => (this.x[10 + i] = v));
    fargs.forEach((v, i) => (this.f[10 + i] = v));
    if (sp !== undefined) this.x[2] = sp;
    this.x[1] = RETURN_ADDRESS | 0;
    this.pc = entry >>> 0;
    if (this.checks) this.pushFrame(RETURN_ADDRESS);
  }

  private pushFrame(ret: number): void {
    if (this.x[2]! & 15) throw new Rv32Fault('sp not 16-byte aligned at a call', this.pc);
    this.frames.push({ ret: ret >>> 0, x: CALLEE_SAVED_X.map((r) => this.x[r]!), f: CALLEE_SAVED_F.map((r) => this.f[r]!) });
  }
  private checkReturn(target: number, hook: boolean): void {
    const fr = this.frames.pop();
    if (!fr || fr.ret !== target >>> 0) throw new Rv32Fault('return address does not match the call', this.pc);
    CALLEE_SAVED_X.forEach((r, i) => {
      if (this.x[r] !== fr.x[i] && !this.pinned.has(r)) throw new Rv32Fault(`callee-saved ${r === 2 ? 'sp' : 'x' + r} changed across a call`, this.pc);
    });
    CALLEE_SAVED_F.forEach((r, i) => {
      if (this.f[r] !== fr.f[i]) throw new Rv32Fault(`callee-saved f${r} changed across a call`, this.pc);
    });
    if (hook) for (const r of CALLER_SAVED_X) if (r !== 10 && r !== 11 && r !== 1) this.x[r] = 0x76540000 + r; // clobbered, as a C function may
  }

  // the rounding mode of an F instruction: its rm field, or frm for rm = 7; 5, 6 and an invalid frm are illegal
  private rounding(rm: number): number {
    const mode = rm === 7 ? this.fcsr >> 5 : rm;
    if (mode > 4) throw new Rv32Fault('illegal rounding mode', this.pc);
    return mode;
  }

  private csr(csr: number, value: number | null): number {
    const c = this.counters;
    switch (csr) {
      case 1: case 2: case 3: {
        const old = csr === 1 ? this.fcsr & 31 : csr === 2 ? this.fcsr >> 5 : this.fcsr;
        if (value !== null) this.fcsr = csr === 1 ? (this.fcsr & 0xe0) | (value & 31) : csr === 2 ? (this.fcsr & 31) | ((value & 7) << 5) : value & 0xff;
        return old;
      }
      case 0xc00: case 0xb00: return (this.cycleSource ? this.cycleSource() : c.insts) | 0;
      case 0xc80: case 0xb80: return Math.floor((this.cycleSource ? this.cycleSource() : c.insts) / 4294967296) | 0;
      case 0xc01: case 0xc02: case 0xb02: return c.insts | 0;
      case 0xc81: case 0xc82: case 0xb82: return Math.floor(c.insts / 4294967296) | 0;
    }
    if (this.onCsr) return this.onCsr(this, csr, value) | 0;
    throw new Rv32Fault(`CSR 0x${csr.toString(16)} not modelled`, this.pc);
  }

  /** Execute one instruction (or one hook). */
  step(): void {
    const pc = this.pc;
    if (this.hooks.size && this.hooks.has(pc)) {
      this.counters.hooks++;
      this.hooks.get(pc)!(this);
      if (this.pc === pc && this.stopped === null) throw new Rv32Fault('a hook did not return', pc);
      return;
    }
    let r = this.cr;
    if (!(pc >= r.base && pc + 2 <= r.end)) {
      const found = this.regions.find((q) => pc >= q.base && pc + 2 <= q.end);
      if (!found || !found.exec) throw new Rv32Fault(found ? `fetch from ${found.name}, not executable` : 'fetch outside memory', pc);
      this.cr = r = found;
    }
    if (pc & 1) throw new Rv32Fault('misaligned pc', pc);
    const c = this.counters;
    const lo = r.view.getUint16(pc - r.base, true);
    let w: number, size: number;
    if ((lo & 3) === 3) {
      if (pc + 4 > r.end) throw new Rv32Fault('fetch outside memory', pc);
      w = r.view.getInt32(pc - r.base, true);
      size = 4;
    } else {
      w = expand(lo);
      size = 2;
      c.c16++;
    }
    c.insts++;
    this.lastPc = pc;
    this.lastSize = size;
    this.lastWord = w;
    this.lastAddr = -1;
    const x = this.x, f = this.f;
    const op = w & 0x7f, rd = (w >>> 7) & 31, f3 = (w >>> 12) & 7, f7 = w >>> 25;
    const rs1 = (w >>> 15) & 31, rs2 = (w >>> 20) & 31;
    const a = x[rs1]!, b = x[rs2]!, imm = w >> 20;
    let next = (pc + size) >>> 0;
    switch (op) {
      case 0x03: { // loads
        const addr = (a + imm) >>> 0;
        c.loads++;
        if (f3 === 0) x[rd] = (this.load8(addr) << 24) >> 24;
        else if (f3 === 1) x[rd] = (this.load16(addr) << 16) >> 16;
        else if (f3 === 2) x[rd] = this.load32(addr);
        else if (f3 === 4) x[rd] = this.load8(addr);
        else if (f3 === 5) x[rd] = this.load16(addr);
        else throw new Rv32Fault('illegal load', pc);
        break;
      }
      case 0x23: { // stores
        const addr = (a + (((f7 << 5) | rd) << 20 >> 20)) >>> 0;
        c.stores++;
        if (f3 === 0) this.store8(addr, b);
        else if (f3 === 1) this.store16(addr, b);
        else if (f3 === 2) this.store32(addr, b);
        else throw new Rv32Fault('illegal store', pc);
        break;
      }
      case 0x13: { // immediate ALU
        const shamt = imm & 31;
        if (f3 === 0) x[rd] = a + imm;
        else if (f3 === 1) { if (f7) throw new Rv32Fault('illegal slli', pc); x[rd] = a << shamt; }
        else if (f3 === 2) x[rd] = Number(a < imm);
        else if (f3 === 3) x[rd] = Number(a >>> 0 < imm >>> 0);
        else if (f3 === 4) x[rd] = a ^ imm;
        else if (f3 === 5) {
          if (f7 & ~0x20) throw new Rv32Fault('illegal shift', pc);
          x[rd] = f7 & 0x20 ? a >> shamt : a >>> shamt;
        } else if (f3 === 6) x[rd] = a | imm;
        else x[rd] = a & imm;
        break;
      }
      case 0x33: { // register ALU and M
        if (f7 === 1) {
          c.muldiv++;
          if (f3 === 0) x[rd] = Math.imul(a, b);
          else if (f3 === 1) x[rd] = mulhu(a, b) - (a < 0 ? b : 0) - (b < 0 ? a : 0); // mulh
          else if (f3 === 2) x[rd] = mulhu(a, b) - (a < 0 ? b : 0); // mulhsu
          else if (f3 === 3) x[rd] = mulhu(a, b);
          else if (f3 === 4) x[rd] = b === 0 ? -1 : a === -2147483648 && b === -1 ? a : a / b;
          else if (f3 === 5) x[rd] = b === 0 ? -1 : (a >>> 0) / (b >>> 0);
          else if (f3 === 6) x[rd] = b === 0 ? a : a === -2147483648 && b === -1 ? 0 : a % b;
          else x[rd] = b === 0 ? a : (a >>> 0) % (b >>> 0);
        } else if (f7 !== 0 && !(f7 === 0x20 && (f3 === 0 || f3 === 5))) throw new Rv32Fault('illegal instruction', pc);
        else if (f3 === 0) x[rd] = f7 === 0x20 ? a - b : a + b;
        else if (f3 === 1) x[rd] = a << (b & 31);
        else if (f3 === 2) x[rd] = Number(a < b);
        else if (f3 === 3) x[rd] = Number(a >>> 0 < b >>> 0);
        else if (f3 === 4) x[rd] = a ^ b;
        else if (f3 === 5) x[rd] = f7 === 0x20 ? a >> (b & 31) : a >>> (b & 31);
        else if (f3 === 6) x[rd] = a | b;
        else x[rd] = a & b;
        break;
      }
      case 0x37: x[rd] = w & 0xfffff000; break; // lui
      case 0x17: x[rd] = pc + (w & 0xfffff000); break; // auipc
      case 0x63: { // branches
        const offset = ((w >> 31) << 12) | (((w >>> 7) & 1) << 11) | (((w >>> 25) & 63) << 5) | (((w >>> 8) & 15) << 1);
        let take: boolean;
        if (f3 === 0) take = a === b;
        else if (f3 === 1) take = a !== b;
        else if (f3 === 4) take = a < b;
        else if (f3 === 5) take = a >= b;
        else if (f3 === 6) take = a >>> 0 < b >>> 0;
        else if (f3 === 7) take = a >>> 0 >= b >>> 0;
        else throw new Rv32Fault('illegal branch', pc);
        c.branches++;
        if (take) {
          c.taken++;
          next = (pc + offset) >>> 0;
        }
        break;
      }
      case 0x6f: { // jal
        const offset = ((w >> 31) << 20) | (w & 0xff000) | (((w >>> 20) & 1) << 11) | (((w >>> 21) & 0x3ff) << 1);
        c.jumps++;
        if (rd === 1) {
          c.calls++;
          if (this.checks) this.pushFrame(next);
        }
        if (rd) x[rd] = next;
        next = (pc + offset) >>> 0;
        break;
      }
      case 0x67: { // jalr
        if (f3 !== 0) throw new Rv32Fault('illegal jalr', pc);
        const target = ((a + imm) & -2) >>> 0;
        c.jumps++;
        if (w === RET_WORD) {
          c.returns++;
          if (this.checks) this.checkReturn(target, false);
        } else if (rd === 1) {
          c.calls++;
          if (this.checks) this.pushFrame(next);
        }
        if (rd) x[rd] = next;
        next = target;
        break;
      }
      case 0x0f: break; // fence, fence.i
      case 0x73: {
        if (f3 === 0) {
          if (w === 0x00000073) {
            c.ecalls++;
            this.pc = next;
            if (!this.onEcall) throw new Rv32Fault('ecall without a handler', pc);
            this.onEcall(this);
            x[0] = 0;
            return;
          }
          if (w === 0x00100073) {
            c.ebreaks++;
            if (!this.onEbreak) {
              this.stopped = 'ebreak';
              return;
            }
            this.pc = next;
            this.onEbreak(this);
            x[0] = 0;
            return;
          }
          throw new Rv32Fault('illegal system instruction', pc);
        }
        if (f3 === 4) throw new Rv32Fault('illegal system instruction', pc);
        const csr = w >>> 20;
        const src = f3 & 4 ? rs1 : a;
        const kind = f3 & 3; // 1 write, 2 set, 3 clear
        const writes = kind === 1 || rs1 !== 0;
        const old = this.csr(csr, null);
        if (writes) this.csr(csr, kind === 1 ? src : kind === 2 ? old | src : old & ~src);
        x[rd] = old;
        break;
      }
      case 0x07: { // flw
        if (f3 !== 2) throw new Rv32Fault('illegal F instruction', pc);
        c.loads++;
        f[rd] = this.load32((a + imm) >>> 0);
        break;
      }
      case 0x27: { // fsw
        if (f3 !== 2) throw new Rv32Fault('illegal F instruction', pc);
        c.stores++;
        this.store32((a + (((f7 << 5) | rd) << 20 >> 20)) >>> 0, f[rs2]!);
        break;
      }
      case 0x43: case 0x47: case 0x4b: case 0x4f: { // fmadd, fmsub, fnmsub, fnmadd
        if (f7 & 3) throw new Rv32Fault('illegal F instruction', pc);
        c.fp++;
        f[rd] = fma(f[rs1]!, f[rs2]!, f[w >>> 27]!, op >= 0x4b ? 1 : 0, op === 0x47 || op === 0x4f ? 1 : 0, this.rounding(f3));
        this.fcsr |= takeFlags();
        break;
      }
      case 0x53: { // OP-FP
        const p = f[rs1]!, q = f[rs2]!;
        c.fp++;
        if (f7 === 0x00) f[rd] = fadd(p, q, this.rounding(f3));
        else if (f7 === 0x04) f[rd] = fsub(p, q, this.rounding(f3));
        else if (f7 === 0x08) f[rd] = fmul(p, q, this.rounding(f3));
        else if (f7 === 0x0c) f[rd] = fdiv(p, q, this.rounding(f3));
        else if (f7 === 0x2c && rs2 === 0) f[rd] = fsqrt(p, this.rounding(f3));
        else if (f7 === 0x10 && f3 < 3) f[rd] = ((p & 0x7fffffff) | ((f3 === 0 ? q : f3 === 1 ? ~q : p ^ q) & 0x80000000)) >>> 0;
        else if (f7 === 0x14 && f3 < 2) f[rd] = fminmax(p, q, f3 === 1);
        else if (f7 === 0x60 && rs2 < 2) x[rd] = toInt(p, this.rounding(f3), rs2 === 1);
        else if (f7 === 0x68 && rs2 < 2) f[rd] = fromInt(a, this.rounding(f3), rs2 === 1);
        else if (f7 === 0x70 && rs2 === 0 && f3 === 0) x[rd] = p;
        else if (f7 === 0x70 && rs2 === 0 && f3 === 1) x[rd] = fclass(p);
        else if (f7 === 0x50 && f3 < 3) x[rd] = fcompare(p, q, f3);
        else if (f7 === 0x78 && rs2 === 0 && f3 === 0) f[rd] = a;
        else throw new Rv32Fault('illegal F instruction', pc);
        this.fcsr |= takeFlags();
        break;
      }
      case 0x3b: case 0x5b: case 0x5f: { // PIE (custom opcodes): with `pie: true` only
        const p = this.pie && PIE_OPCODES.has(op) ? decodePie(w) : null;
        if (!p) throw new Rv32Fault(`illegal instruction 0x${(w >>> 0).toString(16)}`, pc);
        let at = -1;
        const mem: PieMem = {
          load8: (addr) => this.load8(addr),
          store8: (addr, v) => this.store8(addr, v),
          access: (addr, store) => {
            at = addr;
            if (store) c.stores++;
            else c.loads++;
          },
        };
        pieExec(this.pie!, x, p.name, p.args, mem);
        this.lastAddr = at; // the access's (aligned) start, for the timing layer
        break;
      }
      default:
        throw new Rv32Fault(w === 0 ? 'illegal instruction (c.unimp)' : `illegal instruction 0x${(w >>> 0).toString(16)}`, pc);
    }
    x[0] = 0;
    this.pc = next;
  }
}
