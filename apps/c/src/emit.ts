// emit.ts — ctk-c's functions and module as apps/wasm's WasmModule: each function's tree through apps/wasm's tree
// emitter (labels to depths), with the two things ctk-c's tree scheme adds there: after a call that may unwind
// (codegen.ts, "setjmp and longjmp"), `global.get $jtok; br_if unwind`, a branch to the function's unwinding pad; and
// before each return of a function with a frame, the frame given back.

import { emitTree } from '@go-go-golems/ctk-wasm';
import type { EmittedFunc } from '@go-go-golems/ctk-wasm';
import type { WasmModule } from '@go-go-golems/ctk-mid';
import { G_JTOK, SJLJ_GLOBALS } from './codegen.ts';
import type { FuncOut, ModuleOut } from './codegen.ts';

export function emitFunc(f: FuncOut, frameLocal: number | null): EmittedFunc {
  return emitTree(f.name, f.root, {
    // a call that may return while a longjmp unwinds: then the target token is set, and the function leaves for its
    // unwinding pad
    afterCall: (v, depth) => (typeof v.attrs.unwind === 'number' ? [{ op: 'global.get', x: G_JTOK }, { op: 'br_if', x: depth(v.attrs.unwind) }] : []),
    // the epilogue: give the frame back before leaving (the result, if any, stays on the stack)
    beforeReturn: () => (frameLocal !== null ? [{ op: 'local.get', x: frameLocal }, { op: 'global.set', x: 0 }] : []),
  });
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
