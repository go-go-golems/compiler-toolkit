// encode.ts — apps/wasm's WasmModule to the binary format. The opcode of each mnemonic and the kind of its immediates
// come from apps/wasm's own tables (OPS, FC_OPS), so the encoder and the decoder cannot disagree about an opcode; the
// tests check that decode(encode(m)) gives m back. Active segments use the Wasm 1.0 forms (flags 0), and a custom
// "name" section carries the C names of the functions.

import { FC_OPS, OPS } from '@go-go-golems/ctk-wasm';
import type { BlockType, Imm, Instr, ValType, WasmModule } from '@go-go-golems/ctk-wasm';

const BY_NAME = new Map<string, { code: number; fc: boolean; imm: Imm }>();
OPS.forEach((o, code) => {
  if (o && !(o.name === 'select' && o.imm === 'select_t')) BY_NAME.set(o.name, { code, fc: false, imm: o.imm });
});
FC_OPS.forEach((o, code) => {
  if (o) BY_NAME.set(o.name, { code, fc: true, imm: o.imm });
});

class Out {
  declare b: number[];
  constructor() {
    this.b = [];
  }
  byte(x: number): void {
    this.b.push(x & 0xff);
  }
  u32(x: number): void {
    let v = x >>> 0;
    do {
      let c = v & 0x7f;
      v >>>= 7;
      if (v) c |= 0x80;
      this.b.push(c);
    } while (v);
  }
  s32(x: number): void {
    this.s64(BigInt(x | 0));
  }
  s64(x: bigint): void {
    let v = BigInt.asIntN(64, x);
    for (;;) {
      const c = Number(v & 0x7fn);
      v >>= 7n;
      const done = (v === 0n && !(c & 0x40)) || (v === -1n && c & 0x40);
      this.b.push(done ? c : c | 0x80);
      if (done) return;
    }
  }
  bytes(xs: ArrayLike<number>): void {
    for (let i = 0; i < xs.length; i++) this.b.push(xs[i]);
  }
  name(s: string): void {
    const u = new TextEncoder().encode(s);
    this.u32(u.length);
    this.bytes(u);
  }
  vec<T>(xs: T[], f: (x: T) => void): void {
    this.u32(xs.length);
    for (const x of xs) f(x);
  }
}

const VALTYPE: Record<string, number> = { i32: 0x7f, i64: 0x7e, f32: 0x7d, f64: 0x7c, v128: 0x7b, funcref: 0x70, externref: 0x6f };
const valType = (o: Out, t: ValType) => o.byte(VALTYPE[t]);

function blockType(o: Out, bt: BlockType | undefined): void {
  if (bt === null || bt === undefined) o.byte(0x40);
  else if (typeof bt === 'number') o.s64(BigInt(bt));
  else valType(o, bt);
}

export function encodeInstrs(o: Out, body: Instr[]): void {
  for (const ins of body) {
    const info = BY_NAME.get(ins.op);
    if (ins.op === 'select' && ins.types) {
      o.byte(0x1c);
      o.vec(ins.types, t => valType(o, t));
      continue;
    }
    if (!info) throw new Error(`encode: unknown instruction '${ins.op}'`);
    if (info.fc) {
      o.byte(0xfc);
      o.u32(info.code);
    } else o.byte(info.code);
    switch (info.imm) {
      case 'none':
        break;
      case 'blocktype':
        blockType(o, ins.bt);
        break;
      case 'label':
      case 'func':
      case 'local':
      case 'global':
      case 'table':
      case 'data':
      case 'elem':
        o.u32(ins.x!);
        break;
      case 'br_table':
        o.vec(ins.labels!, l => o.u32(l));
        o.u32(ins.x!);
        break;
      case 'call_indirect':
        o.u32(ins.x!);
        o.u32(ins.y ?? 0);
        break;
      case 'memarg':
        o.u32(ins.align!);
        o.u32(ins.offset!);
        break;
      case 'zero':
        o.byte(0);
        break;
      case 'i32':
        o.s32(ins.value as number);
        break;
      case 'i64':
        o.s64(ins.value as bigint);
        break;
      case 'f32': {
        const v = (ins.value as number) >>> 0;
        o.bytes([v & 0xff, (v >>> 8) & 0xff, (v >>> 16) & 0xff, v >>> 24]);
        break;
      }
      case 'f64': {
        const v = BigInt.asUintN(64, ins.value as bigint);
        for (let i = 0; i < 8; i++) o.byte(Number((v >> BigInt(8 * i)) & 0xffn));
        break;
      }
      case 'select_t':
        o.vec(ins.types!, t => valType(o, t));
        break;
      case 'reftype':
        o.byte(VALTYPE[ins.ref!]);
        break;
      case 'memory.init':
        o.u32(ins.x!);
        o.byte(0);
        break;
      case 'memory.copy':
        o.byte(0);
        o.byte(0);
        break;
      case 'table.init':
      case 'table.copy':
        o.u32(ins.x!);
        o.u32(ins.y!);
        break;
    }
  }
}

function expr(o: Out, body: Instr[]): void {
  encodeInstrs(o, body);
  o.byte(0x0b);
}

function section(out: Out, id: number, f: (o: Out) => void): void {
  const o = new Out();
  f(o);
  out.byte(id);
  out.u32(o.b.length);
  out.bytes(o.b);
}

/** the module in the binary format */
export function encode(m: WasmModule): Uint8Array {
  const out = new Out();
  out.bytes([0x00, 0x61, 0x73, 0x6d, 0x01, 0x00, 0x00, 0x00]);
  const limits = (o: Out, l: { min: number; max?: number }) => {
    if (l.max === undefined) {
      o.byte(0);
      o.u32(l.min);
    } else {
      o.byte(1);
      o.u32(l.min);
      o.u32(l.max);
    }
  };
  if (m.types.length)
    section(out, 1, o =>
      o.vec(m.types, t => {
        o.byte(0x60);
        o.vec(t.params, p => valType(o, p));
        o.vec(t.results, r => valType(o, r));
      }),
    );
  if (m.imports.length)
    section(out, 2, o =>
      o.vec(m.imports, i => {
        o.name(i.module);
        o.name(i.name);
        const d = i.desc;
        if (d.kind === 'func') {
          o.byte(0);
          o.u32(d.type);
        } else if (d.kind === 'table') {
          o.byte(1);
          valType(o, d.table.elem);
          limits(o, d.table.limits);
        } else if (d.kind === 'memory') {
          o.byte(2);
          limits(o, d.mem.limits);
        } else {
          o.byte(3);
          valType(o, d.global.type);
          o.byte(d.global.mutable ? 1 : 0);
        }
      }),
    );
  if (m.funcs.length) section(out, 3, o => o.vec(m.funcs, f => o.u32(f)));
  if (m.tables.length)
    section(out, 4, o =>
      o.vec(m.tables, t => {
        valType(o, t.elem);
        limits(o, t.limits);
      }),
    );
  if (m.mems.length) section(out, 5, o => o.vec(m.mems, mm => limits(o, mm.limits)));
  if (m.globals.length)
    section(out, 6, o =>
      o.vec(m.globals, g => {
        valType(o, g.type.type);
        o.byte(g.type.mutable ? 1 : 0);
        expr(o, g.init);
      }),
    );
  if (m.exports.length)
    section(out, 7, o =>
      o.vec(m.exports, e => {
        o.name(e.name);
        o.byte({ func: 0, table: 1, memory: 2, global: 3 }[e.kind]);
        o.u32(e.index);
      }),
    );
  if (m.start !== null) section(out, 8, o => o.u32(m.start!));
  if (m.elems.length)
    section(out, 9, o =>
      o.vec(m.elems, e => {
        const simple = e.mode === 'active' && e.table === 0 && e.type === 'funcref' && e.init.every(x => x.length === 1 && x[0].op === 'ref.func');
        if (!simple) throw new Error('encode: only active funcref segments of function indices are supported');
        o.u32(0);
        expr(o, e.offset!);
        o.vec(e.init, x => o.u32(x[0].x!));
      }),
    );
  if (m.dataCount !== null) section(out, 12, o => o.u32(m.dataCount!));
  if (m.codes.length)
    section(out, 10, o =>
      o.vec(m.codes, c => {
        const f = new Out();
        const groups: [number, ValType][] = [];
        for (const t of c.locals) {
          const g = groups[groups.length - 1];
          if (g && g[1] === t) g[0]++;
          else groups.push([1, t]);
        }
        f.vec(groups, ([n, t]) => {
          f.u32(n);
          valType(f, t);
        });
        expr(f, c.body);
        o.u32(f.b.length);
        o.bytes(f.b);
      }),
    );
  if (m.datas.length)
    section(out, 11, o =>
      o.vec(m.datas, d => {
        if (d.mode !== 'active' || d.memory !== 0) throw new Error('encode: only active data segments in memory 0 are supported');
        o.u32(0);
        expr(o, d.offset!);
        o.u32(d.bytes.length);
        o.bytes(d.bytes);
      }),
    );
  if (m.names.size)
    section(out, 0, o => {
      o.name('name');
      const sub = new Out();
      const entries = [...m.names].sort((a, b) => a[0] - b[0]);
      sub.vec(entries, ([i, n]) => {
        sub.u32(i);
        sub.name(n);
      });
      o.byte(1);
      o.u32(sub.b.length);
      o.bytes(sub.b);
    });
  return new Uint8Array(out.b);
}
