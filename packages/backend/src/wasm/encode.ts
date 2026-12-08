// encode.ts — a WasmModule (module.ts) to the binary format: the inverse of binary.ts, for every module the decoder
// accepts (Wasm 2.0 with SIMD). The opcode of each mnemonic and the kind of its immediates come from mid's tables
// (OPS, FC_OPS, FD_OPS), so the encoder and the decoder cannot disagree about an opcode; the tests check that
// decode(encode(m)) gives m back for every module of the spec suites. Segments use the shortest form that says what
// they are, which for a Wasm 1.0 module is the 1.0 form (an active segment of table or memory 0, flags 0); a custom
// "name" section carries the functions' names.

import { FC_OPS, FD_OPS, OPS } from '@go-go-golems/ctk-mid';
import { refParts } from '@go-go-golems/ctk-mid';
import type { BlockType, Elem, Func, FuncType, Imm, Instr, RefType, ValType, WasmModule } from '@go-go-golems/ctk-mid';

/** each mnemonic's opcode: its prefix byte (0 for none, 0xfc, 0xfd), its code, and the kind of its immediates */
const BY_NAME = new Map<string, { prefix: number; code: number; imm: Imm }>();
OPS.forEach((o, code) => {
  if (o && !(o.name === 'select' && o.imm === 'select_t')) BY_NAME.set(o.name, { prefix: 0, code, imm: o.imm });
});
FC_OPS.forEach((o, code) => {
  if (o) BY_NAME.set(o.name, { prefix: 0xfc, code, imm: o.imm });
});
FD_OPS.forEach((o, code) => {
  if (o) BY_NAME.set(o.name, { prefix: 0xfd, code, imm: o.imm });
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

const VALTYPE: Record<string, number> = { i32: 0x7f, i64: 0x7e, f32: 0x7d, f64: 0x7c, v128: 0x7b, funcref: 0x70, externref: 0x6f, exnref: 0x69 };
function heapType(o: Out, t: RefType): void {
  const { heap } = refParts(t);
  if (typeof heap === 'number') o.s64(BigInt(heap));
  else o.byte(VALTYPE[`${heap}ref`]);
}
function valType(o: Out, t: ValType): void {
  if (t.startsWith('(ref ')) {
    const ref = t as RefType;
    o.byte(refParts(ref).nullable ? 0x63 : 0x64);
    heapType(o, ref);
  } else o.byte(VALTYPE[t]);
}

function groupsOf(types: FuncType[]): FuncType[][] {
  const groups: FuncType[][] = [];
  for (let i = 0; i < types.length;) {
    const end = i + (types[i].declaration?.size ?? 1);
    groups.push(types.slice(i, end));
    i = end;
  }
  return groups;
}
function subType(o: Out, t: FuncType): void {
  const decl = t.declaration;
  if (decl && (!decl.final || decl.supers.length)) {
    o.byte(decl.final ? 0x4f : 0x50);
    o.vec(decl.supers, i => o.u32(i));
  }
  o.byte(0x60);
  o.vec(t.params, p => valType(o, p));
  o.vec(t.results, r => valType(o, r));
}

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
    if (info.prefix) {
      o.byte(info.prefix);
      o.u32(info.code);
    } else o.byte(info.code);
    switch (info.imm) {
      case 'none':
        break;
      case 'blocktype':
        blockType(o, ins.bt);
        break;
      case 'try_table':
        blockType(o, ins.bt);
        o.vec(ins.catches!, c => {
          o.byte({ catch: 0, catch_ref: 1, catch_all: 2, catch_all_ref: 3 }[c.kind]);
          if (c.tag !== undefined) o.u32(c.tag);
          o.u32(c.label);
        });
        break;
      case 'tag':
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
        heapType(o, ins.ref!);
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
      case 'v128':
        o.bytes(ins.value as ArrayLike<number>);
        break;
      case 'shuffle':
        o.bytes(ins.lanes!);
        break;
      case 'lane':
        o.byte(ins.lane!);
        break;
      case 'memarg_lane':
        o.u32(ins.align!);
        o.u32(ins.offset!);
        o.byte(ins.lane!);
        break;
    }
  }
}

/**
 * An element segment. Its flags (spec 5.5.12): bit 0 passive or declarative, bit 1 an explicit table (active) or
 * declarative (otherwise), bit 2 expressions instead of function indices. Function indices are used when every element
 * is one `ref.func` of a funcref segment.
 */
function elem(o: Out, e: Elem): void {
  const indices = e.type === 'funcref' && e.init.every(x => x.length === 1 && x[0].op === 'ref.func');
  const exprs = indices ? 0 : 4;
  const items = () => (indices ? o.vec(e.init, x => o.u32(x[0].x!)) : o.vec(e.init, x => expr(o, x)));
  // the element kind (0x00: funcref) or the reference type, for the forms that state it
  const kind = () => (indices ? o.byte(0) : valType(o, e.type));
  if (e.mode === 'active') {
    if (e.table === 0 && e.type === 'funcref') {
      o.u32(exprs);
      expr(o, e.offset!);
    } else {
      o.u32(2 | exprs);
      o.u32(e.table);
      expr(o, e.offset!);
      kind();
    }
  } else {
    o.u32((e.mode === 'passive' ? 1 : 3) | exprs);
    kind();
  }
  items();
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
/** a function's code entry: its locals, run-length grouped by type, then its body and `end` */
function code(c: Func): Out {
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
  return f;
}

/** the size in bytes of a function's code entry (locals and body), without its size prefix */
export const codeSize = (c: Func): number => code(c).b.length;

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
      o.vec(groupsOf(m.types), group => {
        if (group.length === 1) subType(o, group[0]);
        else {
          o.byte(0x4e);
          o.vec(group, t => subType(o, t));
        }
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
        } else if (d.kind === 'tag') {
          o.byte(4);
          o.byte(0);
          o.u32(d.type);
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
  if (m.tags.length)
    section(out, 13, o => o.vec(m.tags, t => {
      o.byte(0);
      o.u32(t);
    }));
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
        o.byte({ func: 0, table: 1, memory: 2, global: 3, tag: 4 }[e.kind]);
        o.u32(e.index);
      }),
    );
  if (m.start !== null) section(out, 8, o => o.u32(m.start!));
  if (m.elems.length) section(out, 9, o => o.vec(m.elems, e => elem(o, e)));
  if (m.dataCount !== null) section(out, 12, o => o.u32(m.dataCount!));
  if (m.codes.length)
    section(out, 10, o =>
      o.vec(m.codes, c => {
        const f = code(c);
        o.u32(f.b.length);
        o.bytes(f.b);
      }),
    );
  if (m.datas.length)
    section(out, 11, o =>
      o.vec(m.datas, d => {
        // flags: 0 active in memory 0, 1 passive, 2 active with a memory index
        if (d.mode === 'passive') o.u32(1);
        else {
          if (d.memory === 0) o.u32(0);
          else {
            o.u32(2);
            o.u32(d.memory);
          }
          expr(o, d.offset!);
        }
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
