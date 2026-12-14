// A single source revision in the worker. Pass observers freeze IDs and facts
// while values still exist. No compiler objects escape in the experiment.
import type { AnyValue } from '@go-go-golems/compiler-toolkit';
import { jsCompilation, optimizerOptions } from '@go-go-golems/ctk-js/pipeline';
import type { Translation } from '@go-go-golems/ctk-js/browser';
import type { CompileTrace, Decision, Experiment } from '@go-go-golems/ctk-workbench';
import { capturePass, identify, replayTrace } from '@go-go-golems/ctk-workbench/trace';

interface Observation { trace: CompileTrace; decisions: Decision[] }
interface Site { kind: string; fn?: string; loc?: string; count: number }

export function inspection(ign: Translation['module'], names: string[], positions: Map<string, string>) {
  const locate = (where: string) => positions.get(where);
  const wanted = new Set(names);
  const sites = new Map<object | string, Site>();
  const literals = new WeakMap<object, { fn: string; loc?: string }>();
  for (const f of ign.fns) for (const v of f.values() as AnyValue[]) {
    if (v.kind === 'object_literal' || v.kind === 'new_object')
      literals.set(v.attrs, { fn: f.name, loc: v.loc ? locate(v.loc.where) : undefined });
  }
  let decisions: Decision[] = [];
  function record(v: AnyValue, occurrence: string, outcome: string, reason: string, facts?: Decision['facts'], producer?: AnyValue) {
    if (!wanted.has(v.fn.name)) return;
    decisions.push({ fn: v.fn.name, occurrence, outcome, reason, facts,
      loc: v.loc ? locate(v.loc.where) : undefined,
      values: producer ? [identify(v).id, identify(producer).id] : [identify(v).id] });
  }
  const graph = jsCompilation<typeof ign, Observation>(ign, m => m, {
    capture(m, _pass, _i, run) {
      decisions = [];
      const trace = capturePass(m, run, names, 'tjs', locate);
      return { trace, decisions };
    },
    inline(call, callee, bytes, maxCallee, why) {
      record(call, 'tjs.inline', why ? 'Kept call' : 'Inlined', why ?? 'Hot call passed the safety and size checks.', { callee, bytes, maxCallee });
    },
    virtual(object, why) {
      record(object, 'tjs.virtualize', why ? 'Kept object' : 'Virtualized', why ?? 'The speculative region can use fields directly.');
    },
    reuse(load, producer) {
      record(load, 'tjs.eliminate-loads', 'Reused field', 'The known field value is still valid at this load.', undefined, producer);
    },
    allocated(kind, site) {
      const key = site ?? kind;
      const found = sites.get(key);
      if (found) found.count++;
      else sites.set(key, { kind, count: 1, ...(site ? literals.get(site) : {}) });
    },
  });
  function optimize(options: Record<string, unknown>) {
    const settings = optimizerOptions(options);
    const before = graph.runs('experiment');
    if (JSON.stringify(graph.get('settings')) !== JSON.stringify(settings)) graph.set('settings', settings);
    const output = graph.get('experiment');
    const { passes, steps, result } = output;
    const reused = graph.runs('experiment') === before ? steps.length : output.reused;
    const trace = replayTrace(steps.map(s => ({ ...s, trace: s.observation.trace })), reused);
    const trained = graph.get('training') === 'record';
    const experiment: Experiment = {
      trained,
      passes: passes.map(pass => {
        const i = steps.findIndex(s => s.slot === pass.name);
        const step = steps[i];
        return { ...pass, id: pass.name, changed: step?.changed, status: !step ? 'disabled' : i < reused ? 'reused' : 'executed',
          ms: step && i >= reused ? step.observation.trace.stages[0].ms : undefined };
      }),
      decisions: steps.flatMap(s => s.observation.decisions),
      suffixMs: trace.stages.reduce((ms, s) => ms + s.ms, 0),
      allocations: {
        training: trained ? { id: graph.runs('profile'), sites: Array.from(sites.values()) } : undefined,
        objects: result.virtual ? { ...result.virtual, real: Object.fromEntries(result.virtual.real) } : undefined,
      },
    };
    return { trace, experiment };
  }
  return { graph, optimize, resetTraining: () => sites.clear() };
}
