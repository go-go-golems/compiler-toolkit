// module.ts — a region as Host IR: one function per group of blocks (lab GBRV-004 Track B Stage 0).
// From: lab hir/ours/module.js (GBRV-004).
//
// The blocks and groups come from discover.js and regions.js. The control flow is that of the lab's C emitter, which
// this replaced (recomp/emit.js emitRegion; "emit.js" below): an entry switch, `again` with the dispatcher's checks, an
// L-check per block, direct jumps to known successors, `out` storing the registers. Each instruction's semantics come
// from the book's SM83 specification (../sm83/spec.ts) through its specializer (../sem/specialize.ts, one instruction
// at a time), lowered by sem.js. The runtime's conventions (lab GBRV-004 Track A): resync is a bit set (blockBody,
// `again`), a GB_RESYNC_ALL write clamps the horizon so the L-check is the horizon test alone, and a region of one
// block has no switches (singleFunction, emit.js emitSingle).
//
//   regionFunction(mb, name, group, byKey, L, rom)   the region `name(%g, %entry) -> npc`, built with mb (build.js)
//   HOST                                             the host functions' stand-ins, rd_slow / wr_slow (the runtime's
//                                                    gb_read_slow / gb_write_slow), in the book's text form
//
// How the module touches memory (Host IR regions; the passes rely on them, see the book's passes.js forwardLoads):
//   state  gb_t's fields at %g + L.<field> (L: rv32/layout.ts over compiler/gb-layout-rv32.json, runtime/gb_abi.h)
//   io     g->resync (never cached or moved, as the C side's volatile)
//   ram    guest memory: WRAM and HRAM inside gb_t, and every page the page tables point to
// The host functions' stand-ins access memory through a base that is not a global, so the passes assume a slow call
// may change any field (the horizon, resync, the page tables) and load them again after it.
//
// Instructions our runtime gives other semantics than the specification (HALT, STOP, illegal opcodes: no halt bug)
// are written here from ../sm83/sm83.ts's snippets; they always end a block.
import * as S from '../sem/core.ts';
import * as SPEC from '../sm83/spec.ts';
import { specializeBlock } from '../sem/specialize.ts';
import * as R from './regions.ts';
import { lowerStmts } from './sem.ts';
import type { Addr, LowerCtx } from './sem.ts';
import type * as BIR from '../hir/ir.ts';
import type { HBlock, HValue } from '../hir/hir.ts';
import type { FuncBuilder, ModuleBuilder } from './build.ts';
import type { Block, Insn, Key } from './discover.ts';

/** the fields of gb_t's layout the compiler reads (runtime/gb_abi.h GB_ABI_FIELDS lists them, and may list more) */
export const GB_LAYOUT_FIELDS = [
  'a', 'b', 'c', 'd', 'e', 'h', 'l', 'fz', 'fn', 'fh', 'fc', 'sp', 'pc', 'ime', 'ei_pending', 'halted', 'stopped', 'cyc',
  'horizon', 'resync', 'if_', 'hram', 'wram', 'rom_bank', 'rmap', 'wmap', 'region_blocks', 'lcache', 'rom0_bank', 'ptr',
  'resync_all', 'lcache_n', 'lcache_size', 'lcache_e', 'ent_maxcyc', 'ent_entry', 'ent_fn',
] as const;
/** gb_t on the target: each field's byte offset, and the sizes the code needs (compiler/gb-layout-rv32.json, which
 *  runtime/gb_abi.h describes) */
export type GbLayout = { readonly [K in (typeof GB_LAYOUT_FIELDS)[number]]: number };

/** x (parsed JSON) as a layout: every field of GB_LAYOUT_FIELDS a non-negative integer, others allowed (the ABI string
 *  names them all); the same object, so its fields keep their order */
export function asGbLayout(x: unknown, what: string): GbLayout {
  if (typeof x !== 'object' || x === null || Array.isArray(x)) throw new Error(`${what}: not a layout object`);
  const o = x as Record<string, unknown>;
  for (const k of GB_LAYOUT_FIELDS)
    if (!Number.isInteger(o[k]) || (o[k] as number) < 0) throw new Error(`${what}: layout field ${k} is ${JSON.stringify(o[k])}, not an offset`);
  return x as GbLayout;
}
/** the layout as the frontend takes it; split12: offsets beyond 12 bits as %g + upper (machineOf) */
export interface Layout extends GbLayout { readonly split12?: boolean }
type RegField = 'a' | 'b' | 'c' | 'd' | 'e' | 'h' | 'l' | 'fz' | 'fn' | 'fh' | 'fc' | 'sp';
/** a block's residual program per instruction (null: one module.ts writes itself, OURS_ONLY) */
type Residuals = (readonly S.Stmt[] | null)[];

// Bank-0 code runs under any bank at 0x4000-0x7FFF, so the specializer must not fold its constant reads there: a
// copy of the machine whose 0x4000-0x7FFF reads are not static. (Code in a switchable bank runs only while its bank is
// mapped and leaves after any write that may switch banks, so folding its reads with its own bank is right.)
const MACHINE_BANKED = SPEC.machine;
const MACHINE_BANK0 = S.defineMachine({
  name: `${SPEC.machine.name}-bank0`,
  locations: SPEC.machine.locations,
  bus: SPEC.machine.bus.map((r) => (r.name === 'romx' ? { ...r, read: 'shared' } : { ...r })),
});
// MBC1 mode 1 maps bank (hi << 5) & mask at 0x0000-0x3FFF (runtime/gb_core.c): with more than 32 banks (a ROM over
// 512 KB) that can be a bank other than 0, so code in a switchable bank must not fold its 0x0000-0x3FFF reads either
// (PR #19 review). Code at 0x0000-0x3FFF is compiled per ROM0 bank (gb_run.c looks it up by rom0_bank) and folds its own.
const MACHINE_BANKED_ROM0_REMAPS = S.defineMachine({
  name: `${SPEC.machine.name}-rom0-remaps`,
  locations: SPEC.machine.locations,
  bus: SPEC.machine.bus.map((r) => (r.name === 'rom0' ? { ...r, read: 'shared' } : { ...r })),
});
/** whether MBC1 can map a bank other than 0 at 0x0000-0x3FFF: more than 32 banks */
export const rom0Remaps = (rom: Uint8Array) => rom.length > 32 * 0x4000;

// the guest registers kept in locals (location name -> gb_t field, width in bits)
const REGS: Readonly<Partial<Record<string, readonly [RegField, BIR.Width]>>> = { A: ['a', 8], B: ['b', 8], C: ['c', 8], D: ['d', 8], E: ['e', 8], H: ['h', 8], L: ['l', 8],
  FZ: ['fz', 8], FN: ['fn', 8], FH: ['fh', 8], FC: ['fc', 8], SP: ['sp', 16] };
const OUT_KINDS = new Set<string>(['halt', 'stop', 'ei', 'illegal']); // back to the dispatcher, always (as emit.js)
const OURS_ONLY: Readonly<Partial<Record<string, readonly ['halted' | 'stopped', number]>>> = { halt: ['halted', 1], stop: ['stopped', 1], illegal: ['stopped', 2] }; // ../sm83/sm83.ts
/** REGS' entries (every one is set) */
const regEntries = () => Object.entries(REGS) as [string, readonly [RegField, BIR.Width]][];

// emit.js needsResyncCheck: may this instruction's write set resync?
const mayResync = (addr: number) => addr < 0x8000 || (addr >= 0xff00 && addr < 0xff80) || addr === 0xffff;
function needsResyncCheck(d: Insn) {
  const w = d.e.writes;
  if (w === 'none' || w === 'stack') return false;
  if (w === 'n8') return mayResync(0xff00 | d.n8!);
  if (w === 'n16') return mayResync(d.n16!) || mayResync((d.n16! + 1) & 0xffff);
  return true;
}

export function residualOf(rom: Uint8Array, bank: number, pc: number, d: Insn | undefined): readonly S.Stmt[] {
  // `bank` is the bank mapped where pc is: ROM0's for pc < 0x4000, the switchable one's above
  const read = (a: number) =>
    a < 0x4000 ? rom[((pc < 0x4000 ? bank * 0x4000 : 0) + a) % rom.length] : rom[(bank * 0x4000 + (a - 0x4000)) % rom.length];
  const machine = pc < 0x4000 ? MACHINE_BANK0 : rom0Remaps(rom) ? MACHINE_BANKED_ROM0_REMAPS : MACHINE_BANKED;
  const r = specializeBlock(machine, { read, bank }, pc, { maxInstrs: 1 });
  if (!r || r.instrs.length !== 1) throw new Error(`specializer: no instruction at ${bank}:${pc.toString(16)}`);
  // the two descriptions must agree on length and time (make cpu-test checks the semantics; this checks the pairing)
  if (d && (r.instrs[0].tpl.length !== d.e.len || r.cycles.max * 4 !== d.e.maxcyc))
    throw new Error(`specializer and sm83.js disagree at ${bank}:${pc.toString(16)}: len ${r.instrs[0].tpl.length}/${d.e.len}, cycles ${r.cycles.max * 4}/${d.e.maxcyc}`);
  return r.tpl.body;
}

// the locations a residual program writes
function writes(ss: readonly S.Stmt[], out = new Set<string>()): Set<string> {
  for (const s of ss) {
    if (s.s === 'set') out.add(s.name);
    if (s.s === 'if') (writes(s.then, out), writes(s.else, out));
  }
  return out;
}

const HOST = `
func rd_slow(%g, %a, %t) -> 1 noinline host {
b0:
  %p = add %g, %a
  %x = load.u8 state %p + 0x0
  store.8 state %p + 0x1, %t
  store.8 ram %p + 0x2, %t
  store.8 io %p + 0x3, %t
  ret %x
}

func wr_slow(%g, %a, %v, %t) -> 0 noinline host {
b0:
  %p = add %g, %a
  %x = load.u8 ram %p + 0x0
  %y = add %x, %v
  store.8 state %p + 0x1, %y
  store.8 ram %p + 0x2, %t
  store.8 io %p + 0x3, %t
  ret
}
`;

// The machine as a function sees it: gb_t fields at %g + L.<field>, our bus (gb_read8 / gb_write8, and emit.js
// specialize() for constant WRAM/HRAM addresses), and the specification's locations (registers in locals).
function machineOf(fb: FuncBuilder, g: HValue, L: Layout, fname: string) {
  const K = (k: number) => fb.const(k);
  // L.split12 (set for the book's backend): an offset beyond a 12-bit immediate is written as %g + upper (a multiple
  // of 4 KB: one lui, and one add the passes can share) and a 12-bit lower part in the access itself; the book's
  // selection otherwise builds the whole offset (lui, addi, add) at every access. gcc does this itself.
  const at = (off: number): [HValue, number] => {
    if (!L.split12 || (off >= -2048 && off < 2048)) return [g, off];
    const hi = ((off + 0x800) & ~0xfff) >>> 0;
    return [fb.add(g, K(hi)), off - hi];
  };
  const ld = (w: BIR.Width, r: BIR.Region, off: number) => {
    const [b, o] = at(off);
    return fb.load(w, r, b, { off: o });
  };
  const st = (w: BIR.Width, r: BIR.Region, off: number, v: HValue) => {
    const [b, o] = at(off);
    return fb.store(w, r, b, v, { off: o });
  };
  const ptrShift = L.ptr === 8 ? 3 : 2;
  const guarded = (table: 'rmap' | 'wmap', a: Addr) => {
    // the page's pointer: its low 32 bits (on the host the whole pointer: every guest memory lies below 4 GB)
    if (a.c !== undefined) return ld(32, 'state', L[table] + (a.c >> 8) * L.ptr);
    const pe = fb.add(g, fb.shl(fb.shru(a.v, K(8)), K(ptrShift)));
    return fb.load(32, 'state', pe, { off: L[table] });
  };
  const lowByte = (a: Addr) => (a.c !== undefined ? null : fb.and(a.v, K(0xff)));
  const addrValue = (a: Addr) => (a.c !== undefined ? K(a.c) : a.v);
  const read = (a: Addr, t: HValue) => {
    if (a.c !== undefined) {
      const c = a.c;
      if (c >= 0xc000 && c < 0xfe00) return ld(8, 'ram', L.wram + (c & 0x1fff));
      if (c >= 0xff80) return ld(8, 'ram', L.hram + (c - 0xff80));
      if (c >= 0xfe00) return fb.call('rd_slow', [g, K(c), t]); // OAM, IO: page 0xFE/0xFF is never mapped
    }
    const p = guarded('rmap', a);
    const fast = fb.block(0, 'rdfast'), slow = fb.block(0, 'rdslow'), join = fb.block(1, 'rdjoin');
    fb.br(fb.ne(p, K(0)), fast, slow, [], [], 'likely');
    fb.at(fast);
    const v1 = a.c !== undefined ? fb.load(8, 'ram', p, { off: a.c & 0xff }) : fb.load(8, 'ram', fb.add(p, lowByte(a)!));
    fb.jump(join, [v1]);
    fb.at(slow);
    const v2 = fb.call('rd_slow', [g, addrValue(a), t]);
    fb.jump(join, [v2]);
    fb.at(join);
    return join.params[0];
  };
  const write = (a: Addr, v: HValue, t: HValue) => {
    if (a.c !== undefined) {
      const c = a.c;
      if (c >= 0xc000 && c < 0xfe00) return st(8, 'ram', L.wram + (c & 0x1fff), v);
      if (c >= 0xff80 && c < 0xffff) return st(8, 'ram', L.hram + (c - 0xff80), v);
      if (c < 0x8000 || c >= 0xfe00) return void fb.call('wr_slow', [g, K(c), v, t], { void: true }); // MBC, OAM, IO, IE
    }
    const p = guarded('wmap', a);
    const fast = fb.block(0, 'wrfast'), slow = fb.block(0, 'wrslow'), join = fb.block(0, 'wrjoin');
    fb.br(fb.ne(p, K(0)), fast, slow, [], [], 'likely');
    fb.at(fast);
    if (a.c !== undefined) fb.store(8, 'ram', p, v, { off: a.c & 0xff });
    else fb.store(8, 'ram', fb.add(p, lowByte(a)!), v);
    fb.jump(join);
    fb.at(slow);
    fb.call('wr_slow', [g, addrValue(a), v, t], { void: true });
    fb.jump(join);
    fb.at(join);
  };
  const ctx: LowerCtx = {
    read,
    write,
    readLoc(n) {
      if (REGS[n]) return fb.lget(n);
      if (n === 'PC') return fb.lget('npc');
      if (n === 'IME') return ld(8, 'state', L.ime);
      if (n === 'EIP') return ld(8, 'state', L.ei_pending);
      if (n === 'IE') return ld(8, 'ram', L.hram + 0x7f);
      if (n === 'IF') return ld(8, 'state', L.if_);
      throw new Error(`${fname}: the module does not read location ${n}`);
    },
    writeLoc(n, v) {
      if (REGS[n]) return fb.lset(n, v);
      if (n === 'PC') return fb.lset('npc', v);
      if (n === 'IME') return st(8, 'state', L.ime, v);
      if (n === 'EIP') return st(8, 'state', L.ei_pending, v);
      throw new Error(`${fname}: the module does not write location ${n}`);
    },
  };

  return { read, write, ctx, ld, st };
}

// a block's instructions, as emit.js blockLines: each one's semantics, and after one whose write may set resync
// `if (<test>) { npc = next; goto out; }` (after the block's last instruction `if (<test>) goto out;`, npc being set
// already: a block can end on a write and fall through within its region, GBRV-004 A1/A2 and script 24), where the
// test is emit.js resyncTest: a block whose
// code lies in 0x0000-0x3FFF stops only for GB_RESYNC_ALL (a switch of the bank at 0x4000-0x7FFF does not move it and
// its reads there go through the page table), any other block for any bit (GBRV-004 A1)
type MachineOf = ReturnType<typeof machineOf>;
const inBank0 = (b: Block) => b.insns.every((d) => d.next <= 0x4000 && d.pc < 0x4000);
function blockBody(fb: FuncBuilder, M: MachineOf, b: Block, res: Residuals, L: Layout, out: HBlock) {
  const bank0 = inBank0(b);
  b.insns.forEach((d, j) => {
    const isLast = j === b.insns.length - 1;
    const ours = OURS_ONLY[d.e.kind];
    if (ours) {
      fb.lset('cyc', fb.add(fb.lget('cyc'), fb.const(4)));
      M.st(8, 'state', L[ours[0]], fb.const(ours[1]));
      fb.lset('npc', fb.const(d.next));
    } else lowerStmts(fb, res[j]!, M.ctx);
    if (needsResyncCheck(d)) {
      const stop = fb.block(0, 'rs'), cont = fb.block(0, 'cont');
      const rs = M.ld(8, 'io', L.resync);
      fb.br(fb.ne(bank0 ? fb.and(rs, fb.const(L.resync_all)) : rs, fb.const(0)), stop, cont, [], [], 'unlikely');
      fb.at(stop);
      if (!isLast) fb.lset('npc', fb.const(d.next));
      fb.jump(out);
      fb.at(cont);
    }
  });
}

// A region of one block, as emit.js emitSingle (GBRV-004 A4): no entry switch, no `again`; a jump back to the
// block's own start stays inside after the horizon test alone.
function singleFunction(mb: ModuleBuilder, fname: string, b: Block, L: Layout, rom: Uint8Array) {
  const fb = mb.func(fname, 2);
  const g = fb.param(0);
  const K = (k: number) => fb.const(k);
  const res: Residuals = b.insns.map((d) => (OURS_ONLY[d.e.kind] ? null : residualOf(rom, b.bank, d.pc, d)));
  const written = new Set<string>();
  for (const ss of res) if (ss) writes(ss, written);
  const M = machineOf(fb, g, L, fname);
  const last = b.insns[b.insns.length - 1];
  const selfLoop = ['jr', 'jp', 'jrcc', 'jpcc'].includes(last.e.kind) && last.target === b.pc;
  const entryB = fb.block(0, 'entry'), top = fb.block(0, 'top'), out = fb.block(0, 'out');
  fb.at(entryB);
  for (const [n, [f, w]] of regEntries()) fb.lset(n, M.ld(w, 'state', L[f]));
  fb.lset('cyc', M.ld(32, 'state', L.cyc));
  fb.lset('nb', K(1));
  fb.lset('npc', K(0));
  fb.jump(top);
  fb.at(top);
  blockBody(fb, M, b, res, L, out);
  if (selfLoop) {
    const self = fb.block(0, 'self'), again = fb.block(0, 'loop'), other = fb.block(0, 'other');
    fb.br(fb.eq(fb.lget('npc'), K(b.pc)), self, other);
    fb.at(other);
    fb.jump(out);
    fb.at(self);
    const d = fb.sub(M.ld(32, 'state', L.horizon), fb.add(fb.lget('cyc'), K(b.maxcyc)));
    fb.br(fb.lts(d, K(0)), out, again, [], [], 'unlikely');
    fb.at(again);
    fb.lset('nb', fb.add(fb.lget('nb'), K(1)));
    fb.jump(top);
  } else {
    fb.jump(out);
  }
  fb.at(out);
  for (const [n, [f, w]] of regEntries()) if (written.has(n)) M.st(w, 'state', L[f], fb.lget(n));
  M.st(32, 'state', L.cyc, fb.lget('cyc'));
  regionBlocksAdd(fb, M, L);
  fb.ret(fb.lget('npc'));
}

// g->stats.region_blocks += nb: a 64-bit counter, as two 32-bit words with the carry
function regionBlocksAdd(fb: FuncBuilder, M: MachineOf, L: Layout) {
  const lo = M.ld(32, 'state', L.region_blocks), hi = M.ld(32, 'state', L.region_blocks + 4);
  const nlo = fb.add(lo, fb.lget('nb'));
  M.st(32, 'state', L.region_blocks, nlo);
  M.st(32, 'state', L.region_blocks + 4, fb.add(hi, fb.ltu(nlo, lo)));
}

function regionFunction(mb: ModuleBuilder, fname: string, group: Block[], byKey: Map<Key, Block>, L: Layout, rom: Uint8Array) {
  if (group.length === 1) return singleFunction(mb, fname, group[0], L, rom);
  const fb = mb.func(fname, 2);
  const g = fb.param(0), entry = fb.param(1);
  const K = (k: number) => fb.const(k);
  const idx = new Map(group.map((b, i) => [R.blockKey(b), i]));

  // residual programs first: they say which registers the group writes
  const res = group.map((b): Residuals => b.insns.map((d) => (OURS_ONLY[d.e.kind] ? null : residualOf(rom, b.bank, d.pc, d))));
  const written = new Set<string>();
  for (const r of res) for (const ss of r) if (ss) writes(ss, written);

  const M = machineOf(fb, g, L, fname);
  const { ld, st } = M;

  // ---- blocks
  const entryB = fb.block(0, 'entry');
  const noEntry = fb.block(0, 'noentry'), again = fb.block(0, 'again'), sw = fb.block(0, 'sw'), out = fb.block(0, 'out');
  const Lb = group.map((b, i) => fb.block(0, `L${i}_`)), Eb = group.map((b, i) => fb.block(0, `E${i}_`));

  // entry: the registers into locals, then the block the dispatcher chose (it checked that block fits)
  fb.at(entryB);
  for (const [n, [f, w]] of regEntries()) fb.lset(n, ld(w, 'state', L[f]));
  fb.lset('cyc', ld(32, 'state', L.cyc));
  fb.lset('nb', K(1));
  fb.lset('npc', K(0));
  fb.switch(entry, group.map((b, i): [number, HBlock] => [i, Eb[i]]), noEntry);
  fb.at(noEntry);
  fb.lset('npc', ld(16, 'state', L.pc));
  fb.jump(out);

  // again: a successor not known in advance; the dispatcher's checks, then the group's switch (emit.js `again`). Only
  // GB_RESYNC_ALL stops here: a target in 0x4000-0x7FFF is entered only after the explicit bank test below, so a
  // leftover GB_RESYNC_ROMX means nothing past this point and is cleared (GBRV-004 A1)
  fb.at(again);
  const check = (cond: HValue, next?: () => void) => {
    const nx = fb.block(0, 'chk');
    fb.br(cond, out, nx, [], [], 'unlikely');
    fb.at(nx);
    if (next) next();
  };
  check(fb.ne(fb.and(ld(8, 'io', L.resync), K(L.resync_all)), K(0)));
  check(fb.ne(ld(8, 'state', L.halted), K(0)));
  check(fb.ne(ld(8, 'state', L.stopped), K(0)));
  check(fb.ne(ld(8, 'state', L.ei_pending), K(0)));
  {
    const imeOn = fb.block(0, 'ime');
    fb.br(fb.ne(ld(8, 'state', L.ime), K(0)), imeOn, sw);
    fb.at(imeOn);
    const pend = fb.and(fb.and(ld(8, 'ram', L.hram + 0x7f), ld(8, 'state', L.if_)), K(0x1f));
    fb.br(fb.ne(pend, K(0)), out, sw, [], [], 'unlikely');
  }
  fb.at(sw);
  st(8, 'io', L.resync, K(0));
  const byPc = new Map<number, [Block, number][]>();
  group.forEach((b, i) => {
    if (!byPc.has(b.pc)) byPc.set(b.pc, []);
    byPc.get(b.pc)!.push([b, i]);
  });
  const cases: [number, HBlock][] = [];
  const bankChecks: [HBlock, [Block, number][]][] = [];
  for (const [pc, list] of [...byPc].sort((x, y) => x[0] - y[0])) {
    if (pc < 0x4000) cases.push([pc, Lb[list[0][1]]]);
    else {
      const bb = fb.block(0, `bank${pc.toString(16)}_`);
      cases.push([pc, bb]);
      bankChecks.push([bb, list]);
    }
  }
  fb.switch(fb.lget('npc'), cases, out);
  for (const [bb, list] of bankChecks) {
    fb.at(bb);
    const bank = ld(32, 'state', L.rom_bank);
    list.forEach(([b, i], j) => {
      const no = j === list.length - 1 ? out : fb.block(0, 'nobank');
      fb.br(fb.eq(bank, K(b.bank)), Lb[i], no);
      if (no !== out) fb.at(no);
    });
  }

  group.forEach((b, i) => {
    // L: arrival by a direct jump: if (BEFORE(g->horizon, cyc + maxcyc)) { npc = pc; goto out; } — one test, since a
    // write that sets GB_RESYNC_ALL also clamps the horizon to its own time (gb_resync_all, GBRV-004 A2)
    fb.at(Lb[i]);
    const exit = fb.block(0, 'X'), go = fb.block(0, 'N');
    const d = fb.sub(ld(32, 'state', L.horizon), fb.add(fb.lget('cyc'), K(b.maxcyc)));
    fb.br(fb.lts(d, K(0)), exit, go, [], [], 'unlikely');
    fb.at(exit);
    fb.lset('npc', K(b.pc));
    fb.jump(out);
    fb.at(go);
    fb.lset('nb', fb.add(fb.lget('nb'), K(1)));
    fb.jump(Eb[i]);

    // E: the block's instructions
    fb.at(Eb[i]);
    blockBody(fb, M, b, res[i], L, out);
    const kind = b.insns[b.insns.length - 1].e.kind;
    if (OUT_KINDS.has(kind)) return fb.jump(out);
    for (const k of R.successorsOf(b, byKey)) {
      if (!idx.has(k)) continue;
      const no = fb.block(0, 'succ');
      fb.br(fb.eq(fb.lget('npc'), K(byKey.get(k)!.pc)), Lb[idx.get(k)!], no);
      fb.at(no);
    }
    fb.jump(again);
  });

  // out: the registers the group writes, the time, the statistics; the next PC
  fb.at(out);
  for (const [n, [f, w]] of regEntries()) if (written.has(n)) st(w, 'state', L[f], fb.lget(n));
  st(32, 'state', L.cyc, fb.lget('cyc'));
  regionBlocksAdd(fb, M, L);
  fb.ret(fb.lget('npc'));
}

// regionFunction and HOST: for build.js, which builds the functions into a toolkit module
export { regionFunction, HOST };
