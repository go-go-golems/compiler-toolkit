// asm.ts — a few helpers that write Wasm binaries by hand for the tests: LEB128, sections, and a module from types,
// functions (raw code bytes) and exports. Enough for small, exact test cases without a text-format assembler.

import { FD_OPS } from '@go-go-golems/ctk-mid';

export const T = { i32: 0x7f, i64: 0x7e, f32: 0x7d, f64: 0x7c, v128: 0x7b, funcref: 0x70, externref: 0x6f, exnref: 0x69 } as const;
export type TypeName = keyof typeof T;

export function uleb(n: number | bigint): number[] {
  let x = BigInt(n);
  const out: number[] = [];
  do {
    let b = Number(x & 0x7fn);
    x >>= 7n;
    if (x !== 0n) b |= 0x80;
    out.push(b);
  } while (x !== 0n);
  return out;
}
export function sleb(n: number | bigint): number[] {
  let x = BigInt(n);
  const out: number[] = [];
  for (;;) {
    const b = Number(x & 0x7fn);
    x >>= 7n;
    if ((x === 0n && !(b & 0x40)) || (x === -1n && b & 0x40)) {
      out.push(b);
      return out;
    }
    out.push(b | 0x80);
  }
}
const vec = (items: number[][]): number[] => [...uleb(items.length), ...items.flat()];
const section = (id: number, body: number[]): number[] => [id, ...uleb(body.length), ...body];
const name = (s: string): number[] => {
  const b = [...new TextEncoder().encode(s)];
  return [...uleb(b.length), ...b];
};

/** instruction helpers: each returns its bytes */
export const I = {
  i32: (n: number) => [0x41, ...sleb(n)],
  i64: (n: bigint) => [0x42, ...sleb(n)],
  f32bits: (bits: number) => [0x43, bits & 255, (bits >>> 8) & 255, (bits >>> 16) & 255, (bits >>> 24) & 255],
  /** f64.const of a number */
  f64bits: (x: number) => [0x44, ...new Uint8Array(new Float64Array([x]).buffer)],
  get: (x: number) => [0x20, ...uleb(x)],
  set: (x: number) => [0x21, ...uleb(x)],
  tee: (x: number) => [0x22, ...uleb(x)],
  call: (x: number) => [0x10, ...uleb(x)],
  br: (l: number) => [0x0c, ...uleb(l)],
  br_if: (l: number) => [0x0d, ...uleb(l)],
  br_table: (ls: number[], d: number) => [0x0e, ...uleb(ls.length), ...ls.flatMap(l => uleb(l)), ...uleb(d)],
  block: (bt: number | TypeName | null = null) => [0x02, ...blockType(bt)],
  loop: (bt: number | TypeName | null = null) => [0x03, ...blockType(bt)],
  if: (bt: number | TypeName | null = null) => [0x04, ...blockType(bt)],
  else: [0x05],
  end: [0x0b],
  drop: [0x1a],
  select: [0x1b],
  unreachable: [0x00],
  /** call_indirect through table 0 */
  call_indirect: (type: number) => [0x11, ...uleb(type), 0x00],
  /** table.copy of table 0 to itself */
  'table.copy': [0xfc, 14, 0x00, 0x00],
  return: [0x0f],
  load: (offset = 0) => [0x28, 0x02, ...uleb(offset)],
  store: (offset = 0) => [0x36, 0x02, ...uleb(offset)],
  store8: (offset = 0) => [0x3a, 0x00, ...uleb(offset)],
  store16: (offset = 0) => [0x3b, 0x01, ...uleb(offset)],
  i64store: (offset = 0) => [0x37, 0x03, ...uleb(offset)],
  i64store32: (offset = 0) => [0x3e, 0x02, ...uleb(offset)],
  'i32.add': [0x6a],
  f64load: (offset = 0) => [0x2b, 0x03, ...uleb(offset)],
  f64store: (offset = 0) => [0x39, 0x03, ...uleb(offset)],
  'f64.add': [0xa0],
  'f64.sub': [0xa1],
  'f64.mul': [0xa2],
  'f64.div': [0xa3],
  'f64.convert_i32_s': [0xb7],
  'i64.reinterpret_f64': [0xbd],
  'i32.wrap_i64': [0xa7],
  'i64.shr_u': [0x88],
  'i64.xor': [0x85],
  'i32.div_s': [0x6d],
  'i32.ne': [0x47],
  'i32.lt_u': [0x49],
  'i32.gt_u': [0x4b],
  'i32.and': [0x71],
  'i32.rotl': [0x77],
  'i32.xor': [0x73],
  'i32.shl': [0x74],
  'i32.sub': [0x6b],
  'i32.mul': [0x6c],
  'i32.lt_s': [0x48],
  'i32.eqz': [0x45],
  'f32.neg': [0x8c],
  'i32.reinterpret_f32': [0xbc],
};
/** exception handling: throw, throw_ref, and try_table with its catch clauses */
export const E = {
  throw: (tag: number) => [0x08, ...uleb(tag)],
  throw_ref: [0x0a],
  /** a tag: its attribute byte and its type index */
  tag: (type: number) => [0x00, ...uleb(type)],
  /** try_table with a block type and catch clauses: the body follows, then `end` */
  try_table: (bt: number | TypeName | null, clauses: { kind: 'catch' | 'catch_ref' | 'catch_all' | 'catch_all_ref'; tag?: number; label: number }[]) => [
    0x1f,
    ...blockType(bt),
    ...uleb(clauses.length),
    ...clauses.flatMap(c => {
      const k = ['catch', 'catch_ref', 'catch_all', 'catch_all_ref'].indexOf(c.kind);
      return [k, ...(k < 2 ? uleb(c.tag!) : []), ...uleb(c.label)];
    }),
  ],
  return_call: (x: number) => [0x12, ...uleb(x)],
  // the legacy form (what clang 18 emits for setjmp/longjmp): try … catch tag … catch_all … delegate l … end
  try: (bt: number | TypeName | null = null) => [0x06, ...blockType(bt)],
  catch: (tag: number) => [0x07, ...uleb(tag)],
  catch_all: [0x19],
  rethrow: (l: number) => [0x09, ...uleb(l)],
  delegate: (l: number) => [0x18, ...uleb(l)],
  return_call_indirect: (type: number) => [0x13, ...uleb(type), 0x00],
};

/** a SIMD instruction by its name (the 0xFD prefix, its sub-opcode), followed by immediate bytes */
export function simd(name: string, ...imm: number[]): number[] {
  const code = FD_OPS.findIndex(o => o?.name === name);
  if (code < 0) throw new Error(`no SIMD instruction ${name}`);
  return [0xfd, ...uleb(code), ...imm];
}
/** v128.const of 16 bytes */
export const v128const = (bytes: readonly number[]): number[] => simd('v128.const', ...bytes);

function blockType(bt: number | TypeName | null): number[] {
  if (bt === null) return [0x40];
  if (typeof bt === 'string') return [T[bt]];
  return sleb(bt);
}

export interface FuncDef {
  type: number;
  locals?: TypeName[];
  body: number[][];
  export?: string;
}
export interface GlobalDef {
  type: TypeName;
  mutable?: boolean;
  /** the constant expression's instructions (without `end`) */
  init: number[];
  export?: string;
}
export interface TagDef {
  /** the type index of the tag's function type (no results) */
  type: number;
  export?: string;
}
export interface ModuleDef {
  types: [TypeName[], TypeName[]][];
  /** imported functions (numbered before `funcs`) */
  imports?: { module: string; name: string; type: number }[];
  /** imported tags (numbered before `tags`) */
  importTags?: { module: string; name: string; type: number }[];
  /** the tag section (13) */
  tags?: TagDef[];
  funcs: FuncDef[];
  memory?: number;
  /** imported globals (they come first in the global index space) */
  importGlobals?: { module: string; name: string; type: TypeName; mutable?: boolean }[];
  globals?: GlobalDef[];
  /** table 0, a funcref table: these functions from index 0 (an array), or this many empty entries (a number) */
  table?: number[] | number;
  /** active element segments of table 0 when `table` is a number: [offset, function indices] */
  elems?: [offset: number, funcs: number[]][];
}

/** a module: its types, its functions (each with code bytes, ending with `end` added here), exports, a table and its elements */
export function wasm(m: ModuleDef): Uint8Array {
  const bytes = [0x00, 0x61, 0x73, 0x6d, 0x01, 0x00, 0x00, 0x00];
  bytes.push(...section(1, vec(m.types.map(([p, r]) => [0x60, ...vec(p.map(t => [T[t]])), ...vec(r.map(t => [T[t]]))]))));
  const imports = [
    ...(m.imports ?? []).map(im => [...name(im.module), ...name(im.name), 0x00, ...uleb(im.type)]),
    ...(m.importTags ?? []).map(t => [...name(t.module), ...name(t.name), 0x04, ...E.tag(t.type)]),
    ...(m.importGlobals ?? []).map(g => [...name(g.module), ...name(g.name), 0x03, T[g.type], g.mutable ? 1 : 0]),
  ];
  if (imports.length) bytes.push(...section(2, vec(imports)));
  bytes.push(...section(3, vec(m.funcs.map(f => uleb(f.type)))));
  if (Array.isArray(m.table)) bytes.push(...section(4, vec([[0x70, 0x01, ...uleb(m.table.length), ...uleb(m.table.length)]])));
  else if (m.table !== undefined) bytes.push(...section(4, vec([[T.funcref, 0x00, ...uleb(m.table)]])));
  if (m.memory !== undefined) bytes.push(...section(5, vec([[0x00, ...uleb(m.memory)]])));
  // the tag section, 13: between the memory and global sections
  if (m.tags?.length) bytes.push(...section(13, vec(m.tags.map(t => E.tag(t.type)))));
  if (m.globals?.length) bytes.push(...section(6, vec(m.globals.map(g => [T[g.type], g.mutable ? 1 : 0, ...g.init, 0x0b]))));
  const nIG = m.importGlobals?.length ?? 0;
  const nimp = m.imports?.length ?? 0;
  const nIT = m.importTags?.length ?? 0;
  const exports = [
    ...m.funcs.flatMap((f, i) => (f.export ? [[...name(f.export), 0x00, ...uleb(nimp + i)]] : [])),
    ...(m.tags ?? []).flatMap((t, i) => (t.export ? [[...name(t.export), 0x04, ...uleb(nIT + i)]] : [])),
    ...(m.globals ?? []).flatMap((g, i) => (g.export ? [[...name(g.export), 0x03, ...uleb(nIG + i)]] : [])),
  ];
  bytes.push(...section(7, vec(exports)));
  if (Array.isArray(m.table)) bytes.push(...section(9, vec([[0x00, 0x41, 0x00, 0x0b, ...vec(m.table.map(f => uleb(f)))]])));
  else if (m.elems) bytes.push(...section(9, vec(m.elems.map(([off, fs]) => [0x00, 0x41, ...sleb(off), 0x0b, ...vec(fs.map(f => uleb(f)))]))));
  const codes = m.funcs.map(f => {
    const locals = vec((f.locals ?? []).map(t => [1, T[t]]));
    const body = [...locals, ...f.body.flat(), 0x0b];
    return [...uleb(body.length), ...body];
  });
  bytes.push(...section(10, vec(codes)));
  return new Uint8Array(bytes);
}
