// records.js — a game's region records, the compiler's input: discovery from the ROM and the training profiles
// (discover.js), blocks of at most 48 instructions, regions of at most `cap` blocks (regions.js), each region as the
// list of its blocks [bank, start pc, instruction count]. No ROM bytes: blocksOf decodes the blocks again from the ROM.
// The records are derived from the ROM, so they are build output, never committed. From the lab's hir/p4/records.js
// and hir/p4/compile.js.
//
//   recordsOf(rom, profile, cap = 32) -> { regions, blocks, groups }     regions[k] = [[bank, pc, n], ...]
//   blocksOf(rom, rec) -> [{ bank, pc, insns, maxcyc }]                    one region's blocks, in record order
//   crc32(bytes) -> the CRC-32 (IEEE) of a byte array
import * as D from './discover.ts';
import * as R from './regions.ts';
import * as S from '../sm83/sm83.ts';

/** a block of a region: [bank, start pc, instruction count] */
export type BlockRecord = [bank: number, pc: number, n: number];
/** a region: its blocks, the entry first */
export type RegionRecord = BlockRecord[];

function recordsOf(rom: Uint8Array, profile: D.Profile, cap = 32): { regions: RegionRecord[]; blocks: D.Block[]; groups: D.Block[][] } {
  const found = D.discover(rom, profile);
  const blocks = D.blocks(found, { maxLen: 48 });
  const groups = R.groupsOf(blocks, profile, cap);
  const regions = groups.map((g) => g.map((b): BlockRecord => [b.bank, b.pc, b.insns.length]));
  return { regions, blocks, groups };
}

function crc32(buf: Iterable<number>) {
  let c = 0xffffffff;
  for (const b of buf) {
    c ^= b;
    for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xedb88320 & -(c & 1));
  }
  return (c ^ 0xffffffff) >>> 0;
}


// a region's blocks decoded again from the ROM, as discover() decodes them (d.bank, d.key) and blocks() cuts them
// (bank 0 below 0x4000, maxcyc the sum). From the lab's hir/p4/compile.js.
function blocksOf(rom: Uint8Array, rec: RegionRecord): D.Block[] {
  const read = D.readerOf(rom);
  return rec.map(([bank, pc, n]) => {
    const b = pc < 0x4000 ? 0 : bank;
    const insns: D.Insn[] = [];
    let at = pc;
    for (let i = 0; i < n; i++) {
      const d = S.decode((a) => read(b, a), at) as D.Insn; // (bank and key are set next)
      d.bank = b;
      d.key = D.keyOf(b, at);
      insns.push(d);
      at = d.next;
    }
    return { bank: b, pc, insns, maxcyc: insns.reduce((s, x) => s + x.e.maxcyc, 0) };
  });
}

export { recordsOf, blocksOf, crc32 };
