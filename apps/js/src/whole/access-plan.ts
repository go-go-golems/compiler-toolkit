import type { AnyValue } from '@go-go-golems/compiler-toolkit';
import { feedbackOf } from '../feedback.ts';
import { MAX_POLYMORPHISM } from '../profile.ts';
import type { FunctionProfile, MapPath } from '../profile.ts';
import { isNum } from '../numbers.ts';
import { Layout } from '../layout.ts';
import type { Place } from '../layout.ts';
import type { NumberTypes } from '../numbers.ts';
import { knownBuiltinOf } from '../known.ts';
import type { KnownBuiltin } from '../known.ts';
import { IC_KINDS } from '../ic/context.ts';

type V = AnyValue;

// ---------------------------------------------------------------- property access (CTK-JS-007 design-doc/01 §5)

export const ALL_LOAD_KINDS = IC_KINDS.ownField | IC_KINDS.holder | IC_KINDS.constant;
/** the most entries a site has: V8's polymorphic limit, the profile's (profile.ts MAX_POLYMORPHISM) */
export const MAX_ENTRIES = MAX_POLYMORPHISM;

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
export const onlyInt32 = (v: V): boolean => (v.uses as V[]).some(u => u.kind === 'untag_int32') && (v.uses as V[]).every(u => u.kind === 'untag_int32' || u.kind === 'bailout_state');

/** a call `x.charCodeAt(i)`: its callee a load of `charCodeAt` from its receiver, one argument */
export const isCharCodeAt = (v: V): boolean => {
  const [callee, receiver] = v.args as V[];
  return v.args.length === 3 && callee.kind === 'get_named' && callee.attrs.key === 'charCodeAt' && callee.args[0] === receiver;
};

/** an add whose profile saw strings alone as its results, a string among its operands (CTK-JS-015 design-doc/01 §6.2) */
export function stringAddSite(access: Access, v: V): boolean {
  if (!access.profiled) return false;
  const s = feedbackOf(access.fp, v);
  return !!s?.results?.length && s.results.every(r => r === 'string') && !!s.operands?.includes('string');
}

/** the known built-in a call may be (known.ts): Math.sqrt only of a number (its argument unboxed: converting another
 * value could call user code before the callee is known); not when a profile saw the site call others only */
export function knownCallOf(access: Access, T: NumberTypes, v: V): KnownBuiltin | undefined {
  const [callee, receiver] = v.args as V[];
  const known = knownBuiltinOf(callee as never, receiver, v.args.length - 2);
  if (!known || (known.work === 'f64.sqrt' && !isNum(T.of(v.args[2] as V)))) return undefined;
  const s = access.profiled ? feedbackOf(access.fp, v) : undefined;
  if (s?.targets?.length && !s.megamorphic && !s.targets.some(t => t.builtin === known.name)) return undefined;
  return known;
}
