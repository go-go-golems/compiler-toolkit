// corpus.ts — the generated corpus on which the encoder must give GNU as + ld's bytes (tools/gas-check.ts runs the
// tools; test/encode.test.ts compares with the recorded CRCs). Deterministic: the same units every time.
//   sweep    every address-independent line the encoder accepts, over edge registers and edge immediates (the bounds
//            of every compressed form); one function per op, all in one unit
//   branch   one branch or jump per function, its target at distances around each reach (c.beqz 256, c.j 2 KiB,
//            branch 4 KiB), forward and backward
//   call     one call or tail of an external per unit, the external at distances around c.jal's and jal's reach
//            including ld's 4-byte margin
//   fuzz     random functions: filler, branches across every reach, calls between the unit's functions and of
//            externals placed in c.jal and jal reach, jump tables, `lla` and `%hi`/`%lo` of tables and functions
import { OPS, type Inst } from '../src/isa.ts';
import type { Func, Line } from '../src/asm.ts';

export interface Unit {
  name: string;
  funcs: Func[];
  syms: Record<string, number>;
  base: number;
  rvc: boolean;
}

export const BASE = 0x48000000;
const RET: Inst = { op: 'ret' };
const REGS = [0, 1, 2, 8, 9, 10, 15, 16, 31];
const DST = [0, 1, 2, 8, 9, 10, 15, 16, 31];
const FREGS = [0, 1, 8, 9, 10, 15, 16, 31];
const IMM12 = [-2048, -513, -512, -511, -64, -33, -32, -31, -16, -4, -1, 0, 1, 2, 4, 8, 12, 16, 31, 32, 63, 64, 124, 126, 128, 252, 256, 496, 508, 512, 1020, 1024, 2047];
const LIS = [0, 1, -1, 31, 32, -32, -33, 2047, -2048, 2048, 4096, -4096, 0x1f000, 0x20000, -0x20000, -0x21000, 0x12345, 0x12001, 0x12800, 0x7ffff000, -0x80000000, 0x7fffffff, 0x1000 * 31 + 31, 0xfffff000 | 0, 0x800, 0xfff, -0x801];
const SHAMT = [0, 1, 5, 31];
const CSRS = [0x001, 0x002, 0x003, 0xc00, 0xb00, 0x7c6, 0x340, 0xfff];
const UIMM5 = [0, 1, 17, 31];

export function sweepUnit(rvc: boolean): Unit {
  const per: Record<string, Inst[]> = {};
  const add = (key: string, insts: Inst[]) => (per[key] = insts);
  const x3 = (op: string) => DST.flatMap((rd) => REGS.flatMap((rs1) => REGS.map((rs2) => ({ op, rd, rs1, rs2 }))));
  for (const [op, o] of Object.entries(OPS)) {
    switch (o.fmt) {
      case 'R': add(op, x3(op)); break;
      case 'I': add(op, DST.flatMap((rd) => REGS.flatMap((rs1) => IMM12.map((imm) => ({ op, rd, rs1, imm }))))); break;
      case 'SH': add(op, DST.flatMap((rd) => REGS.flatMap((rs1) => SHAMT.map((imm) => ({ op, rd, rs1, imm }))))); break;
      case 'L': add(op, DST.flatMap((rd) => REGS.flatMap((rs1) => IMM12.map((imm) => ({ op, rd, rs1, imm }))))); break;
      case 'S': add(op, REGS.flatMap((rs2) => REGS.flatMap((rs1) => IMM12.map((imm) => ({ op, rs2, rs1, imm }))))); break;
      case 'U': add(op, DST.flatMap((rd) => [0, 1, 31, 32, 0x7ffff, 0x80000, 0xfffdf, 0xfffe0, 0xfffff, 0x12345].map((imm) => ({ op, rd, imm })))); break;
      case 'JALR': add(op, DST.flatMap((rd) => REGS.flatMap((rs1) => [0, 4, -4, 2047, -2048].map((imm) => ({ op, rd, rs1, imm }))))); break;
      case 'SYS': add(op, [{ op }]); break;
      case 'FENCE': add(op, [{ op }, { op, imm: 0xff }, { op, imm: 0x33 }, { op, imm: 0x11 }, { op, imm: 0x82 }]); break;
      case 'CSR': add(op, DST.flatMap((rd) => CSRS.flatMap((csr) => REGS.map((rs1) => ({ op, rd, csr, rs1 }))))); break;
      case 'CSRI': add(op, DST.flatMap((rd) => CSRS.flatMap((csr) => UIMM5.map((imm) => ({ op, rd, csr, imm }))))); break;
      case 'FR': case 'FRM':
        add(op, FREGS.flatMap((rd) => FREGS.flatMap((rs1) => FREGS.map((rs2) => ({ op, rd, rs1, rs2 })))));
        if (o.fmt === 'FRM') add(op + '/rm', [0, 1, 2, 3, 4, 7].map((rm) => ({ op, rd: 10, rs1: 11, rs2: 12, rm })));
        break;
      case 'FR1M': add(op, FREGS.flatMap((rd) => FREGS.flatMap((rs1) => [undefined, 0, 1, 2, 3, 4, 7].map((rm) => ({ op, rd, rs1, rm }))))); break;
      case 'FR4': add(op, [0, 8, 15, 31].flatMap((rd) => [0, 9, 31].flatMap((rs1) => [1, 10, 31].flatMap((rs2) => [2, 11, 31].flatMap((rs3) => [undefined, 0, 4, 7].map((rm) => ({ op, rd, rs1, rs2, rs3, rm }))))))); break;
      case 'FCMP': add(op, DST.flatMap((rd) => FREGS.flatMap((rs1) => FREGS.map((rs2) => ({ op, rd, rs1, rs2 }))))); break;
      case 'FX': add(op, DST.flatMap((rd) => FREGS.map((rs1) => ({ op, rd, rs1 })))); break;
      case 'FXM': add(op, DST.flatMap((rd) => FREGS.flatMap((rs1) => [undefined, 0, 1, 7].map((rm) => ({ op, rd, rs1, rm }))))); break;
      case 'XF': add(op, FREGS.flatMap((rd) => REGS.map((rs1) => ({ op, rd, rs1 })))); break;
      case 'XFM': add(op, FREGS.flatMap((rd) => REGS.flatMap((rs1) => [undefined, 0, 2, 7].map((rm) => ({ op, rd, rs1, rm }))))); break;
      case 'FL': add(op, FREGS.flatMap((rd) => REGS.flatMap((rs1) => IMM12.map((imm) => ({ op, rd, rs1, imm }))))); break;
      case 'FS': add(op, FREGS.flatMap((rs2) => REGS.flatMap((rs1) => IMM12.map((imm) => ({ op, rs2, rs1, imm }))))); break;
      case 'B': case 'J': break; // address-dependent: the branch and fuzz units
    }
  }
  // pseudo instructions
  const xx = (op: string) => DST.flatMap((rd) => REGS.map((rs1) => ({ op, rd, rs1 })));
  add('li', DST.flatMap((rd) => LIS.map((imm) => ({ op: 'li', rd, imm }))));
  for (const op of ['mv', 'not', 'neg', 'seqz', 'snez', 'sltz', 'sgtz']) add(op, xx(op));
  add('nop', [{ op: 'nop' }]);
  add('ret', [{ op: 'ret' }]);
  add('unimp', [{ op: 'unimp' }]);
  add('jr', REGS.map((rs1) => ({ op: 'jr', rs1 })));
  add('jalr1', REGS.map((rs1) => ({ op: 'jalr', rs1 })));
  for (const op of ['fmv.s', 'fneg.s', 'fabs.s']) add(op, FREGS.flatMap((rd) => FREGS.map((rs1) => ({ op, rd, rs1 }))));
  add('csrr', DST.flatMap((rd) => CSRS.map((csr) => ({ op: 'csrr', rd, csr }))));
  for (const op of ['csrw', 'csrs', 'csrc']) add(op, CSRS.flatMap((csr) => REGS.map((rs1) => ({ op, csr, rs1 }))));
  for (const op of ['csrwi', 'csrsi', 'csrci']) add(op, CSRS.flatMap((csr) => UIMM5.map((imm) => ({ op, csr, imm }))));
  for (const op of ['frcsr', 'frrm', 'frflags']) add(op, DST.map((rd) => ({ op, rd })));
  for (const op of ['fscsr', 'fsrm', 'fsflags']) add(op, REGS.map((rs1) => ({ op, rs1 })));
  const funcs = Object.entries(per).map(([key, insts]) => ({ name: 'sw_' + key.replace(/[./]/g, '_'), code: [...insts, RET] }));
  return { name: rvc ? 'sweep' : 'sweep-norvc', funcs, syms: {}, base: BASE, rvc };
}

// filler of exactly n bytes (n even): 4-byte `addi a0, a1, 100` and, for n % 4, one 2-byte `nop` (c.nop with rvc)
function filler(n: number, rvc: boolean): Inst[] {
  if (!rvc && n % 4) throw new Error('filler: norvc needs a multiple of 4');
  const out: Inst[] = [];
  for (let i = 0; i < Math.floor(n / 4); i++) out.push({ op: 'addi', rd: 10, rs1: 11, imm: 100 });
  if (n % 4) out.push({ op: 'nop' });
  return out;
}

export function branchUnit(rvc: boolean): Unit {
  const kinds: [string, Inst, number[]][] = [
    ['beqz_s0', { op: 'beqz', rs1: 8 }, [256, 4096]],
    ['bne_a5_zero', { op: 'bne', rs1: 15, rs2: 0 }, [256, 4096]],
    ['beq_a0_a1', { op: 'beq', rs1: 10, rs2: 11 }, [256, 4096]],
    ['bnez_a6', { op: 'bnez', rs1: 16 }, [256, 4096]],
    ['bgt_t0_t1', { op: 'bgt', rs1: 5, rs2: 6 }, [4096]],
    ['blez_a5', { op: 'blez', rs1: 15 }, [4096]],
    ['bgeu_s1_a2', { op: 'bgeu', rs1: 9, rs2: 12 }, [4096]],
    ['j', { op: 'j' }, [2048, 4096]],
    ['jal', { op: 'jal' }, [2048, 4096]],
    ['jal_ra', { op: 'jal', rd: 1 }, [2048]],
    ['jal_t0', { op: 'jal', rd: 5 }, [2048]],
  ];
  const funcs: Func[] = [];
  for (const [name, br, bounds] of kinds)
    for (const bound of bounds)
      for (let d = bound - 10; d <= bound + 10; d += 2) {
        if (!rvc && d % 4) continue;
        const b: Inst = { ...br, target: 'L' };
        funcs.push({ name: `br_${name}_f${d}`, code: [b, ...filler(d - 4, rvc), { label: 'L' }, RET] });
        funcs.push({ name: `br_${name}_b${d}`, code: [{ label: 'L' }, ...filler(d, rvc), b, RET] });
      }
  return { name: rvc ? 'branch' : 'branch-norvc', funcs, syms: {}, base: BASE, rvc };
}

export function callUnits(): Unit[] {
  const units: Unit[] = [];
  // the call site is at base + 2 during ld's pass 0 (the leading c.nop is deleted afterwards)
  const bounds = [2042, -2044, (1 << 20) - 6, -(1 << 20) + 4];
  for (const op of ['call', 'tail'])
    for (const bound of bounds)
      for (let d = bound - 8; d <= bound + 8; d += 2) {
        const ext = BASE + 2 + d;
        units.push({
          name: `call_${op}_${d}`,
          funcs: [{ name: 'c0', code: [{ op, sym: 'ext' }, { op: 'li', rd: 10, imm: 5 }, RET] }],
          syms: { ext },
          base: BASE,
          rvc: true,
        });
      }
  return units;
}

// xorshift32, as GBRV-006's sweep
function rng(seed: number) {
  let s = seed >>> 0 || 1;
  const next = () => {
    s ^= s << 13;
    s >>>= 0;
    s ^= s >>> 17;
    s ^= s << 5;
    s >>>= 0;
    return s / 4294967296;
  };
  return { next, pick: <T>(a: readonly T[]): T => a[Math.floor(next() * a.length)]! };
}

const CCS = ['beq', 'bne', 'blt', 'bge', 'bltu', 'bgeu', 'bgt', 'ble', 'bgtu', 'bleu'];
const ZCC = ['beqz', 'bnez', 'blez', 'bgez', 'bltz', 'bgtz'];

export function fuzzUnits(count: number, seed: number, rvc: boolean): Unit[] {
  const { next, pick } = rng(seed);
  const FILL: (() => Inst)[] = [
    () => ({ op: 'addi', rd: 10, rs1: 10, imm: 1 }),
    () => ({ op: 'addi', rd: 10, rs1: 10, imm: 100 }),
    () => ({ op: 'mv', rd: 11, rs1: 12 }),
    () => ({ op: 'lbu', rd: 13, rs1: 10, imm: 7 }),
    () => ({ op: 'sw', rs2: 9, rs1: 8, imm: 8 }),
    () => ({ op: 'li', rd: 14, imm: 0x12345 }),
    () => ({ op: 'fadd.s', rd: 10, rs1: 11, rs2: 12, rm: 0 }),
    () => ({ op: 'flw', rd: 8, rs1: 2, imm: 12 }),
  ];
  const units: Unit[] = [];
  for (let u = 0; u < count; u++) {
    const nf = 1 + Math.floor(next() * 4);
    const names = Array.from({ length: nf }, (_, i) => `fz${u}_${i}`);
    const funcs: Func[] = [];
    for (let fi = 0; fi < nf; fi++) {
      const nb = 2 + Math.floor(next() * (u % 4 === 3 ? 60 : 24));
      const scale = pick([4, 16, 40, 90]);
      const code: Line[] = [];
      const tables = [];
      for (let k = 0; k < nb; k++) {
        code.push({ label: `b${k}` });
        const fill = Math.floor(next() * scale);
        for (let i = 0; i < fill; i++) code.push(pick(FILL)());
        const r = next();
        const target = `b${Math.floor(next() * nb)}`;
        if (k === nb - 1 || r < 0.1) code.push(RET);
        else {
          if (r < 0.3) code.push({ op: next() < 0.8 ? 'call' : 'tail', sym: pick([...names, 'ext_near', 'ext_far', 'ext_unreached']) });
          else if (r < 0.36) {
            const tn = `tab${u}_${fi}_${k}`;
            tables.push({ name: tn, labels: Array.from({ length: 1 + Math.floor(next() * 4) }, () => `b${Math.floor(next() * nb)}`) });
            const v = next();
            if (v < 0.4) code.push({ op: 'lla', rd: 12, sym: tn, imm: 4 * Math.floor(next() * 2) });
            else code.push({ op: 'lui', rd: 12, sym: tn, reloc: 'hi' }, { op: 'lw', rd: 13, rs1: 12, sym: tn, imm: 0, reloc: 'lo' });
            code.push({ op: 'jr', rs1: 13 });
            continue;
          } else if (r < 0.4) code.push({ op: 'lla', rd: 15, sym: pick(names) });
          if (r < 0.75) {
            const z = next() < 0.5;
            const br: Inst = z
              ? { op: pick(ZCC), rs1: pick([8, 9, 10, 15, 16, 5, 0]), target }
              : { op: pick(CCS), rs1: pick([8, 9, 10, 15, 16, 5, 0]), rs2: pick([0, 0, 11, 12]), target };
            code.push(br, { op: next() < 0.5 ? 'j' : 'jal', target: next() < 0.7 ? `b${k + 1}` : `b${Math.floor(next() * nb)}` });
          } else code.push({ op: 'j', target });
        }
      }
      funcs.push({ name: names[fi]!, code, tables });
    }
    // ext_near within c.jal reach before the code, ext_far just within jal reach, ext_unreached beyond
    const syms = rvc
      ? { ext_near: BASE - 0x200 - Math.floor(next() * 0x600), ext_far: BASE - 0x100000 + Math.floor(next() * 0x3000) * 2, ext_unreached: BASE + 0x2000000 }
      : { ext_near: 0x480946fa, ext_far: 0x48094a00, ext_unreached: BASE + 0x2000000 };
    units.push({ name: `fuzz${rvc ? '' : '-norvc'}-${seed}-${u}`, funcs, syms, base: BASE, rvc });
  }
  return units;
}

/** The whole corpus. */
export function corpus(): Unit[] {
  return [sweepUnit(true), sweepUnit(false), branchUnit(true), branchUnit(false), ...callUnits(), ...fuzzUnits(150, 7, true), ...fuzzUnits(30, 11, false)];
}
