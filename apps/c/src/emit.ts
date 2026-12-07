// emit.ts — wasm trees to flat instruction lists (apps/wasm's Instr), and the module around them. A tree is walked in
// postorder (operands, then the operator), except that structured ops open before their children and close after
// them; a body, like apps/wasm's decoder gives it, has no final `end`. Branch targets are label ids in the tree; here they become depths, counted on the stack of open labels. Every
// instruction keeps the source position of the tree node it came from (the C position, `file:line:col`), so a listing
// can show which C line each instruction implements (the CLI's --trace).

import type { Loc } from '@go-go-golems/compiler-toolkit';
import type { BlockType, FuncType, Instr, ValType, WasmModule } from '@go-go-golems/ctk-mid';
import { G_JTOK, SJLJ_GLOBALS } from './lower.ts';
import type { Sym } from './tast.ts';
import type { Node } from './wir.ts';

// CTK-015 phase 3: codegen.ts, which produced these trees, is gone (lower.ts lowers C to mid). wir.ts, emit.ts and
// encode.ts stay until phase 2 says whether its structurizer takes them over as its emitter; the output types of
// codegen.ts moved here unchanged.

export interface FuncOut {
  name: string;
  sym: Sym;
  index: number;
  type: number;
  params: ValType[];
  results: ValType[];
  /** the declared locals after the parameters */
  locals: ValType[];
  root: Node;
  /** the scheme the body was compiled with */
  cfg: boolean;
  /** the local holding the caller's stack pointer, when the function has a frame */
  frameLocal: number | null;
}

export interface ImportOut {
  module: string;
  name: string;
  type: number;
  sym: Sym;
}

export interface ModuleOut {
  types: FuncType[];
  imports: ImportOut[];
  funcs: FuncOut[];
  /** function indices in table slots 1… (slot 0 is null) */
  table: number[];
  /** some function calls through a pointer: the module needs a table even when nothing is in it */
  indirect: boolean;
  /** active data segments */
  data: { offset: number; bytes: Uint8Array }[];
  stackTop: number;
  dataEnd: number;
  pages: number;
  exports: { name: string; func: number }[];
  /** C names of the function index space */
  names: string[];
  /** symbol addresses, for listings */
  addresses: Map<Sym, number>;
  /** the module uses setjmp or longjmp: it has their globals (G_JTOK…) */
  sjlj: boolean;
}


export interface EmittedFunc {
  name: string;
  body: Instr[];
  /** the source position of each instruction of body (null for structure the tree did not place) */
  locs: (Loc | null)[];
}

/** the position a node came from: its own, or (for a node a pass rebuilt) its origin's */
export function locOf(v: Node): Loc | null {
  const seen = new Set<Node>();
  let cur: Node | undefined = v;
  while (cur && !seen.has(cur)) {
    if (cur.loc) return cur.loc;
    seen.add(cur);
    cur = (cur as unknown as { _origin: Node[] })._origin?.[0];
  }
  return null;
}

const MEM = /^[if](32|64)\.(load|store)/;

export function emitFunc(f: FuncOut, frameLocal: number | null): EmittedFunc {
  const body: Instr[] = [];
  const locs: (Loc | null)[] = [];
  const labels: number[] = [];
  const put = (ins: Instr, v: Node | null) => {
    body.push(ins);
    locs.push(v ? locOf(v) : null);
  };
  const depth = (label: number, v: Node): number => {
    const i = labels.lastIndexOf(label);
    if (i < 0) throw new Error(`internal: branch to label ${label}, which is not open (${v.kind} in ${f.name})`);
    return labels.length - 1 - i;
  };
  const bt = (t: string): BlockType => (t ? (t as ValType) : null);
  const walk = (v: Node): void => {
    const a = v.attrs as Record<string, any>;
    const k = v.kind as string;
    switch (k) {
      case 'seq':
        for (const c of v.args) walk(c);
        return;
      case 'nop':
        return;
      case 'blk':
      case 'loop':
        put({ op: k === 'blk' ? 'block' : 'loop', bt: bt(a.type) }, v);
        labels.push(a.label);
        for (const c of v.args) walk(c);
        labels.pop();
        put({ op: 'end' }, v);
        return;
      case 'if': {
        walk(v.args[0]);
        put({ op: 'if', bt: bt(a.type) }, v);
        labels.push(a.label);
        walk(v.args[1]);
        if (v.args[2].args.length || v.args[2].kind !== 'seq') {
          put({ op: 'else' }, v);
          walk(v.args[2]);
        }
        labels.pop();
        put({ op: 'end' }, v);
        return;
      }
      case 'br':
        put({ op: 'br', x: depth(a.label, v) }, v);
        return;
      case 'br_if':
        walk(v.args[0]);
        put({ op: 'br_if', x: depth(a.label, v) }, v);
        return;
      case 'br_table':
        walk(v.args[0]);
        put({ op: 'br_table', labels: (a.labels as number[]).map(l => depth(l, v)), x: depth(a.dflt, v) }, v);
        return;
      case 'return':
        for (const c of v.args) walk(c);
        if (frameLocal !== null) {
          // the epilogue: give the frame back before leaving (the result, if any, stays on the stack)
          put({ op: 'local.get', x: frameLocal }, v);
          put({ op: 'global.set', x: 0 }, v);
        }
        put({ op: 'return' }, v);
        return;
    }
    for (const c of v.args) walk(c);
    if (k === 'i32.const' || k === 'i64.const') put({ op: k, value: a.value }, v);
    else if (k === 'f32.const' || k === 'f64.const') put({ op: k, value: a.bits }, v);
    else if (k === 'local.get' || k === 'local.set' || k === 'local.tee') put({ op: k, x: a.local }, v);
    else if (k === 'global.get' || k === 'global.set') put({ op: k, x: a.global }, v);
    else if (k === 'call' || k === 'call_indirect') {
      put(k === 'call' ? { op: k, x: a.func } : { op: k, x: a.type, y: 0 }, v);
      // a call that may return while a longjmp unwinds: then the target token is set, and the function leaves for its
      // unwinding pad (codegen.ts, "setjmp and longjmp")
      if (typeof a.unwind === 'number') {
        put({ op: 'global.get', x: G_JTOK }, v);
        put({ op: 'br_if', x: depth(a.unwind, v) }, v);
      }
    }
    else if (MEM.test(k)) put({ op: k, align: a.align, offset: a.offset }, v);
    else put({ op: k }, v);
  };
  walk(f.root);
  // `local.set x` then `local.get x` is `local.tee x` (one instruction instead of two, the same stack and locals)
  const outB: Instr[] = [];
  const outL: (Loc | null)[] = [];
  for (let i = 0; i < body.length; i++) {
    const ins = body[i];
    const next = body[i + 1];
    if (ins.op === 'local.set' && next && next.op === 'local.get' && next.x === ins.x) {
      outB.push({ op: 'local.tee', x: ins.x });
      outL.push(locs[i]);
      i++;
    } else {
      outB.push(ins);
      outL.push(locs[i]);
    }
  }
  return { name: f.name, body: outB, locs: outL };
}

/** the whole module as apps/wasm's WasmModule, ready to validate, run or encode */
export function emitModule(m: ModuleOut): { module: WasmModule; funcs: EmittedFunc[] } {
  const emitted = m.funcs.map(f => emitFunc(f, f.frameLocal));
  const module: WasmModule = {
    types: m.types,
    imports: m.imports.map(i => ({ module: i.module, name: i.name, desc: { kind: 'func' as const, type: i.type } })),
    funcs: m.funcs.map(f => f.type),
    tables: m.table.length || m.indirect ? [{ elem: 'funcref', limits: { min: m.table.length + 1, max: m.table.length + 1 } }] : [],
    mems: [{ limits: { min: m.pages } }],
    // global 0 is __stack_pointer; global 1, __heap_base, is where a heap may start (the top of the stack), as wasm-ld
    globals: [
      { type: { type: 'i32', mutable: true }, init: [{ op: 'i32.const', value: m.stackTop }] },
      { type: { type: 'i32', mutable: false }, init: [{ op: 'i32.const', value: m.stackTop }] },
      // setjmp/longjmp's state (codegen.ts), only in a module that uses them: G_JTOK and the four after it
      ...(m.sjlj ? Array.from({ length: SJLJ_GLOBALS }, () => ({ type: { type: 'i32' as const, mutable: true }, init: [{ op: 'i32.const' as const, value: 0 }] })) : []),
    ],
    exports: [
      { name: 'memory', kind: 'memory', index: 0 },
      { name: '__heap_base', kind: 'global', index: 1 },
      ...m.exports.map(e => ({ name: e.name, kind: 'func' as const, index: e.func })),
    ],
    start: null,
    elems: m.table.length
      ? [{ type: 'funcref', mode: 'active', table: 0, offset: [{ op: 'i32.const', value: 1 }], init: m.table.map(fi => [{ op: 'ref.func', x: fi }]) }]
      : [],
    dataCount: null,
    codes: m.funcs.map((f, i) => ({ type: f.type, locals: f.locals, body: emitted[i].body })),
    datas: m.data.map(d => ({ mode: 'active' as const, memory: 0, offset: [{ op: 'i32.const', value: d.offset }], bytes: d.bytes })),
    names: new Map(m.names.map((n, i) => [i, n] as const)),
    customs: [],
  };
  return { module, funcs: emitted };
}
