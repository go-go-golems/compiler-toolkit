// memsys.ts — the memory hierarchy of the P4 cycle model: the address map, the L1 I-cache, the L1 D-cache, and the L2
// cache in front of flash and PSRAM. Ported unchanged (types added) from gb-riscv32 costmodel/memsys.js (GBRV-003). It
// simulates the caches only; it returns which path an access took, and the model charges that path's cost:
//
//   fetch / load / store address
//        │
//   L1 (I or D) ── hit ─────────────────────────────────────────► 0
//        │ miss
//   internal memory (HP SRAM, HP ROM) ────────────────────────────► i.sram | d.sram | s.sram
//   external (flash, PSRAM): L2 ── hit ──────────────────────────► i.l2 | d.l2 | s.l2
//                                 └ miss ────────────────────────► i.psram | i.flash | d.psram | ...
//   every dirty line written back (L1 D victim, L2 victim) counts in `wb`.
import { Cache, type CacheGeometry } from './cache.ts';

export const M_NONE = 0, M_SPM = 1, M_FLASH = 2, M_PSRAM = 3, M_ROM = 4, M_SRAM = 5, M_XIP = 6;
export const MEM_NAMES = ['none', 'spm', 'flash', 'psram', 'rom', 'sram', 'xip'];
export function memOf(a: number): number {
  a >>>= 0;
  if (a >= 0x4ff00000 && a < 0x4ffc0000) return M_SRAM;
  if (a >= 0x48000000 && a < 0x4c000000) return M_PSRAM;
  if (a >= 0x40000000 && a < 0x44000000) return M_FLASH;
  if (a >= 0x4fc00000 && a < 0x4fc20000) return M_ROM;
  if (a >= 0x30100000 && a < 0x30102000) return M_SPM;
  return M_NONE;
}
// path codes returned by fetch() and data(): 0 = L1 hit (or uncached SPM). P_XL2/P_XEXT: a data access to the part of
// PSRAM that holds the executed image (text and rodata, XIP), which the chip serves more slowly than heap PSRAM.
export const P_HIT = 0, P_L2 = 1, P_EXT = 2, P_INT = 3, P_XL2 = 4, P_XEXT = 5;

export interface Geometry {
  l1i: CacheGeometry;
  l1d: CacheGeometry;
  l2: CacheGeometry;
}
export interface MemCounts {
  l1iMiss: number; l1dMiss: number; l2iHit: number; l2iMiss: number; l2dHit: number; l2dMiss: number; l1iAcc: number; l1dAcc: number; wb: number;
}

export class MemSys {
  declare l1i: Cache;
  declare l1d: Cache;
  declare l2: Cache;
  declare shift: number;
  declare l2Shift: number;
  /** [0x48000000, xipEnd): the image in PSRAM */
  declare xipEnd: number;
  /** dirty write-backs caused by the last data() call */
  declare wb: number;
  /** memory kind of the last miss's address */
  declare lastMem: number;
  declare count: MemCounts;

  constructor(geometry: Geometry, config: { l2Size?: number; xipEnd?: number } = {}) {
    const g = geometry;
    this.l1i = new Cache('l1i', g.l1i);
    this.l1d = new Cache('l1d', g.l1d);
    this.l2 = new Cache('l2', { ...g.l2, size: config.l2Size ?? g.l2.size });
    this.shift = this.l1i.shift;
    this.l2Shift = this.l2.shift;
    this.xipEnd = config.xipEnd ?? 0x48000000;
    this.wb = 0;
    this.lastMem = 0;
    this.count = { l1iMiss: 0, l1dMiss: 0, l2iHit: 0, l2iMiss: 0, l2dHit: 0, l2dMiss: 0, l1iAcc: 0, l1dAcc: 0, wb: 0 };
  }
  reset(): void {
    this.l1i.reset();
    this.l1d.reset();
    this.l2.reset();
    for (const k in this.count) this.count[k as keyof MemCounts] = 0;
  }
  /** instruction fetch of the line holding addr */
  fetch(addr: number): number {
    this.count.l1iAcc++;
    if (this.l1i.access(addr >>> this.shift, false)) return P_HIT;
    this.count.l1iMiss++;
    const m = memOf(addr);
    this.lastMem = m;
    if (m === M_PSRAM || m === M_FLASH) {
      if (this.l2.access(addr >>> this.l2Shift, false)) {
        this.count.l2iHit++;
        return P_L2;
      }
      this.count.l2iMiss++;
      if (this.l2.victim !== -1) this.count.wb++; // a dirty data line evicted by code: written back
      return P_EXT;
    }
    return P_INT;
  }
  /** a data access (load or store) of the word at addr */
  data(addr: number, store: boolean): number {
    this.count.l1dAcc++;
    this.wb = 0;
    const m = memOf(addr);
    if (m === M_SPM) return P_HIT;
    if (this.l1d.access(addr >>> this.shift, store)) return P_HIT;
    this.count.l1dMiss++;
    this.lastMem = m;
    const v = this.l1d.victim;
    if (v !== -1) {
      // the dirty victim goes to its memory; through L2 if external
      this.wb++;
      const va = v << this.shift, vm = memOf(va);
      if ((vm === M_PSRAM || vm === M_FLASH) && !this.l2.access(va >>> this.l2Shift, true) && this.l2.victim !== -1) this.wb++;
    }
    if (m === M_PSRAM || m === M_FLASH) {
      const xip = m === M_PSRAM && addr >>> 0 < this.xipEnd;
      if (this.l2.access(addr >>> this.l2Shift, false)) {
        this.count.l2dHit++;
        this.count.wb += this.wb;
        return xip ? P_XL2 : P_L2;
      }
      this.count.l2dMiss++;
      if (this.l2.victim !== -1) this.wb++;
      this.count.wb += this.wb;
      return xip ? P_XEXT : P_EXT;
    }
    this.count.wb += this.wb;
    return P_INT;
  }
}
