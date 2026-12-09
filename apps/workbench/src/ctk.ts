// ctk.ts — ctk-c's adapter for the workbench (the compiler half, in the worker): compile a project with ctk-c against
// the packed C library, watching every step through the toolkit's instruments (tk.instrument: ctk-c's stages, mid's
// optimizer passes, the backends' passes, lowerings and stages); outputs per target (Wasm, which the page runs, and
// x86-64, AArch64 and RV32 assembly to read); the lineage of a value through the toolkit's provenance. Node-free.
//
// The trace keeps, for the functions the project names (all of them for a small program), the IR after every step
// that changed them (tk.instruments.trace), printed by printFunction (below), and each step's time. Watching changes
// nothing: the output is the same with a trace or without one (test/trace.test.ts).

import { CError, compileProgram } from '@go-go-golems/ctk-c';
import type { SourceFile } from '@go-go-golems/ctk-c';
import type { MidProgram } from '@go-go-golems/ctk-wasm';
import { tk } from '@go-go-golems/compiler-toolkit';
import type { Fn, Instrument, Module, TraceInstrument } from '@go-go-golems/compiler-toolkit';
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
  compileMid(m: WasmModule, ir: any, opts: { target: 'x64' | 'a64' }): { asm: string };
  compileRv32(m: WasmModule, ir: any, opts: {}): { asm: string; image: Uint8Array };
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

/** where a step of ctk-c's compile belongs: its front end, the link, the lowering, or mid (the optimizer) */
export const compileGroup = (step: string): string =>
  step === 'preprocess' || step === 'parse' || step === 'analyze' ? 'front' : step === 'libc' || step === 'link' ? 'link' : step === 'lower' ? 'lower' : 'mid';

/**
 * The instruments of one compile or one output: the steps' times by group (self time, so they add up to the whole) and
 * the traced functions' IR after each step (tk.instruments.trace). `group` names a step's group; `irOf` labels a
 * function's IR by the module it is in (the lineage's key: 'mid', or a target's id).
 */
export class Tracer {
  declare stages: Map<string, Stage>;
  declare trace: TraceInstrument<IRSnapshot>;
  declare group: (step: string) => string;
  constructor(names: string[], group: (step: string) => string, irOf: (fn: Fn<any>) => string) {
    this.stages = new Map();
    this.group = group;
    const all = names.includes('*');
    const wanted = new Set(names);
    const seen = new Set<string>();
    // '*': every function, up to TRACE_ALL_MAX of them
    const traced = (fn: Fn<any>) => {
      if (!all) return wanted.has(fn.name);
      if (seen.has(fn.name)) return true;
      if (seen.size >= TRACE_ALL_MAX) return false;
      seen.add(fn.name);
      return true;
    };
    this.trace = tk.instruments.trace({ fns: traced, print: fn => printFunction(fn, irOf(fn)), same: (a, b) => snapshotText(a) === snapshotText(b) });
  }
  /** the instruments to compile under */
  instruments(): Instrument[] {
    const timing: Instrument = {
      after: e => {
        const group = this.group(e.name);
        const key = `${group}\0${e.name}`;
        const s = this.stages.get(key);
        if (s) {
          s.ms += e.self;
          s.runs++;
        } else this.stages.set(key, { name: e.name, group, ms: e.self, runs: 1 });
      },
    };
    return [timing, this.trace];
  }
  result(): CompileTrace {
    const functions: Record<string, FnStep[]> = {};
    for (const s of this.trace.steps)
      (functions[s.fn] ??= []).push({
        seq: s.seq,
        stage: s.pass,
        group: this.group(s.pass),
        changed: s.changed,
        ...(s.ir ? { ir: s.ir } : {}),
        ...(s.removed ? { removed: true } : {}),
      });
    return { stages: [...this.stages.values()], functions };
  }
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
      const tracer = new Tracer(spec.trace, compileGroup, () => 'mid');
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
      let units = 0;
      const progressOf: Instrument = {
        after: e => {
          if (e.name === 'analyze') progress(`${++units}/${inputs.length} ${inputs[units - 1]?.path.slice(1)}`);
          else if (e.depth === 0 && (e.name === 'libc' || e.name === 'link' || e.name === 'lower' || e.name === 'dead')) progress(e.name);
        },
      };
      try {
        const r = tk.instrument([...tracer.instruments(), progressOf], () =>
          compileProgram(inputs, {
            resolve: (name, angled, from, next) => searchFiles(all, name, angled, from, next, dirs),
            libc: hosted ? libc : null,
            defines: spec.defines,
            optimize: spec.optimize,
            profile: spec.profile === 'calls' || spec.profile === 'blocks' || spec.profile === 'time' ? spec.profile : undefined,
            wrapv: o.wrapv,
            wrapvPointer: o.wrapvPointer,
            stackSize: o.stackSize,
          }),
        );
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
      const p = program;
      const names = (p.ir.meta as { fnNames: string[] }).fnNames;
      let res: OutputResult;
      if (target === 'wasm') {
        progress('wasm: structurizing and encoding');
        const ir = p.ir.clone();
        const tracer = new Tracer(traced, () => 'wasm', () => 'mid');
        const { e, binary } = tk.instrument(tracer.instruments(), () => {
          const e = emitModule(p.module, ir);
          return { e, binary: tk.stage('encode', () => encode(e.module)) };
        });
        irs.set('wasm', ir as unknown as Module<any>);
        const { text, index } = wasmListing(e.module, e.funcs, names);
        res = { target, text, binary, trace: tracer.result(), ms: performance.now() - t0, index, ...(p.profile ? { profile: p.profile } : {}) };
      } else if (target === 'x64' || target === 'a64' || target === 'rv32') {
        progress(`${target}: loading the backend`);
        native ??= opts.native ? opts.native() : Promise.reject(new Error('this build has no native backends'));
        const nb = await native;
        progress(`${target}: compiling`);
        const ir = p.ir.clone() as unknown as Module<any>;
        const tracer = new Tracer(traced, () => target, fn => (fn.module === ir ? 'mid' : target));
        // the selected machine IR, for the lineage
        const selected: Instrument = { after: e => void (e.kind === 'lowering' && e.result && irs.set(target, e.result as Module<any>)) };
        const out = tk.instrument([...tracer.instruments(), selected], () =>
          target === 'rv32' ? nb.compileRv32(p.module, ir, {}) : nb.compileMid(p.module, ir, { target }),
        );
        irs.set(`${target}-mid`, ir);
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
