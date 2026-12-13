// whole.ts — a whole program compiled (CTK-JS-003 design-doc/01 §5.9): every function of the program through tjs to mid,
// the rtq runtime, the image (strings, the built-in objects, the shared function infos), the function table and a WASI
// entry, in one module that runs with no interpreter beside it, on mid's interpreter, WebAssembly or native code, and
// prints through WASI's fd_write.
//
// Every function has one version, the generic one, with the uniform signature (closure, receiver, newTarget, argc,
// argv) → tagged (`<name>#call`, design-doc/01 §5.6.4): every call goes through the function table, the arguments on
// the root stack. A function whose ops this ticket does not compile (arrays, classes, iterators…: CTK-JS-004 and later)
// is refused: its closures call a stub that aborts, and the report names the op.
//
// Exceptions (design-doc/01 §5.7): an op that may throw returns the `exception` root (or, with a machine result, leaves
// pending_exception set); after it, a test branches to the handler when the op is inside a try (ign ends such a block
// with `catch_branch handler, continuation`) and otherwise to the function's cold propagation block, which returns the
// `exception` root to the caller.

import { tk } from '@go-go-golems/compiler-toolkit';
import type { AnyBuilder, AnyValue, Block as TkBlock, Dominators, Fn, Loc, ModuleOf } from '@go-go-golems/compiler-toolkit';
import { COLD, Mid, removeDeadFunctions, typedParams } from '@go-go-golems/ctk-mid';
import type { MidIR, MidType, ModuleMeta, WasmModule } from '@go-go-golems/ctk-mid';
import './builtins.ts';
import './numtables.ts';
import { Image, STATE } from './image.ts';
import type { IgnIR } from './ir.ts';
import { Ign, declaredParams } from './ir.ts';
import { BINARY_BUILTIN, CHECK_TESTS, COMPARE_BUILTIN, MID, TYPEOF_CODES, UNARY_BUILTIN } from './lower.ts';
import type { LiteralValue, Program } from './program.ts';
import { functionNameOf } from './program.ts';
import { checkedRuntime, fieldOffset, runtimeClass } from './rtq/classes.ts';
import { ELEMENTS_KIND, HEAP_NUMBER_MAP, HEAP_OBJECT_TAG, TAGGING, isSmiNumber, root } from './rtq/heap.ts';
import { ABORT, PAGE, RuntimeModule } from './rtq/lib.ts';
import type { Rt } from './rtq/lib.ts';
import { lower } from './rtq/lower.ts';
import { translateFunction, readsArguments } from './translate.ts';
import { ROOT_STACK_OVERFLOW, keepRoots, tagged } from './rtq/gc.ts';
import type { GcOptions } from './rtq/gc.ts';
import { feedbackOf, matchProfile } from './feedback.ts';
import type { ProfileMatch } from './feedback.ts';
import type { BailoutCount, FunctionProfile, MapPath, Profile } from './profile.ts';
import { fusedTypeof } from './speculate.ts';
import { isNum, numberTypes, repOf } from './numbers.ts';
import { Layout, expectedProperties } from './layout.ts';
import type { Place } from './layout.ts';
import type { NumType, NumberTypes } from './numbers.ts';
import { profileNarrowing, widenInt32 } from './narrow.ts';
import { selectIteration } from './iteration.ts';
import { selectOutput } from './ssr-output.ts';
import { emitDispatch, guardLiteralChains } from './ssr-dispatch.ts';
import { selectConstruction, selectProps } from './construction.ts';
import { selectScan } from './ssr-scan.ts';
import { pruneBuiltins } from './prune.ts';
import { inlineHotCalls } from './inline.ts';
import type { InlineStats } from './inline.ts';
import { virtualizeAll } from './virtual.ts';
import type { VirtualStats } from './virtual.ts';
import { splitAccesses } from './access.ts';
import { eliminateAllLoads, keyedBailout } from './maps.ts';
import type { MapsStats } from './maps.ts';
import type { SplitStats } from './access.ts';
import { retypeAll } from './retype.ts';
import { KNOWN_BY_WORK, knownBuiltinOf } from './known.ts';
import type { KnownBuiltin } from './known.ts';
import { cellHit, cellWord, lowerCheckMaps, lowerLoadField, lowerStoreField, lowerStoreTransition, lowerStringAdd, lowerCharCodeAt, lowerConstruct, lowerEmptyObject, lowerGlobalLoad, lowerKeyedLoad, lowerKeyedStore, lowerNamedLoad, lowerNamedStore, lowerNewReceiver, lowerAdditionGuard, receiverRange } from './ics.ts';
import type { CellRef, IcContext, StoredValue } from './ics.ts';
import type { PruneResult } from './prune.ts';
import { ARG_REP, ARITH, GENERIC_BINARY, GENERIC_UNARY, Tjs, checksOf } from './tjs.ts';
import type { CheckKind, Rep, TjsIR } from './tjs.ts';

type V = AnyValue;
type Block = TkBlock<any>;
type AnyFn = Fn<any>;
type B = AnyBuilder & Record<string, any>;

/** the mid name of a JavaScript function's code (its uniform entry) */
export const callName = (f: string): string => `${f}#call`;
/** the mid name of a function's direct entry (CTK-JS-013 design-doc/01 §3.4): (closure, receiver, its declared
 * parameters, each at its representation) → its result at its representation */
export const directName = (f: string): string => `${f}#direct`;

/** the root stack's size: 128 Ki arguments in flight */
export const ROOT_STACK_BYTES = 1 << 20;
/** the heap's first size beyond the image and the root stack; memory.grow adds to it up to MAX_PAGES. 16 MiB since
 * CTK-JS-007: with 4 MiB a program that allocates short-lived objects collected every 4 MiB, and the collections were a
 * third of an allocation's cost (a loop of HeapNumbers: 44 ms at 4 MiB, 25 ms at 32 MiB, laptop) */
const HEAP_BYTES = 16 << 20;
export const MAX_PAGES = 16384;

// ---------------------------------------------------------------- ign to tjs
const BINARY_OPS = new Set([...Object.keys(GENERIC_BINARY), 'exp']);
const UNARY_OPS = new Set(Object.keys(GENERIC_UNARY));
const COMPARE_OPS = new Set(['eq', 'strict_eq', 'lt', 'gt', 'le', 'ge']);
/** the operators on doubles (operands converted by ToNumber), the bitwise ones on int32s (ToInt32), the orderings */
const F64_BINARY: Record<string, string> = { sub: 'float64_sub', mul: 'float64_mul', div: 'float64_div', mod: 'float64_mod' };
const I32_BINARY: Record<string, string> = { bitand: 'int32_and', bitor: 'int32_or', bitxor: 'int32_xor', shl: 'int32_shl', sar: 'int32_sar' };
const ORDER: Record<string, string> = { lt: 'lt', gt: 'gt', le: 'le', ge: 'ge' };

/** why a function is not compiled, and the op it stopped at (its bytecode instruction), when there is one */
class Refusal extends Error {
  declare loc: Loc | null;
  constructor(message: string, loc: Loc | null = null) {
    super(message);
    this.loc = loc;
  }
}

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

/** Translate every function of a program to tjs for a whole program. The functions that refuse an op are found first,
 * untyped; then the static number types (numbers.ts) of the others choose every value's representation, and the calls
 * of known callees become direct calls (CTK-JS-013 design-doc/01 §3). `types: false` translates untyped. `profile`: a
 * training run's (profile.ts), whose entries are found for the program's functions by key; the values it narrows
 * (narrow.ts) are speculated (CTK-JS-012 design-doc/01 §5.9). */
export function speculateWhole(module: ModuleOf<IgnIR>, opts: { types?: boolean; profile?: Profile; ics?: boolean; tierUpOnEntry?: boolean; eliminateLoads?: boolean; osr?: boolean } = {}): WholeSpeculation {
  const profile = opts.profile ? matchProfile(module, opts.profile) : null;
  const ics = opts.ics ?? true;
  const first = translateAll(module, UNTYPED, profile, UNTYPED, ics, null);
  if (opts.types === false) return first;
  const skip = new Set(first.rejected.keys());
  const T0 = numberTypes(module, skip);
  const dynamicKeys = keyedReads(module, T0);
  const narrowing = profile ? profileNarrowing(module, profile) : null;
  const T1 = narrowing?.functions.size ? numberTypes(module, skip, { base: T0, narrow: narrowing.narrow, callTargets: narrowing.callTargets, hotCall: narrowing.hotCall }) : T0;
  // the OSR versions' loops (CTK-JS-022 §4.4), and their types: the narrowing with every int32 widened to a number
  const osr = T1 !== T0 && opts.osr !== false && !opts.tierUpOnEntry ? osrLoops(module, profile!) : null;
  const T2 = osr?.size ? numberTypes(module, skip, { base: T0, narrow: widenInt32(narrowing!.narrow), callTargets: narrowing!.callTargets, hotCall: narrowing!.hotCall }) : T1;
  const spec = translateAll(module, T0, profile, T1, ics, osr?.size ? { loops: osr, T2 } : null);
  // the hot calls inlined (CTK-JS-017 D4)
  // an engine that tiers a function up only on entry (V8's Wasm: no on-stack replacement) gets no inlining into a
  // function entered rarely: its loop would stay at the first tier with the callees' code in it (CTK-JS-017 D4)
  const entered = opts.tierUpOnEntry ? (fn: string) => spec.profile?.of.get(fn)?.invocations ?? 0 : undefined;
  const inlined = T1 !== T0 ? inlineHotCalls(spec.tjs, { entered }) : null;
  // the new objects that do not escape made virtual (CTK-JS-017 D7)
  const virtual = T1 !== T0 ? virtualizeAll(spec.tjs) : null;
  // R1: the planned named accesses split into map checks and constant-offset fields (CTK-JS-018 §4, access.ts)
  const split = T1 !== T0 ? splitAccesses(spec.tjs) : null;
  // R2: load elimination over the speculative regions (CTK-JS-018 §5, maps.ts)
  const maps = T1 !== T0 && opts.eliminateLoads !== false ? eliminateAllLoads(spec.tjs) : null;
  // R5: retyping after inlining, after R2's load elimination (CTK-JS-018 §8)
  if (T1 !== T0) retypeAll(spec.tjs);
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

// ---------------------------------------------------------------- property access (CTK-JS-007 design-doc/01 §5)
/** the kinds of inline-cache entries a site's compiled code handles (runtime/ics.rtq: the miss handler makes no other):
 * an own field of a fast-mode receiver; a property of a holder (a prototype, or a dictionary-mode receiver's own); a
 * constant (undefined: found nowhere); an addition (a store that transitions the receiver's map, in-object) */
/** the runtime's miss handlers (runtime/ics.rtq) and CopyDoubleBox (a tagged load's copy of a Double field's box, in a
 * cold block), never inlined */
const IC_MISS_HANDLERS = new Set(['LoadICMiss', 'StoreICMiss', 'ConstructionStore', 'DefineICMiss', 'LoadGlobalICMiss', 'LoadGlobalInsideTypeofICMiss', 'LoadGlobalDataICMiss', 'LoadGlobalInsideTypeofDataICMiss', 'LoadICDataMiss', 'CopyDoubleBox', 'FillMapCell']);
/** `double` (CTK-JS-015 design-doc/01 §3.4, §4.4): the site's compiled code handles numbers in Double fields' boxes
 * and double elements inline (a profile saw HeapNumbers there); otherwise a box or a double element is the miss
 * handler's, and only Smis are inline (unprofiled code stays small: React's rung, diary) */
export const IC_KINDS = { ownField: 1, holder: 2, constant: 4, transition: 8, double: 16 } as const;
const ALL_LOAD_KINDS = IC_KINDS.ownField | IC_KINDS.holder | IC_KINDS.constant;
/** the most entries a site has: V8's polymorphic limit, the profile's (profile.ts MAX_POLYMORPHISM) */
const MAX_ENTRIES = 4;

/** how a function's property accesses compile: with inline caches (`ics`), and when the program has a profile, the
 * function's entry (`fp`; none: the function never ran in training) choosing each site's entries and kinds */
export interface Access {
  ics: boolean;
  profiled: boolean;
  fp: FunctionProfile | undefined;
  /** the profile's map paths, by id (a site's receivers name them) */
  maps: Record<string, MapPath>;
  /** the layout model (layout.ts) of the program's profile: where R1 finds fields (null without a profile) */
  layout: Layout | null;
  /** the sites whose guards failed in a compiled run (S7: no speculation there) */
  failed: ReadonlySet<string>;
  /** an OSR version's (CTK-JS-022 §4.3): no slow path bails out, as if each such site had failed once */
  widened: boolean;
}

/** how one receiver map of a split access is accessed (CTK-JS-018 §4.5, access.ts): an own field to load (`own`) or to
 * store (`store`), at a place; a prototype's constant, a closure of the function `fn`; a key found nowhere (`absent`);
 * an addition (`add`) of an in-object field */
export interface PathAccess {
  map: string;
  kind: 'own' | 'store' | 'const' | 'absent' | 'add';
  place?: Place;
  fn?: string;
}

/** R1's plan for a named access of the speculative region (CTK-JS-018 §4.5), or null (the inline caches): its profiled
 * receivers all maps of plain fast-mode objects, at most four, each of whose accesses the layout model places (an own
 * field), or a prototype holds as a function of the program, or nothing holds; for a store, an own writable field or an
 * in-object addition. Definitions (object literals) and `length` stay as they are */
export function planOf(access: Access, v: V, site: string): PathAccess[] | null {
  if (!access.profiled || !access.layout || access.failed.has(site)) return null;
  const k = v.kind;
  if ((k !== 'get_named' && k !== 'set_named') || v.attrs.key === 'length' || /^(0|[1-9]\d*)$/.test(v.attrs.key as string) || v.attrs.key === '__proto__') return null;
  const s = feedbackOf(access.fp, v);
  if (!s || !s.count || s.megamorphic || !s.receivers?.length || s.receivers.length > MAX_ENTRIES) return null;
  const key = v.attrs.key as string;
  const out: PathAccess[] = [];
  for (const r of s.receivers) {
    if (r.map === undefined || !access.layout.placeable(r.map)) return null;
    if (k === 'set_named') {
      const own = access.layout.place(r.map, key);
      const add = own ? null : access.layout.addition(r.map, key);
      if (own) out.push({ map: r.map, kind: 'store', place: own });
      else if (add) out.push({ map: r.map, kind: 'add', place: add });
      else return null;
      continue;
    }
    const holder = r.holder ?? (s.holders?.length === 1 ? s.holders[0] : undefined);
    if (holder === 'own') {
      const own = access.layout.place(r.map, key);
      if (!own) return null;
      out.push({ map: r.map, kind: 'own', place: own });
    } else if (holder === 'absent') out.push({ map: r.map, kind: 'absent' });
    else if (holder !== undefined && holder !== 'unknown' && holder !== 'proxy' && r.constant?.fn !== undefined && access.layout.functionOf(r.constant.fn)) {
      out.push({ map: r.map, kind: 'const', fn: access.layout.functionOf(r.constant.fn)! });
    } else return null;
  }
  return out;
}

/** whether an object of this map path may be in dictionary mode here, so that its own properties are served by the
 * holder path (CTK-JS-017 D5): a `dictionary` root (more than 128 own keys), a function (a built-in's properties, or a
 * closure's own ones, live in a dictionary), or an object with a property that is not a plain enumerable writable data
 * property (the built-in objects' methods are not enumerable: Math, JSON, Object; defineProperty's attributes) */
const mayBeDictionary = (m: MapPath | undefined): boolean => !m || m.root === 'dictionary' || m.root.startsWith('function:') || m.transitions.some(([, a]) => a !== 0);

/** a named access's plan: its entries and kinds, and for a load of `length` the inline length tests; null: the generic
 * builtin alone (no caches, a megamorphic site, or a site a profiled run never reached: unexecuted code stays small) */
export interface AccessPlan {
  entries: number;
  /** the entries the compiled code tests inline (the first ones); the miss handler tests them all */
  inline: number;
  kinds: number;
  length: '' | 'any' | 'string' | 'array';
}

export function accessPlan(access: Access, v: V): AccessPlan | null {
  if (!access.ics) return null;
  const k = v.kind;
  const isLength = k === 'get_named' && v.attrs.key === 'length';
  // without a profile, a site may see several maps (props.js's one site reads literals and Points): four entries, as many
  // as a profiled site may have, the first tested inline and the others by the miss handler (a call, no lookup). With
  // one entry, the polymorphic sites of props and sched missed on every other access (uu: props 74× node, CTK-JS-007
  // diary); with four inline, React's code grew six times and its native compile took minutes. Inline, a load handles
  // an own field alone; a holder's property or a constant is the miss handler's (from its entries: a call, no lookup)
  const unprofiled = (): AccessPlan =>
    k === 'get_named' ? { entries: MAX_ENTRIES, inline: 1, kinds: IC_KINDS.ownField, length: isLength ? 'any' : '' }
    : { entries: MAX_ENTRIES, inline: 1, kinds: IC_KINDS.ownField | IC_KINDS.transition, length: '' };
  if (!access.profiled) return unprofiled();
  const s = feedbackOf(access.fp, v);
  if (!s || s.count === 0 || s.megamorphic) return null;
  if (k === 'global_get' || k === 'get_keyed' || k === 'set_keyed') return unprofiled();
  const rs = s.receivers ?? [];
  const strings = rs.some(r => r.primitive === 'string');
  const maps = rs.filter(r => r.map !== undefined).length;
  // `length`: strings alone need only the string test; otherwise both tests (an array's length is a native accessor,
  // which no entry caches), then entries for the other receivers
  if (isLength) {
    const n = Math.min(MAX_ENTRIES, Math.max(1, maps));
    return strings && !maps ? { entries: 0, inline: 0, kinds: 0, length: 'string' } : { entries: n, inline: n, kinds: ALL_LOAD_KINDS, length: 'any' };
  }
  // a string's map is its class's (sequential, cons, internalized): two entries for strings
  const entries = Math.min(MAX_ENTRIES, Math.max(1, maps + (strings ? 2 : 0)));
  if (k === 'get_named') {
    const hs = s.holders ?? [];
    let kinds = 0;
    // an own property: a field; and the holder path when a receiver may be in dictionary mode, whose own properties
    // its entries serve as a holder's (D5: an own field of fast-mode objects alone needs no holder path; another
    // receiver's entry misses inline and is the miss handler's, which tests every entry: a call, no lookup)
    if (hs.includes('own')) kinds |= IC_KINDS.ownField | (rs.some(r => r.map !== undefined && mayBeDictionary(access.maps[r.map])) ? IC_KINDS.holder : 0);
    if (hs.some(h => h !== 'own' && h !== 'absent')) kinds |= IC_KINDS.holder;
    if (hs.includes('absent')) kinds |= IC_KINDS.constant;
    if (kinds && s.results?.includes('heapnumber')) kinds |= IC_KINDS.double;
    return kinds ? { entries, inline: entries, kinds, length: '' } : null;
  }
  return { entries, inline: entries, kinds: IC_KINDS.ownField | IC_KINDS.transition | (s.operands?.includes('heapnumber') ? IC_KINDS.double : 0), length: '' };
}

/** whether a value is read only as an int32: by untag_int32 guards, and the bailout states */
const onlyInt32 = (v: V): boolean => (v.uses as V[]).some(u => u.kind === 'untag_int32') && (v.uses as V[]).every(u => u.kind === 'untag_int32' || u.kind === 'bailout_state');

/** a call `x.charCodeAt(i)`: its callee a load of `charCodeAt` from its receiver, one argument */
const isCharCodeAt = (v: V): boolean => {
  const [callee, receiver] = v.args as V[];
  return v.args.length === 3 && callee.kind === 'get_named' && callee.attrs.key === 'charCodeAt' && callee.args[0] === receiver;
};

/** an add whose profile saw strings alone as its results, a string among its operands (CTK-JS-015 design-doc/01 §6.2) */
function stringAddSite(access: Access, v: V): boolean {
  if (!access.profiled) return false;
  const s = feedbackOf(access.fp, v);
  return !!s?.results?.length && s.results.every(r => r === 'string') && !!s.operands?.includes('string');
}

/** the known built-in a call may be (known.ts): Math.sqrt only of a number (its argument unboxed: converting another
 * value could call user code before the callee is known); not when a profile saw the site call others only */
function knownCallOf(access: Access, T: NumberTypes, v: V): KnownBuiltin | undefined {
  const [callee, receiver] = v.args as V[];
  const known = knownBuiltinOf(callee as never, receiver, v.args.length - 2);
  if (!known || (known.work === 'f64.sqrt' && !isNum(T.of(v.args[2] as V)))) return undefined;
  const s = access.profiled ? feedbackOf(access.fp, v) : undefined;
  if (s?.targets?.length && !s.megamorphic && !s.targets.some(t => t.builtin === known.name)) return undefined;
  return known;
}

/** tjs ops whose value is never a number: stored, it needs no Double field's or double element's path (CTK-JS-015: an
 * object literal's definitions of strings, functions and objects stay small) */
const NOT_NUMBERS = new Set(['string_constant', 'oddball_constant', 'bit_to_tagged', 'create_closure', 'empty_object']);
const NOT_NUMBER_BUILTINS = new Set(['JSAllocateObjectLiteral', 'JSAllocateArrayLiteral', 'JSNewObject', 'JSNewArray', 'JSCreateRegExpLiteral', 'CreateClosure', 'Typeof']);
/** the ign ops a block of the generic region makes again where it needs them, rather than take them as parameters */
const CONSTANT_KINDS = new Set(['smi', 'num', 'str', 'oddball']);
/** the checked int32 op of a narrowed arithmetic op whose operands are int32s (CTK-JS-012 design-doc/01 §5.3) */
const CHECKED: Record<string, string> = {
  add: 'checked_int32_add',
  sub: 'checked_int32_sub',
  mul: 'checked_int32_mul',
  div: 'checked_int32_div',
  mod: 'checked_int32_mod',
  inc: 'checked_int32_add',
  dec: 'checked_int32_sub',
  neg: 'checked_int32_neg',
};

/** the checks a checked int32 op for ign op k needs, those a constant operand decides left out: a positive factor never
 * makes -0; a constant divisor other than 0 never divides by zero, other than -1 never overflows, and a positive one
 * never makes -0 of a quotient */
function checksOf2(k: string, x: V, y: V | undefined): CheckKind[] {
  const all = ARITH[CHECKED[k]].kinds;
  const c = (v: V | undefined): number | null => (v && (v.kind === 'smi' || v.kind === 'num') ? (v.attrs.value as number) : null);
  const cx = c(x);
  const cy = k === 'inc' || k === 'dec' ? 1 : c(y);
  return all.filter(ch => {
    if (k === 'mul' && ch === 'minus_zero') return !((cx !== null && cx > 0) || (cy !== null && cy > 0));
    if ((k === 'div' || k === 'mod') && ch === 'zero') return cy === null || cy === 0;
    if (k === 'div' && ch === 'overflow') return cy === null || cy === -1;
    if (k === 'div' && ch === 'minus_zero') return cy === null || cy <= 0;
    return true;
  });
}

/** the values of an ign function live at each point that matters to a bailout (block-parameter SSA): into each block,
 * not counting its parameters, and before each op. Constants and the function's parameters are not counted (the generic
 * region makes the first again and sees the second everywhere); a `typeof` fused into its comparison is its operand */
export interface IgnLiveness {
  liveIn(blk: Block): V[];
  /** live before the i-th op of a block (its block parameters not counted as ops) */
  before(blk: Block, i: number): V[];
}

export function ignLiveness(f: AnyFn): IgnLiveness {
  const usesOf = (v: V): V[] => {
    if (v.kind === 'ref_eq') {
      const t = fusedTypeof(v);
      if (t) return [t.of];
    }
    if (v.kind === 'typeof' && (v.uses as V[]).every(u => u.kind === 'ref_eq' && fusedTypeof(u))) return [];
    return v.args as V[];
  };
  const tracked = (x: V): boolean => !CONSTANT_KINDS.has(x.kind) && x.kind !== 'param';
  const succs = (blk: Block): Block[] => ((blk.terminator as V | undefined)?.edges ?? []).map((e: { block: Block }) => e.block);
  const rpo = tk.std.depthFirst(f).rpo as Block[];
  const live = new Map<Block, Set<V>>(rpo.map(x => [x, new Set<V>()]));
  const outOf = (blk: Block): Set<V> => {
    const s = new Set<V>();
    for (const t of succs(blk)) for (const x of live.get(t) ?? []) s.add(x);
    return s;
  };
  const scan = (blk: Block, from: number): Set<V> => {
    const s = outOf(blk);
    const ops = opsOf(blk);
    for (let j = ops.length - 1; j >= from; j--) {
      s.delete(ops[j]);
      for (const x of usesOf(ops[j])) if (tracked(x)) s.add(x);
    }
    return s;
  };
  for (let changed = true; changed; ) {
    changed = false;
    for (let i = rpo.length - 1; i >= 0; i--) {
      const s = scan(rpo[i], 0);
      for (const p of rpo[i].params as V[]) s.delete(p);
      if (s.size !== live.get(rpo[i])!.size) {
        live.set(rpo[i], s);
        changed = true;
      }
    }
  }
  return { liveIn: blk => [...live.get(blk)!], before: (blk, i) => [...scan(blk, i)] };
}
/** a block's ops: its values but its parameters */
const opsOf = (blk: Block): V[] => (blk.values() as V[]).filter(v => v.kind !== 'arg');

function literalKind(elements: LiteralValue[]): number {
  // the elements kind from the elements (CTK-JS-015 design-doc/01 §4.2): tagged with an element that is not a
  // number constant (a computed one included: its stores then never transition, so they never allocate), double
  // with a number that is not a Smi, else Smi; holey with a hole
  const holey = elements.some(e => e.kind === 'hole') ? 1 : 0;
  const constants = elements.filter(e => e.kind !== 'hole');
  const tagged = constants.some(e => e.kind !== 'value' || typeof e.value !== 'number');
  const double = constants.some(e => e.kind === 'value' && typeof e.value === 'number' && !isSmiNumber(e.value));
  return (tagged ? ELEMENTS_KIND.packed : double ? ELEMENTS_KIND.packedDouble : ELEMENTS_KIND.packedSmi) + holey;
}

function staticElement(e: LiteralValue): boolean {
  return e.kind === 'hole' || (e.kind === 'value' && typeof e.value !== 'bigint') ||
    (e.kind === 'array' && e.elements.every(staticElement));
}

/** Each FixedArray contains the elements kind followed by its values. A nested
 * FixedArray denotes another recipe. No source primitive is a FixedArray. */
function arrayRecipe(image: Image, elements: LiteralValue[]): number {
  const values = elements.map(e => {
    if (e.kind === 'hole') return root('the_hole');
    if (e.kind === 'computed') return root('undefined');
    if (e.kind === 'array') return arrayRecipe(image, e.elements);
    if (e.kind !== 'value' || typeof e.value === 'bigint') throw new Error('invalid array recipe');
    const x = e.value;
    return typeof x === 'number' ? image.number(x) : typeof x === 'string' ? image.string(x) : root(String(x));
  });
  return image.fixedArray([image.number(literalKind(elements)), ...values]);
}

/** A packed literal of computed values starts with every slot already filled with undefined
 * (AllocateJSArray). Its own definitions can use the literal store while the array is private.
 * A named read may run JS or collect, but has no access to the array. Keep it in place. */
function packedInitializers(f: AnyFn): { allocations: Set<V>; stores: Map<V, number> } {
  const allocations = new Set<V>(), stores = new Map<V, number>();
  for (const block of f.blocks as Block[]) {
    const ops = block.values() as V[];
    for (let i = 0; i < ops.length; i++) {
      const array = ops[i];
      if (array.kind !== 'array_literal') continue;
      const elements = array.attrs.elements as LiteralValue[];
      if (!elements.length || !elements.every(e => e.kind === 'computed')) continue;
      const writes: V[] = [];
      for (let j = i + 1; j < ops.length && writes.length < elements.length; j++) {
        const v = ops[j];
        const [receiver, key, value] = v.args as V[];
        if (v.kind === 'smi' || (v.kind === 'get_named' && receiver !== array)) continue;
        if (v.kind !== 'define_own_keyed' || v.attrs.set_name || receiver !== array || value === array ||
            key.kind !== 'smi' || key.attrs.value !== writes.length) break;
        writes.push(v);
      }
      if (writes.length !== elements.length) continue;
      allocations.add(array);
      writes.forEach((v, index) => stores.set(v, index));
    }
  }
  return { allocations, stores };
}
/** the blocks a block reaches by edges, itself first, in reverse postorder (an OSR version's blocks, CTK-JS-022) */
function reachedFrom(head: Block): Block[] {
  const post: Block[] = [];
  const seen = new Set<Block>([head]);
  const succs = (blk: Block): Block[] => ((blk.terminator as V | undefined)?.edges ?? []).map((e: { block: Block }) => e.block);
  const stack: [Block, Block[], number][] = [[head, succs(head), 0]];
  while (stack.length) {
    const top = stack[stack.length - 1]!;
    if (top[2] < top[1].length) {
      const s = top[1][top[2]++]!;
      if (!seen.has(s)) {
        seen.add(s);
        stack.push([s, succs(s), 0]);
      }
    } else post.push(stack.pop()![0]);
  }
  return post.reverse();
}

/** One function to tjs. T0: the static types; T1: the same with a profile's narrowing (numbers.ts `narrowed`), which
 * makes the speculative region: each narrowed value guarded where it is defined, its bailout a jump to a resume block
 * that goes on in the generic region, translated with T0 (CTK-JS-012 design-doc/01 §5.1, §5.9). Without narrowed
 * values (T1 = T0, or none in this function) the function is its one region.
 *
 * `version.header`: the function's OSR version entered at that loop header (CTK-JS-022 design-doc/01 §4.2), named
 * `version.name`, T1 its widened types; `version.osrOf`: the OSR versions of f's loops, which f's generic region calls
 * at their headers (§4.1). */
function wholeFunction(tjs: ModuleOf<TjsIR>, f: AnyFn, strict: boolean, blockContextLength: number, T0: NumberTypes, T1: NumberTypes, access: Access, version: { header?: Block; name?: string; osrOf?: ReadonlyMap<Block, string> } = {}): void {
  if (f.meta.resumeKind && !f.meta.mapsIterable) throw new Refusal('a resumable function');
  const packed = packedInitializers(f);
  const header = version.header ?? null;
  const refuse = (v: V, why: string): Refusal => new Refusal(`${v.loc ? `${v.loc.where} ${v.loc.text}: ` : ''}${why}`, v.loc);
  // a function with a direct entry takes its declared parameters as values, at their types' representations; the
  // others the uniform (closure, receiver, newTarget, argc, argv) (CTK-JS-013 design-doc/01 §3.4). The signature is
  // the static types' (design-doc §5.9)
  const isDirect = T0.direct.has(f.name);
  const declared = declaredParams(f) as V[];
  const paramReps: Rep[] = isDirect ? T0.params.get(f.name)!.map(repOf) : [];
  const resultRep: Rep = isDirect ? repOf(T0.results.get(f.name)!) : 'tagged';
  // the values of this function a profile narrowed: each the type it has without the narrowing
  const narrowed = new Map<V, NumType>();
  if (T1 !== T0) for (const [v, t] of T1.narrowed) if (v.fn === f) narrowed.set(v, t);
  const guardsCalls = T1 !== T0 && ([...T1.guardedCallees.keys()].some(c => c.fn === f) || [...T1.hotCalls].some(c => c.fn === f));
  // with a profile, every function without an exception handler (a guard splits a block: narrow.ts) has a speculative
  // region: its constructions call their targets directly (D6) and its new objects' additions are guarded (D7)
  const speculated = T1 !== T0 && !(f.values() as V[]).some(v => v.kind === 'catch_branch');
  const live = narrowed.size || guardsCalls || speculated || header ? ignLiveness(f) : null;
  // an OSR version's parameters (§4.2): closure, receiver (converted), f's declared parameters at f's representations,
  // then the values the generic region's block for the header takes, at the static types' representations
  const entering = header ? [...(header.params as V[]), ...live!.liveIn(header)] : [];
  const sigReps: Rep[] = header ? ['tagged', 'tagged', ...(isDirect ? paramReps : declared.map((): Rep => 'tagged')), ...entering.map(x => repOf(T0.of(x)))]
    : isDirect ? ['tagged', 'tagged', ...paramReps] : ['tagged', 'tagged', 'tagged', 'int32', 'int32'];
  const names = header ? ['closure', 'receiver', ...declared.map((_, i) => `a${i}`), ...entering.map((_, i) => `v${i}`)]
    : isDirect ? ['closure', 'receiver', ...declared.map((_, i) => `a${i}`)] : ['closure', 'receiver', 'new_target', 'argc', 'argv'];
  const fn = tjs.fn(header ? version.name! : f.name, names, (b0: unknown, closure: V, receiver0: V, ...rest: V[]) => {
    const b = b0 as B;
    const [, argc, argv] = isDirect || header ? [] : rest;
    if (f.meta.mapsIterable) {
      b.ret(b.runtime_call(rest[0], argc, argv, { builtin: 'JSMapIterable' }));
      return;
    }
    // the function's parameters, which every block of both regions sees
    const fnOut = new Map<V, V>();
    const [igClosure, igReceiver] = f.params as V[];
    fnOut.set(igClosure, closure);
    // a sloppy function that uses `this` sees the global object for undefined and null (an OSR version's caller passes
    // it converted)
    fnOut.set(igReceiver, !header && !strict && !f.meta.strict && igReceiver.uses.length ? b.runtime_call(receiver0, { builtin: 'ConvertReceiver' }) : receiver0);
    if (isDirect || header) declared.forEach((p, i) => fnOut.set(p, rest[i]));
    else declared.forEach((p, i) => fnOut.set(p, b.argument(argc, argv, { index: i })));
    // ign's argv parameter: only rest_args and arguments_object read it, from the call's argc and argv
    if (f.meta.argv) fnOut.set((f.params as V[])[f.params.length - 1], b.oddball_constant({ which: 'undefined' }));
    // the region being built: its types, and the tjs value of each ign value (the speculative region's blocks share one
    // map, as dominance allows; each block of the generic region has its own, from its parameters)
    let T = T1;
    let generic = false;
    let out = new Map<V, V>();
    // an OSR version's blocks: those its header reaches; its entry block converts the values it is given (§4.2)
    const rpo = header ? reachedFrom(header) : (tk.std.depthFirst(f).rpo as Block[]);
    const entry = b.current as Block;
    const start = new Map<Block, Block>();
    for (const blk of rpo as Block[]) {
      const t = blk === f.entry && !header ? entry : (b.block(blk.name) as Block);
      start.set(blk, t);
      const ps = b.params(t, blk.params.length) as V[];
      (blk.params as V[]).forEach((p, i) => {
        ARG_REP.set(ps[i], repOf(T.of(p)));
        out.set(p, ps[i]);
      });
    }
    const value = (v: V): V => {
      const r = out.get(v) ?? fnOut.get(v);
      if (r) return r;
      if (generic && CONSTANT_KINDS.has(v.kind)) return remake(v);
      throw new Error(`${f.name}: ${v.kind} has no tjs value`);
    };
    /** x (a tjs value) at representation `to`; `num`: the types prove it a Number (a tagged one then converts without
     * ToNumber). Conversions to a double from a tagged value that may be anything run ToNumber (valueOf: effects) */
    // the function's parameters: their representations (fn.meta.reps is set when the body is built)
    const paramRep = new Map<V, Rep>([closure, receiver0, ...rest].map((p, i) => [p, sigReps[i]!]));
    const repIn = (x: V): Rep => paramRep.get(x) ?? (x.rep as Rep);
    const convert = (x: V, to: Rep, num: boolean): V => {
      const from = repIn(x);
      if (from === to) return x;
      if (to === 'tagged') return from === 'int32' ? b.int32_to_tagged(x) : from === 'float64' ? b.float64_to_tagged(x) : b.bit_to_tagged(x);
      if (to === 'float64') return from === 'int32' ? b.int32_to_float64(x) : from === 'tagged' ? (num ? b.number_to_float64(x) : b.to_float64(x)) : b.to_float64(b.bit_to_tagged(x));
      if (to === 'int32') return b.float64_to_int32(convert(x, 'float64', num));
      if (to === 'bit') return from === 'int32' ? b.int32_to_bit(x) : from === 'float64' ? b.float64_to_bit(x) : b.generic_to_boolean(x);
      throw new Error(`${f.name}: no conversion from ${from} to ${to}`);
    };
    // the conversions without effects, made once per block (a box is a new HeapNumber; a later use in the same block,
    // which it dominates, takes the same one)
    const made = new Map<Block, Map<V, Map<Rep, V>>>();
    const conv = (v: V, to: Rep): V => {
      const x = value(v);
      if (repIn(x) === to) return x;
      const num = isNum(T.of(v));
      if (to !== 'tagged' && repIn(x) === 'tagged' && !num) return convert(x, to, num);
      const here = made.get(b.current as Block) ?? new Map<V, Map<Rep, V>>();
      made.set(b.current as Block, here);
      const byRep = here.get(v) ?? new Map<Rep, V>();
      here.set(v, byRep);
      let r = byRep.get(to);
      if (!r) byRep.set(to, (r = convert(x, to, num)));
      return r;
    };
    const tagged = (v: V): V => conv(v, 'tagged');
    const f64 = (v: V): V => conv(v, 'float64');
    const i32v = (v: V): V => conv(v, 'int32');
    const bit = (v: V): V => conv(v, 'bit');
    const undef = (): V => b.oddball_constant({ which: 'undefined' });
    const str = (s: string): V => b.string_constant({ value: s });
    const i32 = (n: number): V => b.int32_constant({ value: n });
    const call = (builtin: string, ...args: V[]): V => b.runtime_call(...args, { builtin });
    /** a new object of the speculative region, which virtual.ts may make virtual (CTK-JS-017 D7): followed by its
     * addition guard, with no keys yet, whose bailout goes on before the op that allocates it */
    const speculativeObject = (o: V, callee: V | null = null): V => {
      if (!generic && live) b.addition_guard(...(callee ? [callee] : []), bailoutState(null), { keys: '' });
      return o;
    };
    /** a literal's value (CTK-JS-004 design-doc/01 §5.3): the object allocated with the root map of literals of its
     * size, then each property defined in order; an array of its length, then each element stored; nested literals
     * first; a computed value (stored by the code after the literal) undefined until then */
    const literal = (lv: LiteralValue, v: V): V => {
      if (lv.kind === 'computed' || lv.kind === 'hole') return undef();
      if (lv.kind === 'object') {
        const o = lv.nullProto ? call('JSNewObject', i32(1)) : access.ics && lv.properties.length <= 4 ? speculativeObject(b.empty_object()) : call('JSAllocateObjectLiteral', i32(lv.properties.length));
        // each property a definition site of its own (an addition from the literal's root map, cached when compiled
        // code may: CTK-JS-007)
        for (const [k, x] of lv.properties) {
          const value = literal(x, v);
          if (access.ics) b.named_store(o, value, { key: k, entries: 1, inline: 1, kinds: IC_KINDS.transition, define: 1 });
          else call('JSDefineOwn', o, str(k), value);
        }
        return o;
      }
      if (lv.kind === 'array') {
        // Avoid expanding constant tables into a graph of allocation and
        // store calls. The image holds only immutable recipes, never JS arrays.
        if (!access.ics && lv.elements.some(e => e.kind === 'array' && staticElement(e))) {
          // A dynamic row must not disqualify its constant neighbours. Leave
          // placeholders in this tagged array and fill them by the normal path.
          const elements: LiteralValue[] = lv.elements.map(e => staticElement(e) ? e : { kind: 'computed' });
          const a = call('JSCloneArrayLiteral', b.array_recipe({ elements }));
          lv.elements.forEach((e, i) => {
            if (elements[i].kind === 'computed' && e.kind !== 'computed')
              call('JSStoreLiteralElement', a, i32(i), literal(e, v));
          });
          return a;
        }
        const kind = literalKind(lv.elements);
        const a = call('JSAllocateArrayLiteral', i32(lv.elements.length), i32(kind));
        if (packed.allocations.has(v)) return a;
        lv.elements.forEach((e, i) => {
          if (e.kind !== 'hole') call('JSStoreLiteralElement', a, i32(i), literal(e, v));
        });
        return a;
      }
      const x = lv.value;
      if (typeof x === 'number') return b.tagged_constant({ value: x });
      if (typeof x === 'string') return str(x);
      if (typeof x === 'boolean') return b.oddball_constant({ which: String(x) });
      if (x === null) return b.oddball_constant({ which: 'null' });
      throw refuse(v, 'bigint is not compiled yet (a BigInt in a literal: CTK-JS-006)');
    };
    /** a constant's value in the generic region's block being built */
    const remake = (v: V): V => {
      const ty = T.of(v);
      const k = v.kind;
      const r =
        k === 'str' ? str(v.attrs.value)
        : k === 'oddball' ? (ty === 'bool' ? b.bit_constant({ value: v.attrs.which === 'true' ? 1 : 0 }) : b.oddball_constant({ which: v.attrs.which }))
        : ty === 'int32' ? i32(v.attrs.value)
        : ty === 'number' ? b.float64_constant({ value: v.attrs.value })
        : b.tagged_constant({ value: v.attrs.value });
      out.set(v, r);
      return r;
    };
    // ---- the generic region (CTK-JS-012 design-doc/01 §5.9): made only for the parts of ign blocks a resume block
    // reaches. A block of it is an ign block from one op on: from its start, with the block's parameters and the values
    // live into it; from a resume point, with the values live there; all at T0's representations. It runs to the next
    // resume point of its ign block, where it jumps to that point's block, so that every op is in the region at most
    // once however many guards resume in its block
    const pending: (() => void)[] = [];
    const genericAt = new Map<Block, Map<number, Block>>();
    /** the resume points of each ign block: the op positions a bailout goes on from (all known before the generic
     * region is built: only the speculative region has guards) */
    const cuts = new Map<Block, Set<number>>();
    const genericVals = (blk: Block, from: number): V[] => (from === 0 ? [...(blk.params as V[]), ...live!.liveIn(blk)] : live!.before(blk, from));
    const genericBlock = (blk: Block, from = 0): Block => {
      const at = genericAt.get(blk) ?? new Map<number, Block>();
      genericAt.set(blk, at);
      const known = at.get(from);
      if (known) return known;
      const t = b.block(`generic_${blk.name}${from ? `_${from}` : ''}`) as Block;
      COLD.set(t, true);
      at.set(from, t);
      const vals = genericVals(blk, from);
      const ps = b.params(t, vals.length) as V[];
      vals.forEach((x, i) => ARG_REP.set(ps[i], repOf(T0.of(x))));
      pending.push(() => {
        b.at(t);
        out = new Map(vals.map((x, i) => [x, ps[i]]));
        const next = Math.min(...[...(cuts.get(blk) ?? [])].filter(c => c > from), Infinity);
        translate(blk, from, next);
        if (next !== Infinity) b.jump(genericBlock(blk, next).to(...genericVals(blk, next).map(x => conv(x, repOf(T0.of(x))))));
      });
      return t;
    };
    /** the generic region's block for an edge to a loop header that has an OSR version (CTK-JS-022 §4.1): it takes what
     * the header's generic block would, calls the version with them (and the function's parameters) and returns its
     * result; null for any other block. The invocation never comes back to this function's loop */
    const osrBlocks = new Map<Block, Block>();
    const osrCall = (blk: Block): Block | null => {
      const target = version.osrOf?.get(blk);
      if (!target) return null;
      const known = osrBlocks.get(blk);
      if (known) return known;
      const t = b.block(`osr_${blk.name}`) as Block;
      COLD.set(t, true);
      osrBlocks.set(blk, t);
      const vals = genericVals(blk, 0);
      const ps = b.params(t, vals.length) as V[];
      vals.forEach((x, i) => ARG_REP.set(ps[i], repOf(T0.of(x))));
      pending.push(() => {
        b.at(t);
        const r = b.call_direct(closure, fnOut.get(igReceiver)!, ...declared.map(p => fnOut.get(p)!), ...ps, { target, rep: resultRep, hot: 0 });
        b.ret(r);
      });
      return t;
    };
    const edge = (e: { block: Block; args: V[] }) =>
      generic
        ? (osrCall(e.block) ?? genericBlock(e.block)).to(...e.args.map((x, j) => conv(x, repOf(T0.of((e.block.params as V[])[j])))), ...live!.liveIn(e.block).map(x => conv(x, repOf(T0.of(x)))))
        : start.get(e.block)!.to(...e.args.map((x, j) => conv(x, repOf(T.of((e.block.params as V[])[j])))));
    // ---- bailouts: a resume block takes the values live at the guard (and, after an op, the op's own value before its
    // guard), at the speculative region's representations, converts them to T0's, and jumps to the generic region's
    // block of the guard's ign block from the resume point on
    let at: { blk: Block; i: number } = { blk: f.entry as Block, i: 0 };
    let resumes = 0;
    /** a guard's site (S7: its failures are counted under it, and a profile with them narrows nothing there): the ign
     * op's bytecode offset in the function's key, or `entry` for the parameters */
    const siteOf = (v: V | null): string => `${f.meta.key ?? f.name}@${v === null ? 'entry' : (v.loc?.where.split('@').pop() ?? `v${v.id}`)}`;
    const bailoutState = (after: V | null, entry = false): V => {
      const { blk, i } = at;
      const site = siteOf(entry ? null : (after ?? opsOf(blk)[i]));
      const from = after ? i + 1 : i;
      if (from > 0) cuts.set(blk, (cuts.get(blk) ?? new Set()).add(from));
      const vals = live!.before(blk, from).filter(x => x !== after);
      const args = vals.map(value);
      if (after) args.push(out.get(after)!);
      return resumeState(blk, from, vals, args, site, after);
    };
    /** a bailout state with these arguments (the tjs values of vals, then after's), whose resume block goes on in the
     * generic region at blk's from-th op */
    const resumeState = (blk: Block, from: number, vals: V[], args: V[], site: string, after: V | null): V => {
      const r = b.block(`resume${++resumes}`) as Block;
      COLD.set(r, true);
      const ps = b.params(r, args.length) as V[];
      args.forEach((x, j) => ARG_REP.set(ps[j], repIn(x)));
      pending.push(() => {
        b.at(r);
        out = new Map(vals.map((x, j) => [x, ps[j]]));
        if (after) out.set(after, ps[vals.length]);
        b.jump(genericBlock(blk, from).to(...genericVals(blk, from).map(x => conv(x, repOf(T0.of(x))))));
      });
      return b.bailout_state(...args, { to: r.name, site });
    };
    /** a narrowed value's guard: x converted from the representation of its type without the narrowing to its narrowed
     * one */
    const guard = (x: V, to: NumType, state: V): V => {
      const from = repIn(x);
      const rep = repOf(to);
      if (from === 'float64' && rep === 'int32') return b.checked_float64_to_int32(x, state);
      if (from === 'tagged' && rep === 'int32') return b.untag_int32(x, state);
      if (from === 'tagged' && rep === 'float64') return b.untag_float64(x, state);
      if (from === 'tagged' && rep === 'bit') return b.untag_bit(x, state);
      throw new Error(`${f.name}: no guard from ${from} to ${rep}`);
    };
    /** the direct call of a function of the program (CTK-JS-013 design-doc/01 §3.4): its direct entry, the arguments
     * at its parameters' representations (undefined for a missing one, an extra one dropped), or its uniform entry,
     * called directly; a call the profile saw run often, in the speculative region, is one tjs inlines (CTK-JS-017 D4) */
    // `receiver`: a construction's new object (CTK-JS-017 D6) instead of the call's receiver; `valueOf`: the op's value
    // made of the call's (a construction's object)
    const callDirect = (v: V, target: string, receiver: V | null = null, valueOf: (c: V) => V = c => c): V => {
      const [x, y] = v.args as V[];
      const args = v.args.slice(2) as V[];
      const r = receiver ?? tagged(y);
      if (!T.direct.has(target)) return valueOf(b.call_direct(tagged(x), r, ...args.map(tagged), { target, rep: 'tagged', hot: 0 }));
      const ps = T.params.get(target)!.map(repOf);
      const passed = ps.map((r, i) => (i < args.length ? conv(args[i], r) : r === 'tagged' ? undef() : (() => { throw new Error(`${f.name}: a missing argument of ${target} at ${r}`); })()));
      const hot = !generic && T.hotCalls.has(v);
      const c = b.call_direct(tagged(x), r, ...passed, { target, rep: repOf(T.results.get(target)!), hot: hot ? 1 : 0 });
      const value = valueOf(c);
      if (hot) {
        // where a copy of the callee inlined here goes on after a bailout in it (inline.ts): this function's generic
        // region after the call, with the op's value; a bailout state after the call, named by the call
        out.set(v, value);
        c.setAttr('resume', bailoutState(v).attrs.to);
      }
      return value;
    };
    /** whether the op being translated is in a speculative region whose slow paths bail out (CTK-JS-018 §4.6): a
     * function with a profile and no exception handler, outside its generic region */
    const speculative = (): boolean => !generic && speculated && live !== null;
    /** whether the op's slow path bails out (§4.6): in a speculative region, not at a failed site, not in an OSR
     * version (CTK-JS-022 §4.3: there the slow paths are generic arms) */
    const slowBails = (v: V): boolean => speculative() && !access.widened && !access.failed.has(siteOf(v));
    // A switch tests the same SSA value against successive literals. Keep the proof at its
    // first use (earlier effects must run), and never carry it across an unchecked join.
    const checkedStrings = new Map<V, { block: Block; checked: V }[]>();
    let stringDom: Dominators<Block> | undefined;
    const checkedString = (x: V): V => {
      const checks = checkedStrings.get(x) ?? [];
      for (const c of checks) {
        stringDom ??= tk.std.dominators(f);
        if (stringDom.dominates(c.block, at.blk)) return c.checked;
      }
      const checked = b.check_internalized_string(x, bailoutState(null));
      checks.push({ block: at.blk, checked });
      checkedStrings.set(x, checks);
      return checked;
    };
    const stringSite = (v: V): boolean => {
      if (!slowBails(v)) return false;
      const s = feedbackOf(access.fp, v);
      return s?.op === 'strict_eq' && s.operands?.length === 1 && s.operands[0] === 'string';
    };
    /** a slow path's bailout (§4.6): a state before the op, as the op's last argument, and its `bail` attribute */
    const bail = (): V[] => (slowBails(opsOf(at.blk)[at.i]!) ? [bailoutState(null)] : []);
    const bailAttr = (): { bail?: number } => (slowBails(opsOf(at.blk)[at.i]!) ? { bail: 1 } : {});
    /** a named access a profiled run never reached (its function ran, the site did not; not a failed site) */
    const unreached = (v: V): boolean => {
      if (!access.profiled || access.widened || access.failed.has(siteOf(v)) || v.attrs.key === 'length') return false;
      const s = feedbackOf(access.fp, v);
      return !s || s.count === 0;
    };
    /** R3's method loads (CTK-JS-018 §6.2): the plan of a load the call after it dispatches, and the state before the load */
    const methods = new Map<V, { plan: PathAccess[]; state: V }>();
    /** a method call o.k(…) R3 dispatches: the load's only use is the call right after it, with o as the receiver; its
     * profile gives each receiver map a function of the program as a prototype's constant */
    const methodCall = (v: V): PathAccess[] | null => {
      if (!speculative() || !access.ics || access.widened) return null;
      const [call] = v.uses as V[];
      if (v.uses.length !== 1 || call!.kind !== 'call' || call!.args[0] !== v || call!.args[1] !== v.args[0] || (call!.args as V[]).indexOf(v, 1) >= 0) return null;
      if (opsOf(at.blk)[at.i + 1] !== call || access.failed.has(siteOf(call!))) return null;
      const plan = planOf(access, v, siteOf(v));
      return plan && plan.every(p => p.kind === 'const') ? plan : null;
    };
    /** whether every receiver a load's profile saw had its key as an own data property of a known map */
    const ownData = (v: V): boolean => {
      const s = feedbackOf(access.fp, v);
      const rs = s?.receivers ?? [];
      if (!s || !rs.length || s.megamorphic) return false;
      return rs.every(r => {
        if (r.map === undefined || (r.holder ?? (s.holders?.length === 1 ? s.holders[0] : undefined)) !== 'own') return false;
        const t = access.maps[r.map]?.transitions.find(([k]) => k === v.attrs.key);
        return !!t && !((t[1] as number) & 8);
      });
    };
    const translateOp = (v: V): void => {
      const k = v.kind;
      b.origin(v);
      if (v.loc) b.loc(v.loc.where, v.loc.text);
      const a = (i: number): V => tagged(v.args[i] as V);
      // a narrowed value is made at the type it has without the narrowing, then guarded
      const guarded = !generic && narrowed.has(v);
      const ty = guarded ? narrowed.get(v)! : T.of(v);
      // the value at its type's representation (a tagged result of a Number type, `**`'s, converts without a check)
      const set = (r: V) => out.set(v, convert(r, repOf(ty), isNum(ty)));
      const condition = (_v: V, c: V): void => void set(c);
      const [x, y] = v.args as V[];
      const tx = x ? T.of(x) : 'none';
      const ty2 = y ? T.of(y) : 'none';
      // a narrowed int32 arithmetic op on int32s: the checked op, which bails out before it (with its operands)
      if (guarded && T.of(v) === 'int32' && k in CHECKED && tx === 'int32' && (k === 'inc' || k === 'dec' || k === 'neg' || ty2 === 'int32')) {
        const op = CHECKED[k];
        const operands = k === 'inc' || k === 'dec' ? [i32v(x), i32(1)] : k === 'neg' ? [i32v(x)] : [i32v(x), i32v(y)];
        out.set(v, b[op](...operands, bailoutState(null), { checks: checksOf2(k, x, y).join(',') }));
        return;
      }
      if (k === 'smi' || k === 'num') set(ty === 'int32' ? i32(v.attrs.value) : ty === 'number' ? b.float64_constant({ value: v.attrs.value }) : b.tagged_constant({ value: v.attrs.value }));
      else if (k === 'str') set(str(v.attrs.value));
      else if (k === 'oddball') set(ty === 'bool' ? b.bit_constant({ value: v.attrs.which === 'true' ? 1 : 0 }) : b.oddball_constant({ which: v.attrs.which }));
      // ---- numbers (CTK-JS-013 design-doc/01 §3.2, §3.3): unboxed where the types say so; each operand that may be
      // anything is converted by ToNumber, in operand order
      else if ((k === 'add' || k === 'sub') && ty === 'int32') set(b[k === 'add' ? 'int32_add' : 'int32_sub'](i32v(x), i32v(y)));
      else if (k === 'add' && isNum(tx) && isNum(ty2)) set(b.float64_add(f64(x), f64(y)));
      else if (k in F64_BINARY) set(b[F64_BINARY[k]](f64(x), f64(y)));
      else if (k in I32_BINARY) set(b[I32_BINARY[k]](i32v(x), i32v(y)));
      else if (k === 'shr') set(b.uint32_to_float64(b.int32_shr_logical(i32v(x), i32v(y))));
      else if (k === 'inc' && ty === 'int32') set(b.int32_add(i32v(x), i32(1)));
      else if (k === 'inc' || k === 'dec') set(b[k === 'inc' ? 'float64_add' : 'float64_sub'](f64(x), b.float64_constant({ value: 1 })));
      else if (k === 'neg' && isNum(tx)) set(b.float64_neg(f64(x)));
      else if (k === 'bitnot') set(b.int32_xor(i32v(x), i32(-1)));
      else if (k === 'to_number' || k === 'to_numeric') set(tx === 'int32' ? value(x) : f64(x));
      else if (k in ORDER && tx === 'int32' && ty2 === 'int32') condition(v, b[`int32_${ORDER[k]}`](i32v(x), i32v(y)));
      else if (k in ORDER && (isNum(tx) || isNum(ty2))) condition(v, b[`float64_${ORDER[k]}`](f64(x), f64(y)));
      else if ((k === 'eq' || k === 'strict_eq') && tx === 'int32' && ty2 === 'int32') condition(v, b.int32_eq(i32v(x), i32v(y)));
      else if ((k === 'eq' || k === 'strict_eq') && isNum(tx) && isNum(ty2)) condition(v, b.float64_eq(f64(x), f64(y)));
      // ---- generic
      else if (k === 'add' && access.ics && stringAddSite(access, v)) set(b.string_add(a(0), a(1), ...bail(), bailAttr()));
      else if (BINARY_OPS.has(k)) set(b.generic_binary(a(0), a(1), { operator: k }));
      else if (UNARY_OPS.has(k)) set(b.generic_unary(a(0), { operator: k }));
      else if (k === 'strict_eq' && (x.kind === 'str' || y.kind === 'str') && stringSite(v)) {
        const literal = x.kind === 'str' ? 0 : 1;
        condition(v, b.string_identity(checkedString(a(1 - literal)), a(literal)));
      }
      else if (COMPARE_OPS.has(k)) condition(v, b.generic_compare(a(0), a(1), { operator: k }));
      else if (k === 'ref_eq') {
        const t = fusedTypeof(v);
        condition(v, t ? b.generic_typeof_is(tagged(t.of), { literal: t.literal }) : b.generic_compare(a(0), a(1), { operator: 'strict_eq' }));
      } else if (k === 'typeof') {
        // only its fused uses (typeof x === 'literal') need no string
        if ((v.uses as V[]).every(u => u.kind === 'ref_eq' && fusedTypeof(u))) return;
        set(call('Typeof', a(0)));
      } else if (k === 'is') condition(v, b.generic_is(a(0), { which: v.attrs.which }));
      else if (k === 'to_boolean') condition(v, bit(v.args[0] as V));
      else if (k === 'not') condition(v, b.bit_not(bit(v.args[0] as V)));
      else if (k === 'to_string') set(call('ToString', a(0)));
      else if (k === 'to_name') set(call('ToName', a(0)));
      else if (k === 'throw_if_hole') call('JSThrowIfHole', a(0), str(v.attrs.key));
      // ---- globals, contexts, closures
      else if (k === 'global_get' && accessPlan(access, v)) set(b.global_load(...bail(), { key: v.attrs.key, inside_typeof: v.attrs.inside_typeof ? 1 : 0, ...bailAttr() }));
      else if (k === 'global_get') set(v.attrs.inside_typeof ? call('JSLoadGlobalInsideTypeof', str(v.attrs.key)) : call('LoadGlobal', str(v.attrs.key)));
      else if (k === 'global_set') call('JSStoreGlobal', str(v.attrs.key), a(0));
      else if (k === 'context') set(call('FunctionContext', a(0)));
      else if (k === 'ctx_new') set(call('AllocateContext', a(0), i32(v.attrs.slots < 0 ? blockContextLength : 2 + v.attrs.slots)));
      else if (k === 'ctx_get') set(b.load_context_slot(a(0), { depth: v.attrs.depth, slot: v.attrs.slot }));
      else if (k === 'ctx_set') call('StoreContextSlot', a(0), i32(v.attrs.depth), i32(v.attrs.slot), a(1));
      else if (k === 'template_object') set(call('JSGetTemplateObject', b.template_site({ site: v.attrs.site, raw: v.attrs.raw, cooked: v.attrs.cooked })));
      else if (k === 'class_builder' && v.attrs.publicMethods) set(call('JSClassBuilder'));
      else if (k === 'closure') set(b.create_closure(a(0), { target: v.attrs.target }));
      // ---- objects (CTK-JS-004 design-doc/01 §5)
      else if (k === 'new_object') set(access.ics && !v.attrs.null_proto ? speculativeObject(b.empty_object()) : call('JSNewObject', i32(v.attrs.null_proto ? 1 : 0)));
      else if (k === 'new_array') set(call('JSNewArray'));
      else if (k === 'object_literal') set(literal({ kind: 'object', properties: v.attrs.properties, nullProto: !!v.attrs.null_proto }, v));
      else if (k === 'array_literal') set(literal({ kind: 'array', elements: v.attrs.elements }, v));
      else if (k === 'clone_object') set(call('CloneObject', a(0), i32(v.attrs.flags)));
      else if (k === 'instance_of') set(call('InstanceOf', a(0), a(1)));
      else if (k === 'to_object') set(call('ToObject', a(0)));
      else if (k === 'for_in_keys') set(call('ForInEnumerate', a(0)));
      else if (k === 'for_in_length') set(call('ForInLength', a(0)));
      else if (k === 'for_in_continue') condition(v, b.generic_compare(a(0), a(1), { operator: 'lt' }));
      else if (k === 'for_in_next') set(call('ForInNext', a(0), a(1), a(2)));
      else if (k === 'for_in_step') set(b.generic_unary(a(0), { operator: 'inc' }));
      else if ((k === 'rest_args' || k === 'arguments_object') && isDirect) throw new Error(`${f.name}: ${k} in a function with a direct entry`);
      else if (k === 'rest_args') set(call('CreateRestParameter', argc, argv, i32(v.attrs.from)));
      else if (k === 'arguments_object') set(call('CreateUnmappedArguments', argc, argv));
      else if (k === 'runtime' && v.attrs.target === 'DefineAccessorPropertyUnchecked') set(call('JSDefineAccessor', a(0), a(1), a(2), a(3), a(4)));
      else if (k === 'runtime' && v.attrs.target === '_CopyDataProperties') set(call('JSCopyDataProperties', a(0), a(1)));
      else if (k === 'runtime' && v.attrs.target === 'HaveSameMap') set(call('JSHaveSameMap', a(0), a(1)));
      else if (k === 'runtime' && v.attrs.target === 'ThrowIteratorResultNotAnObject') set(call('JSThrowIteratorResultNotAnObject', a(0)));
      else if (k === 'runtime' && v.attrs.target === 'ThrowPatternAssignmentNonCoercible') set(call('JSThrowPatternAssignmentNonCoercible', a(0)));
      else if (k === 'runtime' && v.attrs.target === '_CopyDataPropertiesWithExcludedPropertiesOnStack') {
        const keys = call('JSNewArray');
        for (let i = 1; i < v.args.length; i++) call('JSArrayPush', keys, a(i));
        set(call('JSCopyDataPropertiesExcluding', a(0), keys));
      }
      // R3 (CTK-JS-018 §6): a method load whose only use is the call that follows it is made by that call's dispatch
      else if (k === 'get_named' && methodCall(v)) methods.set(v, { plan: methodCall(v)!, state: bailoutState(null) });
      // a named access the training run never reached, in the speculative region: a bailout (CTK-JS-018 §4.6, V8's
      // soft deoptimization); the rest of the ign block is unreachable code, which simplify removes
      else if ((k === 'get_named' || k === 'set_named') && speculative() && access.ics && unreached(v)) {
        b.branch('deopt', [bailoutState(null)], []);
        b.at(b.block('unreached') as Block);
        if (k === 'get_named') set(undef());
      } else if ((k === 'get_named' || k === 'set_named' || k === 'define_own') && accessPlan(access, v)) {
        const p = accessPlan(access, v)!;
        // R1's plan (CTK-JS-018 §4.5): access.ts splits the op into a map check (with this state) and field accesses
        const plan = speculative() && k !== 'define_own' ? planOf(access, v, siteOf(v)) : null;
        const attrs = { key: v.attrs.key, entries: p.entries, inline: p.inline, kinds: p.kinds, ...(plan ? { plan: JSON.stringify(plan) } : {}) };
        // an access left to its inline cache whose every receiver had key as an own data property: a miss bails out
        // instead of running a getter, so that nothing it does is unknown to maps.ts (CTK-JS-018 §4.6)
        const dataOnly = !plan && k === 'get_named' && speculative() && !access.widened && ownData(v);
        const state = plan || dataOnly ? [bailoutState(null)] : [];
        if (k === 'get_named') set(b.named_load(a(0), ...state, { ...attrs, length: p.length, ...(dataOnly ? bailAttr() : {}) }));
        else b.named_store(a(0), a(1), ...state, { ...attrs, define: k === 'define_own' ? 1 : 0 });
      } else if ((k === 'get_keyed' || k === 'set_keyed') && accessPlan(access, v)) {
        // an int32 index stays one (the fast path takes it as it is)
        const key = T.of(y) === 'int32' ? i32v(y) : a(1);
        // R1e: an access whose profile saw no index out of bounds and no hole bails out on a miss (CTK-JS-018 §4.6)
        const s = speculative() && !access.widened ? feedbackOf(access.fp, v) : undefined;
        const inBounds = !!s?.count && !s.outOfBounds && !s.hole;
        const extra = inBounds ? bail() : [];
        const attrs = inBounds ? bailAttr() : {};
        // `doubles`: 0 at a load that bails out on a miss and whose profile saw no double (lowerKeyedLoad's `double`)
        if (k === 'get_keyed') set(b.keyed_load(a(0), key, ...extra, { doubles: inBounds && !s.results?.includes('heapnumber') ? 0 : 1, ...attrs }));
        else b.keyed_store(a(0), key, a(2), ...extra, attrs);
      }
      else if (k === 'get_named') set(call('GetProperty', a(0), str(v.attrs.key)));
      else if (k === 'set_named') call('JSSetNamed', a(0), str(v.attrs.key), a(1));
      else if (k === 'get_keyed') set(call('JSGetKeyed', a(0), a(1)));
      else if (k === 'set_keyed') call('JSSetKeyed', a(0), a(1), a(2));
      else if (k === 'define_own') call('JSDefineOwn', a(0), str(v.attrs.key), a(1));
      else if (k === 'define_own_keyed') {
        const index = packed.stores.get(v);
        if (index !== undefined) call('JSStoreLiteralElement', a(0), i32(index), a(2));
        else call(v.attrs.set_name ? 'JSDefineOwnKeyedSetName' : 'JSDefineOwnKeyed', a(0), a(1), a(2));
      }
      else if (k === 'delete') set(call('JSDelete', a(0), a(1), i32(v.attrs.strict ? 1 : 0)));
      else if (k === 'has') set(call('JSHas', a(0), a(1)));
      // ---- calls
      // `s.charCodeAt(i)`: the built-in's work inline when the callee is it (CTK-JS-007 design-doc/01 §5.7)
      else if (k === 'call' && !generic && methods.has(x)) {
        // R3: a map dispatch on the receiver, an edge per map; each edge's block reads the cell's constant (the method)
        // and goes to its function's arm, which calls it directly (inline.ts inlines it, knowing the receiver's maps);
        // no map of the profile: a bailout before the method's load, which the generic region makes again
        const { plan, state } = methods.get(x)!;
        const rep = repOf(ty);
        const join = b.block('dispatched') as Block;
        const [r] = b.params(join, 1) as V[];
        ARG_REP.set(r, rep);
        const o = tagged(y);
        const byFn = new Map<string, Block>();
        const edges: Block[] = [];
        for (const p of plan) {
          if (!byFn.has(p.fn!)) {
            const arm = b.block('method') as Block;
            ARG_REP.set((b.params(arm, 1) as V[])[0]!, 'tagged');
            byFn.set(p.fn!, arm);
          }
          edges.push(b.block('method_map') as Block);
        }
        const els = b.block('no_method') as Block;
        COLD.set(els, true);
        b.branch('map_dispatch', [o], [...edges.map(e => e.to()), els.to()], { paths: plan.map(p => p.map).join(';') });
        plan.forEach((p, i) => {
          b.at(edges[i]!);
          b.jump(byFn.get(p.fn!)!.to(b.cell_constant({ path: p.map, key: x.attrs.key, function: p.fn })));
        });
        b.at(els);
        b.branch('deopt', [state], []);
        for (const [fn, arm] of byFn) {
          b.at(arm);
          out.set(x, (arm.params as V[])[0]!);
          b.jump(join.to(convert(callDirect(v, fn), rep, isNum(ty))));
        }
        b.at(join);
        out.set(v, r);
      }
      else if (k === 'call' && access.ics && isCharCodeAt(v)) set(b.char_code_at(a(0), a(1), T.of(v.args[2] as V) === 'int32' ? i32v(v.args[2] as V) : a(2), ...bail(), bailAttr()));
      // a known built-in's call (CTK-JS-015 design-doc/01 §5): its work directly when the callee is it
      else if (k === 'call' && access.ics && knownCallOf(access, T, v)) {
        const known = knownCallOf(access, T, v)!;
        const args = (v.args as V[]).slice(2);
        const values = known.work === 'f64.sqrt' ? [f64(args[0]!)] : args.map((_, i) => a(i + 2));
        set(b.known_call(a(0), a(1), ...values, ...bail(), { work: known.work, ...bailAttr() }));
      }
      else if (k === 'call' && T.callees.has(v)) set(callDirect(v, T.callees.get(v)!));
      else if (k === 'call' && !generic && T.guardedCallees.has(v) && !access.failed.has(siteOf(v))) {
        // the functions a profile saw the call call (CTK-JS-017 D3): the callee compared with each one's closures and
        // that one called directly; none of them, the generic call, in a cold block. The results join at the
        // representation of their types' join; the fallback's tagged result is guarded to it (a bailout after the call,
        // which the call does not run again)
        const rep = repOf(ty);
        const join = b.block('called') as Block;
        const [r] = b.params(join, 1) as V[];
        ARG_REP.set(r, rep);
        const callee = tagged(x);
        for (const target of T.guardedCallees.get(v)!) {
          const arm = b.block('call_target') as Block;
          const next = b.block('not_target') as Block;
          b.br(b.closure_is(callee, { target }), arm.to(), next.to());
          b.at(arm);
          const c = callDirect(v, target);
          b.jump(join.to(convert(c, rep, isNum(ty))));
          b.at(next);
        }
        // none of them: a bailout before the call, which the generic region makes (CTK-JS-018 §5.3, Q3: the speculative
        // region is never rejoined after a generic call); outside a speculative region, the generic call
        COLD.set(b.current as Block, true);
        if (speculative() && !access.widened) b.branch('deopt', [bailoutState(null)], []);
        else {
          let c = b.call_js(...(v.args as V[]).map(tagged));
          if (rep !== 'tagged') {
            out.set(v, c);
            c = guard(c, ty, bailoutState(v));
          }
          b.jump(join.to(c));
        }
        b.at(join);
        out.set(v, r);
      } else if (k === 'call') set(b.call_js(...(v.args as V[]).map(tagged)));
      // `new F(…)` of a known F, or of the functions a profile saw constructed (CTK-JS-017 D6): per target, the callee
      // compared with its closures, the new object allocated inline from its initial map, F's direct entry called with
      // it, and the result an object F returned, or the new object; anything else Construct, in a cold block
      else if (k === 'construct' && !generic && live && access.ics && v.args[0] === v.args[1] && [...(T.callees.has(v) ? [T.callees.get(v)!] : (T.guardedCallees.get(v) ?? []))].some(t => T.direct.has(t))) {
        const targets = (T.callees.has(v) ? [T.callees.get(v)!] : T.guardedCallees.get(v)!).filter(t => T.direct.has(t));
        const callee = tagged(x);
        const arms: [Block, string][] = [];
        for (const target of targets) {
          const arm = b.block('construct_target') as Block;
          const next = b.block('not_construct_target') as Block;
          b.br(b.closure_is(callee, { target }), arm.to(), next.to());
          arms.push([arm, target]);
          b.at(next);
        }
        // none of them: Construct, and the function goes on in its generic region after the op (a bailout that S7
        // counts), so that one target's new object reaches the code after the op through no join (D7)
        COLD.set(b.current as Block, true);
        out.set(v, b.construct_js(...(v.args as V[]).map(tagged)));
        b.branch('deopt', [bailoutState(v)], []);
        const join = arms.length > 1 ? (b.block('constructed') as Block) : null;
        const [r] = join ? (b.params(join, 1) as V[]) : [];
        if (r) ARG_REP.set(r, 'tagged');
        for (const [arm, target] of arms) {
          b.at(arm);
          const o = speculativeObject(b.new_receiver(callee), callee);
          const value = callDirect(v, target, o, c => (c.rep === 'tagged' ? b.construct_result(c, o) : o));
          if (join) b.jump(join.to(value));
          else set(value);
        }
        if (join) {
          b.at(join);
          set(r!);
        }
      }
      // new: Construct (a built-in constructor makes its object; a function written in JavaScript gets one of its initial
      // map)
      else if (k === 'construct') set(b.construct_js(...(v.args as V[]).map(tagged)));
      // ---- spread and iteration (runtime/iterate.rtq): the arguments before the spread one in an array, then what
      // the spread one yields
      else if (k === 'call_spread' || k === 'construct_spread') {
        const list = call('JSNewArray');
        for (let i = 2; i < v.args.length - 1; i++) call('JSArrayPush', list, a(i));
        const args = call('JSSpreadArguments', list, a(v.args.length - 1));
        set(call(k === 'call_spread' ? 'JSCallSpread' : 'JSConstructSpread', a(0), a(1), args));
      } else if (k === 'array_from') set(call('CreateArrayFromIterable', a(0)));
      else if (k === 'get_iterator') set(call('GetIterator', a(0)));
      else if (k === 'regexp') set(call('JSCreateRegExpLiteral', str(v.attrs.pattern), str(v.attrs.flags)));
      // ---- exceptions
      else if (k === 'caught') set(b.take_exception());
      else if (k === 'raise') b.raise(a(0));
      else if (k === 'swap_message') set(undef());
      else if (k === 'throw') b.branch('throw', [a(0)], []);
      // ---- control
      else if (k === 'jump') b.jump(edge(v.edges[0]));
      else if (k === 'br') b.br(bit(v.own[0] as V), edge(v.edges[0]), edge(v.edges[1]));
      else if (k === 'switch') {
        const cases = v.attrs.cases as number[];
        b.switch(tagged(v.own[0] as V), cases.map((c, i) => [c, edge(v.edges[i])]), edge(v.edges[cases.length]));
      } else if (k === 'ret') b.ret(conv(v.own[0] as V, resultRep));
      else throw refuse(v, `${k}${v.kind === 'runtime' ? ` ${v.attrs.target}` : ''} is not compiled yet`);
      // any other narrowed value: guarded after its op, which a bailout does not run again
      if (guarded && out.has(v)) out.set(v, guard(out.get(v)!, T.of(v), bailoutState(v)));
    };
    /** the ops of an ign block from the i-th on (before the `until`-th), in the region being built */
    const translate = (blk: Block, from: number, until = Infinity): void => {
      const ops = opsOf(blk);
      for (let i = from; i < Math.min(ops.length, until); i++) {
        at = { blk, i };
        // translate.ts splits immediately after a protected operation. Mid branches to its handler
        // from inside the operation, so convert the pre-throw live values before emitting it.
        // The normal edge, unlike the handler, can depend on the result.
        const next = ops[i + 1];
        if (next?.kind === 'catch_branch') {
          const handler = edge(next.edges[0]);
          translateOp(ops[i]);
          b.origin(next);
          b.branch('catch_branch', [], [handler, edge(next.edges[1])]);
          i++;
          continue;
        }
        translateOp(ops[i]);
      }
    };
    const rpoIndex = new Map((rpo as Block[]).map((x, i) => [x, i]));
    // an OSR version's entry (CTK-JS-022 §4.2): the constants its blocks use from before the header made again; each
    // value it is given converted to the widened types' representation, a narrower one by a guard whose bailout goes on
    // in this version's generic region at the header with the values as given; then the header
    if (header) {
      b.at(entry);
      at = { blk: header, i: 0 };
      const reached = new Set(rpo);
      for (const blk of rpo)
        for (const v of opsOf(blk))
          for (const x of [...(v.args as V[]), ...((v.own ?? []) as V[]), ...((v.edges ?? []) as { args: V[] }[]).flatMap(e => e.args)])
            if (CONSTANT_KINDS.has(x.kind) && !reached.has(x.block as Block) && !out.has(x)) remake(x);
      const given = rest.slice(declared.length);
      const enter = (x: V, p: V, site: V | null): V => {
        const to = repOf(T.of(x));
        const from = repIn(p);
        if (from === to) return p;
        const narrows = to === 'int32' ? from !== 'int32' : (to === 'float64' || to === 'bit') && from === 'tagged';
        return narrows ? guard(p, T.of(x), resumeState(header, 0, entering, given, siteOf(site), null)) : convert(p, to, isNum(T.of(x)));
      };
      for (const p of declared) if (narrowed.has(p)) out.set(p, enter(p, fnOut.get(p)!, null));
      const entered = entering.map((x, j) => enter(x, given[j]!, x));
      const n = header.params.length;
      live!.liveIn(header).forEach((x, j) => out.set(x, entered[n + j]!));
      b.jump(start.get(header)!.to(...entered.slice(0, n)));
    }
    for (const blk of rpo as Block[]) {
      b.at(start.get(blk)!);
      // the narrowed parameters: guarded at the entry, which bails out to the generic region's entry
      if (blk === f.entry && declared.some(p => narrowed.has(p))) {
        at = { blk, i: 0 };
        const state = bailoutState(null, true);
        for (const p of declared) if (narrowed.has(p)) out.set(p, guard(fnOut.get(p)!, T.of(p), state));
      }
      // R2c: a loop header's state at its entry, which resumes the generic region at the header (CTK-JS-018 §5.2)
      if (speculative() && opsOf(blk).length && (blk.preds as Block[]).some(p => rpoIndex.get(p)! >= rpoIndex.get(blk)!)) {
        at = { blk, i: 0 };
        b.loop_entry(bailoutState(null));
      }
      translate(blk, 0);
    }
    generic = true;
    T = T0;
    while (pending.length) pending.shift()!();
    b.origin();
    b.loc(null);
  });
  fn.meta.reps = sigReps;
  fn.meta.result = resultRep;
  fn.meta.direct = isDirect || !!header;
  fn.meta.name = f.name;
  // an OSR version: the header it is entered at (CTK-JS-022)
  if (header) fn.meta.osr = header.name;
  fn.meta.key = f.meta.key;
  fn.meta.bytecodeSize = f.meta.bytecodeSize;
}

// ---------------------------------------------------------------- the module
export interface WholeProgram {
  /** Static transformations selected before Mid optimization. */
  ssrSelections?: SsrSelections;
  ir: ModuleOf<MidIR>;
  shell: WasmModule;
  names: string[];
  module: RuntimeModule;
  image: Image;
  tjs: ModuleOf<TjsIR>;
  /** the program's functions: compiled, refused (and why), and named by closures without IR */
  compiled: string[];
  rejected: Map<string, string>;
  rejectedAt: Map<string, Loc | null>;
  withoutIR: string[];
  /** the profile compiled with, matched with the program's functions (null: none) */
  profile: ProfileMatch | null;
  /** the guards of speculated code, by their number in countBailouts's output */
  guards: GuardSite[];
  /** the OSR versions made, per function (CTK-JS-022; null without a profile, or with them off) */
  osr: Map<string, string[]> | null;
  /** the built-in functions kept and left out (prune.ts) */
  pruned: PruneResult;
}

/** the JavaScript name of a function a closure names: its listing's name, or the name of one never compiled. V8's
 * listing prints a function's debug name, which for an anonymous function is the name its parser inferred from the
 * context (`obj.method`, `console.log.f`: identifiers joined by dots); such a function's `name` is empty (CTK-JS-004
 * design-doc/01 §13.10) */
const jsName = (target: string, f?: AnyFn, declaration?: { name: string }): string =>
  functionNameOf((f?.meta.name as string | undefined) ?? declaration?.name ?? target);

/** which guards of speculated code fail whatever their values (CTK-JS-014's tests of the bailout paths): every one, or
 * about one in three, chosen by a seed (the guard's number in the module and the seed, hashed) */
export type ForcedBailouts = 'all' | { seed: number };

type SsrSelections = Partial<Record<SsrExperiment | 'construction', number>>;
export type SsrExperiment = 'iteration' | 'props' | 'strings' | 'dispatch' | 'output' | 'scan';

export interface WholeOptions {
  /** Install readStdin() for hosts providing WASI fd_read. */
  stdin?: boolean;
  /** Opt-in project-local experiments. Omission keeps the ordinary compiler. */
  ssrExperiments?: readonly SsrExperiment[];
  /** the collector's options (rtq/gc.ts: the stress mode's interval, the heap verifier) */
  gc?: GcOptions;
  /** a training run's profile (speculateWhole) */
  profile?: Profile;
  /** guards made to fail (a test of the generic regions: the output stays node's) */
  bailouts?: ForcedBailouts;
  /** count each guard's failures and print them to standard error at exit (S7: `ctk-js-bailout <i> <count>` lines,
   * read back by bailoutCounts) */
  countBailouts?: boolean;
  /** keep every built-in function, reachable or not (prune.ts; default false) */
  keepBuiltins?: boolean;
  /** property access through inline caches (CTK-JS-007; default true): false gives the generic builtins alone */
  ics?: boolean;
  /** the engine tiers a function up only when it is entered (V8's Wasm, which has no on-stack replacement): no hot call
   * is inlined into a function training entered fewer than HOT times (CTK-JS-017 D4; default false, the native build) */
  tierUpOnEntry?: boolean;
  /** load elimination over the speculative regions (CTK-JS-018 R2, maps.ts; default true): false for differential runs */
  eliminateLoads?: boolean;
  /** OSR versions of long-running loops, which a bailout goes on in at the next loop header (CTK-JS-022; default true):
   * false for the A/B (tools/bench-js's ours-pgo-no-osr) */
  osr?: boolean;
}

/** a guard of a compiled program (WholeProgram.guards): its site and its op; `version` 2 for an OSR version's guard
 * (CTK-JS-022 §4.5) */
export interface GuardSite {
  site: string;
  guard: string;
  version?: number;
}

/** The failed guards a program compiled with countBailouts printed to standard error, as a profile's bailouts; and its
 * standard error without those lines. */
export function bailoutCounts(p: WholeProgram, stderr: string): { bailouts: BailoutCount[]; rest: string } {
  const counts = new Map<string, BailoutCount>();
  const rest: string[] = [];
  for (const line of stderr.split(/(?<=\n)/)) {
    const m = /^ctk-js-bailout (\d+) (\d+)\n?$/.exec(line);
    if (!m) {
      rest.push(line);
      continue;
    }
    const g = p.guards[Number(m[1])];
    if (!g) throw new Error(`bailout of guard ${m[1]}: the program has ${p.guards.length}`);
    const id = `${g.site} ${g.guard} ${g.version ?? 1}`;
    const c = counts.get(id) ?? { ...g, count: 0 };
    c.count += Number(m[2]);
    counts.set(id, c);
  }
  return { bailouts: [...counts.values()], rest: rest.join('') };
}

/** whether forced bailouts make guard number n fail */
const forcedOf = (f: ForcedBailouts | undefined): ((n: number) => boolean) | null => {
  if (!f) return null;
  if (f === 'all') return () => true;
  return n => {
    let h = (Math.imul(n + 1, 0x9e3779b1) ^ Math.imul(f.seed + 1, 0x85ebca6b)) >>> 0;
    h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d) >>> 0;
    return (h ^ (h >>> 13)) % 3 === 0;
  };
};

function wholeRuntime(strict: boolean, opts: WholeOptions) {
  const m = new RuntimeModule(TAGGING, { pages: 1, maxPages: MAX_PAGES, start: 0 });
  m.gc = { ...opts.gc };
  m.strict = strict;
  m.importFunction('wasi_snapshot_preview1', 'fd_write', ['i32', 'i32', 'i32', 'i32'], ['i32']);
  if (opts.stdin) m.importFunction('wasi_snapshot_preview1', 'fd_read', ['i32', 'i32', 'i32', 'i32'], ['i32']);
  m.importFunction('wasi_snapshot_preview1', 'clock_time_get', ['i32', 'i64', 'i32'], ['i32']);
  const image = new Image();
  image.stdin = !!opts.stdin;
  m.image = image;
  image.tableIndex = n => m.tableIndex(n);
  const builtins = new Set(lower(checkedRuntime(), m));
  return { m, image, builtins };
}

function installFeedback(image: Image, icEntries: number, cells: number): IcContext {
  const functions = new Map<string, number>();
  for (const [f, n] of image.builtinFunctions) if (!functions.has(n)) functions.set(n, f);
  const ic: IcContext = { vector: image.fixedArray(new Array(4 * Math.max(1, icEntries)).fill(0)), state: image.object('RuntimeState'), global: image.object('GlobalObject'), functionOf: n => functions.get(n) ?? 0, emptyObjectMap: image.object('ObjectFunctionMap'), cells };
  image.setTagged(ic.state - HEAP_OBJECT_TAG, fieldOffset('FixedArray', 'objects') + 8 * STATE.feedbackVector, ic.vector);
  if (cells) image.setTagged(ic.state - HEAP_OBJECT_TAG, fieldOffset('FixedArray', 'objects') + 8 * STATE.mapCells, cells);
  return ic;
}

function finishImage(m: RuntimeModule, image: Image, main: number, counters: number | null): void {
  m.define('_start', [], [], rt => {
    const closure = rt.call('CreateClosure', rt.taggedConst(main), rt.imageObject('NativeContext'));
    rt.call('RunMain', closure);
    if (counters !== null) rt.call('DumpBailouts', rt.taggedConst(counters));
    rt.ret();
  });
  m.exported = n => n === '_start';
  // the memory: the image, the root stack, then the heap
  const { datas, end } = image.finish();
  m.datas.push(...datas);
  const base = Math.ceil(end / 8) * 8;
  m.gc.image = { end, objects: image.objects };
  m.memory.rootStack = { base, size: ROOT_STACK_BYTES };
  m.memory.start = base + ROOT_STACK_BYTES;
  m.memory.pages = Math.ceil((m.memory.start + HEAP_BYTES) / PAGE);
}

function removeDeadBlocks(fn: AnyFn): void {
  const rpo = tk.std.depthFirst(fn).rpo as Block[];
  if (rpo.length === fn.blocks.length) return;
  const live = new Set(rpo);
  fn.removeBlocks((fn.blocks as Block[]).filter(x => !live.has(x)));
  fn.orderBlocks(rpo);
}

/** Compile a whole program: ign to one mid module with `_start` (WASI), with WholeOptions. */
export function compileWhole(module: ModuleOf<IgnIR>, opts: WholeOptions = {}): WholeProgram {
  const { tjs, rejected, rejectedAt, profile, dynamicKeys, osr } = speculateWhole(module, { profile: opts.profile, ics: opts.ics, tierUpOnEntry: opts.tierUpOnEntry, eliminateLoads: opts.eliminateLoads, osr: opts.osr });
  const selections: SsrSelections = {};
  if (opts.ssrExperiments?.includes('strings')) selections.strings = guardLiteralChains(tjs);
  if (opts.ssrExperiments?.includes('dispatch')) selections.dispatch = 0;
  if (opts.ssrExperiments?.includes('props')) selections.props = selectProps(tjs);
  if (opts.ssrExperiments?.includes('iteration')) {
    selections.iteration = selectIteration(tjs);
    if (opts.ics !== false) selections.construction = selectConstruction(tjs, MAX_ENTRIES, IC_KINDS.ownField | IC_KINDS.transition | IC_KINDS.double);
  }
  const { m, image, builtins } = wholeRuntime(!!module.meta.strict, opts);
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
  for (const f of tjs.fns) {
    if (builtins.has(callName(f.name))) throw new Error(`the program's function ${f.name} has the name of a runtime builtin`);
    m.declare(callName(f.name), [T, T, T, 'i32', 'i32'], [T]);
    if (f.meta.direct) m.declare(directName(f.name), ...sigOf(f));
  }
  for (const f of tjs.fns) {
    const w = { selections, sfiOf, image, fns, forced, guards, counters, stateIndex, ic, icAt, ics: opts.ics !== false, cellsOf, sets };
    if (!f.meta.direct) {
      m.define(callName(f.name), [T, T, T, 'i32', 'i32'], [T], (rt, ...ps) => lowerWholeBody(rt, f, ps, w));
      continue;
    }
    m.define(directName(f.name), ...sigOf(f), (rt, ...ps) => lowerWholeBody(rt, f, ps, w));
    m.define(callName(f.name), [T, T, T, 'i32', 'i32'], [T], (rt, closure, receiver, _newTarget, argc, argv) => defineAdapter(rt, f, closure, receiver, argc, argv));
  }
  // _start: the program's function, called with an undefined receiver and no arguments
  const main = module.fns[0]?.name ?? 'main';
  finishImage(m, image, sfiOf(main), counters);
  const { ir, shell, names } = m.finish();
  // a handler no throwing op reaches any more (a try whose ops the types made unboxed, CTK-JS-013) is not reached in
  // mid either: its block goes, so that it does not use values its missing predecessors would have defined
  const program = new Set(tjs.fns.flatMap(f => [callName(f.name), directName(f.name)]));
  for (const fn of ir.fns as AnyFn[]) {
    if (!program.has(fn.name)) continue;
    removeDeadBlocks(fn);
  }
  if (opts.ssrExperiments?.includes('scan')) selections.scan = selectScan(tjs, ir);
  const pruned = pruneBuiltins(shell, ir, image, opts.keepBuiltins ? 'keepBuiltins' : dynamicKeys);
  if (opts.ssrExperiments?.includes('output')) selections.output = selectOutput(ir, shell);
  keepRoots(ir, m);
  // the inline caches' miss handlers stay calls: each site's cold path calls one, and mid's inliner would copy the
  // handler (and the generic access it makes) into every site, which made React's mid six times larger (CTK-JS-007)
  for (const fn of ir.fns as AnyFn[]) if (IC_MISS_HANDLERS.has(fn.name)) (fn.meta as { noinline?: boolean }).noinline = true;
  removeDeadFunctions(shell, ir);
  return { ssrSelections: selections, pruned, ir, shell, names: [...(ir.meta as ModuleMeta).fnNames], module: m, image, tjs, compiled: tjs.fns.filter(f => !f.meta.osr).map(f => f.name), rejected, rejectedAt, withoutIR, profile, guards: sites, osr };
}



interface WholeLowering {
  selections: SsrSelections;
  sfiOf: (target: string) => number;
  image: Image;
  /** the program's functions in tjs, by name (a direct call's callee: whether it has a direct entry) */
  fns: Map<string, AnyFn>;
  /** forced bailouts: whether guard number n fails whatever its value */
  forced: ((n: number) => boolean) | null;
  /** the guards lowered so far (their numbers) */
  guards: { n: number };
  /** S7's counters (a ByteArray of the image: an int32 per bailout state), and each state's number */
  counters: number | null;
  stateIndex: Map<V, number>;
  /** the inline caches (CTK-JS-007): the feedback vector, and each site's first entry */
  ic: IcContext;
  icAt: Map<V, number>;
  /** inline caches and the fast paths that go with them (CTK-JS-007), off with --no-ics */
  ics: boolean;
  /** each function's map cells by profile map id (CTK-JS-018 §3.3), and each check's or dispatch's set of cells (an image
   * FixedArray of their indices, for FillMapCell) */
  cellsOf: Map<AnyFn, Map<string, Cell>>;
  sets: Map<V, number>;
}

/** what a function's compiled code assumes of one map path's maps, per key (CTK-JS-018 §3.2; access.ts makes them) */
export interface ClaimEntry {
  key: string;
  kind: 'own' | 'store' | 'const' | 'absent' | 'add';
  /** own, store, add: the field's handler (FieldHandler's word: offset, properties and Double bits) */
  handler?: number;
  /** const: the function of the program whose closure the prototype holds */
  fn?: string;
}
const CLAIM_KIND = { own: 0, store: 1, const: 2, absent: 3, add: 4 } as const;
const CLAIM_FLAGS = { epoch: 1, writes: 2, double: 4 } as const;
/** a map cell of a function (runtime/ics.rtq): its first word, whether it depends on the epoch, its claim's entries */
interface Cell extends CellRef {
  entries: ClaimEntry[];
}

/** The program's map cells (CTK-JS-018 §3.3): one per (function, map path) its split accesses use, each with its claim
 * (an image FixedArray), in one image FixedArray (0: none); and each check's and dispatch's set of cells. */
function mapCells(tjs: ModuleOf<TjsIR>, image: Image, sfiOf: (target: string) => number): { cells: number; cellsOf: Map<AnyFn, Map<string, Cell>>; sets: Map<V, number> } {
  const smi = (n: number): number => n * 2 ** 32;
  const words: number[] = [];
  const cellsOf = new Map<AnyFn, Map<string, Cell>>();
  for (const f of tjs.fns as AnyFn[]) {
    const claims = f.meta.claims as Record<string, ClaimEntry[]> | undefined;
    if (!claims) continue;
    const mine = new Map<string, Cell>();
    for (const [path, entries] of Object.entries(claims)) {
      const epoch = entries.some(x => x.kind === 'const' || x.kind === 'absent' || x.kind === 'add');
      const flags = (epoch ? CLAIM_FLAGS.epoch : 0) | (entries.some(x => x.kind === 'store' || x.kind === 'add') ? CLAIM_FLAGS.writes : 0) | (entries.some(x => x.handler !== undefined && x.handler & 32) ? CLAIM_FLAGS.double : 0);
      const claim = image.fixedArray([smi(flags), ...entries.flatMap(x => [image.string(x.key), smi(CLAIM_KIND[x.kind]), x.kind === 'const' ? sfiOf(x.fn!) : smi(x.handler ?? 0)])]);
      mine.set(path, { index: words.length, epoch, entries });
      words.push(0, 0, claim, ...entries.map(() => 0));
    }
    cellsOf.set(f, mine);
  }
  const sets = new Map<V, number>();
  for (const f of tjs.fns as AnyFn[])
    for (const v of f.values() as V[])
      if (v.kind === 'check_maps' || v.kind === 'map_dispatch') {
        const paths = (v.attrs.paths as string).split(/[;,]/);
        sets.set(v, image.fixedArray(paths.map(p => smi(cellsOf.get(f)!.get(p)!.index))));
      }
  return { cells: words.length ? image.fixedArray(words) : 0, cellsOf, sets };
}

const midOf = (m: RuntimeModule, rep: Rep | undefined): MidType => (rep === 'tagged' ? m.tagged : rep === 'float64' ? 'f64' : 'i32');

/** a function's uniform entry, when it has a direct one (CTK-JS-013 design-doc/01 §3.4): the arguments read (undefined
 * past argc), the direct entry called, its result boxed; an exception it signalled by the pending exception alone
 * (an untagged result) becomes the `exception` root. A closed function with an untagged parameter is called only
 * directly: its uniform entry aborts, so that a wrong analysis fails loudly */
function defineAdapter(rt: Rt, f: AnyFn, closure: V, receiver: V, argc: V, argv: V): void {
  const reps = (f.meta.reps as Rep[]).slice(2);
  if (reps.some(r => r !== 'tagged')) {
    rt.abort(ABORT.internal);
    return;
  }
  const args = reps.map((_, i) => tagged(rt.argument(argc, argv, rt.int32(i))));
  const r = rt.call(directName(f.name), tagged(closure), tagged(receiver), ...args);
  const result = f.meta.result as Rep;
  if (result === 'tagged') {
    rt.ret(r);
    return;
  }
  const threw = rt.label('threw');
  rt.markCold(threw);
  rt.branchOut(rt.hasPending(), threw);
  rt.ret(tagged(result === 'float64' ? rt.float64ToNumber(r) : result === 'int32' ? rt.numberFromInt32(r) : rt.booleanFrom(r)));
  rt.bind(threw);
  rt.ret(rt.root('exception'));
}

/** the unboxed tjs ops that are one mid op */
const F64_MID: Record<string, string> = {
  float64_add: 'f64.add',
  float64_sub: 'f64.sub',
  float64_mul: 'f64.mul',
  float64_div: 'f64.div',
  float64_neg: 'f64.neg',
  float64_eq: 'f64.eq',
  float64_lt: 'f64.lt',
  float64_le: 'f64.le',
  float64_gt: 'f64.gt',
  float64_ge: 'f64.ge',
  int32_to_float64: 'f64.convert_i32_s',
  uint32_to_float64: 'f64.convert_i32_u',
};

/** ToInt32 of a double: in (-2^31 - 1, 2^31) the truncation (NaN fails the test and takes the slow path, which gives 0);
 * elsewhere Rt.float64ToInt32's exact modulo, cold */
function float64ToInt32(rt: Rt, x: V): V {
  const b = rt.b as B;
  const done = rt.label('int32', ['i32']);
  const slow = rt.label('to_int32');
  rt.markCold(slow);
  rt.branchOut(b['i32.eqz'](b['f64.lt'](b['f64.abs'](x), rt.float64(2 ** 31))), slow);
  rt.goto(done, b['i32.trunc_sat_f64_s'](x));
  rt.bind(slow);
  rt.goto(done, rt.float64ToInt32(x));
  return rt.bind(done)[0];
}

/** JavaScript's % on doubles: two positive int32s inline (their remainder is positive, so never -0), anything else
 * Float64Mod (generic.rtq: musl's fmod), cold */
function float64Mod(rt: Rt, x: V, y: V): V {
  const b = rt.b as B;
  const done = rt.label('mod', ['f64']);
  const slow = rt.label('fmod');
  rt.markCold(slow);
  const xi = b['i32.trunc_sat_f64_s'](x);
  const yi = b['i32.trunc_sat_f64_s'](y);
  const exact = b['i32.and'](b['f64.eq'](b['f64.convert_i32_s'](xi), x), b['f64.eq'](b['f64.convert_i32_s'](yi), y));
  const positive = b['i32.and'](b['i32.gt_s'](xi, rt.int32(0)), b['i32.gt_s'](yi, rt.int32(0)));
  rt.branchOut(b['i32.eqz'](b['i32.and'](exact, positive)), slow);
  rt.goto(done, b['f64.convert_i32_s'](b['i32.rem_u'](xi, yi)));
  rt.bind(slow);
  rt.goto(done, rt.call('Float64Mod', x, y));
  return rt.bind(done)[0];
}

/** the double of a tagged value the types prove a Number: a Smi's value, or a HeapNumber's (its address derived and
 * loaded at once) */
function numberToFloat64(rt: Rt, x: V): V {
  const done = rt.label('f64', ['f64']);
  const smi = rt.label('smi');
  const heap = rt.label('heap_number');
  rt.branch(rt.isSmi(x), smi, heap);
  rt.bind(smi);
  rt.goto(done, rt.smiToFloat64(x));
  rt.bind(heap);
  rt.goto(done, rt.heapNumberValue(x));
  return rt.bind(done)[0];
}

function lowerWholeBody(rt: Rt, f: AnyFn, params: V[], w: WholeLowering): void {
  const b = rt.b as B;
  const m = rt.module;
  const throws = checkedRuntime().throws;
  const out = new Map<V, V>();
  // values of representation tagged are roots for the collector's root pass (rtq/gc.ts)
  (f.params as V[]).forEach((p, i) => out.set(p, p.rep === 'tagged' ? tagged(params[i]) : params[i]));
  // the blocks in reverse postorder, then the resume blocks and the generic region (CTK-JS-014), which tjs reaches only
  // through the bailout_state of a guard; they use only their parameters and the entry block's values
  const { rpo: reached } = tk.std.depthFirst(f);
  const rpo = [...(reached as Block[]), ...(f.blocks as Block[]).filter(x => !(reached as Block[]).includes(x))];
  const start = new Map<Block, Block>();
  for (const blk of rpo as Block[]) {
    const mb = blk === f.entry ? (b.current as Block) : (b.block(blk.name) as Block);
    if (COLD.has(blk)) COLD.set(mb, true);
    start.set(blk, mb);
    const ps = typedParams(b, mb, (blk.params as V[]).map(p => midOf(m, ARG_REP.get(p) as Rep)));
    (blk.params as V[]).forEach((p, i) => out.set(p, ps[i]));
  }
  const of = (v: V): V => {
    const r = out.get(v);
    if (!r) throw new Error(`${f.name}: ${v.kind} has no mid value`);
    return r;
  };
  const edge = (e: { block: Block; args: V[] }) => start.get(e.block)!.to(...e.args.map(of));
  let propagate: Block | null = null;
  let conts = 0;
  // what the function returns when it throws: the `exception` root, or with an untagged result a zero (the pending
  // exception says it threw; CTK-JS-013 design-doc/01 §3.4)
  const result = f.meta.result as Rep;
  const thrown = (): V => (result === 'tagged' ? rt.root('exception') : result === 'float64' ? rt.float64(0) : rt.int32(0));
  /** the handler edge of the block being lowered, when it ends with catch_branch */
  let handler: (() => unknown) | null = null;
  /** after an op that may have thrown: to the handler, or out of the function */
  const guard = (threw: V): void => {
    const cont = b.block(`ok${++conts}`) as Block;
    if (handler) b.br(threw, handler(), cont.to());
    else {
      if (!propagate) {
        propagate = b.block('propagate') as Block;
        COLD.set(propagate, true);
      }
      b.br(threw, propagate.to(), cont.to());
    }
    b.at(cont);
  };
  const threwTagged = (r: V): V => rt.compareTagged('eq', r, rt.root('exception'));
  /** the map cells of a check's or dispatch's paths (CTK-JS-018 §3.3) */
  const cellsFor = (fn: AnyFn, v: V): Map<string, CellRef> => {
    const mine = w.cellsOf.get(fn)!;
    return new Map((v.attrs.paths as string).split(/[;,]/).map(p => [p, mine.get(p)!]));
  };
  const cellRefs = (v: V): CellRef[] => [...cellsFor(f, v).values()];
  /** a guard (CTK-JS-014): to the resume block its bailout_state names, with the state's values, when c is not zero */
  const bailIf = (c0: V, state: V, counted = true): void => {
    const c = counted && w.forced?.(w.guards.n++) ? rt.int32(1) : c0;
    const cont = b.block(`ok${++conts}`) as Block;
    if (COLD.has(b.current as Block)) COLD.set(cont, true);
    const resume = start.get(f.block(state.attrs.to as string))!.to(...(state.args as V[]).map(of));
    if (w.counters === null) b.br(c, resume, cont.to());
    else {
      // S7: the state's counter incremented on the way to its resume block
      const count = b.block(`count${conts}`) as Block;
      COLD.set(count, true);
      b.br(c, count.to(), cont.to());
      b.at(count);
      const at = rt.element(rt.taggedConst(w.counters), fieldOffset('ByteArray', 'bytes'), rt.int32(4 * w.stateIndex.get(state)!), 1);
      rt.store(at, 'i32', b['i32.add'](rt.load(at, 'i32'), rt.int32(1)));
      b.jump(resume);
    }
    b.at(cont);
  };
  /** a slow path's bailout (CTK-JS-018 §4.6): always to the state's resume block; `x` the value the code that follows
   * (unreached) takes */
  const bailOut = (state: V, x: V): V => {
    bailIf(rt.int32(1), state, false);
    return x;
  };
  /** whether forced bailouts make the next guard fail (a check whose every path must then bail out) */
  const forcedNext = (): boolean => !!w.forced?.(w.guards.n++);
  /** 1 when the double d is not the int32 i (NaN, a fraction, out of range, or -0) */
  const notInt32 = (d: V, i: V): V =>
    b['i32.or'](b['f64.ne'](b['f64.convert_i32_s'](i), d), b['i32.and'](b['i32.eqz'](i), b['i64.lt_s'](b['i64.reinterpret_f64'](d), b['i64.const'](0n))));
  /** a call of a builtin; when it may throw, the test after it */
  const builtin = (name: string, ...args: V[]): V => {
    const r = rt.call(name, ...args);
    if (throws.has(name)) guard(m.sig(name).results[0] === m.tagged ? threwTagged(r) : rt.hasPending());
    return r;
  };
  const constant = (x: number): V => {
    if (isSmiNumber(x)) return rt.taggedConst(x * 2 ** 32);
    return rt.taggedConst(w.image.number(x));
  };
  const eq = (x: V, t: V): V => rt.compareTagged('eq', x, t);
  // Only use after ruling out a Smi. Both string encodings have canonical maps.
  const canonical = (x: V): V => {
    const map = rt.loadMap(x);
    return b['i32.or'](eq(map, rt.root('InternalizedOneByteString')), eq(map, rt.root('InternalizedTwoByteString')));
  };
  const IS: Record<string, (x: V) => V> = {
    null: x => eq(x, rt.oddball('null')),
    undefined: x => eq(x, rt.oddball('undefined')),
    nullish: x => b['i32.or'](eq(x, rt.oddball('null')), eq(x, rt.oddball('undefined'))),
    true: x => eq(x, rt.oddball('true')),
    false: x => eq(x, rt.oddball('false')),
    receiver: x => {
      const kind = rt.call('TypeofKind', x);
      return b['i32.or'](b['i32.eq'](kind, rt.int32(4)), b['i32.eq'](kind, rt.int32(5)));
    },
  };
  // ---- doubles (CTK-JS-015 design-doc/01 §3.4): a narrowed load (keyed_load or Math.sqrt's known_call, then its
  // untag_float64 guard with nothing but its bailout state between them) is lowered as one, so that a double element's
  // double needs no box (a Double field's is R1's load_field, CTK-JS-018); a
  // double boxed only to be stored (float64_to_tagged whose every use is a store's value: named_store, keyed_store, and
  // R1's store_field and store_transition, CTK-JS-021) is boxed by the store, on the paths that need a tagged value
  const fusedLoads = new Map<V, V>();
  const storedDoubles = new Set<V>();
  for (const blk of f.blocks as Block[]) {
    const vs = blk.values() as V[];
    vs.forEach((v, i) => {
      if ((v.kind === 'keyed_load' || (v.kind === 'known_call' && v.attrs.work === 'f64.sqrt')) && w.ics) {
        const u = (v.uses as V[]).find(x => x.kind === 'untag_float64');
        if (!u || !(v.uses as V[]).every(x => x === u || (x.kind === 'bailout_state' && x === u.args[1]))) return;
        const j = vs.indexOf(u);
        if (j > i && vs.slice(i + 1, j).every(x => x.kind === 'bailout_state')) fusedLoads.set(v, u);
      }
      const storedAt = (x: V): number => (x.kind === 'named_store' || x.kind === 'store_field' || x.kind === 'store_transition' ? 1 : x.kind === 'keyed_store' ? 2 : -1);
      if (v.kind === 'float64_to_tagged' && w.ics && v.uses.length && (v.uses as V[]).every(x => storedAt(x) >= 0 && x.args[storedAt(x)] === v && x.args.indexOf(v) === storedAt(x))) storedDoubles.add(v);
    });
  }
  const fusedUntags = new Map<V, ReturnType<Rt['label']>>();
  const dispatched = w.selections.dispatch !== undefined ? new Set<V>() : undefined;
  /** a stored value: a double boxed by the store, a value known to be a Smi (an int32 tagged: a Smi with the i64
   * tagging; a Smi constant), or a tagged value */
  const stored = (x: V): StoredValue =>
    storedDoubles.has(x) ? { f64: of(x.args[0] as V) }
    : (x.kind === 'int32_to_tagged' && TAGGING.type === 'i64') || (x.kind === 'tagged_constant' && isSmiNumber(x.attrs.value)) ? { smi: of(x) }
    : NOT_NUMBERS.has(x.kind) || (x.kind === 'runtime_call' && NOT_NUMBER_BUILTINS.has(x.attrs.builtin as string)) ? { other: of(x) }
    : { tagged: of(x) };
  for (const blk of rpo as Block[]) {
    b.at(start.get(blk)!);
    const term = blk.terminator as V | undefined;
    handler = term && term.kind === 'catch_branch' ? () => edge(term.edges[0]) : null;
    for (const v of blk.values() as V[]) {
      const k = v.kind;
      if (k === 'arg') continue;
      if (storedDoubles.has(v)) continue;
      b.origin(v);
      if (v.loc) b.loc(v.loc.where, v.loc.text);
      let r: V | undefined;
      const a = (i: number): V => of(v.args[i] as V);
      if (k === 'int32_constant') r = rt.int32(v.attrs.value);
      else if (k === 'tagged_constant') r = constant(v.attrs.value);
      else if (k === 'oddball_constant') r = v.attrs.which === 'hole' ? rt.root('the_hole') : rt.oddball(v.attrs.which);
      else if (k === 'string_constant') r = rt.taggedConst(w.image.string(v.attrs.value));
      else if (k === 'array_recipe') r = rt.taggedConst(arrayRecipe(w.image, v.attrs.elements));
      else if (k === 'template_site') {
        const { site, raw, cooked } = v.attrs;
        r = rt.taggedConst(w.image.named_('template:' + site, () => w.image.fixedArray([
          root('undefined'), ...[...raw, ...cooked].map(s => s === null ? root('undefined') : w.image.string(s)),
        ])));
      }
      else if (k === 'argument') r = rt.argument(a(0), a(1), rt.int32(v.attrs.index));
      else if (k === 'generic_binary') r = builtin(BINARY_BUILTIN[v.attrs.operator], a(0), a(1));
      else if (k === 'generic_unary') r = builtin(UNARY_BUILTIN[v.attrs.operator], a(0));
      else if (k === 'check_internalized_string') {
        // Training sees JavaScript strings, including noncanonical strings. On a miss
        // resume before the comparison so that GenericStrictEqual can compare content.
        const x = a(0);
        const state = v.args[1] as V;
        bailIf(rt.isSmi(x), state);
        bailIf(b['i32.eqz'](canonical(x)), state, false);
        r = x;
      }
      else if (k === 'branch_internalized') {
        const heap = b.block(`string${++conts}`);
        b.br(rt.isSmi(a(0)), edge(v.edges[1]), heap.to());
        b.at(heap);
        b.br(canonical(a(0)), edge(v.edges[0]), edge(v.edges[1]));
      }
      else if (k === 'string_identity') r = rt.compareTagged('eq', a(0), a(1));
      else if (k === 'generic_compare') r = builtin(COMPARE_BUILTIN[v.attrs.operator], a(0), a(1));
      else if (k === 'generic_to_boolean') r = builtin('ToBoolean', a(0));
      else if (k === 'generic_is') r = IS[v.attrs.which](a(0));
      else if (k === 'generic_typeof_is') {
        const kind = rt.call('TypeofKind', a(0));
        r = (TYPEOF_CODES[v.attrs.literal] ?? []).reduce((acc: V, code) => b['i32.or'](acc, b['i32.eq'](kind, rt.int32(code))), rt.int32(0));
      } else if (k === 'bit_to_tagged') r = rt.booleanFrom(a(0));
      else if (k === 'bit_not') r = b['i32.eqz'](a(0));
      else if (k === 'runtime_call' && v.attrs.builtin === 'ConvertReceiver') {
        // a sloppy function's `this`: a JS receiver is its own, tested inline; the builtin (cold) for undefined, null
        // and primitives. Every inlined sloppy method starts with one (CTK-JS-017: sched's loop ran 14 of these calls)
        const x = a(0);
        const done = rt.label('receiver', [m.tagged]);
        const object = rt.label('receiver_object');
        const convert = rt.label('convert_receiver');
        rt.markCold(convert);
        rt.branch(rt.isSmi(x), convert, object);
        rt.bind(object);
        const [r0, r1] = receiverRange();
        const same = rt.label('receiver_same');
        rt.branch(rt.inRange(rt.loadInt32Field(rt.loadMap(x), fieldOffset('Map', 'instanceType')), r0, r1), same, convert);
        rt.bind(same);
        rt.goto(done, x);
        rt.bind(convert);
        rt.goto(done, builtin('ConvertReceiver', x));
        r = rt.bind(done)[0];
      } else if (k === 'runtime_call') {
        const name = v.attrs.builtin as string;
        if (m.sig(name).results[0] !== m.tagged) throw new Error(`${f.name}: runtime_call ${name} does not give a tagged value`);
        r = builtin(name, ...(v.args as V[]).map(of));
      } else if (k === 'iteration_guard') {
        // A slow call can return true and mutate the receiver. Keep the
        // descriptor proof separate from the observed JavaScript result.
        const slow = rt.label('no_field');
        const done = rt.label('descriptor', [m.tagged]);
        rt.markCold(slow);
        rt.branchOut(rt.compareTagged('ne', a(0), rt.taggedConst(w.ic.functionOf('FunctionPrototypeCall'))), slow);
        rt.branchOut(rt.compareTagged('ne', a(1), rt.taggedConst(w.ic.functionOf('ObjectPrototypeHasOwnProperty'))), slow);
        rt.goto(done, v.args.length === 6 ? builtin('IterationStableField', a(2), a(3), a(4), a(5))
          : builtin('IterationField', a(2), a(3), a(4)));
        rt.bind(slow);
        rt.goto(done, rt.root('the_hole'));
        r = rt.bind(done)[0];
      } else if (k === 'guarded_own_call') {
        const slow = rt.label('ordinary_call');
        const done = rt.label('own', [m.tagged]);
        rt.markCold(slow);
        rt.branchOut(eq(a(4), rt.root('the_hole')), slow);
        rt.goto(done, rt.oddball('true'));
        rt.bind(slow);
        const c = rt.callJS(a(0), a(1), [a(2), a(3)]);
        guard(threwTagged(c));
        rt.goto(done, c);
        r = rt.bind(done)[0];
      } else if (k === 'call_js') {
        const [callee, receiver, ...args] = (v.args as V[]).map(of);
        r = rt.callJS(callee, receiver, args);
        guard(threwTagged(r));
      } else if (k === 'construct_js') {
        const [callee, newTarget, ...args] = (v.args as V[]).map(of);
        // with the caches on, `new F` of an ordinary constructor allocates inline and calls F (CTK-JS-007 §5.8)
        r = w.ics ? lowerConstruct(rt, callee, newTarget, args, threwTagged, () => rt.callWithArguments('Construct', [callee, newTarget], args)) : rt.callWithArguments('Construct', [callee, newTarget], args);
        guard(threwTagged(r));
      } else if (k === 'call_direct') {
        const target = v.attrs.target as string;
        const args = (v.args as V[]).map(of);
        if (w.fns.get(target)!.meta.direct) {
          r = rt.call(directName(target), ...args);
          guard(v.rep === 'tagged' ? threwTagged(r) : rt.hasPending());
        } else {
          const [callee, receiver, ...rest] = args;
          r = rt.callWithArguments(callName(target), [callee, receiver, rt.oddball('undefined')], rest);
          guard(threwTagged(r));
        }
      }
      // ---- guards (CTK-JS-014; CTK-JS-012 design-doc/01 §5.9)
      else if (k === 'bailout_state') continue;
      else if (k === 'closure_is') {
        // whether x is a closure of the target (CTK-JS-018 R4): not a Smi, a JSFunction, its `shared` the target's
        // SharedFunctionInfo; inline, whatever mid's inliner would do with a call
        const x = a(0);
        const done = rt.label('closure_is', ['i32']);
        const object = rt.label('closure_object');
        const fn = rt.label('closure_function');
        const no = rt.label('closure_not');
        rt.branch(rt.isSmi(x), no, object);
        rt.bind(object);
        const { first, last } = runtimeClass('JSFunction').types;
        const type = rt.loadInt32Field(rt.loadMap(x), fieldOffset('Map', 'instanceType'));
        rt.branch(first === last ? b['i32.eq'](type, rt.int32(first)) : rt.inRange(type, first, last), fn, no);
        rt.bind(fn);
        rt.goto(done, rt.compareTagged('eq', rt.loadTaggedField(x, fieldOffset('JSFunction', 'shared')), rt.taggedConst(w.sfiOf(v.attrs.target as string))));
        rt.bind(no);
        rt.goto(done, rt.int32(0));
        r = rt.bind(done)[0];
      }
      else if (k === 'new_receiver') r = lowerNewReceiver(rt, a(0));
      else if (k === 'addition_guard') {
        const keys = v.attrs.keys ? (v.attrs.keys as string).split(',') : [];
        const state = (v.args as V[])[v.args.length - 1]!;
        if (keys.length) lowerAdditionGuard(rt, w.ic, v.args.length === 2 ? a(0) : null, w.icAt.get(v)!, keys.map(key => w.image.string(key)), bad => bailIf(bad, state));
      }
      else if (k === 'construct_result') {
        // the call's result when it is an object (a JSReceiver), else the new object
        const x = a(0);
        const done = rt.label('construct_value', [m.tagged]);
        const object = rt.label('construct_object');
        const other = rt.label('construct_other');
        rt.branch(rt.isSmi(x), other, object);
        rt.bind(object);
        const [r0, r1] = receiverRange();
        const yes = rt.label('construct_is_object');
        rt.branch(rt.inRange(rt.loadInt32Field(rt.loadMap(x), fieldOffset('Map', 'instanceType')), r0, r1), yes, other);
        rt.bind(yes);
        rt.goto(done, x);
        rt.bind(other);
        rt.goto(done, a(1));
        r = rt.bind(done)[0];
      }
      else if (k === 'untag_bit') {
        // true or false, else a bailout
        const x = a(0);
        const t = rt.compareTagged('eq', x, rt.oddball('true'));
        bailIf(b['i32.eqz'](b['i32.or'](t, rt.compareTagged('eq', x, rt.oddball('false')))), v.args[1] as V);
        r = t;
      }
      else if (k in ARITH) {
        const [x, y] = (v.args as V[]).slice(0, ARITH[k].arity).map(of);
        const state = v.args[ARITH[k].arity] as V;
        const tests = CHECK_TESTS[k];
        const checks = checksOf(v);
        for (const c of checks) if (tests[c]!.when === 'before') bailIf(tests[c]!.test(b, x, y, x), state);
        r = k === 'checked_int32_neg' ? b['i32.sub'](rt.int32(0), x) : b[MID[ARITH[k].plain]](x, y);
        for (const c of checks) if (tests[c]!.when === 'after') bailIf(tests[c]!.test(b, x, y, r!), state);
      } else if (k === 'checked_float64_to_int32') {
        const d = a(0);
        const i = b['i32.trunc_sat_f64_s'](d);
        bailIf(notInt32(d, i), v.args[1] as V);
        r = i;
      } else if (k === 'untag_int32' || k === 'untag_float64') {
        // a Smi inline; a HeapNumber cold (for untag_int32, one that holds an int32: CTK-JS-012 §8.1); else a bailout
        const x = a(0);
        const state = v.args[1] as V;
        const ty = k === 'untag_int32' ? 'i32' : 'f64';
        const done = rt.label('untagged', [ty]);
        const smi = rt.label('smi');
        const heap = rt.label('not_smi');
        rt.markCold(heap);
        rt.branch(rt.isSmi(x), smi, heap);
        rt.bind(smi);
        rt.goto(done, ty === 'i32' ? rt.smiUntag(x) : rt.smiToFloat64(x));
        rt.bind(heap);
        bailIf(b['i32.eqz'](rt.hasMap(x, HEAP_NUMBER_MAP)), state);
        const d = rt.heapNumberValue(x);
        if (ty === 'i32') {
          const i = b['i32.trunc_sat_f64_s'](d);
          bailIf(notInt32(d, i), state);
          rt.goto(done, i);
        } else rt.goto(done, d);
        r = rt.bind(done)[0];
        // a fused load's double-field path joins here
        const joined = fusedUntags.get(v);
        if (joined) {
          rt.goto(joined, r);
          r = rt.bind(joined)[0];
        }
      }
      // ---- split property accesses (CTK-JS-018 §4.7; ics.ts)
      else if (k === 'check_maps') {
        const state = v.args[1] as V;
        if (forcedNext()) bailIf(rt.int32(1), state, false);
        else lowerCheckMaps(rt, w.ic, a(0), cellRefs(v), w.sets.get(v)!, bad => bailIf(bad, state, false));
      } else if (k === 'map_dispatch') {
        // one edge per group of paths, then `else`; the cold fill's index (into the flattened paths) picks the group
        const o = a(0);
        const groups = (v.attrs.paths as string).split(';').map(g => g.split(','));
        const els = v.edges[groups.length];
        if (forcedNext()) b.jump(edge(els));
        else {
          const fill = b.block(`fill${++conts}`) as Block;
          COLD.set(fill, true);
          const notSmi = b.block(`dispatch${++conts}`) as Block;
          b.br(rt.isSmi(o), fill.to(), notSmi.to());
          b.at(notSmi);
          const map = rt.loadMap(o);
          const cells = cellsFor(f, v);
          groups.forEach((g, gi) =>
            g.forEach(p => {
              const next = b.block(`dispatch${++conts}`) as Block;
              b.br(cellHit(rt, w.ic, map, cells.get(p)!), edge(v.edges[gi]), next.to());
              b.at(next);
            }),
          );
          b.jump(fill.to());
          b.at(fill);
          const ri = rt.call('FillMapCell', o, rt.taggedConst(w.sets.get(v)!));
          groups.flat().forEach((p, j) => {
            const next = b.block(`dispatch${++conts}`) as Block;
            COLD.set(next, true);
            b.br(b['i32.eq'](ri, rt.int32(j)), edge(v.edges[groups.findIndex(g => g.includes(p))]), next.to());
            b.at(next);
          });
          b.jump(edge(els));
        }
      } else if (k === 'load_field') r = lowerLoadField(rt, a(0), v.attrs.space as string, v.attrs.offset as number, !!v.attrs.double);
      else if (k === 'store_field') {
        const state = v.args[2] as V;
        lowerStoreField(rt, a(0), stored(v.args[1] as V), v.attrs.space as string, v.attrs.offset as number, !!v.attrs.double, bad => bailIf(bad, state, false));
      } else if (k === 'store_transition') {
        const state = v.args[2] as V;
        const cell = w.cellsOf.get(f)!.get(v.attrs.path as string)!;
        const j = cell.entries.findIndex(x => x.kind === 'add' && x.key === v.attrs.key);
        lowerStoreTransition(rt, a(0), stored(v.args[1] as V), () => cellWord(rt, w.ic, cell.index + 3 + j), v.attrs.offset as number, !!v.attrs.double, bad => bailIf(bad, state, false));
      } else if (k === 'loop_entry') {
        // R2c's loop-entry state (maps.ts erases it; with load elimination off it stays, and is nothing)
      } else if (k === 'cell_constant') {
        const cell = w.cellsOf.get(f)!.get(v.attrs.path as string)!;
        const j = cell.entries.findIndex(x => x.kind === 'const' && x.key === v.attrs.key);
        r = cellWord(rt, w.ic, cell.index + 3 + j);
      }
      // ---- property access through inline caches (CTK-JS-007 design-doc/01 §5; ics.ts)
      else if (k === 'named_load' || k === 'named_store' || k === 'global_load') {
        const at = w.icAt.get(v)!;
        const site = [rt.taggedConst(w.ic.vector), rt.int32(at)];
        const key = rt.taggedConst(w.image.string(v.attrs.key));
        // a site of no entries (a `length` a profile saw on strings alone) owns no words of the vector: its miss is the
        // generic lookup, never a miss handler, which would fill the next site's entry (CTK-JS-007, PR #59)
        const loadMiss = (): V => (v.attrs.entries ? builtin('LoadICMiss', a(0), key, ...site, rt.int32(v.attrs.entries), rt.int32(ALL_LOAD_KINDS)) : builtin('GetProperty', a(0), key));
        if (k === 'named_load' && v.attrs.bail) {
          // in the speculative region, a miss runs no JavaScript (CTK-JS-018 §4.6): a data miss handler, the hole a bailout
          r = lowerNamedLoad(rt, w.ic, a(0), at, v.attrs as never, () => {
            const x = builtin('LoadICDataMiss', a(0), key, ...site, rt.int32(v.attrs.entries), rt.int32(ALL_LOAD_KINDS));
            bailIf(rt.compareTagged('eq', x, rt.root('the_hole')), v.args[1] as V);
            return x;
          });
        } else if (k === 'named_load') r = lowerNamedLoad(rt, w.ic, a(0), at, v.attrs as never, loadMiss);
        else if (k === 'named_store') {
          if (!v.attrs.entries) throw new Error(`${f.name}: a store site without entries`);
          lowerNamedStore(rt, w.ic, a(0), stored(v.args[1] as V), at, v.attrs as never, value => void builtin(v.attrs.define ? 'DefineICMiss' : 'StoreICMiss', a(0), key, value, ...site, rt.int32(v.attrs.entries), rt.int32(v.attrs.kinds)));
        }
        else if (v.attrs.bail) {
          // a getter of the global object is never run here (CTK-JS-018 §4.6): the miss handler gives the hole, a bailout
          r = lowerGlobalLoad(rt, w.ic, at, () => {
            const x = builtin(v.attrs.inside_typeof ? 'LoadGlobalInsideTypeofDataICMiss' : 'LoadGlobalDataICMiss', key, ...site);
            bailIf(rt.compareTagged('eq', x, rt.root('the_hole')), v.args[0] as V);
            return x;
          });
        } else r = lowerGlobalLoad(rt, w.ic, at, () => builtin(v.attrs.inside_typeof ? 'LoadGlobalInsideTypeofICMiss' : 'LoadGlobalICMiss', key, ...site));
      } else if (k === 'empty_object') {
        r = lowerEmptyObject(rt, w.ic);
      } else if (k === 'string_add') {
        // in the speculative region, operands that are not two strings bail out (CTK-JS-018 §4.6)
        r = lowerStringAdd(rt, a(0), a(1), () => builtin('StringAdd', a(0), a(1)), () => (v.attrs.bail ? bailOut(v.args[2] as V, rt.oddball('undefined')) : builtin('GenericAdd', a(0), a(1))));
      } else if (k === 'known_call') {
        // a known built-in (known.ts): the callee compared with its JSFunction; equal, the work directly (Math.sqrt's
        // f64.sqrt: to the fused untag_float64 guard when there is one, else boxed); otherwise the call
        const [callee, receiver, ...args] = (v.attrs.bail ? (v.args as V[]).slice(0, -1) : (v.args as V[])).map(of);
        const work = v.attrs.work as string;
        const known = KNOWN_BY_WORK.get(work)!;
        const done = rt.label('known', [m.tagged]);
        const slow = rt.label('known_call');
        rt.markCold(slow);
        rt.branchOut(rt.compareTagged('ne', callee, rt.taggedConst(w.ic.functionOf(known.fn))), slow);
        const sqrt = work === 'f64.sqrt';
        const fused = sqrt && fusedLoads.has(v) ? rt.label('known_f64', ['f64']) : null;
        if (sqrt) {
          const d = b['f64.sqrt'](args[0]!);
          if (fused) rt.goto(fused, d);
          else rt.goto(done, rt.float64ToNumber(d));
        } else {
          // the work's arguments: the call's, undefined for a missing one, an extra one dropped
          const values = Array.from({ length: known.arity }, (_, i) => args[i] ?? rt.oddball('undefined'));
          rt.goto(done, builtin(work, ...(known.receiver ? [receiver] : []), ...values));
        }
        rt.bind(slow);
        // a callee that is not the built-in: in the speculative region a bailout (CTK-JS-018 §4.6), else the call
        if (v.attrs.bail) rt.goto(done, bailOut(v.args[v.args.length - 1] as V, rt.oddball('undefined')));
        else {
          const c = rt.callJS(callee, receiver, sqrt ? [rt.float64ToNumber(args[0]!)] : args);
          guard(threwTagged(c));
          rt.goto(done, c);
        }
        r = rt.bind(done)[0];
        if (fused) fusedUntags.set(fusedLoads.get(v)!, fused);
      } else if (k === 'char_code_at') {
        const int32 = (v.args[2] as V).rep === 'int32';
        const callBuiltin = (): V => {
          const c = rt.callJS(a(0), a(1), [int32 ? rt.numberFromInt32(a(2)) : a(2)]);
          guard(threwTagged(c));
          return c;
        };
        // in the speculative region another callee or receiver bails out (CTK-JS-018 §4.6); the built-in itself on a
        // string and an integer index (a cons string to flatten, an index out of bounds) runs no JavaScript: called
        r = v.attrs.bail ? lowerCharCodeAt(rt, w.ic, a(0), a(1), a(2), int32, () => bailOut(v.args[3] as V, rt.oddball('undefined')), callBuiltin) : lowerCharCodeAt(rt, w.ic, a(0), a(1), a(2), int32, callBuiltin);
      } else if (k === 'construction_store') {
        r = builtin('ConstructionStore', a(0), a(1), a(2), rt.taggedConst(w.ic.vector), rt.int32(w.icAt.get(v)!), rt.int32(v.attrs.entries));
      } else if (k === 'iteration_load') {
        const state = keyedBailout(v);
        const miss = eq(a(2), rt.root('the_hole'));
        const load = () => builtin('LoadField', a(0), rt.smiUntag(a(2)));
        if (state) {
          bailIf(miss, state);
          r = load();
        } else {
          const slow = rt.label('keyed');
          const done = rt.label('property', [m.tagged]);
          rt.markCold(slow);
          rt.branchOut(miss, slow);
          rt.goto(done, load());
          rt.bind(slow);
          rt.goto(done, builtin('JSGetKeyed', a(0), a(1)));
          r = rt.bind(done)[0];
        }
      } else if (k === 'keyed_load' || k === 'keyed_store') {
        const int32 = (v.args[1] as V).rep === 'int32';
        const tagKey = (): V => (int32 ? rt.numberFromInt32(a(1)) : a(1));
        // R1e: a miss bails out (CTK-JS-018 §4.6)
        const state = keyedBailout(v);
        const loadMiss = (): V => (state ? bailOut(state, rt.oddball('undefined')) : builtin('JSGetKeyed', a(0), tagKey()));
        if (k === 'keyed_load' && fusedLoads.has(v)) {
          const l = lowerKeyedLoad(rt, a(0), a(1), int32, loadMiss, 'inline', true);
          fusedUntags.set(fusedLoads.get(v)!, l.f64);
          r = l.tagged;
        } else if (k === 'keyed_load') r = lowerKeyedLoad(rt, a(0), a(1), int32, loadMiss, v.attrs.doubles ? 'inline' : onlyInt32(v) ? 'smi' : () => builtin('JSGetKeyed', a(0), tagKey()));
        else lowerKeyedStore(rt, a(0), a(1), stored(v.args[2] as V), int32, value => void (state ? bailOut(state, value) : builtin('JSSetKeyed', a(0), tagKey(), value)));
      }
      else if (k === 'load_context_slot') {
        // a Context is a FixedArray: the outer context in element 1, the slots after it (runtime/js.rtq OuterContext)
        const element = (i: number) => fieldOffset('FixedArray', 'objects') + 8 * i;
        let c = a(0);
        for (let d = 0; d < (v.attrs.depth as number); d++) c = rt.loadTaggedField(c, element(1));
        r = rt.loadTaggedField(c, element(v.attrs.slot as number));
      }
      // ---- unboxed numbers (CTK-JS-013 design-doc/01 §3.3)
      else if (k in MID) r = b[MID[k]](a(0), a(1));
      else if (k in F64_MID) r = b[F64_MID[k]](...(v.args as V[]).map(of));
      else if (k === 'float64_constant') r = rt.float64(v.attrs.value);
      else if (k === 'bit_constant') r = rt.int32(v.attrs.value);
      else if (k === 'float64_mod') r = float64Mod(rt, a(0), a(1));
      else if (k === 'float64_to_bit') r = b['i32.and'](b['f64.eq'](a(0), a(0)), b['f64.ne'](a(0), rt.float64(0)));
      else if (k === 'int32_to_bit') r = b['i32.ne'](a(0), rt.int32(0));
      else if (k === 'float64_to_int32') r = float64ToInt32(rt, a(0));
      else if (k === 'int32_to_tagged') r = rt.numberFromInt32(a(0));
      else if (k === 'float64_to_tagged') r = rt.float64ToNumber(a(0));
      else if (k === 'number_to_float64') r = numberToFloat64(rt, a(0));
      else if (k === 'to_float64') {
        // a Smi and a HeapNumber inline; anything else ToNumber (cold: it may run valueOf and throw)
        const x = a(0);
        const done = rt.label('f64', ['f64']);
        const smi = rt.label('smi');
        const heap = rt.label('heap');
        const other = rt.label('to_number');
        rt.markCold(other);
        rt.branch(rt.isSmi(x), smi, heap);
        rt.bind(smi);
        rt.goto(done, rt.smiToFloat64(x));
        rt.bind(heap);
        const heapNumber = rt.label('heap_number');
        rt.branch(rt.hasMap(x, HEAP_NUMBER_MAP), heapNumber, other);
        rt.bind(heapNumber);
        rt.goto(done, rt.heapNumberValue(x));
        rt.bind(other);
        const n = tagged(rt.call('ToNumber', x));
        guard(threwTagged(n));
        rt.goto(done, numberToFloat64(rt, n));
        r = rt.bind(done)[0];
      } else if (k === 'create_closure') r = rt.call('CreateClosure', rt.taggedConst(w.sfiOf(v.attrs.target)), a(0));
      else if (k === 'raise') rt.setPending(a(0));
      else if (k === 'take_exception') r = rt.takePending();
      // ---- control
      else if (k === 'throw') {
        rt.setPending(a(0));
        b.ret(thrown());
      } else if (k === 'catch_branch') b.jump(edge(v.edges[1]));
      else if (k === 'deopt') {
        // the generic region from the state on, always (a construction no target took: CTK-JS-017 D6)
        const state = v.args[0] as V;
        if (w.counters !== null) {
          const at = rt.element(rt.taggedConst(w.counters), fieldOffset('ByteArray', 'bytes'), rt.int32(4 * w.stateIndex.get(state)!), 1);
          rt.store(at, 'i32', b['i32.add'](rt.load(at, 'i32'), rt.int32(1)));
        }
        b.jump(start.get(f.block(state.attrs.to as string))!.to(...(state.args as V[]).map(of)));
      }
      else if (k === 'jump') b.jump(edge(v.edges[0]));
      else if (k === 'br') {
        if (dispatched && emitDispatch(v, rt, w.image, of, edge, dispatched)) w.selections.dispatch!++;
        else b.br(of(v.own[0]), edge(v.edges[0]), edge(v.edges[1]));
      }
      else if (k === 'switch') {
        // a Smi against each case (V8's SwitchOnSmiNoFeedback: finally's completion token)
        const x = of(v.own[0]);
        const cases = v.attrs.cases as number[];
        cases.forEach((c, i) => {
          const next = b.block(`case${++conts}`) as Block;
          b.br(rt.compareTagged('eq', x, constant(c)), edge(v.edges[i]), next.to());
          b.at(next);
        });
        b.jump(edge(v.edges[cases.length]));
      }
      else if (k === 'ret') b.ret(of(v.own[0]));
      else throw new Error(`${f.name}: no mid lowering for tjs op ${k} in a whole program`);
      if (r) out.set(v, v.rep === 'tagged' ? tagged(r) : r);
    }
  }
  b.origin();
  b.loc(null);
  if (propagate) b.at(propagate).ret(thrown());
}

/**
 * Baseline source compilation. Declare every closure before translating any
 * body, so forward references only need an index. The shared image grows as
 * bodies introduce literals. Its final addresses and the GC layout are emitted
 * with the runtime after the last body. No profile or cross-body speculation.
 */
export function streamProgram(program: Program, start: (shell: WasmModule, ir: ModuleOf<MidIR>) => {
  emit(ir: ModuleOf<MidIR>): void;
  finish(shell: WasmModule): void;
}, report: (name: string, why: string) => void, gc?: GcOptions): void {
  const { m, image } = wholeRuntime(program.strict, { gc });
  const T = m.tagged;
  const params: MidType[] = [T, T, T, 'i32', 'i32'];
  const infos = new Map<string, number>();
  // The root pass needs the overflow function's index in every fragment.
  m.declare(ROOT_STACK_OVERFLOW, [], []);
  m.declare('_start', [], []);
  m.exported = n => n === '_start';
  for (const f of program.functions.values()) {
    const name = callName(f.id);
    m.declare(name, params, [T]);
    const flags = (program.strict ? 1 : 0) | (readsArguments(f) ? 2 : 0);
    infos.set(f.id, image.sharedFunctionInfo(functionNameOf(f.name), f.parameterCount - 1, flags, m.tableIndex(name)));
  }
  const sfiOf = (target: string) => {
    const s = infos.get(target);
    if (s !== undefined) return s;
    const missing = image.sharedFunctionInfo(jsName(target), 0, 4, m.tableIndex('NoIRStub'));
    infos.set(target, missing);
    return missing;
  };
  const w: WholeLowering = {
    sfiOf, image, selections: {}, fns: new Map(), forced: null, guards: { n: 0 },
    counters: null, stateIndex: new Map(), ic: installFeedback(image, 0, 0), icAt: new Map(),
    ics: false, cellsOf: new Map(), sets: new Map(),
  };
  const { shell, ir } = m.describe();
  const writer = start(shell, ir);
  const emitted = new Set<string>();
  for (const f of program.functions.values()) {
    const ign = Ign.module();
    ign.meta.strict = program.strict;
    translateFunction(ign, f, program);
    const { tjs, rejected } = speculateWhole(ign, { types: false, ics: false });
    const reason = rejected.get(f.id);
    if (reason) {
      if (f === program.root) throw new Error(reason);
      report(f.id, reason);
      m.define(callName(f.id), params, [T], rt => rt.abort(ABORT.unsupported));
      continue;
    }
    const body = tjs.fn(f.id);
    const part = Mid.module();
    Object.assign(part.meta, ir.meta);
    const name = callName(f.id);
    m.define(name, params, [T], (rt, ...ps) => lowerWholeBody(rt, body, ps, w), part);
    removeDeadBlocks(part.fn(name));
    keepRoots(part, m, true);
    writer.emit(part);
    emitted.add(name);
  }
  finishImage(m, image, sfiOf(program.root.id), null);
  const final = m.finish(emitted);
  keepRoots(final.ir, m);
  writer.emit(final.ir);
  writer.finish(final.shell);
}
