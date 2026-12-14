import { graphSnapshot } from '@go-go-golems/ctk-workbench';
// The worker keeps the live Ign graph for inspection. A native request adds the whole-program pipeline to this revision.
import { tk } from '@go-go-golems/compiler-toolkit';
import { compileModules, compileSource, FrontEndError, HostRuntime, jumpTarget, ModuleSession, printInstr, translate, verifyFunction } from '@go-go-golems/ctk-js/browser';
import type { ModulePackage, Program, Translation } from '@go-go-golems/ctk-js/browser';
import { inspection } from './experiment.ts';
import { identify, lineage, Tracer } from '@go-go-golems/ctk-workbench/trace';
import type { CompilerAdapter, CompileSummary, Diagnostic, OutputResult } from '@go-go-golems/ctk-workbench';

import { isSource } from './projects.ts';
import { targets, isNative } from './targets.ts';
import { prepare } from './pipeline.ts';

type Artifact = Program | ModulePackage;

export function execute(artifact: Artifact): unknown {
  if ('program' in artifact) return new ModuleSession(artifact).run();
  return new HostRuntime(translate(artifact).module).main();
}

function position(file: string, text: string, pos: number) {
  const prefix = text.slice(0, pos);
  return { file, line: prefix.split('\n').length, col: pos - prefix.lastIndexOf('\n') };
}

// Offsets restart in every function. A position remains in force until the next marked instruction.
function locations(program: Program, files: Record<string, string>, entry: string) {
  const locations = new Map<string, string>();
  for (const f of program.functions.values()) {
    const file = f.file ?? entry;
    let loc: string | undefined;
    for (const i of f.instrs) {
      const pos = f.positions.get(i.offset);
      if (pos !== undefined) {
        const { line, col } = position(file, files[file], pos);
        loc = `${file}:${line}:${col}`;
      }
      if (loc) locations.set(`${f.id}@${i.offset}`, loc);
    }
  }
  return locations;
}

function listing(artifact: Artifact, positions: Map<string, string>, module: Translation['module']): OutputResult {
  const start = performance.now();
  const program = 'program' in artifact ? artifact.program : artifact;
  const lines: string[] = [];
  const index: Record<string, number> = Object.create(null);
  const notes: NonNullable<OutputResult['notes']> = {};
  // translate gives each Ign value the position of its bytecode
  const code: NonNullable<OutputResult['code']> = {};
  const made = new Map<string, number[]>();
  for (const fn of module.fns) for (const b of fn.blocks) for (const v of b.values()) {
    const at = v.loc?.where;
    if (at === undefined) continue;
    const ids = made.get(at);
    if (ids) ids.push(identify(v).id);
    else made.set(at, [identify(v).id]);
  }
  for (const f of program.functions.values()) {
    index[f.id] = lines.length;
    lines.push(`function ${f.id} · ${f.registerCount} registers`);
    const at = new Map(f.instrs.map((i, k) => [i.offset, lines.length + k]));
    for (const i of f.instrs) {
      const help = `${i.name}(${i.types.join(', ')}) · ${i.implicit} · ${i.size} bytes`;
      notes[lines.length] = { help, loc: positions.get(`${f.id}@${i.offset}`) };
      const values = made.get(`${f.id}@${i.offset}`);
      const to = jumpTarget(i);
      const target = to === null ? undefined : at.get(to);
      code[lines.length] = { ...(values ? { values } : {}), ...(target === undefined ? {} : { target }) };
      lines.push(`  ${i.offset}  ${printInstr(i)}`);
    }
  }
  return {
    target: 'bytecode', text: lines.join('\n'), index, program: artifact, notes, code,
    trace: { stages: [], functions: {} }, ms: performance.now() - start,
  };
}

export function jsAdapter(): CompilerAdapter {
  let compiled: { artifact: Artifact; module: Translation['module']; positions: Map<string, string> } | null = null;
  // Keep exactly one successful single-file revision. A different tracing
  // selection also needs fresh Ign snapshots, even if the text did not change.
  let previous: { entry: string; text: string; mode: unknown; trace: string; summary: CompileSummary; graph: ReturnType<typeof inspection> } | undefined;
  let pipeline: ReturnType<typeof prepare> | undefined;
  let build: ((progress: (note: string) => void) => ReturnType<typeof prepare>) | undefined;
  let sources: Record<string, string> = {};
  return {
    name: 'ctk-js',
    targets,
    async compile(files, spec, progress) {
      pipeline = build = undefined;
      if (spec.options.mode === 'modules') files = Object.fromEntries(Object.entries(files).filter(([name]) => isSource(name)));
      sources = files;
      const start = performance.now();
      const diagnostics: Diagnostic[] = [];
      const entry = spec.sources[0];
      const modules = spec.options.mode === 'modules';
      const traceKey = JSON.stringify(spec.trace);
      const hit = previous;
      if (!modules && hit && compiled && entry === hit.entry && files[entry] === hit.text &&
          hit.mode === spec.options.mode && traceKey === hit.trace) {
        progress('reusing bytecode and Ign');
        const { positions } = compiled;
        build = report => prepare(hit.graph, Object.keys(hit.summary.trace.functions), positions, spec, report);
        return { ...hit.summary, graph: graphSnapshot(hit.graph.graph), ms: performance.now() - start };
      }
      compiled = null;
      previous = undefined;
      let positions = new Map<string, string>();
      const tracer = new Tracer(spec.trace, step => step === 'translate' ? 'ign' : 'front', () => 'ign', where => positions.get(where), true);
      try {
        if (!Object.hasOwn(files, entry)) throw new Error(`Missing entry file ${entry ?? ''}`);
        progress('generating bytecode');
        const stage = <T>(name: string, f: () => T) => tk.instrument(tracer.instruments(), () => tk.stage(name, f));
        const artifact = stage('generate', () => {
          if (modules) return compileModules(entry, files);
          const { program, refused } = compileSource(files[entry], { script: spec.options.mode === 'script' });
          for (const { fn, error } of refused) diagnostics.push({
            severity: 'warning', message: `Refused ${fn} · ${error.what}`, ...position(entry, files[entry], error.pos),
          });
          return program;
        });
        const program = 'program' in artifact ? artifact.program : artifact;
        stage('verify', () => {
          for (const f of program.functions.values()) {
            for (const problem of verifyFunction(f)) diagnostics.push({ severity: 'error', message: `${f.id} · ${problem}` });
          }
        });
        if (!diagnostics.some(d => d.severity === 'error')) {
          progress('translating to Ign');
          positions = locations(program, files, entry);
          const module = stage('translate', () => {
            const { module, skipped } = translate(program);
            for (const { fn, error } of skipped) diagnostics.push({ severity: 'warning', message: `Skipped ${fn} · ${error.message}` });
            return module;
          });
          compiled = { artifact, module, positions };
        }
      } catch (err) {
        const pos = err instanceof FrontEndError ? err.pos : (err as { pos?: number }).pos;
        // compileModules reports a local offset without a filename. Never attribute that to the entry.
        const source = !modules && pos !== undefined ? position(entry, files[entry], pos) : {};
        diagnostics.push({ severity: 'error', message: (err as Error).message, ...source });
      }
      const functions = compiled?.module.fns.map(f => ({ name: f.name, size: f.size })) ?? [];
      const paths = modules ? Object.keys(files) : [entry].filter(Boolean);
      const lines = paths.reduce((n, file) => n + (files[file]?.split('\n').length ?? 0), 0);
      const trace = tracer.result();
      const summary: CompileSummary = {
        ok: !!compiled, diagnostics, functions, files: paths, trace,
        ms: performance.now() - start, stats: { lines, files: paths.length, functions: functions.length },
      };
      if (compiled && !modules) {
        const graph = inspection(compiled.module, Object.keys(trace.functions), positions);
        summary.graph = graphSnapshot(graph.graph);
        previous = { entry, text: files[entry], mode: spec.options.mode, trace: traceKey, summary, graph };
        build = report => prepare(graph, Object.keys(trace.functions), positions, spec, report);
      }
      return summary;
    },
    async output(target, progress) {
      if (!compiled) throw new Error('Compile a program first');
      if (isNative(target)) {
        if (!build) throw new Error('Module projects use Bytecode. Choose a function body or script for native inspection.');
        pipeline ??= build(progress);
        return pipeline(target, progress);
      }
      if (target !== 'bytecode') throw new Error(`Unknown target ${target}`);
      return listing(compiled.artifact, compiled.positions, compiled.module);
    },
    async lineage(ir, fn, ref) {
      if (!compiled || ir !== 'ign') throw new Error('Compile to Ign first');
      const result = lineage(compiled.module, ir, fn, ref);
      for (const row of result.rows) if (row.ir === 'source') row.how = compiled.positions.get(row.how) ?? row.how;
      return result;
    },
    async file(path) {
      return sources[path] ?? null;
    },
  };
}
