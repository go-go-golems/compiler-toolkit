import { graphSnapshot } from '@go-go-golems/ctk-workbench';
import { tk } from '@go-go-golems/compiler-toolkit';
import { casesFrom, compile, compiler, CompileError, evaluate, observeDecisions, PIPELINES, projectFrom, r0 } from '@go-go-golems/ctk-typed/browser';
import type { Project } from '@go-go-golems/ctk-typed/browser';
import { capturePass, identify, lineage, replayTrace } from '@go-go-golems/ctk-workbench/trace';
import type { CompilerAdapter, CompileSummary, CompileTrace, Decision, Experiment, OutputResult } from '@go-go-golems/ctk-workbench';
import { nativeOutput } from './native.ts';

const pipeline = tk.param('pipeline').choice(Object.fromEntries(
  [...PIPELINES.keys()].filter(name => name !== 'broken').map(name => [name, { summary: name }]),
)).doc({ summary: 'Typed pipeline' });

interface Evidence {
  trace: CompileTrace;
  decisions: Omit<Decision, 'occurrence'>[];
}

function session(project: Project, names: string[]) {
  return compiler<Evidence>(project, r0, {
    inspect: true,
    capture(m, _pass, _index, run) {
      const decisions: Evidence['decisions'] = [];
      const observe = () => observeDecisions(m, ({ value, ...record }) => {
        const loc = value.loc?.where ?? value.trace().rows.find(r => r.ir === 'source')?.how;
        decisions.push({ ...record, fn: value.fn.name, loc, values: [identify(value).id] });
      }, run);
      return { trace: capturePass(m, observe, names, 'typed', s => s), decisions };
    },
  });
}

export type TypedGraph = ReturnType<typeof session>;

function inspect(graph: TypedGraph, name: string, disabled: string[], names: string[]) {
  const plan = PIPELINES.get(name)!.derive(name);
  const occurrences = plan.steps();
  for (const id of disabled) occurrences.get(id).disable();
  const { module, steps, reused } = graph.set('pipeline', plan).get('optimized');
  const trace = steps.length
    ? replayTrace(steps.map(s => ({ slot: s.slot, name: s.pass, trace: s.evidence.trace })), reused)
    : capturePass(module, () => false, names, 'typed', s => s);
  if (!steps.length) {
    trace.stages = [];
    for (const fn of Object.keys(trace.functions)) trace.functions[fn] = trace.functions[fn].slice(0, 1);
  }
  const seen = new Map(steps.map((s, i) => [s.slot, { step: s, i }]));
  const experiment: Experiment = {
    controls: [pipeline.control(name)],
    passes: occurrences.map(step => {
      const { id, pass } = step;
      const item = seen.get(id);
      return {
        id, name: pass.name, help: step.help(),
        status: !item ? 'disabled' : item.i < reused ? 'reused' : 'executed',
        changed: item?.step.changed,
        ms: item && item.i >= reused ? item.step.evidence.trace.stages[0].ms : undefined,
      };
    }),
    decisions: steps.flatMap(s => s.evidence.decisions.map(d => ({ ...d, occurrence: s.slot }))),
  };
  return { trace, experiment };
}

/** One owner in the compiler worker, keyed by the full project and trace selection. */
export function typedAdapter(): CompilerAdapter {
  let current: { key: string; graph: TypedGraph } | undefined;
  let files: Record<string, string> = {};
  let build: (() => OutputResult) | undefined;
  let output: OutputResult | undefined;
  return {
    name: 'ctk-typed',
    targets: [{ id: 'rv32', title: 'RV32', about: 'RV32IMF assembly. Run evaluates Typed source.', runs: true, inspect: true }],
    async compile(input, spec, progress): Promise<CompileSummary> {
      build = output = undefined;
      const start = performance.now();
      files = { ...input };
      const paths = Object.keys(files).sort();
      try {
        progress('reading Typed project');
        const project = projectFrom('typed', files);
        const name = pipeline.read(spec.options.pipeline ?? project.meta.pipeline);
        const disabled = Array.isArray(spec.options.disabled) ? spec.options.disabled : [];
        const key = JSON.stringify([files['project.json'], project.files.map(f => [f.name, files[f.name]]), spec.trace]);
        if (!current || current.key !== key) current = { key, graph: session(project, [...spec.trace]) };
        const { graph } = current;
        const r0 = graph.get('r0');
        progress('running ' + name);
        const { trace, experiment } = inspect(graph, name, disabled, spec.trace);
        build = () => nativeOutput(graph, trace, experiment, files);
        const functions = r0.fns.map(f => ({ name: f.name, size: f.size }));
        return {
          ok: true, graph: graphSnapshot(graph), diagnostics: [], trace, functions, files: paths, ms: performance.now() - start,
          stats: { lines: project.files.reduce((n, f) => n + f.lines, 0), files: project.files.length, functions: functions.length },
        };
      } catch (e) {
        current = undefined;
        const diagnostic = e instanceof CompileError
          ? { file: e.file, line: e.line, col: e.col, message: e.detail }
          : { message: String(e) };
        return {
          ok: false, diagnostics: [{ severity: 'error', ...diagnostic }], trace: { functions: {}, stages: [] },
          functions: [], files: paths, stats: {}, ms: performance.now() - start,
        };
      }
    },
    async output(target, progress) {
      if (!build) throw new Error('Compile Typed source first');
      if (target !== 'rv32') throw new Error('Unknown target ' + target);
      progress('assembling RV32');
      return output ??= build();
    },
    async file(path) { return Object.hasOwn(files, path) ? files[path] : null; },
    async lineage(ir, fn, ref) {
      if (!current || !build) throw new Error('Compile Typed source first');
      const graph = current.graph;
      return lineage(ir === 'rv32' ? graph.get('rv32') : graph.get('optimized').module, ir, fn, ref);
    },
  };
}

/** Run in a disposable worker against the source semantics. One reproducible example per function. */
export function execute(files: Record<string, string>) {
  const project = projectFrom('typed', files);
  const mod = compile(project);
  const results = (project.meta.entries ?? mod.fns.map(f => f.name)).map(name => {
    const [{ args, memory, items }] = casesFrom(mod, name, { count: 1 });
    const r = evaluate(mod, name, args, memory);
    return { name, args, inputs: items, result: r.limit ? 'inconclusive (step limit)' : r.trap || r.result };
  });
  return { engine: 'Typed source evaluator', results };
}
