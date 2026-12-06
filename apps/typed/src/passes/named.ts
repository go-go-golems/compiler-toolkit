// named.ts — the passes that run by name, outside the pipelines: sccp, pe, specialize, promote, webs, bcm, dfe. Ports
// of the workbench's (src/typed/sccp.ts, pe.ts, specialize.ts, promote.ts, webs.ts, and passes.ts for bcm and dfe);
// each is described in the file that implements it. What a pass run by name cannot be given (the workbench's
// `params.bindings` and `params.roots`) it reads from the module: bindings as named-spec.ts says, roots from the
// project's entries (`mod.meta.entries`).

import { modulePass, fnPass, type TypedPass } from './pass.ts';
import { sccpFn } from './named-sccp.ts';
import { promoteFn, websFn } from './named-frame.ts';
import { bcmFn } from './named-bcm.ts';
import { bindingsFor, makeVariants, pins, specializeFn, type Binding } from './named-spec.ts';
import { peFn, type PeReport } from './named-pe.ts';
import { callGraph, calledFns } from './named-util.ts';
import type { TypedFn, TypedModule } from '../ir.ts';

export const sccp = fnPass(
  'sccp',
  'sparse conditional constant propagation: a read whose SSA name is constant on the executable edges becomes that constant',
  f => sccpFn(f),
);

/** each host-only function with oneOf inputs gets its variants and dispatch (those `accept` takes); the new functions */
function variantsOf(mod: TypedModule, accept?: (f: TypedFn, bindings: Binding[]) => boolean): TypedFn[] {
  const called = calledFns(mod);
  const made: TypedFn[] = [];
  for (const f of [...mod.fns] as TypedFn[]) {
    const { fixed, choices } = bindingsFor(mod, f, called);
    made.push(...makeVariants(mod, f, fixed, choices, accept && (bs => accept(f, bs))));
  }
  return made;
}

export const specialize = modulePass(
  'specialize',
  'specialization: reads of a bound parameter (the project inputs of a function only the host calls, or mod.meta.bindings) become that constant; a oneOf input gets one copy per value behind a dispatch',
  mod => {
    let changed = variantsOf(mod).length > 0;
    const called = calledFns(mod);
    for (const f of mod.fns as TypedFn[]) if (specializeFn(mod, f, bindingsFor(mod, f, called).fixed)) changed = true;
    return changed;
  },
);

/** what the last `pe` did: each function rebuilt, or why it was left alone */
export const peLog: (PeReport | string)[] = [];

export const pe = modulePass(
  'pe',
  'polyvariant specialization: a bound function is rebuilt over (block, static store) pairs, with static code run and static branches decided',
  mod => {
    peLog.length = 0;
    // a variant only where pe can rebuild it: a copy pe would refuse is code for nothing
    let changed = variantsOf(mod, (f, bs) => typeof peFn(mod, f, bs.filter(pins), { dryRun: true }) !== 'string').length > 0;
    const called = calledFns(mod);
    for (const f of mod.fns as TypedFn[]) {
      // a residual has no static work left: rebuilding it again would only report a change
      if (f.meta.residual) continue;
      const bindings = bindingsFor(mod, f, called).fixed.filter(pins);
      if (!bindings.length) continue;
      const r = peFn(mod, f, bindings);
      peLog.push(r);
      if (typeof r !== 'string') {
        f.meta.residual = r;
        changed = true;
      }
    }
    return changed;
  },
);

export const promote = fnPass(
  'promote',
  'frame-array promotion: frame array cells that are only accessed at constant addresses become locals',
  f => promoteFn(f),
);

export const webs = fnPass(
  'webs',
  'live-range splitting: each web of definitions and uses of a local other than its first gets its own local',
  f => websFn(f),
);

export const bcm = fnPass(
  'bcm',
  'bounds-check merging: checked text addresses on one receiver whose positions differ by constants are checked once for the smallest and once for the largest position',
  f => bcmFn(f),
);

/**
 * Dead-function elimination: functions no call reaches from the program's entries are removed. The entries are the
 * project's (`mod.meta.entries`, the functions the host calls); a program cannot know them from its own text, since an
 * uncalled function may be exactly what the host calls, so without entries nothing is removed (the workbench refuses).
 */
export const dfe = modulePass('dfe', 'dead-function elimination: functions no call reaches from the entries are removed', mod => {
  const roots = (mod.meta.entries as string[] | undefined) ?? [];
  if (!roots.length) return false;
  const callees = callGraph(mod);
  const reached = new Set<string>(roots.filter(r => callees.has(r))),
    todo = [...reached];
  while (todo.length) for (const c of callees.get(todo.pop()!) ?? []) if (!reached.has(c)) (reached.add(c), todo.push(c));
  const dead = mod.fns.map(f => f.name).filter(n => !reached.has(n));
  for (const n of dead) mod.remove(n);
  return dead.length > 0;
});

export const NAMED_PASSES: TypedPass[] = [sccp, pe, specialize, promote, webs, bcm, dfe];
