// One worker session per project revision. The page selects a declared stage and
// receives its printed evidence. Run rebuilds the same route in a disposable worker.
import { tk } from '@go-go-golems/compiler-toolkit';
import type { Module, ParamControl, StageGraph } from '@go-go-golems/compiler-toolkit';
import type { Core, Binding, Expr } from '@go-go-golems/ctk-scheme';
import { compiler as scheme } from '@go-go-golems/ctk-scheme';
import { compiler as lisp } from '@go-go-golems/ctk-common-lisp';
import { decode, encode } from '@go-go-golems/ctk-elixir';
import { compiler as elixir, midSession } from '@go-go-golems/ctk-elixir/mid';
import { compile as schedule, describe } from '@go-go-golems/ctk-halide/browser';
import { compile as query, run as search, show } from '@go-go-golems/ctk-minikanren';
import type { Query, Relation } from '@go-go-golems/ctk-minikanren';
import { compile as tix } from '@go-go-golems/ctk-tensor';
import { evaluate } from '@go-go-golems/ctk-tensor/evaluate';
import { tune } from '@go-go-golems/ctk-infer';
import { lower as lowerTactic, tactics } from '@go-go-golems/ctk-infer/tactics';
import type { Problem } from '@go-go-golems/ctk-infer/tactics';
import { instantiate } from '@go-go-golems/ctk-run';
import { wasmBinary } from '@go-go-golems/ctk-backend/wasm';
import { runWebAssembly } from '@go-go-golems/ctk-run/web';
import { graphSnapshot } from '@go-go-golems/ctk-workbench';
import type { CompilerAdapter, CompileSpec, CompileTrace, IRSnapshot, OutputResult } from '@go-go-golems/ctk-workbench';
import { lineage, printFunction } from '@go-go-golems/ctk-workbench/trace';

type Program = { files: Record<string, string>; spec: CompileSpec };
type Options = CompileSpec['options'];

export function display(value: unknown) {
  return JSON.stringify(value, (_, x) => typeof x === 'bigint' ? String(x)
    : x instanceof Map ? [...x.entries()] : x instanceof Set ? [...x] : x, 2);
}

// Show the actual binding and procedure identities. A recursive JSON dump of
// each binding at every use obscures edits and turns a small program into a
// large, mostly repetitive line diff.
function coreText(core: Core): string {
  const ref = (b: Binding) => b.name + '#' + b.id;
  const expr = (e: Expr): string => {
    switch (e.kind) {
      case 'get': return ref(e.binding);
      case 'set': return `(set! ${ref(e.binding)} ${expr(e.value)})`;
      case 'if': return `(if ${expr(e.test)} ${expr(e.yes)} ${expr(e.no)})`;
      case 'begin': return `(begin ${e.items.map(expr).join(' ')})`;
      case 'lambda': return 'closure@' + e.code;
      case 'call': return `(${e.spread ? 'apply ' : ''}${[e.operator, ...e.args].map(expr).join(' ')})`;
      case 'primitive': return `(${[e.name, ...e.args.map(expr)].join(' ')})`;
      case 'literal': return String(e.value);
      case 'constant': return e.tag + ':' + e.value;
      case 'let': {
        const bindings = e.inits.map(x => `(${ref(x.binding)} ${expr(x.value)})`).join(' ');
        return `(${e.recursive ? 'letrec' : 'let'} (${bindings}) ${expr(e.body)})`;
      }
    }
  };
  const rows = ['main = ' + expr(core.main)];
  for (const f of core.procedures) {
    const params = f.params.map(ref).join(' ') + (f.rest ? ' . ' + ref(f.rest) : '');
    rows.push(`@${f.id} ${f.name} (${params})  captures [${Array.from(f.free, ref).join(', ')}]`, '  ' + expr(f.body));
  }
  return rows.join('\n');
}

// Each frontend supplies its own graph. This is the one transport policy for
// output labels, resolved help, choices and counters across all five compilers.
function select<N extends Record<string, unknown>>(graph: StageGraph<N>, options: Options, initial: keyof N & string) {
  const outputs = graph.stages().filter(stage => stage.label !== undefined);
  const route = tk.param('route').choice(Object.fromEntries(outputs.map(stage =>
    [stage.name, { summary: stage.label!, detail: stage.help({ stage: stage.name }).summary }]))).default(initial)
    .doc({ summary: 'Compiler output' });
  const name = route.read(options.route);
  const controls: ParamControl[] = [route.control(name)];
  const snapshots: IRSnapshot[] = [];
  const modules = new Map<string, Module<any>>();
  const text = (fn: string, ir: string, description: string) => {
    snapshots.push({ fn, ir, lines: description.split('\n').map(text => ({ text })), blocks: [] });
  };
  const module = (ir: string, m: Module<any>) => {
    modules.set(ir, m);
    for (const fn of m.fns) snapshots.push(printFunction(fn, ir, s => s, true));
  };
  function finish(engine: string, run: () => unknown) {
    return { engine, run, controls, snapshots, modules, graph: graphSnapshot(graph), name };
  }
  return { name, controls, module, modules, text, snapshots, finish };
}

function compile({ files, spec }: Program) {
  const file = spec.sources[0];
  if (!Object.hasOwn(files, file)) throw Error('Missing project source ' + file);
  const source = files[file];
  const options = spec.options;
  switch (options.language) {
    case 'scheme': {
      const g = scheme(source, { file });
      const view = select(g, options, 'direct');
      const app = g.get(view.name === 'checked' ? 'checked' : 'direct');
      view.text('Core', 'expanded', coreText(g.get('expanded')));
      if (view.name === 'checked') {
        for (const stage of ['L0', 'L1', 'L2', 'L3'] as const) view.text('Core', stage, coreText(g.get(stage).core));
      }
      view.module('mid', app.program.ir);
      return view.finish('Scheme · Mid interpreter', () => app.run());
    }
    case 'common-lisp': {
      const g = lisp(source, { file });
      const view = select(g, options, 'mid');
      const app = g.get('mid');
      view.text('Layout', 'layout', display(g.get('layout')));
      view.module('mid', app.program.ir);
      return view.finish('Common Lisp · Mid interpreter', () => {
        const vm = instantiate(app.program);
        const results = vm.invoke('run', app.encode());
        return app.decode(results, vm.mem0().dv);
      });
    }
    case 'elixir': {
      const g = elixir(JSON.parse(source));
      const view = select(g, options, 'ex');
      const specialize = tk.param('specialize').boolean().default(true)
        .doc(g.stages().get('specialize').help());
      const enabled = specialize.read(options.specialize);
      view.controls.push(specialize.control(enabled));
      g.set('specialize', enabled);
      const ex = g.get('ex');
      view.modules.set('ex', ex.module);
      const { entry, args } = JSON.parse(files['call.json']);
      const terms = (args as Parameters<typeof decode>[0][]).map(decode);
      for (const id of ex.exported) {
        const s = ex.snapshots(id);
        view.snapshots.push(s.decisions, s.ex);
      }
      if (view.name === 'ex') return view.finish('Elixir · Ex evaluator', () => encode(ex.run(entry, ...terms)));
      const mid = g.get('mid');
      view.module('mid', mid.program.ir);
      return view.finish('Elixir · Mid interpreter', () => {
        const vm = midSession(mid);
        const value = encode(vm.run(entry, ...terms));
        return { value, statistics: vm.statistics(), eliminated: mid.eliminated };
      });
    }
    case 'halide': {
      const { shape, schedule: placement, kernel, pixels } = JSON.parse(source);
      if (!Array.isArray(pixels) || !pixels.every(x => Number.isInteger(x) && x >= 0 && x <= 255))
        throw Error('Supply one byte per input pixel.');
      const g = schedule(shape, placement, kernel);
      const view = select(g, options, 'direct');
      const plan = g.get('plan');
      const { x0, x1, y0, y1 } = plan.bounds.input;
      if (pixels.length !== (x1 - x0) * (y1 - y0)) throw Error('Include the entire input region, including the halo.');
      const summary = { loops: describe(plan), input: plan.bounds.input, rows: plan.liveRows, scratchBytes: plan.scratchBytes };
      view.text('Schedule', 'plan', display(summary));
      if (view.name === 'plan') return view.finish('Schedule inspection · no pixel execution', () => summary);
      const input = Uint8Array.from(pixels);
      if (view.name === 'direct') {
        const filter = g.get('direct');
        return view.finish('Serial filter', () => {
          const r = filter(input);
          return { pixels: Array.from(r.output), evaluations: r.evaluations, scratchBytes: r.scratchBytes };
        });
      }
      const program = g.get('mid');
      view.module('mid', program.ir);
      return view.finish('Mid → WebAssembly · WASI', () => {
        const result = runWebAssembly(wasmBinary(program), { stdin: input });
        if (result.code !== 0) throw Error(result.trap ?? 'WASI filter failed');
        const Output = plan.algorithm.output;
        const words = new Output(new Uint8Array(result.stdout).buffer);
        if (words.length !== shape.width * shape.height) throw Error('Incomplete filter output');
        return { pixels: Array.from(words), scratchBytes: plan.scratchBytes };
      });
    }
    case 'minikanren': {
      // The two search bounds are host numbers. Every integer in a term is
      // a logic integer, including table fields and nested pairs.
      const { names, body, relations, limit, maxSteps }: Omit<Query, 'relations'> & {
        relations?: Record<string, Relation>; limit: number; maxSteps: number;
      } = JSON.parse(source, (key, value) => {
        if (typeof value !== 'number' || key === 'limit' || key === 'maxSteps') return value;
        if (!Number.isSafeInteger(value)) throw Error('Use exact JSON integers for numeric terms.');
        return BigInt(value);
      });
      if (![limit, maxSteps].every(n => Number.isSafeInteger(n) && n >= 0)) throw Error('Set finite nonnegative limit and maxSteps.');
      const g = query({ names, body, relations: new Map(Object.entries(relations ?? {})) });
      const view = select(g, options, 'specialized');
      const checked = g.get('checked');
      view.text('Search', 'checked', display(checked));
      const plan = view.name === 'checked' ? checked : g.get('specialized');
      if (view.name !== 'checked') view.text('Search', 'specialized', display(plan));
      return view.finish('Bounded relational search', () => {
        const result = search(plan, { limit, maxSteps });
        return { ...result, answers: result.answers.map(tuple => tuple.map(show)) };
      });
    }
    case 'tix': {
      const { passes, inputs } = JSON.parse(files['run.json']);
      const g = tix(source, { passes }, file).doc({ summary: 'Compile tensor index notation to one CUDA unit.' });
      g.stages().get('optimized').output('Tensor program').doc({ summary: 'Apply the passes named in run.json, then evaluate in binary32.' });
      g.stages().get('cuda').output('CUDA unit').doc({ summary: 'Fuse, tile and print the kernels. Run evaluates the meaning they must match.' });
      const view = select(g, options, 'cuda');
      view.module('tix', g.get('parsed'));
      if (passes.length) view.module('tix · passes', g.get('optimized'));
      if (view.name === 'cuda') {
        const stages = g.get('scheduled');
        for (const stage of ['unfused', 'fused', 'tiled'] as const) view.module('kernels · ' + stage, stages[stage]);
        view.text('CUDA', 'unit', g.get('cuda').source);
      }
      return view.finish('Binary32 evaluation of the tensor program', () => {
        const { shape, data } = evaluate(g.get('fn'), inputs);
        return { shape, data: Array.from(data) };
      });
    }
    case 'tactics': {
      const problem: Problem & { samples: number } = JSON.parse(source);
      const g = tk.graph('matrix product tactics').doc({ summary: 'Generate several kernels for one matrix product and time them here.' })
        .node('problem', () => problem)
        .node('candidates', ['problem'], p => tactics.filter(t => t.supports(p)).map(t => ({ name: t.name, program: lowerTactic(t, p) })));
      g.stages().get('candidates').output('Candidate kernels').doc({ summary: 'One Mid program for each tactic that supports this shape.' });
      const view = select(g, options, 'candidates');
      for (const { name, program } of g.get('candidates')) view.module(name, program.ir);
      return view.finish('Mid → WebAssembly SIMD, timed in this browser', () => {
        try {
          new WebAssembly.Module(Uint8Array.of(0, 97, 115, 109, 1, 0, 0, 0));
        } catch {
          throw Error('This viewer forbids WebAssembly, so the kernels cannot be timed here. Save the file and open it in a browser. The IR of every kernel is still available.');
        }
        const rows = tune(problem, { samples: problem.samples });
        return { winner: rows[0].tactic, timings: rows.map(r => ({ tactic: r.tactic, microseconds: +(r.ms * 1000).toFixed(2), timesSlower: +(r.ms / rows[0].ms).toFixed(2), wasmBytes: r.bytes })) };
      });
    }
    default: throw Error('Choose a supported language project.');
  }
}

export function execute(program: Program) {
  const session = compile(program);
  return { engine: session.engine, route: session.name, result: session.run() };
}

export function languageAdapter(): CompilerAdapter {
  let current: ReturnType<typeof compile> | undefined;
  let input: Program;
  let output: OutputResult | undefined;
  return {
    name: 'Language laboratory',
    targets: [{ id: 'inspect', title: 'Selected output', about: 'Choose a compiler output in Experiment. Run uses a fresh worker.', runs: true, inspect: true }],
    async compile(files, spec, progress) {
      current = output = undefined;
      input = { files, spec };
      const start = performance.now();
      const paths = Object.keys(files);
      const trace: CompileTrace = { stages: [], functions: Object.create(null) };
      try {
        progress('compiling ' + spec.options.language);
        const session = compile(input);
        const sizes = new Map<string, number>();
        for (const ir of session.snapshots) {
          const steps = trace.functions[ir.fn] ??= [];
          steps.push({ stage: ir.ir, seq: steps.length, group: ir.ir, changed: true, ir });
          sizes.set(ir.fn, ir.lines.length);
        }
        current = session;
        const ms = performance.now() - start;
        trace.stages.push({ name: session.name, group: session.graph.name, ms, runs: 1 });
        return { ok: true, graph: session.graph, ms, diagnostics: [], files: paths, trace,
          functions: Array.from(sizes, ([name, size]) => ({ name, size })),
          stats: { lines: paths.reduce((n, path) => n + files[path].split('\n').length, 0) } };
      } catch (error) {
        return { ok: false, ms: performance.now() - start, diagnostics: [{ severity: 'error', message: String(error) }],
          files: paths, trace, functions: [], stats: { lines: 0 } };
      }
    },
    async output(target) {
      if (!current || target !== 'inspect') throw Error('Compile the selected project first.');
      if (output) return output;
      const start = performance.now();
      const index: Record<string, number> = Object.create(null);
      const lines = [current.engine, 'Output ' + current.name];
      for (const snapshot of current.snapshots) {
        index[snapshot.fn] = lines.length;
        lines.push(snapshot.fn + ' · ' + snapshot.ir, ...snapshot.lines.map(l => l.text));
      }
      return output = {
        target, index, text: lines.join('\n'), ms: performance.now() - start,
        trace: { stages: [], functions: {} }, program: input,
        experiment: { controls: current.controls, passes: [] },
      };
    },
    async file(path) { return Object.hasOwn(input.files, path) ? input.files[path] : null; },
    async lineage(ir, fn, ref) {
      const m = current?.modules.get(ir);
      if (!m) throw Error('Select a value in a generated module to trace its origins.');
      return lineage(m, ir, fn, ref);
    },
  };
}
