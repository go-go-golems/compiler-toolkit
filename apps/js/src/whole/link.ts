import { tk } from '@go-go-golems/compiler-toolkit';
import type { WholeSpeculation } from './plan.ts';
import type { AnyValue, Fn, ModuleOf } from '@go-go-golems/compiler-toolkit';
import { removeDeadFunctions } from '@go-go-golems/ctk-mid';
import type { MidType, ModuleMeta } from '@go-go-golems/ctk-mid';
import type { IgnIR } from '../ir.ts';
import { declaredParams } from '../ir.ts';
import { keepRoots } from '../rtq/gc.ts';
import { expectedProperties } from '../layout.ts';
import { selectIteration } from '../iteration.ts';
import { selectOutput } from '../ssr-output.ts';
import { guardLiteralChains } from '../ssr-dispatch.ts';
import { selectConstruction, selectProps } from '../construction.ts';
import { selectScan } from '../ssr-scan.ts';
import { pruneBuiltins } from '../prune.ts';
import type { Rep } from '../tjs.ts';
import { callName, defineAdapter, directName, jsName, midOf } from './abi.ts';
import { speculateWhole } from './plan.ts';
import { MAX_ENTRIES } from './access-plan.ts';
import type { GuardSite, SsrSelections, WholeOptions, WholeProgram } from './program.ts';
import { forcedOf } from './guards.ts';
import { finishImage, installFeedback, removeDeadBlocks, wholeRuntime } from './runtime.ts';
import { mapCells } from './cells.ts';
import { lowerWholeBody } from './lower.ts';
import { IC_KINDS } from '../ic/context.ts';

type V = AnyValue;
type AnyFn = Fn<any>;

// link.ts — a whole program compiled (CTK-JS-003 design-doc/01 §5.9): every function of the program through tjs to mid,
// the rtq runtime, the image (strings, the built-in objects, the shared function infos), the function table and a WASI
// entry, in one module that runs with no interpreter beside it, on mid's interpreter, WebAssembly or native code, and
// prints through WASI's fd_write.
//
// Every function has one version, the generic one, with the uniform signature (closure, receiver, newTarget, argc,
// argv) → tagged (`<name>#call`, design-doc/01 §5.6.4): every call goes through the function table, the arguments on
// the root stack. A function whose ops this ticket does not compile (arrays, classes, iterators…: CTK-JS-004 and later)
// is refused: its closures call a stub that aborts, and the report names the op.

/** the runtime's miss handlers (runtime/ics.rtq) and CopyDoubleBox (a tagged load's copy of a Double field's box, in a
 * cold block), never inlined */
const IC_MISS_HANDLERS = new Set(['LoadICMiss', 'StoreICMiss', 'ConstructionStore', 'DefineICMiss', 'LoadGlobalICMiss', 'LoadGlobalInsideTypeofICMiss', 'LoadGlobalDataICMiss', 'LoadGlobalInsideTypeofDataICMiss', 'LoadICDataMiss', 'CopyDoubleBox', 'FillMapCell']);

/** Compile a whole program: ign to one mid module with `_start` (WASI), with WholeOptions. */
export function compileWhole(module: ModuleOf<IgnIR>, opts: WholeOptions = {}): WholeProgram {
  const plan = speculateWhole(module, opts);
  return linkWhole(module, plan, opts);
}

// These rewrites operate on TJS. Dispatch is counted later, when the branch
// emitter actually selects it. Scan and output require different Mid snapshots.
function selectTjs(tjs: WholeSpeculation['tjs'], opts: WholeOptions): SsrSelections {
  const selections: SsrSelections = {};
  if (opts.ssrExperiments?.includes('strings')) selections.strings = tk.stage('tjs.strings', () => guardLiteralChains(tjs), tjs);
  if (opts.ssrExperiments?.includes('dispatch')) selections.dispatch = 0;
  if (opts.ssrExperiments?.includes('props')) selections.props = tk.stage('tjs.props', () => selectProps(tjs), tjs);
  if (opts.ssrExperiments?.includes('iteration')) {
    selections.iteration = tk.stage('tjs.iteration', () => selectIteration(tjs), tjs);
    if (opts.ics !== false) selections.construction = tk.stage('tjs.construction', () => selectConstruction(tjs, MAX_ENTRIES, IC_KINDS.ownField | IC_KINDS.transition | IC_KINDS.double), tjs);
  }
  return selections;
}

/** Consumes the plan's TJS. A second link needs its own copy if selections mutate it. */
export function linkWhole(module: ModuleOf<IgnIR>, plan: WholeSpeculation, opts: WholeOptions): WholeProgram {
  const { tjs, rejected, rejectedAt, profile, dynamicKeys, osr } = plan;
  const selections = selectTjs(tjs, opts);
  const { m, image, builtins } = tk.stage('js.runtime', () => wholeRuntime(!!module.meta.strict, opts));
  // the shared function infos: one per function a closure names, with its code (a stub when it has none)
  const sfis = new Map<string, number>();
  const bodies = new Map(module.fns.map(f => [f.name, f]));
  const omitted = module.meta.omitted as ReadonlyMap<string, { name: string; length: number }> | undefined;
  const expected = expectedProperties(module);
  const withoutIR: string[] = [];
  const sfiOf = (target: string): number => {
    let s = sfis.get(target);
    if (s !== undefined) return s;
    const f = bodies.get(target);
    const declaration = omitted?.get(target);
    if (!f) withoutIR.push(target);
    const code = fns.has(target) ? m.tableIndex(callName(target)) : m.tableIndex(f || declaration ? 'NotCompiledStub' : 'NoIRStub');
    const flags = (m.strict ? 1 : 0) | (f?.meta.argv ? 2 : 0) | (f ? 0 : 4);
    s = image.sharedFunctionInfo(jsName(target, f, declaration), f ? declaredParams(f).length : declaration?.length ?? 0, flags, code, f ? expected(f) : 0);
    sfis.set(target, s);
    return s;
  };
  const T = m.tagged;
  const fns = new Map(tjs.fns.map(f => [f.name, f]));
  const forced = forcedOf(opts.bailouts);
  const guards = { n: 0 };
  // S7: one counter per bailout state (a guard op; the parameters' guards share their state), in an image ByteArray
  const sites: GuardSite[] = [];
  const stateIndex = new Map<V, number>();
  for (const f of tjs.fns)
    for (const v of f.values() as V[])
      if (v.kind === 'bailout_state') {
        stateIndex.set(v, sites.length);
        const user = (v.uses as V[])[0];
        sites.push({ site: v.attrs.site as string, guard: user ? user.kind : 'none', ...(f.meta.osr ? { version: 2 } : {}) });
      }
  const counters = opts.countBailouts ? image.byteArray(new Uint8Array(4 * Math.max(1, sites.length))) : null;
  // the feedback vector (CTK-JS-007): each inline cache's entries, four words each, every word Smi 0 (no entry)
  const icAt = new Map<V, number>();
  let icEntries = 0;
  for (const f of tjs.fns)
    for (const v of f.values() as V[])
      if (v.kind === 'named_load' || v.kind === 'named_store' || v.kind === 'construction_store' || v.kind === 'global_load') {
        icAt.set(v, icEntries);
        icEntries += v.kind === 'global_load' ? 1 : (v.attrs.entries as number);
      } else if (v.kind === 'addition_guard' && v.attrs.keys) {
        // a virtual object's addition guard: an entry per key (CTK-JS-017 D7)
        icAt.set(v, icEntries);
        icEntries += (v.attrs.keys as string).split(',').length;
      }
  const { cells, cellsOf, sets } = mapCells(tjs, image, sfiOf);
  const ic = installFeedback(image, icEntries, cells);
  const sigOf = (f: AnyFn): [MidType[], MidType[]] => [(f.meta.reps as Rep[]).map(r => midOf(m, r)), [midOf(m, f.meta.result as Rep)]];
  const w = { selections, sfiOf, image, fns, forced, guards, counters, stateIndex, ic, icAt, ics: opts.ics !== false, cellsOf, sets };
  tk.stage('js.lower', () => {
    for (const f of tjs.fns) {
      if (builtins.has(callName(f.name))) throw new Error(`the program's function ${f.name} has the name of a runtime builtin`);
      m.declare(callName(f.name), [T, T, T, 'i32', 'i32'], [T]);
      if (f.meta.direct) m.declare(directName(f.name), ...sigOf(f));
    }
    for (const f of tjs.fns) {
      if (!f.meta.direct) {
        m.builtin(callName(f.name), [T, T, T, 'i32', 'i32'], [T], (rt, ...ps) => lowerWholeBody(rt, f, ps, w));
        continue;
      }
      m.builtin(directName(f.name), ...sigOf(f), (rt, ...ps) => lowerWholeBody(rt, f, ps, w));
      m.builtin(callName(f.name), [T, T, T, 'i32', 'i32'], [T], (rt, closure, receiver, _newTarget, argc, argv) => defineAdapter(rt, f, closure, receiver, argc, argv));
    }
  });
  // _start: the program's function, called with an undefined receiver and no arguments
  const main = module.fns[0]?.name ?? 'main';
  finishImage(m, image, sfiOf(main), counters);
  const { ir, module: shell, features } = tk.stage('js.finish', () => m.finish());
  // a handler no throwing op reaches any more (a try whose ops the types made unboxed, CTK-JS-013) is not reached in
  // mid either: its block goes, so that it does not use values its missing predecessors would have defined
  const program = new Set(tjs.fns.flatMap(f => [callName(f.name), directName(f.name)]));
  for (const fn of ir.fns as AnyFn[]) {
    if (!program.has(fn.name)) continue;
    removeDeadBlocks(fn);
  }
  if (opts.ssrExperiments?.includes('scan')) selections.scan = tk.stage('mid.scan', () => selectScan(tjs, ir), ir);
  const pruned = tk.stage('mid.prune-builtins', () => pruneBuiltins(shell, ir, image, opts.keepBuiltins ? 'keepBuiltins' : dynamicKeys), ir);
  if (opts.ssrExperiments?.includes('output')) selections.output = tk.stage('mid.output', () => selectOutput(ir, shell), ir);
  tk.stage('mid.roots', () => keepRoots(ir, m), ir);
  // the inline caches' miss handlers stay calls: each site's cold path calls one, and mid's inliner would copy the
  // handler (and the generic access it makes) into every site, which made React's mid six times larger (CTK-JS-007)
  for (const fn of ir.fns as AnyFn[]) if (IC_MISS_HANDLERS.has(fn.name)) (fn.meta as { noinline?: boolean }).noinline = true;
  tk.stage('mid.remove-dead-functions', () => removeDeadFunctions(shell, ir), ir);
  return { ssrSelections: selections, pruned, ir, module: shell, features, names: [...(ir.meta as ModuleMeta).fnNames], runtime: m, image, tjs, compiled: tjs.fns.filter(f => !f.meta.osr).map(f => f.name), rejected, rejectedAt, withoutIR, feedback: profile, guards: sites, osr };
}
