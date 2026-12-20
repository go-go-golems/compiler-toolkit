// lower.ts — a program made able to stop in the middle of its calls and continue from there.
//
// Calls stay calls. A request writes its frame below the guest's memory, sets the global `parked` to the bytes
// written, and returns. After each call that may have stopped, the caller tests `parked`: if it is set, the caller adds
// its own frame and returns too. So a stop leaves every unfinished call as a frame, innermost first, and no native
// stack. For each site one more function continues the caller from after the call (Mid's continueAt); the driver
// (process.ts) enters the innermost frame's, and each caller's with the results when its callee has returned.
//
// A frame is a row of 8-byte lanes: the site's number, a request's arguments, the kept values.
//
// Frames have the lowest pages of memory, and the guest starts above them, at `base`: each of its accesses has that much
// added to its constant offset. The engine adds address and offset without wrapping, so the guest cannot reach below
// its own address 0, and past its end it traps as it did.

import { tk } from '@go-go-golems/compiler-toolkit';
import type { AnyBuilder, AnyValue, Block } from '@go-go-golems/compiler-toolkit';
import { MidControl, appendFunction, constOf, continueAt, accessWidth, removeDeadFunctions, removeUnusedImports, typedParams, verifyMid } from '@go-go-golems/ctk-mid';
import type { MidPlan, MidProgram, ModuleMeta, NumType, WasmModule } from '@go-go-golems/ctk-mid';
import { AREA_PAGES, PAGE } from './plan.ts';
import type { Analysis, Manifest } from './plan.ts';

type V = AnyValue;
export const LANE = 8;
/** how many bytes one call of `memory.set` can carry */
export const CHUNK = 64;

/** what the driver passes and gets for a value: an i32 or an i64, a float as its bits */
export const wordOf = (t: NumType): 'i32' | 'i64' => t === 'i32' || t === 'f32' ? 'i32' : 'i64';
const toWord = (b: AnyBuilder, v: V): V => v.type === 'f32' ? b['i32.reinterpret_f32'](v) : v.type === 'f64' ? b['i64.reinterpret_f64'](v) : v;
const fromWord = (b: AnyBuilder, v: V, t: NumType): V => t === 'f32' ? b['f32.reinterpret_i32'](v) : t === 'f64' ? b['f64.reinterpret_i64'](v) : v;
const ALIGN = { i32: 2, f32: 2, i64: 3, f64: 3 } as const;

/** the bytes of the module's memory before it runs */
export function initialMemory(m: WasmModule, pages: number): Uint8Array {
  const out = new Uint8Array(pages * PAGE);
  for (const d of m.datas) out.set(d.bytes, (d.offset![0].value as number) >>> 0);
  return out;
}

/** A program that can stop, with what a driver needs to run it and to check an image against it. */
export interface Guest {
  readonly program: MidProgram;
  readonly manifest: Manifest;
  /** the guest's memory before it runs */
  readonly memory: Uint8Array;
  /** Physical origin of the guest's logical memory, following private frame storage. */
  readonly base: number;
  /** the program's size in Mid values: input and optimized resumable output */
  readonly values: { before: number; after: number };
}

/** Move the guest's memory up by `base` bytes: what it did at address a, it does at base + a, and traps as before. */
function raise({ module, ir }: MidProgram, base: number): void {
  for (const d of module.datas) d.offset = [{ op: 'i32.const', value: (d.offset![0].value as number) + base }];
  for (const fn of ir.fns)
    for (const v of fn.values() as V[]) {
      if (accessWidth(v) !== undefined) {
        // an offset past 4 GB is past the end of any memory: the largest one traps as well
        v.setAttr('offset', Math.min((v.attrs.offset >>> 0) + base, 2 ** 32 - 1));
      } else if (v.kind === 'memory.fill' || v.kind === 'memory.copy') {
        const b = fn.builder(v) as unknown as AnyBuilder;
        for (const i of v.kind === 'memory.copy' ? [0, 1] : [0]) {
          const at = v.args[i] as V;
          // base + at must not wrap. The byte before it exists exactly when `at` is in the guest's memory or at its end
          b['i32.load8_u'](at, { offset: base - 1, align: 0, volatile: true });
          v.setArg(i, b['i32.add'](at, b['i32.const'](base)));
        }
      }
    }
}

const size = (ir: MidProgram['ir']) => ir.fns.reduce((n, f) => n + f.values().length, 0);
const callResults = (b: AnyBuilder, call: V, types: readonly NumType[]): V[] =>
  types.length < 2 ? types.map(() => call) : types.map((ty, index) => b.proj(call, { index, ty }));

/** Rewrite the analysed program, which this function owns. plan.ts says what it may hold. */
export function lower(program: MidProgram, { manifest, stops }: Analysis, optimize: MidPlan): Guest {
  const { module, ir } = program;
  const meta = ir.meta as ModuleMeta;
  const before = size(ir);

  const base = AREA_PAGES * PAGE;
  const memory = initialMemory(module, manifest.pages);
  raise(program, base);
  const pages = manifest.pages + AREA_PAGES;
  module.mems[0] = { limits: { min: pages, max: pages } };
  const global = module.globals.push({ type: { type: 'i32', mutable: true }, init: [{ op: 'i32.const', value: 0 }] }) - 1;
  if (meta.globals !== undefined) meta.globals[global] = module.globals[global].type;
  const parked = (b: AnyBuilder): V => b['global.get']({ global, ty: 'i32' });
  const park = (b: AnyBuilder, bytes: V) => b['global.set'](bytes, { global });

  // 1. each call that may stop ends its block; `rest` holds what comes after it, with the results as parameters
  const now = new Map<V, V>();
  const current = (v: V): V => now.has(v) ? current(now.get(v)!) : v;
  const rests = stops.map(({ site, call, keep }, number) => {
    const fn = call.fn!;
    const B = call.block as Block<any>;
    const rest = fn.addBlock(`after ${site.name}`, { after: B }) as Block<any>;
    const params = typedParams(fn.builder(rest) as unknown as AnyBuilder, rest, site.takes);
    const following = B.values() as V[];
    for (const v of following.slice(following.indexOf(call) + 1)) v.moveTo(rest);
    const replace = (v: V, by: V) => {
      v.replaceUses(by);
      now.set(v, by);
    };
    if (params.length === 1) replace(call, params[0]);
    else for (const p of [...new Set(call.uses as V[])]) {
      replace(p, params[p.attrs.index]);
      p.erase();
    }
    const b = fn.builder(B) as unknown as AnyBuilder;
    b.at(B);
    const results = fn.meta.results as NumType[];
    const fields = [...(site.kind === 'request' ? call.args as V[] : []), ...keep];
    const bytes = LANE * (1 + fields.length);
    if (bytes > AREA_PAGES * PAGE) throw new Error(`${site.name}: a frame of ${fields.length} values`);
    /** writes the frame at byte `top` of the area and returns to the caller; what it returns is not read */
    const leave = (top: V) => {
      b['i32.store'](top, b['i32.const'](number), { offset: 0, align: 2 });
      fields.forEach((v, i) => {
        const x = current(v);
        b[`${x.type}.store`](top, x, { offset: LANE * (i + 1), align: ALIGN[x.type as NumType] });
      });
      park(b, b['i32.add'](top, b['i32.const'](bytes)));
      b.ret(...results.map(t => constOf(b, t)));
    };
    if (site.kind === 'request') {
      leave(b['i32.const'](0));
      call.erase();
    } else {
      const c = new MidControl(b);
      c.cold(() => {
        const unwind = c.label('unwind'), fits = c.label('fits'), full = c.label('frames_full');
        b.br(parked(b), unwind.block.to(), rest.to(...callResults(b, call, site.takes)));
        c.bind(unwind);
        const top = parked(b);
        c.branch(b['i32.gt_u'](top, b['i32.const'](base - bytes)), full, fits);
        c.bind(full);
        b.unreachable();
        c.bind(fits);
        leave(top);
      });
    }
    return rest;
  });

  // 2. a function for the rest of each; then the blocks only those reach leave the original functions
  const names = new Set(meta.fnNames);
  function fresh(name: string) {
    while (names.has(name)) name += '$';
    names.add(name);
    return name;
  }
  const continued = stops.map(({ site, keep }, i) => continueAt(module, ir, rests[i], keep.map(current), fresh(`after ${site.name}`)));
  for (const fn of new Set(rests.map(r => r.fn!))) {
    const live = new Set(tk.std.depthFirst(fn).rpo);
    fn.removeBlocks((fn.blocks as Block<any>[]).filter(b => !live.has(b)));
  }

  // 3. what the driver calls, in words
  const index = (fn: string) => meta.fnNames.indexOf(fn);
  const exports: WasmModule['exports'] = [{ name: 'memory', kind: 'memory', index: 0 }];
  const add = (name: string, params: ('i32' | 'i64')[], results: ('i32' | 'i64')[], body: (b: AnyBuilder, args: V[]) => void) => {
    exports.push({ name, kind: 'func', index: appendFunction(module, ir, fresh(name), { params, results }, (b, ...args) => body(b, args)) });
  };
  /** an export that runs `func` and returns the status and its results */
  const enter = (name: string, func: number, params: NumType[], results: NumType[]) =>
    add(name, params.map(wordOf), ['i32', ...results.map(wordOf)], (b, args) => {
      park(b, b['i32.const'](0));
      const call = b.call(...args.map((a, i) => fromWord(b, a, params[i])), { func, ty: results.join() });
      const status = parked(b);
      b.ret(status, ...callResults(b, call, results).map(v => toWord(b, v)));
    });
  for (const e of manifest.entries) enter(`start:${e.name}`, index(e.fn), e.params, e.results);
  stops.forEach(({ site }, i) => {
    const { params, results } = ir.fn(meta.fnNames[continued[i]]).meta;
    enter(`resume:${site.name}`, continued[i], params as NumType[], results as NumType[]);
  });
  if (manifest.globals.length) {
    const words = manifest.globals.map(g => wordOf(g.type));
    add('globals.get', [], words, b => b.ret(...manifest.globals.map(g => toWord(b, b['global.get']({ global: g.index, ty: g.type })))));
    add('globals.set', words, [], (b, args) => {
      manifest.globals.forEach((g, i) => b['global.set'](fromWord(b, args[i], g.type), { global: g.index }));
      b.ret();
    });
  }
  // (to, bytes, eight words): through the frame area, which is free while the guest waits
  if (manifest.pages) add('memory.set', ['i32', 'i32', ...Array<'i64'>(CHUNK / LANE).fill('i64')], [], (b, [to, bytes, ...words]) => {
    const at = b['i32.const'](0);
    words.forEach((w, i) => b['i64.store'](at, w, { offset: LANE * i, align: 3 }));
    b['memory.copy'](b['i32.add'](to, b['i32.const'](base)), at, bytes);
    b.ret();
  });
  module.exports = exports;

  removeUnusedImports(module, ir);
  const valid = tk.seq(tk.std.verifySSA, verifyMid);
  ir.apply(valid);
  optimize.run(ir);
  removeDeadFunctions(module, ir);
  ir.apply(valid);
  return { program, manifest, memory, base, values: { before, after: size(ir) } };
}
