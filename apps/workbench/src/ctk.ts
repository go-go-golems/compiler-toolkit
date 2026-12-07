// ctk.ts — ctk-c's adapter for the workbench (the compiler half, in the worker): compile a project with ctk-c against
// the packed C library, watching every stage through the compiler's observe hooks (apps/c's compileProgram, mid's
// optimizeMid, ctk-backend's emitters); outputs per target (Wasm, which the page runs, and x86-64, AArch64 and RV32
// assembly to read); the lineage of a value through the toolkit's provenance. Node-free.
//
// The trace keeps, for the functions the project names (all of them for a small program), the IR after every stage
// that changed them, printed by printFunction (below). Watching changes nothing: the output is the same with a trace
// or without one (test/trace.test.ts).

import { CError, compileProgram } from '@go-go-golems/ctk-c';
import type { CompileObserver, MidProgram, SourceFile } from '@go-go-golems/ctk-c';
import type { Fn, Module } from '@go-go-golems/compiler-toolkit';
import { emitModule, encode, instrText } from '@go-go-golems/ctk-backend/wasm';
import type { EmittedWasm } from '@go-go-golems/ctk-backend/wasm';
import type { WasmModule } from '@go-go-golems/ctk-mid';
import type { CompileSpec } from '@go-go-golems/ctk-workbench';
import type { CompileSummary, CompileTrace, CompilerAdapter, Diagnostic, FnStep, IRLine, IRSnapshot, LineageResult, OutputResult, Stage, TargetInfo } from '@go-go-golems/ctk-workbench';
import { browserLibc } from './libc.ts';
import type { BrowserLibc, LibcPack } from './libc.ts';
import { layered, searchFiles } from './vfs.ts';
import type { FileMap } from './vfs.ts';

/** '*' traces every function up to this many; more is too much to keep (name them instead) */
export const TRACE_ALL_MAX = 400;

/** the native backends, loaded when their output is first asked for (a separate chunk in the page) */
export interface NativeBackends {
  compileMid(m: WasmModule, ir: any, opts: { target: 'x64' | 'a64'; observe?: (stage: string, ir: Module<any>) => void }): { asm: string };
  compileRv32(m: WasmModule, ir: any, opts: { observe?: (stage: string, ir: Module<any>) => void }): { asm: string; image: Uint8Array };
}

export const TARGETS: TargetInfo[] = [
  { id: 'wasm', title: 'Wasm', about: 'WebAssembly: the structurizer and the encoder; the page runs it', runs: true },
  { id: 'x64', title: 'x86-64', about: 'x86-64 assembly (System V), GNU syntax: to read', runs: false },
  { id: 'a64', title: 'AArch64', about: 'AArch64 assembly (AAPCS64): to read', runs: false },
  { id: 'rv32', title: 'RV32', about: 'RV32IMFC assembly for the ESP32-P4 (the code image the PicoCalc loads): to read', runs: false },
];

// ------------------------------------------------------------------ printing IR

/** a function of any toolkit IR as lines, with each value's ref and source position, and its blocks */
export function printFunction(fn: Fn<any>, ir: string): IRSnapshot {
  const lines: IRLine[] = [{ text: `fn ${fn.name}(${fn.params.map(p => p.ref).join(', ')}) {` }];
  const blocks: IRSnapshot['blocks'] = [];
  fn.blocks.forEach((b, k) => {
    blocks.push({ name: b.name, line: lines.length, succs: b.succs.map(s => s.name) });
    lines.push({ text: `  ${b.name}:`, block: k });
    for (const v of b.values()) {
      const line: IRLine = { text: `    ${String(v)}`, ref: v.ref, block: k };
      const loc = v.loc;
      if (loc) line.loc = loc.where;
      lines.push(line);
    }
  });
  lines.push({ text: '}' });
  return { fn: fn.name, ir, lines, blocks };
}

const snapshotText = (s: IRSnapshot): string => s.lines.map(l => l.text).join('\n');

// ------------------------------------------------------------------ the tracer

/** records the stages of a compile and the traced functions' IR after each */
export class Tracer {
  declare stages: Map<string, Stage>;
  declare functions: Map<string, FnStep[]>;
  declare last: Map<string, string>;
  declare names: Set<string> | null;
  declare t: number;
  declare seq: number;
  constructor(trace: string[]) {
    this.stages = new Map();
    this.functions = new Map();
    this.last = new Map();
    this.names = trace.includes('*') ? null : new Set(trace);
    this.t = performance.now();
    this.seq = 0;
  }
  traced(name: string): boolean {
    return this.names ? this.names.has(name) : this.functions.size < TRACE_ALL_MAX || this.functions.has(name);
  }
  /** restart the clock (time between compiles, or spent elsewhere, is no stage's) */
  start(): void {
    this.t = performance.now();
  }
  /** a stage has run (on `fn`, or on all of `module`'s functions) */
  event(stage: string, group: string, at: { fn?: Fn<any>; module?: Module<any> }, ir: string): void {
    const ms = performance.now() - this.t;
    const key = `${group}\0${stage}`;
    const s = this.stages.get(key);
    if (s) {
      s.ms += ms;
      s.runs++;
    } else this.stages.set(key, { name: stage, group, ms, runs: 1 });
    if (at.fn) {
      if (this.traced(at.fn.name)) this.snap(at.fn, stage, group, ir);
    } else if (at.module) {
      const present = new Set<string>();
      for (const f of at.module.fns) {
        present.add(f.name);
        if (this.traced(f.name)) this.snap(f, stage, group, ir);
      }
      // a traced function the stage removed (inlined everywhere, then dead)
      for (const [name, steps] of this.functions) {
        if (present.has(name) || steps[steps.length - 1].removed) continue;
        steps.push({ seq: this.seq++, stage, group, changed: true, removed: true });
        this.last.delete(name);
      }
    }
    this.t = performance.now();
  }
  snap(fn: Fn<any>, stage: string, group: string, ir: string): void {
    const snap = printFunction(fn, ir);
    const text = snapshotText(snap);
    const prev = this.last.get(fn.name);
    const changed = text !== prev;
    let steps = this.functions.get(fn.name);
    if (!steps) this.functions.set(fn.name, (steps = []));
    steps.push({ seq: this.seq++, stage, group, changed, ...(changed ? { ir: snap } : {}) });
    this.last.set(fn.name, text);
  }
  result(): CompileTrace {
    return { stages: [...this.stages.values()], functions: Object.fromEntries(this.functions) };
  }
}

/** compileProgram's observe, feeding a tracer */
export function observer(t: Tracer): CompileObserver {
  return (stage, at) => {
    const group = stage === 'preprocess' || stage === 'parse' || stage === 'analyze' ? 'front' : stage === 'libc' || stage === 'link' ? 'link' : stage === 'lower' ? 'lower' : 'mid';
    t.event(stage, group, { fn: at.fn, module: at.fn ? undefined : at.ir }, 'mid');
  };
}

// ------------------------------------------------------------------ the Wasm listing

/** a Wasm module's functions as text, one instruction a line, indented by nesting; and where each function starts */
export function wasmListing(m: WasmModule, funcs: EmittedWasm[], names: string[]): { text: string; index: Record<string, number> } {
  const out: string[] = [];
  const index: Record<string, number> = {};
  const nImports = m.imports.filter(i => i.desc.kind === 'func').length;
  out.push(`;; ${m.funcs.length} functions, ${nImports} imported`);
  for (const im of m.imports) out.push(`(import "${im.module}" "${im.name}" (${im.desc.kind}))`);
  for (const e of m.exports) out.push(`(export "${e.name}" (${e.kind} ${e.index}))`);
  funcs.forEach((f, j) => {
    const i = nImports + j;
    const type = m.types[m.funcs[j]];
    index[f.name] = out.length;
    out.push('');
    out.push(`(func $${f.name} ;; ${i}${names[i] && names[i] !== f.name ? ` ${names[i]}` : ''}`);
    if (type?.params.length) out.push(`  (param ${type.params.join(' ')})`);
    if (type?.results.length) out.push(`  (result ${type.results.join(' ')})`);
    if (f.locals.length) out.push(`  (local ${f.locals.join(' ')})`);
    let depth = 1;
    for (const ins of f.body) {
      if (ins.op === 'end' || ins.op === 'else') depth--;
      out.push(`${'  '.repeat(depth)}${instrText(ins)}`);
      if (ins.op === 'block' || ins.op === 'loop' || ins.op === 'if' || ins.op === 'else') depth++;
    }
    out.push(')');
  });
  return { text: out.join('\n'), index };
}

// ------------------------------------------------------------------ the adapter

/** a CError's position, or the message as it is */
export function diagnostic(e: unknown): Diagnostic {
  if (e instanceof CError) {
    const p = e.pos;
    return p ? { severity: 'error', message: e.msg, file: p.file.replace(/^\//, ''), line: p.line, col: p.col } : { severity: 'error', message: e.msg };
  }
  const err = e as Error;
  return { severity: 'error', message: `internal compiler error: ${err?.message ?? String(e)}${err?.stack ? `\n${err.stack.split('\n').slice(1, 6).join('\n')}` : ''}` };
}

export interface CtkAdapterOptions {
  libc: LibcPack;
  /** the native backends' chunk, loaded on first use */
  native?: () => Promise<NativeBackends>;
}

export interface CtkAdapter extends CompilerAdapter {
  /** the last compile's program (for tests) */
  program(): MidProgram | null;
  libc: BrowserLibc;
}

/** the project paths are absolute in the compile ('/' + path) */
export const toAbs = (p: string): string => '/' + p;

export function ctkAdapter(opts: CtkAdapterOptions): CtkAdapter {
  const libc = browserLibc(opts.libc);
  let program: MidProgram | null = null;
  let traced: string[] = [];
  let read = new Map<string, string>();
  const outputs = new Map<string, OutputResult>();
  const irs = new Map<string, Module<any>>();
  let native: Promise<NativeBackends> | null = null;

  const adapter: CtkAdapter = {
    name: 'ctk-c',
    targets: TARGETS,
    libc,
    program: () => program,
    async compile(files, spec, progress): Promise<CompileSummary> {
      const t0 = performance.now();
      program = null;
      outputs.clear();
      irs.clear();
      traced = spec.trace;
      const tracer = new Tracer(spec.trace);
      const project = new Map(Object.entries(files).map(([p, t]) => [toAbs(p), t]));
      const all: FileMap = layered(project, libc.files);
      const o = spec.options as { hosted?: boolean; wrapv?: boolean; wrapvPointer?: boolean; stackSize?: number };
      const hosted = o.hosted !== false;
      const dirs = [...spec.include.map(toAbs), ...(hosted ? libc.include : libc.include.slice(-1))];
      const inputs: SourceFile[] = [];
      const diagnostics: Diagnostic[] = [];
      for (const s of spec.sources) {
        const text = files[s];
        if (text === undefined) diagnostics.push({ severity: 'error', message: `no file ${s} in the project` });
        else inputs.push({ path: toAbs(s), text });
      }
      if (diagnostics.length) return { ok: false, ms: 0, diagnostics, trace: tracer.result(), functions: [], files: [], stats: {} };
      const watch = observer(tracer);
      let units = 0;
      const seen: CompileObserver = (stage, at) => {
        watch(stage, at);
        if (stage === 'analyze') progress(`${++units}/${inputs.length} ${at.file?.slice(1)}`);
        else if (stage === 'libc' || stage === 'link' || stage === 'lower' || stage === 'dead') progress(stage);
      };
      try {
        tracer.start();
        const r = compileProgram(inputs, {
          resolve: (name, angled, from, next) => searchFiles(all, name, angled, from, next, dirs),
          libc: hosted ? libc : null,
          defines: spec.defines,
          optimize: spec.optimize,
          profile: spec.profile === 'calls' || spec.profile === 'blocks' || spec.profile === 'time' ? spec.profile : undefined,
          wrapv: o.wrapv,
          wrapvPointer: o.wrapvPointer,
          stackSize: o.stackSize,
          observe: seen,
        });
        program = r.program;
        read = r.files;
        irs.set('mid', program.ir as unknown as Module<any>);
        let lines = 0;
        for (const [p, t] of r.files) if (project.has(p)) lines += t.split('\n').length;
        for (const w of r.warnings) diagnostics.push({ severity: 'warning', message: w });
        return {
          ok: true,
          ms: performance.now() - t0,
          diagnostics,
          trace: tracer.result(),
          functions: program.ir.fns.map(f => ({ name: f.name, size: f.size })),
          files: [...r.files.keys()].map(p => p.slice(1)),
          stats: { lines, units: inputs.length, files: r.files.size, functions: program.ir.fns.length },
        } satisfies CompileSummary;
      } catch (e) {
        diagnostics.push(diagnostic(e));
        return { ok: false, ms: performance.now() - t0, diagnostics, trace: tracer.result(), functions: [], files: [], stats: {} };
      }
    },
    async output(target, progress) {
      if (!program) throw new Error('nothing compiled yet');
      const done = outputs.get(target);
      if (done) return done;
      const t0 = performance.now();
      const tracer = new Tracer(traced);
      const p = program;
      const names = (p.ir.meta as { fnNames: string[] }).fnNames;
      let res: OutputResult;
      if (target === 'wasm') {
        progress('wasm: structurizing and encoding');
        tracer.start();
        const ir = p.ir.clone();
        const e = emitModule(p.module, ir, { observe: (stage, fn) => tracer.event(stage, 'wasm', { fn }, 'mid') });
        const binary = encode(e.module);
        tracer.event('encode', 'wasm', {}, 'wasm');
        irs.set('wasm', ir as unknown as Module<any>);
        const { text, index } = wasmListing(e.module, e.funcs, names);
        res = { target, text, binary, trace: tracer.result(), ms: performance.now() - t0, index, ...(p.profile ? { profile: p.profile } : {}) };
      } else if (target === 'x64' || target === 'a64' || target === 'rv32') {
        progress(`${target}: loading the backend`);
        native ??= opts.native ? opts.native() : Promise.reject(new Error('this build has no native backends'));
        const nb = await native;
        progress(`${target}: compiling`);
        tracer.start();
        const ir = p.ir.clone();
        const observe = (stage: string, mod: Module<any>) => {
          tracer.event(stage, target, { module: mod }, mod === (ir as unknown) ? 'mid' : target);
          if (stage === 'select') irs.set(target, mod);
        };
        const out = target === 'rv32' ? nb.compileRv32(p.module, ir, { observe }) : nb.compileMid(p.module, ir, { target, observe });
        tracer.event('allocate+emit', target, {}, target);
        irs.set(`${target}-mid`, ir as unknown as Module<any>);
        const text = out.asm;
        const index: Record<string, number> = {};
        const lines = text.split('\n');
        const sym = new Map<string, string>();
        names.forEach((n, i) => {
          sym.set(`__ctkw_f${i}:`, n);
          sym.set(`f${i}:`, n);
          sym.set(`${n}:`, n);
        });
        lines.forEach((l, k) => {
          const n = sym.get(l.trim());
          if (n && index[n] === undefined) index[n] = k;
        });
        res = { target, text, ...('image' in out ? { binary: (out as { image: Uint8Array }).image } : {}), trace: tracer.result(), ms: performance.now() - t0, index };
      } else throw new Error(`no target ${target}`);
      outputs.set(target, res);
      return res;
    },
    async lineage(ir, fnName, ref) {
      const mod = irs.get(ir);
      if (!mod) throw new Error(`no ${ir} IR kept (compile, or open its output, first)`);
      const fn = mod.fns.find(f => f.name === fnName);
      if (!fn) throw new Error(`${fnName} is not in the ${ir} IR`);
      const v = fn.blocks.flatMap(b => b.values()).find(x => x.ref === ref) ?? fn.params.find(x => x.ref === ref);
      if (!v) throw new Error(`${ref} is not in ${fnName}`);
      return {
        ref,
        fn: fnName,
        text: String(v),
        history: v.history(),
        rows: v.trace().rows.map(r => ({ ir: r.ir, text: r.text, how: r.how })),
        uses: v.uses.map(u => u.ref),
        args: v.args.map(a => a.ref),
      } satisfies LineageResult;
    },
    async file(path) {
      return read.get(toAbs(path)) ?? libc.files.get(toAbs(path)) ?? null;
    },
  };
  return adapter;
}
