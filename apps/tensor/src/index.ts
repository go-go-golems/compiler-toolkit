// index.ts — the Tix compiler as a toolkit stage graph, and the package's API.
//
//   source -> parsed (Tix IR) -> optimized (Tix IR, after the passes) -> scheduled (kernels IR: unfused, fused,
//   tiled, warped) -> schedule (what the emitter reads) -> cuda (the translation unit and its manifest)
//
// `compile(source, options)` returns the graph; `get(stage)` computes a stage and what it needs, once. Changing the
// options (`graph.set('options', …)`) recomputes only the stages after them: the parse is kept.
import { tk } from '@go-go-golems/compiler-toolkit';
import { emitCuda } from './cuda.ts';
import { metaOf, type TixFn, type TixModule } from './ir.ts';
import { parse } from './parser.ts';
import { optimize } from './passes.ts';
import { scheduleOf } from './schedule.ts';
import { schedule, type SchedulePlan } from './strategy.ts';

export interface CompileOptions {
  /** passes by name, in order (passes.ts `passNamed`) */
  passes?: readonly string[];
  /** the function to schedule and lower; default: the first */
  fn?: string;
  /** the schedule: fusion, loops, warps and split, each a rule or a value (strategy.ts); default: every rule */
  plan?: SchedulePlan;
}

export function compile(source: string, options: CompileOptions = {}, file = 'tix') {
  return tk
    .graph('tix')
    .node('source', () => source)
    .node('options', () => options)
    .node('parsed', ['source'], s => parse(s, file))
    .node('optimized', ['parsed', 'options'], (m, o) => optimize(m, o.passes ?? []))
    .node('fn', ['optimized', 'options'], (m, o): TixFn => (o.fn ? m.fn(o.fn) : m.fns[0]))
    .node('scheduled', ['fn', 'options'], (f, o) => schedule(f, o.plan ?? {}))
    .node('schedule', ['scheduled', 'fn'], (s, f) => scheduleOf(s.warped.fn(f.name), f))
    .node('cuda', ['schedule'], s => emitCuda(s));
}
export type Compilation = ReturnType<typeof compile>;

/** The CUDA unit of one function of a module (already optimized), under a schedule plan. */
export function lowerCuda(mod: TixModule, fn: string, plan: SchedulePlan = {}) {
  const f = mod.fn(fn);
  return emitCuda(scheduleOf(schedule(f, plan).warped.fn(f.name), f));
}
export { metaOf, parse, optimize, schedule, scheduleOf, emitCuda };
export type { SchedulePlan, TixFn, TixModule };
