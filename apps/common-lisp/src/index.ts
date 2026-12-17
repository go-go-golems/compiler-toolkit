import { tk } from '@go-go-golems/compiler-toolkit';
import { mid, verifyMid } from '@go-go-golems/ctk-mid';
import type { MidProgram } from '@go-go-golems/ctk-mid';
import { upperText } from './world/characters.ts';
import { allocate } from './cons.ts';
import { Atoms, PAGE } from './atoms.ts';
import { resolve } from './resolve.ts';
import { integer, layout } from './forms.ts';
import type { Layout, Source } from './forms.ts';
import { field, lower, word } from './lower.ts';
import type { Target } from './lower.ts';

export type { Definition, Form, Integer, Scalar, Source, Tag } from './forms.ts';

export interface Observation {
  values: bigint[];
  specials: Record<string, bigint>;
}

export interface Compilation {
  program: MidProgram;
  /** Interpret the exported run function's flat results using the program's closed layout. */
  decode(results: readonly unknown[]): Observation;
}

interface Resolved {
  readonly source: Source;
  readonly atoms: Atoms;
}

const planLayout = ({ source }: Resolved) => layout(source);
const layoutHelp = { summary: 'Plan result capacity, special cells, transfer tags and the invocation arena.' };

/** Trusted resolved forms already use raw i64 values. */
export function resolvedCompiler(source: Source) {
  const g = tk.graph('common-lisp-resolved')
    .doc({ summary: 'Compile resolved integer and control forms to the raw calling convention.' })
    .node('source', () => source)
    .node('resolved', ['source'], forms => ({ source: forms, atoms: new Atoms() }))
    .node('layout', ['resolved'], planLayout)
    .node('mid', ['resolved', 'layout'], emit);
  g.stages().get('source').doc({ summary: 'Trusted resolved forms, special initializers and entry name.' });
  g.stages().get('resolved').doc({ summary: 'Pair the resolved program with an empty literal image.' });
  g.stages().get('layout').doc(layoutHelp);
  g.stages().get('mid').output('Raw Mid').doc({ summary: 'Return verified code and a decoder for the count, i64 values and special cells.' });
  return g;
}

/** Each run starts with the declared special bindings. */
export function compile(source: Source): Compilation {
  return resolvedCompiler(source).get('mid');
}

function emit({ source, atoms }: Resolved, plan: Layout): Compilation {
  const { bytes: image, table } = atoms.image(plan.symbolNames);
  const start = PAGE + image.length;
  // Keep the first page for the bounded shadow stack. Literal pairs, text and referenced symbol names follow it.
  const p = mid.program({
    exports: [{ name: 'memory', kind: 'memory', index: 0 }],
    mems: [{ limits: { min: Math.ceil(start / PAGE) } }],
    globals: [{ type: { type: 'i32', mutable: true }, init: [{ op: 'i32.const', value: PAGE }] }],
  });
  if (image.length) p.datas.push({ at: PAGE, bytes: image });
  const cons = plan.heap === undefined ? undefined : p.declare('cl$cons', ['ptr', 'i64', 'i64'], ['i64']);
  if (cons !== undefined) p.define(cons, (b, ctx, car, cdr) => allocate(b, ctx, car, cdr, plan.heap!));
  const targets = new Map<string, Target>();
  for (const fn of source.functions) {
    if (targets.has(fn.name)) throw Error('duplicate function ' + fn.name);
    const index = p.declare('cl$' + fn.name, ['ptr', 'ptr', 'ptr'], ['i32']);
    targets.set(fn.name, { index, arity: fn.params.length });
  }
  const entry = targets.get(source.entry);
  if (!entry) throw Error('unknown entry ' + source.entry);
  for (const fn of source.functions) {
    p.define(targets.get(fn.name)!.index, (b, ctx, argv, out) => lower(fn, targets, plan, cons, { table, start }, b, ctx, argv, out));
  }

  // Only the host observation boundary has a fixed vector. Internal calls return one destination.
  const run = p.declare('run', Array(entry.arity).fill('i64'),
    ['i32', ...Array(plan.capacity + plan.specials.size).fill('i64')]);
  p.exportFunction('run', run);
  p.define(run, (b, ...args) => {
    const fp = b['frame.enter']();
    const slot = (size: number) => b['stack.slot'](fp, { size, align: 8 });
    const ctx = slot(plan.contextBytes);
    const out = slot(plan.resultBytes);
    const argv = args.length ? slot(8 * args.length) : out;
    const zero = b['i32.const'](0);
    b['i32.store'](ctx, zero, field(plan.depth));
    if (plan.heap !== undefined) b['i32.store'](ctx, b['i32.const'](start), field(plan.heap));
    for (const offset of plan.tags.values()) b['i32.store'](ctx, zero, field(offset));
    for (const [name, offset] of plan.specials) {
      b['i64.store'](ctx, b['i64.const'](integer(source.specials[name])), { offset, align: 3 });
    }
    args.forEach((x, i) => b['i64.store'](argv, x, word(i)));
    b.call(ctx, argv, out, { func: entry.index, ty: 'i32' });
    const count = b['i32.load'](out, field(0));
    const payload = Array.from({ length: plan.capacity }, (_, i) =>
      b.select(b['i64.load'](out, word(i + 1)), b['i64.const'](0n), b['i32.gt_u'](count, b['i32.const'](i))));
    const cells = [...plan.specials.values()].map(offset => b['i64.load'](ctx, { offset, align: 3 }));
    b['frame.leave'](fp);
    b.ret(count, ...payload, ...cells);
  });
  const program = p.finish();
  program.ir.meta.stackPointer = 0;
  program.ir.apply(tk.std.verifySSA);
  program.ir.apply(verifyMid);
  return {
    program,
    decode(results) {
      const values = results.slice(1, 1 + Number(results[0])) as bigint[];
      const specials = Object.fromEntries([...plan.specials.keys()].map((name, i) =>
        [name, results[1 + plan.capacity + i] as bigint]));
      return { values, specials };
    },
  };
}

export type { Atom, Pair, Value } from './atoms.ts';

export interface CompilerOptions {
  file?: string;
  entry?: string;
}

/** Source literals, the layout and the host decoder belong to one resolution. */
export function compiler(text: string, { file = '<input>', entry = 'main' }: CompilerOptions = {}) {
  const g = tk.graph('common-lisp')
    .doc({ summary: 'Resolve trusted Common Lisp source and observe all returned values and special cells.' })
    .node('source', () => text)
    .node('file', () => file)
    .node('entry', () => entry)
    .node('resolved', ['source', 'file', 'entry'], (s, f, name) => resolve(s, f, upperText(name)))
    .node('layout', ['resolved'], planLayout)
    .node('raw', ['resolved', 'layout'], emit)
    .node('mid', ['resolved', 'raw'], observe);
  g.stages().get('source').doc({ summary: 'A module of definitions or an expression in the supported source subset.' });
  g.stages().get('file').doc({ summary: 'File name for reader and resolution diagnostics.' });
  g.stages().get('entry').doc({ summary: 'Function name for a module. A final expression supplies its own entry.' });
  g.stages().get('resolved').doc({ summary: 'Resolve lexical variables, transfer targets, symbols and quoted literals together.' });
  g.stages().get('layout').doc(layoutHelp);
  g.stages().get('raw').doc({ summary: 'Emit and verify the program with its fixed-capacity host observation vector.' });
  g.stages().get('mid').output('Common Lisp Mid').doc({ summary: 'Pair the program with argument encoding and decoding for all values and specials.' });
  return g;
}

/** Compile a source module or one expression. Host arguments are signed 63-bit integers. */
export function compileSource(text: string, options: CompilerOptions = {}) {
  return compiler(text, options).get('mid');
}

function observe({ atoms }: Resolved, { program, decode }: Compilation) {
  return {
    program,
    encode: (...args: bigint[]) => args.map(n => atoms.integer(n)),
    decode(results: readonly unknown[], memory?: DataView) {
      const value = atoms.decoder(memory);
      const observation = decode(results);
      return {
        values: observation.values.map(value),
        specials: Object.fromEntries(Object.entries(observation.specials).map(([name, n]) => [name, value(n)])),
      };
    },
  };
}

export { World, LispPackage, LispSymbol, Cell } from './world/world.ts';
export { Heap } from './world/heap.ts';
export type { Word, HeapOptions, HeapStats } from './world/heap.ts';
export type { WordKind, FloatFormat } from './world/heap.ts';
export { Reader, reader } from './world/reader.ts';
export type { Occurrence } from './world/reader.ts';
export { Printer, printer } from './world/printer.ts';
export { Readtable } from './world/readtable.ts';
export type { CaseMode, ReadMacro } from './world/readtable.ts';
export { compileForm, compiler as formCompiler } from './world/resolve.ts';
export { verifyCore } from './world/analyze.ts';
export type { CoreProgram, Binding, Context, Expr, Init, Lambda, Optional, Params } from './world/core.ts';
export { bytecodeCompiler, compileBytecode, verifyBytecode } from './world/bytecode.ts';
export type { Bytecode, Code, Instruction } from './world/bytecode.ts';
export type { Debugger, DebugFrame, DebugRestart, DebugStop } from './world/debugger.ts';
export type { Prompt } from './world/conditions.ts';
export type { Sink, Source as InputSource, ByteFile } from './world/streams.ts';
export { memoryFiles, type FileRequest, type FileSystem } from './world/files.ts';
export { formatCompiler, type FormatPlan } from './world/format-plan.ts';
export type { DispatchControl } from './world/generic-cache.ts';
export type { Image } from './world/image.ts';
export { Session, restore, type CompileEvent } from './world/session.ts';
export type { ExpansionEvent } from './world/expand.ts';
export type { Clock } from './world/calendar.ts';
export type { HostCall, HostFunction } from './world/host-call.ts';
export type { Arity } from './world/primitives.ts';
export type { HostField, ModulePaths, Platform } from './world/platform.ts';
export { CompiledFile } from './world/unit.ts';
export type { ArtifactLimits } from './world/artifact.ts';
export { Repl } from './world/repl.ts';
export { EntryPlan, InstallPlan, onEntry, onInstall } from './world/backend.ts';
export type { Activation, Backend, GroupBackend, Deployment, EntrySelector, Executable, FormGraph, FormStages, Linkage, ProgramEntry, ProgramSource, RegionEvent, Request, SuspendedFrame } from './world/backend.ts';
export { Native, native } from './world/native.ts';
export type { NativeLink } from './world/native.ts';
export type { FrameLayout, FunctionSites, LoopSummary, NativeFlow, NativeFunction, NativePoint, NativeSites, Specialization, Specialize } from './world/native-abi.ts';
export type { Kernel } from './world/kernel.ts';
