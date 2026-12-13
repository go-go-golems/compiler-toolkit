import { tk } from '@go-go-golems/compiler-toolkit';
import type { AnyValue, Block as TkBlock, Loc, ModuleOf } from '@go-go-golems/compiler-toolkit';
import type { IgnIR } from '../ir.ts';
import { matchProfile } from '../feedback.ts';
import type { ProfileMatch } from '../feedback.ts';
import type { WholeOptions } from './program.ts';
import { isNum, numberTypes } from '../numbers.ts';
import { Layout } from '../layout.ts';
import type { NumberTypes } from '../numbers.ts';
import { profileNarrowing, widenInt32 } from '../narrow.ts';
import { inlineHotCalls } from '../inline.ts';
import type { InlineStats } from '../inline.ts';
import { virtualizeAll } from '../virtual.ts';
import type { VirtualStats } from '../virtual.ts';
import { splitAccesses } from '../access.ts';
import { eliminateAllLoads } from '../maps.ts';
import type { MapsStats } from '../maps.ts';
import type { SplitStats } from '../access.ts';
import { retypeAll } from '../retype.ts';
import { Tjs } from '../tjs.ts';
import type { TjsIR } from '../tjs.ts';
import type { Access } from './access-plan.ts';
import { ignLiveness, opsOf, reachedFrom } from './liveness.ts';
import { Refusal, wholeFunction } from './build.ts';

type V = AnyValue;
type Block = TkBlock<any>;

export interface WholeSpeculation {
  tjs: ModuleOf<TjsIR>;
  /** the functions not compiled, and why (the first op each refuses) */
  rejected: Map<string, string>;
  /** the profile compiled with, matched with the program's functions (profile.ts): the values it narrowed are guarded
   * where they are defined, with a generic region to bail out to (CTK-JS-012 design-doc/01 §5.9) */
  profile: ProfileMatch | null;
  /** where each refused function stopped: the refused op's source position (its bytecode instruction), when it has one */
  rejectedAt: Map<string, Loc | null>;
  /** why the program may read a property by a key it computes (a keyed load whose key may be a string), or null:
   * prune.ts then keeps every built-in function */
  dynamicKeys: string | null;
  /** the hot calls tjs inlined (inline.ts; null without a profile) */
  inlined: InlineStats | null;
  /** the new objects made virtual, and those left real (virtual.ts; null without a profile) */
  virtual: VirtualStats | null;
  /** the named accesses split (access.ts; null without a profile) */
  split: SplitStats | null;
  /** what load elimination removed (maps.ts; null without a profile, or with it off) */
  maps: MapsStats | null;
  /** the OSR versions made (CTK-JS-022): per function, its versions' names (null without a profile, or with them off) */
  osr: Map<string, string[]> | null;
}

/** no types: every value tagged, no direct calls (the first pass, which finds the functions that refuse) */
const UNTYPED: NumberTypes = { of: () => 'any', callees: new Map(), direct: new Set(), closed: new Set(), params: new Map(), results: new Map(), narrowed: new Map(), guardedCallees: new Map(), hotCalls: new Set() };

type PlanOptions = Pick<WholeOptions, 'profile' | 'ics' | 'tierUpOnEntry' | 'eliminateLoads' | 'osr'> & { types?: boolean };

/** Translate every function of a program to tjs for a whole program. The functions that refuse an op are found first,
 * untyped; then the static number types (numbers.ts) of the others choose every value's representation, and the calls
 * of known callees become direct calls (CTK-JS-013 design-doc/01 §3). `types: false` translates untyped. `profile`: a
 * training run's (profile.ts), whose entries are found for the program's functions by key; the values it narrows
 * (narrow.ts) are speculated (CTK-JS-012 design-doc/01 §5.9). */
export function speculateWhole(module: ModuleOf<IgnIR>, opts: PlanOptions = {}): WholeSpeculation {
  const profile = opts.profile ? matchProfile(module, opts.profile) : null;
  const ics = opts.ics ?? true;
  const first = tk.stage('tjs.discover', () => translateAll(module, UNTYPED, profile, UNTYPED, ics, null));
  if (opts.types === false) return first;
  const skip = new Set(first.rejected.keys());
  const T0 = tk.stage('tjs.prove', () => numberTypes(module, skip));
  const dynamicKeys = keyedReads(module, T0);
  const narrowing = profile ? profileNarrowing(module, profile) : null;
  const T1 = narrowing?.functions.size ? numberTypes(module, skip, { base: T0, narrow: narrowing.narrow, callTargets: narrowing.callTargets, hotCall: narrowing.hotCall }) : T0;
  // the OSR versions' loops (CTK-JS-022 §4.4), and their types: the narrowing with every int32 widened to a number
  const osr = T1 !== T0 && opts.osr !== false && !opts.tierUpOnEntry ? osrLoops(module, profile!) : null;
  const T2 = osr?.size ? numberTypes(module, skip, { base: T0, narrow: widenInt32(narrowing!.narrow), callTargets: narrowing!.callTargets, hotCall: narrowing!.hotCall }) : T1;
  const spec = tk.stage('tjs.specialize', () => translateAll(module, T0, profile, T1, ics, osr?.size ? { loops: osr, T2 } : null));
  // the hot calls inlined (CTK-JS-017 D4)
  // an engine that tiers a function up only on entry (V8's Wasm: no on-stack replacement) gets no inlining into a
  // function entered rarely: its loop would stay at the first tier with the callees' code in it (CTK-JS-017 D4)
  const entered = opts.tierUpOnEntry ? (fn: string) => spec.profile?.of.get(fn)?.invocations ?? 0 : undefined;
  const inlined = T1 !== T0 ? tk.stage('tjs.inline', () => inlineHotCalls(spec.tjs, { entered }), spec.tjs) : null;
  // the new objects that do not escape made virtual (CTK-JS-017 D7)
  const virtual = T1 !== T0 ? tk.stage('tjs.virtualize', () => virtualizeAll(spec.tjs), spec.tjs) : null;
  // R1: the planned named accesses split into map checks and constant-offset fields (CTK-JS-018 §4, access.ts)
  const split = T1 !== T0 ? tk.stage('tjs.split-accesses', () => splitAccesses(spec.tjs), spec.tjs) : null;
  // R2: load elimination over the speculative regions (CTK-JS-018 §5, maps.ts)
  const maps = T1 !== T0 && opts.eliminateLoads !== false ? tk.stage('tjs.eliminate-loads', () => eliminateAllLoads(spec.tjs), spec.tjs) : null;
  // R5: retyping after inlining, after R2's load elimination (CTK-JS-018 §8)
  if (T1 !== T0) tk.stage('tjs.retype', () => retypeAll(spec.tjs), spec.tjs);
  return { ...spec, dynamicKeys, inlined, virtual, split, maps };
}

/** the fewest back edges per invocation a function's training run took for its loops to get OSR versions (CTK-JS-022
 * §4.4): loops in which one invocation runs long, V8's OSR trigger read from the profile */
export const OSR_TRIPS = 1000;

/** The loops that get an OSR version (CTK-JS-022 §4.4): every loop header of a function whose training run took at
 * least OSR_TRIPS back edges per invocation, which has no exception handler (it is not speculated) and no arguments
 * object or rest parameters (they read the caller's arguments). By function name, the headers in reverse postorder. */
function osrLoops(module: ModuleOf<IgnIR>, profile: ProfileMatch): Map<string, Block[]> {
  const loops = new Map<string, Block[]>();
  for (const f of module.fns) {
    const fp = profile.of.get(f.name);
    if (!fp || fp.backedges < OSR_TRIPS * Math.max(1, fp.invocations) || f.meta.argv) continue;
    if ((f.values() as V[]).some(v => v.kind === 'catch_branch')) continue;
    const rpo = tk.std.depthFirst(f).rpo as Block[];
    const index = new Map(rpo.map((x, i) => [x, i]));
    const loops0 = rpo.filter(blk => blk !== f.entry && opsOf(blk).length && (blk.preds as Block[]).some(p => (index.get(p) ?? -1) >= index.get(blk)!));
    if (!loops0.length) continue;
    // a header whose live values are all defined before it (not by a block it reaches: an enclosing loop's), so that the
    // version, which contains the enclosing loop too, defines each of its values once (§4.4)
    const live = ignLiveness(f);
    const headers = loops0.filter(h => {
      const reached = new Set(reachedFrom(h));
      return live.liveIn(h).every(x => !reached.has(x.block as Block));
    });
    if (headers.length) loops.set(f.name, headers);
  }
  return loops;
}

/** the first keyed load of the program whose key may be a string (its static type is not a number), or null */
function keyedReads(module: ModuleOf<IgnIR>, T: NumberTypes): string | null {
  for (const f of module.fns)
    for (const v of f.values() as V[])
      if (v.kind === 'get_keyed' && !isNum(T.of(v.args[1]!))) return `${f.name}: a keyed load ${v.loc?.where ?? ''}`.trim();
  return null;
}

function translateAll(module: ModuleOf<IgnIR>, types: NumberTypes, profile: ProfileMatch | null, speculated: NumberTypes, ics: boolean, osr: { loops: Map<string, Block[]>; T2: NumberTypes } | null): WholeSpeculation {
  const tjs = Tjs.module();
  const rejected = new Map<string, string>();
  const rejectedAt = new Map<string, Loc | null>();
  // Only imported scopes without a size need the largest slot used by any function.
  let maxSlot = 2;
  for (const f of module.fns) for (const v of f.values() as V[]) if (v.kind === 'ctx_get' || v.kind === 'ctx_set') maxSlot = Math.max(maxSlot, v.attrs.slot as number);
  const strict = !!module.meta.strict;
  const layout = profile && speculated !== types ? new Layout(module, profile.profile) : null;
  const failed = new Set((profile?.profile.bailouts ?? []).filter(b => b.count > 0).map(b => b.site));
  const versions = new Map<string, string[]>();
  for (const f of module.fns) {
    const access = (widened: boolean): Access => ({ ics, profiled: profile !== null, fp: profile?.of.get(f.name), maps: profile?.profile.maps ?? {}, layout, failed, widened });
    // the OSR versions first (CTK-JS-022 §4.1): the generic region of f's own calls those that compiled
    const osrOf = new Map<Block, string>();
    for (const header of osr?.loops.get(f.name) ?? []) {
      const name = `${f.name}#osr${osrOf.size + 1}`;
      try {
        wholeFunction(tjs, f, strict, maxSlot + 1, types, osr!.T2, access(true), { header, name });
        osrOf.set(header, name);
      } catch (e) {
        if (!(e instanceof Refusal)) throw e;
        if (tjs.fns.some(g => g.name === name)) tjs.remove(name);
      }
    }
    try {
      wholeFunction(tjs, f, strict, maxSlot + 1, types, speculated, access(false), { osrOf });
      if (osrOf.size) versions.set(f.name, [...osrOf.values()]);
    } catch (e) {
      if (!(e instanceof Refusal)) throw e;
      for (const g of [f.name, ...osrOf.values()]) if (tjs.fns.some(x => x.name === g)) tjs.remove(g);
      rejected.set(f.name, e.message);
      rejectedAt.set(f.name, e.loc);
    }
  }
  return { tjs, rejected, rejectedAt, profile, dynamicKeys: 'no static types', inlined: null, virtual: null, split: null, maps: null, osr: osr ? versions : null };
}
