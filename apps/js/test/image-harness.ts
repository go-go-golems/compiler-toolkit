// image-harness.ts — a runtime module with a program's image (CTK-JS-003), for tests of rtq builtins that use strings and
// image objects: build the module, lower the runtime into it, then finish the image (its data segments, the allocation
// space after it) and the module. Engines: mid's interpreter and WebAssembly in this process.

import { tk } from '@go-go-golems/compiler-toolkit';
import { emitModule, encode } from '@go-go-golems/ctk-backend/wasm';
import type { ModuleOf } from '@go-go-golems/compiler-toolkit';
import type { MidIR, WasmModule } from '@go-go-golems/ctk-mid';
import { GLOBAL, HeapView, Image, runtimeImage, PAGE, RuntimeModule, compileRtq, interpreterContext, runtimeSources } from '../src/index.ts';

export interface ImageModule {
  m: RuntimeModule;
  image: Image;
  ir: ModuleOf<MidIR>;
  shell: WasmModule;
  names: string[];
}

/** the runtime (and `extra` rtq sources) lowered into a module with an image; `define` adds probes before it finishes */
export function imageModule(extra: { file: string; source: string }[] = [], define?: (m: RuntimeModule, image: Image) => void, pages = 64): ImageModule {
  const m = new RuntimeModule(undefined, { pages, maxPages: pages, start: 0 });
  const image = runtimeImage();
  m.image = image;
  // the built-ins' functions: their table index when the runtime defines them (a test module need not call them)
  image.tableIndex = n => (m.has(n) ? m.tableIndex(n) : 0);
  compileRtq([...runtimeSources(), ...extra], m);
  define?.(m, image);
  const { datas, end } = image.finish();
  m.datas.push(...datas);
  m.memory.start = Math.ceil(end / 8) * 8;
  const { ir, shell, names } = m.finish();
  ir.apply(tk.std.verifySSA);
  return { m, image, ir, shell, names };
}

/** a module on an engine: call a function with mid values (BigInts for i64), read and write its memory */
export interface Running {
  call(fn: string, args: unknown[]): unknown;
  heap(): HeapView;
  global(i: number): unknown;
  setGlobal(i: number, v: unknown): void;
}

/** make host objects (HeapView's strings, numbers) in the module's heap, at its allocation pointer, which moves past them */
export function place<T>(r: Running, make: (h: HeapView) => T): T {
  const top = r.global(GLOBAL.top) as number;
  const h = r.heap().useSpace(top, r.global(GLOBAL.limit) as number);
  const out = make(h);
  r.setGlobal(GLOBAL.top, Math.ceil(h.next / 8) * 8);
  return out;
}

export function onInterpreter(x: ImageModule): Running {
  const ctx = interpreterContext(x.ir, x.names, x.m);
  return {
    call: (fn, args) => (x.ir.run(fn, args, ctx) as unknown[])[0],
    heap: () => new HeapView(ctx.dv),
    global: i => ctx.globals[i].value,
    setGlobal: (i, v) => void (ctx.globals[i].value = v as number),
  };
}

export function onWasm(x: ImageModule): Running {
  const W = (globalThis as unknown as { WebAssembly: { Module: new (b: Uint8Array) => object; Instance: new (m: object) => { exports: Record<string, any> } } }).WebAssembly;
  const shell = { ...x.shell, exports: [...x.shell.exports, ...Object.values(GLOBAL).filter(g => g !== GLOBAL.abort).map(g => ({ name: `g${g}`, kind: 'global' as const, index: g }))] };
  const exports = new W.Instance(new W.Module(encode(emitModule(shell as WasmModule, x.ir.clone()).module))).exports;
  return {
    call: (fn, args) => exports[fn](...args),
    heap: () => new HeapView(new DataView(exports.memory.buffer)),
    global: i => (i === GLOBAL.abort ? exports.abort : exports[`g${i}`]).value,
    setGlobal: (i, v) => void ((i === GLOBAL.abort ? exports.abort : exports[`g${i}`]).value = v),
  };
}

export { PAGE };
