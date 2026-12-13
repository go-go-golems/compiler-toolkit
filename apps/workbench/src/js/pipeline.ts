// The picker follows source functions. A direct entry contains the body when
// present. Its #call entry then only unpacks the uniform arguments.
import { tk } from '@go-go-golems/compiler-toolkit';
import { compileWhole, recordProfile, callName, directName } from '@go-go-golems/ctk-js/pipeline';
import type { Translation } from '@go-go-golems/ctk-js/browser';
import { optimizeMid, WASM3 } from '@go-go-golems/ctk-mid';
import { identify, printFunction, Tracer } from '@go-go-golems/ctk-workbench/trace';
import type { CompileSpec, CompileTrace, FnStep, IRSnapshot, OutputResult, Stage } from '@go-go-golems/ctk-workbench';
import { backends } from '../backends.ts';
import { assemblyIndex } from '../assembly.ts';
import type { NativeTarget } from './targets.ts';

type Progress = (note: string) => void;
type Ign = Translation['module'];

function step(ir: IRSnapshot, stage: string): FnStep {
  return { seq: 0, group: ir.ir, stage, changed: true, ir };
}

export function prepare(ign: Ign, functions: string[], positions: Map<string, string>, spec: CompileSpec, progress: Progress) {
  const locate = (key: string) => positions.get(key);
  const stages: Stage[] = [];
  function stage<T>(name: string, work: () => T) {
    progress(name);
    const start = performance.now();
    const result = work();
    stages.push({ name, group: 'js', ms: performance.now() - start, runs: 1 });
    return result;
  }
  const profile = spec.options.train === true ? stage('record profile', () => recordProfile(ign)) : undefined;
  const p = stage('speculate and lower', () => compileWhole(ign, { profile }));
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
    const steps = front[id] = [step(printFunction(typed, 'tjs', locate, true), 'speculate')];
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
  if (spec.optimize !== false) {
    progress('optimizing Mid');
    const tracer = new Tracer(traceNames, () => 'mid', () => 'mid', locate, true);
    tk.instrument(tracer.instruments(), () => optimizeMid(p.ir));
    const optimized = tracer.result();
    stages.push(...optimized.stages);
    for (const [id, body] of bodies) {
      for (const s of optimized.functions[body] ?? []) if (s.stage !== 'input') front[id].push(s);
    }
  }
  // Retain the backend inputs and the snapshots. Each target legalizes its own copy.
  const { ir, shell, names: fnNames } = p;
  return (target: NativeTarget, note: Progress): OutputResult => {
    note('selecting and allocating ' + target);
    const start = performance.now();
    const copy = ir.clone();
    const tracer = new Tracer(traceNames, () => target, f => f.module === copy ? 'mid' : target, locate, true);
    type Native = ReturnType<typeof backends.compileMid> | ReturnType<typeof backends.compileRv32>;
    const result = tk.instrument(tracer.instruments(), (): Native => target === 'rv32'
      ? backends.compileRv32(shell, copy, { features: WASM3 })
      : backends.compileMid(shell, copy, { target, features: WASM3 }));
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
      target, text: result.asm, index, trace,
      ms: performance.now() - start + stages.reduce((sum, s) => sum + s.ms, 0),
      ...('inspect' in result ? { binary: result.image, ...result.inspect(index, { traced: f => traceNames.includes(f), identify }) } : {}),
    };
  };
}
