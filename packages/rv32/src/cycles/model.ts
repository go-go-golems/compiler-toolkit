// model.ts — the P4 cycle model as a timing layer over the emulator. Ported from gb-riscv32 costmodel/rv32p4.js
// (GBRV-003), whose executor folded the timing into its own interpreter; here the Machine executes and the model
// charges each executed instruction from the Machine's per-step record (lastPc, lastSize, lastWord, lastAddr, pc).
// The charges are the original's, in the original's order:
//   - fetch: an I-cache access for each new 64-byte line (and the second line of a 4-byte instruction at offset 62);
//   - operand interlocks: a source not ready (load-use, mul-use, a divide's result into a mul/div), store data needed
//     storeDataLate cycles later than an address operand;
//   - a load right after a store to the same word (storeLoadSame);
//   - data accesses through L1 D and L2 (memsys.ts), dirty write-backs;
//   - branches through the BHT and BTB (distance classes since the previous taken transfer), returns through the RAS,
//     indirect jumps;
//   - retire.
// Each charge is an event of a class (EV) and cycles of that class, so a run's events can be refitted to new costs.
// Host functions are hooks with a cycle cost (`stub`), returning like a RAS-predicted `ret`.
//
//   const m = new Machine(); ...map regions...; const cm = new CycleModel(m);       // P4_V1 parameters
//   const r = cm.call(entry, args, { sp }); cm.counters().cycles
//
// Differences from the original, none of which changes the cycles of a stream both can run: the original executes the
// A extension (this emulator has none), faults on ecall/ebreak (here they retire like an ALU instruction), and returns
// the cycle count at the start of its `run` for reads of mcycle/cycle (here the current count).
import type { Machine, Hook } from '../emu.ts';
import { RETURN_ADDRESS } from '../emu.ts';
import { BranchPredictor, type PredictorParams } from './bpred.ts';
import { MemSys, M_FLASH, P_HIT, P_L2, P_EXT, P_XL2, P_XEXT, type Geometry, type MemCounts } from './memsys.ts';
import { P4_V1 } from './p4-v1.ts';
import { PIE_OPCODES, decodePie, pieRegs, type PieRegs } from '../pie.ts';

export interface P4Params {
  geometry: Geometry;
  cpu: { loadUse: number; mulUse: number; divUse: number; divToMd?: number; storeDataLate?: number; storeLoadSame?: number };
  predictor: PredictorParams;
  cost: Record<string, number>;
  [more: string]: unknown;
}

/** Event classes: the model's cycles are the sum over classes of count × cost. */
export const EV = ['retire', 'hz.load', 'hz.mul', 'hz.div', 'hz.other', 'br.hit0', 'br.hit1', 'br.hit2', 'br.nobtb',
  'br.mis', 'ret.hit', 'ret.miss', 'jalr', 'i.l2', 'i.psram', 'i.flash', 'i.sram', 'd.l2', 'd.psram', 'd.flash',
  'd.sram', 's.l2', 's.psram', 's.flash', 's.sram', 'wb', 'stub', 'fetch.straddle', 'd.xl2', 'd.xpsram'] as const;
export const EVI: Record<string, number> = Object.fromEntries(EV.map((k, i) => [k, i]));

export interface CycleCounters {
  cycles: number;
  instret: number;
  stubIns: number;
  stores: number;
  condBranches: number;
  mispredicts: number;
  l1i: { hits: number; misses: number };
  l1d: { hits: number; misses: number };
  l2: { hits: number; misses: number };
  mem: MemCounts;
  /** events per class */
  ev: Record<string, number>;
  /** cycles per class */
  cyc: Record<string, number>;
}

// timing kinds of producers (hazard attribution)
const P_ALU = 0, P_LOAD = 1, P_MUL = 2, P_DIV = 3;
// what the model needs of an instruction (the original's decode, without the semantics)
const K_ALU = 0, K_LOAD = 1, K_STORE = 2, K_BRANCH = 3, K_JAL = 4, K_JALR = 5, K_MUL = 6, K_DIV = 7, K_FLW = 8, K_FSW = 9, K_PIE = 10;
interface TInsn {
  kind: number;
  src1: number;
  src2: number;
  dst: number;
  md: boolean;
  store: boolean;
  rd: number;
  rs1: number;
  imm: number;
  /** a PIE instruction's registers (x 0-31, q 32-39) and memory access */
  pie?: PieRegs;
}
function timingOf(w: number): TInsn {
  const op = w & 0x7f, rd = (w >>> 7) & 31, f3 = (w >>> 12) & 7, rs1 = (w >>> 15) & 31, rs2 = (w >>> 20) & 31, f7 = w >>> 25;
  const d: TInsn = { kind: K_ALU, src1: 0, src2: 0, dst: 0, md: false, store: false, rd, rs1, imm: 0 };
  switch (op) {
    case 0x37: case 0x17: d.dst = rd; break; // lui, auipc
    case 0x6f: d.kind = K_JAL; d.dst = rd; break;
    case 0x67: d.kind = K_JALR; d.imm = w >> 20; d.src1 = rs1; d.dst = rd; break;
    case 0x63: d.kind = K_BRANCH; d.src1 = rs1; d.src2 = rs2; break;
    case 0x03: d.kind = K_LOAD; d.src1 = rs1; d.dst = rd; break;
    case 0x23: d.kind = K_STORE; d.src1 = rs1; d.src2 = rs2; d.store = true; break;
    case 0x13: d.src1 = rs1; d.dst = rd; break;
    case 0x33:
      d.src1 = rs1; d.src2 = rs2; d.dst = rd;
      if (f7 === 1) { d.kind = f3 < 4 ? K_MUL : K_DIV; d.md = true; }
      break;
    case 0x73: if (f3 & 3) { d.src1 = f3 & 4 ? 0 : rs1; d.dst = rd; } break; // CSR
    case 0x07: d.kind = K_FLW; d.src1 = rs1; break;
    case 0x27: d.kind = K_FSW; d.src1 = rs1; break;
    case 0x3b: case 0x5b: case 0x5f: { // PIE
      const p = PIE_OPCODES.has(op) ? decodePie(w) : null;
      if (p) {
        d.kind = K_PIE;
        d.pie = pieRegs(p.name, p.args);
      }
      break;
    }
    case 0x53:
      if (f7 === 0x68 || f7 === 0x78) d.src1 = rs1; // int -> float
      if (f7 === 0x60 || f7 === 0x70 || f7 === 0x50) d.dst = rd; // float -> int
      break;
  }
  return d;
}

export class CycleModel {
  declare m: Machine;
  declare params: P4Params;
  declare ms: MemSys;
  declare bp: BranchPredictor;
  declare cycles: number;
  declare instret: number;
  declare stubIns: number;
  declare stores: number;
  declare ev: Float64Array;
  declare evCyc: Float64Array;
  declare private cost: Float64Array;
  declare private ready: Float64Array;
  declare private readyMd: Float64Array;
  declare private rkind: Uint8Array;
  declare private lastStoreWord: number;
  declare private lastStoreIns: number;
  /** the 16-byte block of the last store, and whether it was a PIE store (a load of the block right after stalls) */
  declare private lastStoreBlock: number;
  /** the last 16-byte block the last store wrote (a PIE store at an unaligned address writes into two) */
  declare private lastStoreBlockEnd: number;
  declare private lastStoreWide: boolean;
  declare private lastTaken: number;
  declare private curLine: number;
  declare private dec: Map<number, TInsn>;
  declare private stubCost: Map<number, (m: Machine) => { cycles: number; ins?: number }>;

  constructor(m: Machine, params: P4Params = P4_V1, config: { xipEnd?: number; l2Size?: number } = {}) {
    this.m = m;
    this.params = params;
    this.ms = new MemSys(params.geometry, config);
    this.bp = new BranchPredictor(params.predictor);
    this.cycles = 0;
    this.instret = 0;
    this.stubIns = 0;
    this.stores = 0;
    this.ev = new Float64Array(EV.length);
    this.evCyc = new Float64Array(EV.length);
    this.cost = new Float64Array(EV.length);
    for (const [k, v] of Object.entries(params.cost)) {
      if (!(k in EVI)) throw new Error(`cycles: unknown cost class ${k}`);
      this.cost[EVI[k]!] = v;
    }
    this.ready = new Float64Array(40); // x0-x31, then q0-q7 (PIE)
    this.readyMd = new Float64Array(40);
    this.rkind = new Uint8Array(40);
    this.lastStoreWord = -1;
    this.lastStoreIns = -10;
    this.lastStoreBlock = -1;
    this.lastStoreBlockEnd = -1;
    this.lastStoreWide = false;
    this.lastTaken = -10;
    this.curLine = -1;
    this.dec = new Map();
    this.stubCost = new Map();
    m.cycleSource = () => Math.floor(this.cycles);
  }

  /** A host function at `addr` (a Machine hook) that costs `cost` cycles (and reports `ins` instructions). */
  stub(addr: number, fn: Hook, cost: number | ((m: Machine) => { cycles: number; ins?: number })): void {
    this.m.hook(addr, fn);
    this.stubCost.set(addr >>> 0, typeof cost === 'number' ? () => ({ cycles: cost }) : cost);
  }

  private charge(i: number): number {
    this.ev[i]!++;
    this.evCyc[i]! += this.cost[i]!;
    return this.cost[i]!;
  }

  /** Execute one instruction (or hook) on the machine and charge its cycles. */
  step(): void {
    const m = this.m, pc = m.pc, bp = this.bp, ms = this.ms, ev = this.ev, evCyc = this.evCyc, cost = this.cost;
    if (m.hooks.size && m.hooks.has(pc)) {
      // a host function: returns to ra like `ret` (RAS-predicted)
      const sc = this.stubCost.get(pc);
      m.step();
      const r = sc ? sc(m) : { cycles: 0 };
      ev[EVI.stub!]!++;
      evCyc[EVI.stub!]! += r.cycles;
      this.cycles += r.cycles;
      if (r.ins) {
        this.instret += Math.round(r.ins);
        this.stubIns += Math.round(r.ins);
      }
      const pred = bp.rasPop();
      this.cycles += this.charge(pred === (m.pc | 0) ? EVI['ret.hit']! : EVI['ret.miss']!);
      return;
    }
    const taken0 = m.counters.taken;
    m.step();
    if (m.lastPc !== pc) return; // stopped before executing
    let d = this.dec.get(pc);
    if (d === undefined) this.dec.set(pc, (d = timingOf(m.lastWord)));
    const len = m.lastSize, ready = this.ready, readyMd = this.readyMd, rkind = this.rkind, cpu = this.params.cpu;
    const ins = this.instret;
    // ---- front end: a fetch of each new I-cache line
    let t = this.cycles;
    const line = pc >>> 6;
    if (line !== this.curLine) {
      const p = ms.fetch(pc);
      if (p !== P_HIT) t += this.charge(p === P_L2 ? EVI['i.l2']! : p === P_EXT ? (ms.lastMem === M_FLASH ? EVI['i.flash']! : EVI['i.psram']!) : EVI['i.sram']!);
      this.curLine = line;
    }
    if (len === 4 && (pc & 63) === 62) {
      const p = ms.fetch(pc + 2);
      if (p !== P_HIT) t += this.charge(p === P_L2 ? EVI['i.l2']! : p === P_EXT ? (ms.lastMem === M_FLASH ? EVI['i.flash']! : EVI['i.psram']!) : EVI['i.sram']!);
      this.curLine = (pc + 2) >>> 6;
    }
    // ---- operand interlocks
    let r1: number, r2: number;
    if (d.pie) {
      // the latest of all sources; reported through src1
      let best = 0;
      for (const s of d.pie.srcs) if (ready[s]! > ready[best]!) best = s;
      d.src1 = best;
      r1 = ready[best]!;
      r2 = 0;
    } else if (d.md) {
      r1 = readyMd[d.src1]!;
      r2 = readyMd[d.src2]!;
    } else {
      r1 = ready[d.src1]!;
      r2 = ready[d.src2]!;
      if (d.store) r2 -= cpu.storeDataLate ?? 0;
    }
    if (r1 > t || r2 > t) {
      const r = r1 > r2 ? r1 : r2;
      const k = EVI[['hz.other', 'hz.load', 'hz.mul', 'hz.div'][r1 > r2 ? rkind[d.src1]! : rkind[d.src2]!]!]!;
      ev[k]!++;
      evCyc[k]! += r - t;
      t = r;
    }
    let prod = P_ALU, lat = 1, pen = 0, ras = false, tk = false;
    const next = m.pc;
    switch (d.kind) {
      case K_MUL: prod = P_MUL; lat = 1 + cpu.mulUse; break;
      case K_DIV: prod = P_DIV; lat = 1 + cpu.divUse; break;
      case K_LOAD: {
        const a = m.lastAddr;
        const sls = cpu.storeLoadSame ?? 0;
        if (sls && this.lastStoreIns === ins - 1 && (a >>> 2 === this.lastStoreWord || (this.lastStoreWide && a >>> 4 >= this.lastStoreBlock && a >>> 4 <= this.lastStoreBlockEnd))) {
          ev[EVI['hz.other']!]!++;
          evCyc[EVI['hz.other']!]! += sls;
          t += sls;
        }
        t += this.mem(a, false);
        prod = P_LOAD;
        lat = 1 + cpu.loadUse;
        break;
      }
      case K_STORE: {
        const a = m.lastAddr;
        t += this.mem(a, true);
        this.stores++;
        this.lastStoreWord = a >>> 2;
        this.lastStoreBlock = this.lastStoreBlockEnd = a >>> 4;
        this.lastStoreWide = false;
        this.lastStoreIns = ins;
        break;
      }
      case K_PIE: {
        // measured (CTK-009 S4): one issue slot each; loads go through the data cache like lw, and a load of the
        // 16 bytes the previous instruction stored waits storeLoadSame cycles, whichever of the two is PIE. Loads are
        // rounded down to their width, stores are not: a store at an unaligned address writes into two cache lines,
        // and every line an access touches goes through the cache (the cost of the split itself is not measured).
        const p = d.pie!, a = m.lastAddr, end = (a + p.bytes - 1) >>> 0;
        if (p.mem === 1) {
          const sls = cpu.storeLoadSame ?? 0;
          if (sls && this.lastStoreIns === ins - 1 && end >>> 4 >= this.lastStoreBlock && a >>> 4 <= this.lastStoreBlockEnd) {
            ev[EVI['hz.other']!]!++;
            evCyc[EVI['hz.other']!]! += sls;
            t += sls;
          }
          t += this.lines(a, end, false);
        } else if (p.mem === 2) {
          t += this.lines(a, end, true);
          this.stores++;
          this.lastStoreWord = a >>> 2;
          this.lastStoreBlock = a >>> 4;
          this.lastStoreBlockEnd = end >>> 4;
          this.lastStoreWide = true;
          this.lastStoreIns = ins;
        }
        for (let i = 0; i < p.dsts.length; i++) {
          const r = p.dsts[i]!, l = p.lat[i]!;
          ready[r] = t + l;
          readyMd[r] = t + l;
          rkind[r] = l === 1 ? P_ALU : p.mem === 1 && r >= 32 ? P_LOAD : r >= 32 ? P_MUL : P_ALU;
        }
        break;
      }
      case K_FLW: t += this.mem(m.lastAddr, false); break;
      case K_FSW: t += this.mem(m.lastAddr, true); this.stores++; break;
      case K_BRANCH: {
        const taken = m.counters.taken !== taken0;
        const target = next | 0;
        const mis = bp.cond(pc | 0, taken);
        if (mis) pen = this.charge(EVI['br.mis']!);
        else if (taken) {
          if (bp.btbHit(pc | 0, target)) {
            const dist = ins - this.lastTaken - 1;
            pen = this.charge(dist <= 0 ? EVI['br.hit0']! : dist === 1 ? EVI['br.hit1']! : EVI['br.hit2']!);
          } else pen = this.charge(EVI['br.nobtb']!);
        }
        if (taken) {
          bp.btbInsert(pc | 0, target);
          tk = true;
        }
        break;
      }
      case K_JAL: {
        const target = next | 0;
        if (bp.btbHit(pc | 0, target)) {
          const dist = ins - this.lastTaken - 1;
          pen = this.charge(dist <= 0 ? EVI['br.hit0']! : dist === 1 ? EVI['br.hit1']! : EVI['br.hit2']!);
        } else pen = this.charge(EVI['br.nobtb']!);
        bp.btbInsert(pc | 0, target);
        if (d.rd === 1 || d.rd === 5) bp.rasPush((pc + len) | 0);
        tk = true;
        break;
      }
      case K_JALR: {
        const target = next | 0;
        const link = d.rd === 1 || d.rd === 5, src = d.rs1 === 1 || d.rs1 === 5;
        if (src) {
          // RAS pop (a return, or a call through ra: pop and push)
          ras = true;
          const p = bp.rasPop();
          pen = this.charge(p === target ? EVI['ret.hit']! : EVI['ret.miss']!);
        } else pen = this.charge(EVI.jalr!);
        if (link) bp.rasPush((pc + len) | 0);
        tk = true;
        break;
      }
    }
    if (d.dst !== 0) {
      ready[d.dst] = t + lat;
      readyMd[d.dst] = prod === P_DIV ? t + lat + (cpu.divToMd ?? 0) : t + lat;
      rkind[d.dst] = prod;
    }
    // retire, then the branch penalty delays what follows
    ev[0]!++;
    evCyc[0]! += cost[0]!;
    this.cycles = t + cost[0]! + pen;
    this.instret = ins + 1;
    // a RAS-predicted transfer is redirected at pre-decode, not through the BTB: it does not count as the previous
    // taken transfer for the distance classes
    if (tk && !ras) this.lastTaken = ins;
  }

  // a data access of the bytes [a, end] through the memory system: one access per data-cache line they touch
  private lines(a: number, end: number, store: boolean): number {
    const s = this.ms.shift;
    let c = this.mem(a, store);
    for (let l = (a >>> s) + 1; l <= end >>> s; l++) c += this.mem((l << s) >>> 0, store);
    return c;
  }

  // a data access through the memory system; charges the cost of the path the access took
  private mem(a: number, store: boolean): number {
    const ms = this.ms, p = ms.data(a, store);
    let c = 0;
    if (p !== P_HIT) {
      const i =
        p === P_L2 ? EVI[store ? 's.l2' : 'd.l2']!
        : p === P_EXT ? EVI[store ? (ms.lastMem === M_FLASH ? 's.flash' : 's.psram') : ms.lastMem === M_FLASH ? 'd.flash' : 'd.psram']!
        : p === P_XL2 ? EVI['d.xl2']!
        : p === P_XEXT ? EVI['d.xpsram']!
        : EVI[store ? 's.sram' : 'd.sram']!;
      this.ev[i]!++;
      this.evCyc[i]! += this.cost[i]!;
      c = this.cost[i]!;
    }
    if (ms.wb) {
      const w = EVI.wb!, wc = this.cost[w]! * ms.wb;
      this.ev[w]! += ms.wb;
      this.evCyc[w]! += wc;
      c += wc;
    }
    return c;
  }

  /** Run until the machine stops, the callee of `call` returns, or `limit` instructions. */
  run(limit = Infinity): string {
    const m = this.m;
    m.stopped = null;
    for (let n = 0; ; n++) {
      if (m.pc === RETURN_ADDRESS) return (m.stopped = 'return');
      if (n >= limit) return (m.stopped = 'limit');
      this.step();
      if (m.stopped !== null) return m.stopped;
    }
  }

  /** As Machine.call (the same setup, ilp32f checks included), timed. */
  call(entry: number, args: readonly number[] = [], { fargs = [], sp, limit = Infinity }: { fargs?: readonly number[]; sp?: number; limit?: number } = {}): { reason: string; a0: number; cycles: number; instret: number } {
    const m = this.m;
    m.enter(entry, args, { fargs, sp });
    const c0 = this.cycles, i0 = this.instret;
    const reason = this.run(limit);
    return { reason, a0: m.x[10]!, cycles: this.cycles - c0, instret: this.instret - i0 };
  }

  /** Counters since the model was made; subtract two snapshots with `diffCounters`. */
  counters(): CycleCounters {
    const ev: Record<string, number> = {}, cyc: Record<string, number> = {};
    for (let i = 0; i < EV.length; i++) {
      ev[EV[i]!] = this.ev[i]!;
      cyc[EV[i]!] = this.evCyc[i]!;
    }
    const ms = this.ms;
    return {
      cycles: this.cycles, instret: this.instret, stubIns: this.stubIns, stores: this.stores,
      condBranches: this.bp.condBranches, mispredicts: this.bp.mispredicts,
      l1i: { hits: ms.l1i.hits, misses: ms.l1i.misses }, l1d: { hits: ms.l1d.hits, misses: ms.l1d.misses },
      l2: { hits: ms.l2.hits, misses: ms.l2.misses }, mem: { ...ms.count }, ev, cyc,
    };
  }
}

/** b - a, field by field. */
export function diffCounters<T>(b: T, a: T): T {
  if (typeof b === 'number') return ((b as number) - (a as number)) as T;
  const o: Record<string, unknown> = {};
  for (const k of Object.keys(b as object)) o[k] = diffCounters((b as Record<string, unknown>)[k], (a as Record<string, unknown>)[k]);
  return o as T;
}
