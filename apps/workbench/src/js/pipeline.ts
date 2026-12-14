import { graphSnapshot } from '@go-go-golems/ctk-workbench';
// The picker follows source functions. A direct entry contains the body when
// present. Its #call entry then only unpacks the uniform arguments.
import { tk } from '@go-go-golems/compiler-toolkit';
import { callName, directName } from '@go-go-golems/ctk-js/pipeline';
import type { inspection } from './experiment.ts';
import { midStrategy, optimizeMid } from '@go-go-golems/ctk-mid';
import { identify, printFunction, Tracer } from '@go-go-golems/ctk-workbench/trace';
import type { CompileSpec, CompileTrace, FnStep, IRSnapshot, OutputResult, Stage } from '@go-go-golems/ctk-workbench';
import { backends } from '../backends.ts';
import { assemblyIndex, instructionOrigins } from '../assembly.ts';
import type { NativeTarget } from './targets.ts';

type Progress = (note: string) => void;


function step(ir: IRSnapshot, stage: string): FnStep {
  return { seq: 0, group: ir.ir, stage, changed: true, ir };
}

export function prepare(session: ReturnType<typeof inspection>, functions: string[], positions: Map<string, string>, spec: CompileSpec, progress: Progress) {
  const { graph } = session;
  const locate = (key: string) => positions.get(key);
  const stages: Stage[] = [];
  function stage<T>(name: string, work: () => T) {
    progress(name);
    const start = performance.now();
    const result = work();
    stages.push({ name, group: 'js', ms: performance.now() - start, runs: 1 });
    return result;
  }
  const training = spec.options.train === true ? 'record' : undefined;
  const reuse = graph.get('training') === training;
  if (!reuse) {
    session.resetTraining();
    graph.set('training', training);
  }
  if (training) stage(reuse ? 'reuse profile' : 'record profile', () => graph.get('profile'));
  stage('specialize', () => graph.get('specialized'));
  const { trace: typedTrace, experiment } = session.optimize(spec.options);
  stages.push(...typedTrace.stages);
  const p = stage('lower', () => graph.get('linked'));
  const names = new Set(p.names);
  const bodies = new Map<string, string>();
  const front: Record<string, FnStep[]> = Object.create(null);
  for (const id of functions) {
    const typed = p.tjs.fns.find(f => f.name === id);
    if (!typed) {
      const reason = p.rejected.get(id) ?? 'no typed body';
      front[id] = [{ seq: 0, group: 'tjs', stage: 'Stopped before native code · ' + reason, changed: false }];
      continue;
    }
    const steps = front[id] = typedTrace.functions[id] ?? [step(printFunction(typed, 'tjs', locate, true), 'speculate')];
    // The enclosing graph node owns the trace's initial snapshot.
    if (steps[0]?.stage === 'optimized' || steps[0]?.stage === 'input') steps[0].stage = 'speculate';
    const body = names.has(directName(id)) ? directName(id) : callName(id);
    const mid = p.ir.fns.find(f => f.name === body);
    if (!mid) {
      steps.push({ seq: 1, group: 'mid', stage: 'No separate native body', changed: false });
      continue;
    }
    bodies.set(id, body);
    steps.push(step(printFunction(mid, 'mid', locate, true), 'lower'));
  }
  const traceNames = [...bodies.values()];
  const sourceName = new Map([...bodies].map(([fn, body]) => [body, fn]));
  // The graph no longer retains this program. We own the only Mid copy
  // until target selection, which always receives a clone.
  graph.invalidate('linked');
  const ir = p.ir;
  if (spec.optimize !== false) {
    progress('optimizing Mid');
    const tracer = new Tracer(traceNames, () => 'mid', () => 'mid', locate, true);
    const strategy = midStrategy('workbench');
    const disabled = spec.options.disabled;
    const slots = [...strategy.steps()];
    for (const s of slots) {
      if (Array.isArray(disabled) && disabled.includes('mid/' + s.slot)) strategy.disable(s.slot);
    }
    const budget = spec.options.midMaxCallee;
    if (typeof budget === 'number') strategy.configure({ maxCallee: budget });
    const visits = new Map<string, { runs: number; changes: number }>();
    const occurrence = new Map<number, string>();
    let cursor = 0;
    // A Mid observation follows its pass. Match only the newly recorded steps for
    // that invocation. An absent conditional cleanup has no function boundary.
    tk.instrument(tracer.instruments(), () => optimizeMid(ir, {}, strategy, e => {
      if (e.status !== 'executed') return;
      const v = visits.get(e.slot) ?? { runs: 0, changes: 0 };
      v.runs++;
      if (e.changed) v.changes++;
      visits.set(e.slot, v);
      while (cursor < tracer.trace.steps.length) {
        const s = tracer.trace.steps[cursor++];
        if (s.pass === e.name && (e.fn === undefined || e.fn === s.fn)) occurrence.set(s.seq, 'mid/' + e.slot);
      }
    }));
    for (const s of strategy.steps()) {
      const v = visits.get(s.slot);
      const help = s.help();
      const controls = s.region === 'inline' ? strategy.controls().map(c => ({ ...c, name: 'midMaxCallee' })) : undefined;
      experiment.passes.push({
        id: 'mid/' + s.slot, name: 'Mid · ' + s.name, controls,
        status: !s.enabled ? 'disabled' : v ? 'executed' : 'skipped',
        changed: v && v.changes > 0,
        help: { ...help, detail: [s.slot, s.whenChanged && 'Requires a change at ' + s.whenChanged,
          `${v?.runs ?? 0} executions, ${v?.changes ?? 0} changed`].filter(Boolean).join(' · ') },
      });
    }
    const optimized = tracer.result();
    stages.push(...optimized.stages);
    for (const [id, body] of bodies) {
      for (const s of optimized.functions[body] ?? []) if (s.stage !== 'input') front[id].push({ ...s, occurrence: occurrence.get(s.seq) });
    }
  }
  // Retain the backend inputs and the snapshots. Each target legalizes its own copy.
  const { module: shell, features, names: fnNames } = p;
  return (target: NativeTarget, note: Progress): OutputResult => {
    note('selecting and allocating ' + target);
    const start = performance.now();
    const copy = ir.clone();
    const tracer = new Tracer(traceNames, () => target, f => f.module === copy ? 'mid' : target, locate, true);
    const origins = instructionOrigins(traceNames);
    type Native = ReturnType<typeof backends.compileMid> | ReturnType<typeof backends.compileRv32>;
    const result = tk.instrument(tracer.instruments(), (): Native => target === 'rv32'
      ? backends.compileRv32(shell, copy, { features })
      : backends.compileMid(shell, copy, { target, features, onInstruction: origins.onInstruction }));
    const backend = tracer.result();
    const trace: CompileTrace = { stages: [...stages, ...backend.stages], functions: Object.create(null) };
    const index = assemblyIndex(result.asm, fnNames);
    for (const [id, steps] of Object.entries(front)) {
      const body = bodies.get(id);
      const tail = body ? backend.functions[body] ?? [] : [];
      if (body && Object.hasOwn(index, body)) index[id] = index[body];
      trace.functions[id] = [...steps, ...tail.filter(s => s.stage !== 'input')].map((s, seq) => ({ ...s, seq }));
    }
    return {
      target, graph: graphSnapshot(graph), text: result.asm, index, trace,
      experiment: { ...experiment, allocations: { ...experiment.allocations, registers: result.stats.flatMap(s => {
        const fn = sourceName.get(s.name);
        if (!fn) return [];
        const stats: Record<string, number> = { values: s.values, ...s.alloc, finalSlots: s.slots };
        if ('frame' in s && typeof s.frame === 'number') stats.frameBytes = s.frame;
        return [{ fn, stats }];
      }) } },
      ms: performance.now() - start + stages.reduce((sum, s) => sum + s.ms, 0),
      ...('inspect' in result ? { binary: result.image, ...result.inspect(index, { traced: f => traceNames.includes(f), identify }) } : { code: origins.code }),
    };
  };
}
