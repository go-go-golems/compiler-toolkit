// profile.ts — training-run profiles (CTK-JS-014; CTK-JS-012 design-doc/01 §4): what each operation of a program saw
// during a run, keyed so that a later compile of the same program finds it for its ign ops, and written as the JSON
// format `ctk-js-profile/1`.
//
// The recorder is the ign interpreter (decision D2: training builds of compiled code follow with CTK-JS-007's feedback
// vectors). A HostRuntime with `feedback` set to a ProfileRecorder tells it, for every op with a feedback slot, the
// tests without one (to_boolean, typeof, not) and every back edge, what it sees (ir.ts, FEEDBACK_OPS); `finish` turns
// that into a Profile.
//
// Keys (§4.3). A function is named by its key (program.ts, functionKey): its name, `#`, the first 12 hex digits of the
// SHA-256 of its bytecode, `.k` when that repeats. A slot by the function key and V8's feedback slot number; a test
// without a slot by the function key and its bytecode offset. apps/js's own names (`f0`, `point#2`) are never keys. A
// function whose bytecode changed has another key, so its old entries go unused and it compiles as if never run.
//
// Kinds. A value is one of: smi (an int32 other than -0: a Smi in node's V8, which has 32-bit Smis, and in apps/js's
// i64 tagging), heapnumber (any other number), string, oddball (undefined, null, true, false, the hole), bigint, symbol,
// receiver (an object or a function). Operand and result kinds are sets of these names.
//
// Maps (§4.1) are named by a map path, independent of addresses and of the engine: a root (`object:Object.prototype`,
// `array:Array.prototype`, `object:<function key>.prototype` for instances of a function of the program, `dictionary`
// for objects of more than 128 own keys), the transitions in order (each a key and its attributes: 1 read-only,
// 2 not enumerable, 4 not configurable, 8 an accessor, as CTK-JS-004's property details), and the elements kind
// (PACKED_ELEMENTS, HOLEY_ELEMENTS), and how the objects were made (`made`, CTK-JS-018 §4.2: `new:<function key>` for
// `new F` of a function of the program, `literal:<n>` for an object literal of n properties or `{}`, `create` for
// Object.create; absent otherwise), which decides their in-object slots in our runtime: two objects with the same keys
// made differently are two maps. A profile lists each map once under `maps` and its slots name them (`m1`).
//
// Versioning. `format` is `ctk-js-profile/<major>`. Within a major version fields are only added, and readers ignore
// what they do not know; a reader refuses another major version. Merging (mergeProfiles) is a union of kinds, targets,
// maps and holders, a sum of counts; a call or property slot with more than four targets or receivers is megamorphic,
// and stays so.

import { opaqueReceiver } from '#js-host';
import type { ModuleOf } from '@go-go-golems/compiler-toolkit';
import { V8_VERSION } from './bytecodes.ts';
import { HOLE } from './ir.ts';
import type { FeedbackRecorder, IgnIR } from './ir.ts';
import { HostRuntime, closureFunction } from './runtime.ts';

export const PROFILE_FORMAT = 'ctk-js-profile/1';

export type Kind = 'smi' | 'heapnumber' | 'string' | 'oddball' | 'bigint' | 'symbol' | 'receiver';
/** the kinds, in the order a profile lists them (bit k of a kind set is KINDS[k]) */
export const KINDS: readonly Kind[] = ['smi', 'heapnumber', 'string', 'oddball', 'bigint', 'symbol', 'receiver'];
const SMI = 1;

/** the kind of a host value (see the head of this file) */
export function kindOf(x: unknown): Kind {
  switch (typeof x) {
    case 'number':
      return (x | 0) === x && !(x === 0 && 1 / x < 0) ? 'smi' : 'heapnumber';
    case 'string':
      return 'string';
    case 'bigint':
      return 'bigint';
    case 'symbol':
      return x === HOLE ? 'oddball' : 'symbol';
    case 'object':
      return x === null ? 'oddball' : 'receiver';
    case 'function':
      return 'receiver';
    default:
      return 'oddball';
  }
}
const bit = (x: unknown): number => 1 << KINDS.indexOf(kindOf(x));
const kindsOf = (bits: number): Kind[] => KINDS.filter((_, k) => bits & (1 << k));
const bitsOf = (kinds: readonly Kind[] | undefined): number => (kinds ?? []).reduce((b, k) => b | (1 << KINDS.indexOf(k)), 0);

// ---------------------------------------------------------------- the format
/** a call's target: a function of the program by key, a built-in by name, or another kind of value */
export interface Target {
  fn?: string;
  builtin?: string;
  other?: string;
  count: number;
  /** for a function of the program: one closure of it seen, or many (V8's `FeedbackCell[many closures]`) */
  closures?: 'one' | 'many';
}

/** a property access's receiver: a map (by its id in `maps`) or a primitive's kind */
export interface Receiver {
  map?: string;
  primitive?: Kind;
  count: number;
  /** loads (CTK-JS-018 §4.2): where the key was found for this receiver (`own`, a prototype's name, `absent`), when it
   * was always the same place */
  holder?: string;
  /** loads: the function every load through this receiver gave, when it was always the same one (not for `own`) */
  constant?: { builtin?: string; fn?: string };
}

export type SlotKind =
  | 'binary' | 'unary' | 'compare' | 'test' | 'call' | 'construct' | 'load' | 'store' | 'define' | 'keyed-load' | 'keyed-store'
  | 'global-load' | 'global-store' | 'other';

/** what one slot (or one test without a slot) saw */
export interface SlotFeedback {
  kind: SlotKind;
  /** the ign op (ops that share a slot, as a postfix `x++`'s to_numeric and inc: their names joined by `|`) */
  op: string;
  /** how many times it ran */
  count: number;
  /** the kinds of its operands (a store: of the value stored; a test: of the value tested) */
  operands?: Kind[];
  /** the kinds of its results */
  results?: Kind[];
  /** an arithmetic op whose operands were all Smis gave a result that was not (V8's SignedSmallInputs) */
  overflow?: true;
  /** calls and constructions: the targets, most frequent first */
  targets?: Target[];
  /** more than four targets or receivers, or a Proxy receiver (its map is its traps): none listed */
  megamorphic?: true;
  /** named property accesses and globals: the key */
  key?: string;
  receivers?: Receiver[];
  /** loads: where the property was found (`own`, a prototype's name, `proxy` for a Proxy prototype, `absent`;
   * `unknown` past a Proxy on the chain, whose traps recording does not run) */
  holders?: string[];
  /** loads from a prototype and global loads that always gave the same function: it */
  constant?: { builtin?: string; fn?: string };
  /** keyed accesses: the kinds of the keys, and whether an index at or past the length, or a hole, was seen */
  keys?: Kind[];
  outOfBounds?: true;
  hole?: true;
}

export interface FunctionProfile {
  /** calls of the function, and back edges taken by its loops (V8's JumpLoop): its hotness */
  invocations: number;
  backedges: number;
  /** by V8's feedback slot number */
  slots: Record<string, SlotFeedback>;
  /** tests without a slot, by bytecode offset */
  sites?: Record<string, SlotFeedback>;
}

/** an object of more own keys than this keeps its map path across sightings (ProfileRecorder.mapPath) */
const LARGE = 256;

export interface MapPath {
  root: string;
  transitions: [string, number][];
  elements: string;
  extensible?: false;
  /** how the objects were made (see the head of this file), when the recorder saw it */
  made?: string;
}

/** a map path's identity: two paths are one map when this text is the same */
export const mapPathText = (m: MapPath): string => JSON.stringify([m.root, m.transitions, m.elements, m.extensible ?? true, m.made ?? '']);

/** a guard of compiled code that failed (written by specialized builds, S7): its site key, its kind, how often */
export interface BailoutCount {
  site: string;
  guard: string;
  count: number;
  /** 2: a guard of an OSR version (CTK-JS-022 §4.5); absent: the function's own */
  version?: number;
}

export interface Profile {
  format: typeof PROFILE_FORMAT;
  /** the V8 whose bytecode the function keys digest */
  v8: string;
  training: { recorder: string; runs: number; labels?: string[] };
  /** the program trained on (informational: functions are matched by key, not by program) */
  program?: { sha256: string; bytes: number };
  functions: Record<string, FunctionProfile>;
  maps: Record<string, MapPath>;
  bailouts: BailoutCount[];
}

export class ProfileError extends Error {
  constructor(msg: string) {
    super(msg);
    this.name = 'ProfileError';
  }
}

const isRecord = (x: unknown): x is Record<string, unknown> => typeof x === 'object' && x !== null && !Array.isArray(x);

/** A profile from its JSON text (or the parsed value), checked: a profile of another major version is refused. */
export function readProfile(json: string | unknown): Profile {
  const p = typeof json === 'string' ? (JSON.parse(json) as unknown) : json;
  if (!isRecord(p) || typeof p['format'] !== 'string') throw new ProfileError('not a ctk-js profile: no format');
  const format = p['format'];
  if (format !== PROFILE_FORMAT) {
    if (/^ctk-js-profile\/\d+$/.test(format)) throw new ProfileError(`a ${format} profile: this compiler reads ${PROFILE_FORMAT}`);
    throw new ProfileError(`not a ctk-js profile: format ${JSON.stringify(format)}`);
  }
  if (typeof p['v8'] !== 'string') throw new ProfileError('the profile names no V8 version');
  if (!isRecord(p['functions'])) throw new ProfileError('the profile has no functions');
  for (const [key, f] of Object.entries(p['functions'])) {
    if (!isRecord(f) || typeof f['invocations'] !== 'number' || typeof f['backedges'] !== 'number' || !isRecord(f['slots']))
      throw new ProfileError(`function ${key}: invocations, backedges and slots expected`);
    for (const [slot, s] of [...Object.entries(f['slots']), ...Object.entries(isRecord(f['sites']) ? f['sites'] : {})]) {
      if (!isRecord(s) || typeof s['kind'] !== 'string' || typeof s['op'] !== 'string' || typeof s['count'] !== 'number')
        throw new ProfileError(`function ${key}, slot ${slot}: kind, op and count expected`);
      for (const field of ['operands', 'results', 'keys'])
        if (s[field] !== undefined && !(Array.isArray(s[field]) && (s[field] as unknown[]).every(k => KINDS.includes(k as Kind))))
          throw new ProfileError(`function ${key}, slot ${slot}: ${field} must be a list of kinds (${KINDS.join(', ')})`);
    }
  }
  const maps = isRecord(p['maps']) ? p['maps'] : {};
  for (const [id, m] of Object.entries(maps))
    if (!isRecord(m) || typeof m['root'] !== 'string' || !Array.isArray(m['transitions']) || typeof m['elements'] !== 'string') throw new ProfileError(`map ${id}: root, transitions and elements expected`);
  const training = isRecord(p['training']) ? p['training'] : {};
  return {
    ...(p as unknown as Profile),
    training: { recorder: String(training['recorder'] ?? 'unknown'), runs: Number(training['runs'] ?? 1), ...(Array.isArray(training['labels']) ? { labels: training['labels'] as string[] } : {}) },
    maps: maps as Record<string, MapPath>,
    bailouts: Array.isArray(p['bailouts']) ? (p['bailouts'] as BailoutCount[]) : [],
  };
}

/** a profile as the JSON text a file holds */
export const writeProfile = (p: Profile): string => `${JSON.stringify(p, null, 1)}\n`;

// ---------------------------------------------------------------- merging
/** call targets and receivers kept per slot; one more makes the slot megamorphic */
export const MAX_POLYMORPHISM = 4;

const targetId = (t: Target): string => (t.fn !== undefined ? `fn:${t.fn}` : t.builtin !== undefined ? `builtin:${t.builtin}` : `other:${t.other}`);
const receiverId = (r: Receiver): string => (r.map !== undefined ? `map:${r.map}` : `primitive:${r.primitive}`);
const byCount = <T extends { count: number }>(xs: T[], id: (x: T) => string): T[] => xs.sort((a, b) => b.count - a.count || (id(a) < id(b) ? -1 : 1));

const sameRef = (x: SlotFeedback['constant'], y: SlotFeedback['constant']): boolean => !!x && !!y && x.builtin === y.builtin && x.fn === y.fn;

function mergeSlot(a: SlotFeedback, b: SlotFeedback, where: string): SlotFeedback {
  if (a.kind !== b.kind) throw new ProfileError(`${where}: a ${a.kind} ${a.op} in one profile, a ${b.kind} ${b.op} in the other (the same key must be the same bytecode)`);
  // two ops may share a slot, as V8's bytecodes do (a postfix `x++`: ToNumeric and Inc): their feedback is united
  const op = [...new Set([...a.op.split('|'), ...b.op.split('|')])].sort().join('|');
  const s: SlotFeedback = { kind: a.kind, op, count: a.count + b.count };
  for (const f of ['operands', 'results', 'keys'] as const) {
    const bits = bitsOf(a[f]) | bitsOf(b[f]);
    if (a[f] || b[f]) s[f] = kindsOf(bits);
  }
  if (a.overflow || b.overflow) s.overflow = true;
  if (a.key !== undefined) s.key = a.key;
  let mega = !!(a.megamorphic || b.megamorphic);
  if (a.targets || b.targets) {
    const m = new Map<string, Target>();
    for (const t of [...(a.targets ?? []), ...(b.targets ?? [])]) {
      const id = targetId(t);
      const old = m.get(id);
      if (!old) m.set(id, { ...t });
      else {
        old.count += t.count;
        if (t.closures === 'many') old.closures = 'many';
      }
    }
    if (m.size > MAX_POLYMORPHISM) mega = true;
    if (!mega) s.targets = byCount([...m.values()], targetId);
  }
  if (a.receivers || b.receivers) {
    const m = new Map<string, Receiver>();
    for (const r of [...(a.receivers ?? []), ...(b.receivers ?? [])]) {
      const id = receiverId(r);
      const old = m.get(id);
      if (!old) m.set(id, { ...r });
      else {
        old.count += r.count;
        // a receiver's holder and constant stay when both runs agree
        if (old.holder !== r.holder) delete old.holder;
        if (!sameRef(old.constant, r.constant)) delete old.constant;
      }
    }
    if (m.size > MAX_POLYMORPHISM) mega = true;
    if (!mega) s.receivers = byCount([...m.values()], receiverId);
  }
  if (mega) s.megamorphic = true;
  if (a.holders || b.holders) s.holders = [...new Set([...(a.holders ?? []), ...(b.holders ?? [])])].sort();
  if (sameRef(a.constant, b.constant)) s.constant = { ...a.constant };
  if (a.outOfBounds || b.outOfBounds) s.outOfBounds = true;
  if (a.hole || b.hole) s.hole = true;
  return s;
}

/** maps renamed through `rename` (old id to new id) */
const renameMaps = (s: SlotFeedback, rename: Map<string, string>): SlotFeedback =>
  s.receivers ? { ...s, receivers: s.receivers.map(r => (r.map !== undefined ? { ...r, map: rename.get(r.map) ?? r.map } : r)) } : s;

/** A deliberately wrong profile (CTK-JS-014's tests of guarded code): p with every slot that has operand or result kinds
 * saying it saw only `kinds`, and ran (a count of at least one), and every function hot. With ['smi'] every value a
 * profile can narrow becomes an int32, with ['heapnumber'] a double; with `seed`, each slot takes smi, heapnumber,
 * both, or its own kinds, chosen by the seed. The guards then fail wherever the run disagrees, and each bailout must
 * keep node's output. */
export function adversarialProfile(p: Profile, kinds: Kind[] | { seed: number }): Profile {
  let h = Array.isArray(kinds) ? 0 : kinds.seed >>> 0;
  const pick = (own: Kind[] | undefined): Kind[] | undefined => {
    if (Array.isArray(kinds)) return kinds;
    h = Math.imul(h ^ (h >>> 16), 0x45d9f3b) + 0x9e3779b9;
    h >>>= 0;
    const choices: (Kind[] | undefined)[] = [['smi'], ['heapnumber'], ['smi', 'heapnumber'], own];
    return choices[h % 4];
  };
  const slot = (s: SlotFeedback): SlotFeedback => {
    if (!s.operands && !s.results) return s;
    const out: SlotFeedback = { ...s, count: Math.max(1, s.count) };
    if (s.operands) out.operands = pick(s.operands);
    if (s.results) out.results = pick(s.results);
    return out;
  };
  const functions: Record<string, FunctionProfile> = {};
  for (const [k, fp] of Object.entries(p.functions)) {
    const slots: Record<string, SlotFeedback> = {};
    for (const [n, s] of Object.entries(fp.slots)) slots[n] = slot(s);
    functions[k] = { ...fp, invocations: Math.max(fp.invocations, 1000), slots };
  }
  return { ...p, functions };
}

/** A profile whose receivers are wrong (CTK-JS-018 §5.6): each map's `made`, and each load's or store's receivers' maps,
 * holders and constants, changed by a seed (another map of the profile, `own` for a prototype holder and back, another
 * function of the profile as a constant). Compiled code then checks and splits accesses on maps the run does not have, and
 * each failed check must keep node's output. */
export function wrongMaps(p: Profile, seed: number): Profile {
  let h = seed >>> 0;
  const next = (n: number): number => {
    h = (Math.imul(h ^ (h >>> 16), 0x45d9f3b) + 0x9e3779b9) >>> 0;
    return n ? h % n : 0;
  };
  const ids = Object.keys(p.maps);
  const fns = Object.keys(p.functions);
  const mades = [...new Set(Object.values(p.maps).map(m => m.made).filter(x => x !== undefined))] as string[];
  const maps: Record<string, MapPath> = {};
  for (const [id, m] of Object.entries(p.maps)) {
    const c = next(3);
    const made = c === 0 ? undefined : c === 1 ? (mades[next(mades.length)] ?? 'literal:0') : m.made;
    const { made: _, ...rest } = m;
    maps[id] = made === undefined ? rest : { ...rest, made };
  }
  const receiver = (r: Receiver): Receiver => {
    if (r.map === undefined) return r;
    const out: Receiver = { ...r };
    if (next(2) && ids.length) out.map = ids[next(ids.length)]!;
    const c = next(4);
    if (c === 0) out.holder = r.holder === 'own' ? 'prototype' : 'own';
    if (c === 1 && fns.length) out.constant = { fn: fns[next(fns.length)]! };
    if (c === 2) delete out.constant;
    return out;
  };
  const functions: Record<string, FunctionProfile> = {};
  for (const [k, fp] of Object.entries(p.functions)) {
    const slots: Record<string, SlotFeedback> = {};
    for (const [n, s] of Object.entries(fp.slots)) slots[n] = s.receivers && (s.kind === 'load' || s.kind === 'store') ? { ...s, receivers: s.receivers.map(receiver) } : s;
    functions[k] = { ...fp, slots };
  }
  return { ...p, maps, functions };
}

/** bailout counts of the same site and guard summed */
function sumBailouts(bs: BailoutCount[]): BailoutCount[] {
  const out = new Map<string, BailoutCount>();
  for (const b of bs) {
    const id = `${b.site} ${b.guard} ${b.version ?? 1}`;
    const old = out.get(id);
    if (old) old.count += b.count;
    else out.set(id, { ...b });
  }
  return [...out.values()];
}

/** p with a compiled run's failed guards added to its bailouts (S7: the next compile speculates nothing at their sites) */
export const withBailouts = (p: Profile, bailouts: BailoutCount[]): Profile => ({ ...p, bailouts: sumBailouts([...p.bailouts, ...bailouts]) });

/** Several runs' profiles as one: kinds, targets, maps and holders united, counts summed (§4.5). */
export function mergeProfiles(...profiles: Profile[]): Profile {
  if (!profiles.length) throw new ProfileError('nothing to merge');
  const v8 = profiles[0]!.v8;
  for (const p of profiles) if (p.v8 !== v8) throw new ProfileError(`profiles of V8 ${v8} and ${p.v8} do not merge: their function keys digest different bytecode`);
  // maps: one id per distinct path, in order of first appearance
  const ids = new Map<string, string>();
  const maps: Record<string, MapPath> = {};
  const renames = profiles.map(p => {
    const r = new Map<string, string>();
    for (const [id, m] of Object.entries(p.maps)) {
      const text = mapPathText(m);
      let to = ids.get(text);
      if (!to) {
        ids.set(text, (to = `m${ids.size + 1}`));
        maps[to] = m;
      }
      r.set(id, to);
    }
    return r;
  });
  const functions: Record<string, FunctionProfile> = {};
  profiles.forEach((p, i) => {
    for (const [key, f] of Object.entries(p.functions)) {
      const old = functions[key];
      const slots = Object.fromEntries(Object.entries(f.slots).map(([n, s]) => [n, renameMaps(s, renames[i]!)]));
      const sites = Object.fromEntries(Object.entries(f.sites ?? {}).map(([n, s]) => [n, renameMaps(s, renames[i]!)]));
      if (!old) {
        functions[key] = { invocations: f.invocations, backedges: f.backedges, slots, ...(Object.keys(sites).length ? { sites } : {}) };
        continue;
      }
      old.invocations += f.invocations;
      old.backedges += f.backedges;
      for (const [n, s] of Object.entries(slots)) old.slots[n] = old.slots[n] ? mergeSlot(old.slots[n]!, s, `${key}/${n}`) : s;
      for (const [n, s] of Object.entries(sites)) {
        old.sites ??= {};
        old.sites[n] = old.sites[n] ? mergeSlot(old.sites[n]!, s, `${key}@${n}`) : s;
      }
    }
  });
  const bailouts = sumBailouts(profiles.flatMap(p => p.bailouts));
  const labels = profiles.flatMap(p => p.training.labels ?? []);
  const recorders = [...new Set(profiles.map(p => p.training.recorder))];
  return {
    format: PROFILE_FORMAT,
    v8,
    training: { recorder: recorders.join('+'), runs: profiles.reduce((n, p) => n + p.training.runs, 0), ...(labels.length ? { labels } : {}) },
    ...(profiles.every(p => p.program && p.program.sha256 === profiles[0]!.program!.sha256) ? { program: profiles[0]!.program } : {}),
    functions: sortFunctions(functions),
    maps,
    bailouts,
  };
}

const sortFunctions = (fs: Record<string, FunctionProfile>): Record<string, FunctionProfile> =>
  Object.fromEntries(Object.entries(fs).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)).map(([k, f]) => [k, { ...f, slots: sortSlots(f.slots), ...(f.sites ? { sites: sortSlots(f.sites) } : {}) }]));
const sortSlots = (s: Record<string, SlotFeedback>): Record<string, SlotFeedback> => Object.fromEntries(Object.entries(s).sort(([a], [b]) => Number(a) - Number(b)));

// ---------------------------------------------------------------- recording on the ign interpreter
const SLOT_KINDS: Record<string, SlotKind> = {
  lt: 'compare', gt: 'compare', le: 'compare', ge: 'compare', eq: 'compare', strict_eq: 'compare',
  inc: 'unary', dec: 'unary', neg: 'unary', bitnot: 'unary', to_numeric: 'unary', to_number: 'unary',
  to_boolean: 'test', typeof: 'test', not: 'test',
  call: 'call', call_spread: 'call', construct: 'construct', construct_spread: 'construct',
  get_named: 'load', set_named: 'store', define_own: 'define', get_keyed: 'keyed-load', set_keyed: 'keyed-store', define_own_keyed: 'keyed-store',
  global_get: 'global-load', global_set: 'global-store',
};
for (const op of ['add', 'sub', 'mul', 'div', 'mod', 'exp', 'bitor', 'bitxor', 'bitand', 'shl', 'sar', 'shr']) SLOT_KINDS[op] = 'binary';
/** ops that record their results */
const RESULTS = new Set<SlotKind>(['binary', 'unary', 'call', 'construct', 'load', 'keyed-load', 'global-load']);

/** a target or receiver a slot saw; for a load's receiver, also where the key was found and the function it gave
 * (undefined: not yet; false: it varied) */
interface Seen {
  count: number;
  closure: unknown;
  many: boolean;
  target?: Target;
  receiver?: Receiver;
  holder?: string | false;
  constant?: { builtin?: string; fn?: string } | false;
}

/** what the recorder keeps for one ign value while the program runs */
class Rec {
  declare op: string;
  declare kind: SlotKind;
  declare count: number;
  declare operands: number;
  declare results: number;
  declare overflow: boolean;
  declare key: string | undefined;
  /** targets or receivers by id, until more than MAX_POLYMORPHISM (then megamorphic, and null) */
  declare seen: Map<string, Seen> | null;
  declare megamorphic: boolean;
  declare holders: Set<string> | null;
  /** the one function value a load or global load gave, null when none yet, false when it varied */
  declare constant: { builtin?: string; fn?: string } | null | false;
  declare keys: number;
  declare outOfBounds: boolean;
  declare hole: boolean;
  /** the handle `before` gives for an execution whose operands were not all Smis */
  declare other: { rec: Rec };
  constructor(op: string) {
    this.op = op;
    this.kind = SLOT_KINDS[op] ?? 'other';
    this.count = 0;
    this.operands = 0;
    this.results = 0;
    this.overflow = false;
    this.key = undefined;
    this.seen = null;
    this.megamorphic = false;
    this.holders = null;
    this.constant = null;
    this.keys = 0;
    this.outOfBounds = false;
    this.hole = false;
    this.other = { rec: this };
  }
}

const INDEX = /^(0|[1-9]\d*)$/;
const isIndex = (k: PropertyKey): boolean => typeof k === 'string' && INDEX.test(k) && Number(k) < 4294967295;

/** the built-ins a profile names: the standard globals, their own functions, their prototypes and those's functions */
// (a function reachable by two names has the first: the global parseInt, not Number.parseInt)
const BUILTIN_ROOTS = [
  'parseInt', 'parseFloat', 'isNaN', 'isFinite', 'Object', 'Function', 'Array', 'String', 'Number', 'Boolean', 'Symbol', 'BigInt', 'Math',
  'JSON', 'Reflect', 'Date', 'RegExp', 'Error', 'TypeError', 'RangeError', 'SyntaxError', 'ReferenceError', 'EvalError', 'URIError',
  'Map', 'Set', 'WeakMap', 'WeakSet', 'Promise', 'console',
];
function builtinNames(global: object): Map<unknown, string> {
  const names = new Map<unknown, string>();
  const add = (v: unknown, name: string) => {
    if ((typeof v === 'function' || (typeof v === 'object' && v !== null)) && !names.has(v)) names.set(v, name);
  };
  const members = (o: object, prefix: string) => {
    for (const k of Reflect.ownKeys(o)) {
      if (typeof k !== 'string') continue;
      const d = Reflect.getOwnPropertyDescriptor(o, k);
      if (d && 'value' in d && typeof d.value === 'function') add(d.value, `${prefix}.${k}`);
    }
  };
  for (const r of BUILTIN_ROOTS) {
    const v = (global as Record<string, unknown>)[r];
    if (v === undefined || v === null) continue;
    add(v, r);
    if (typeof v !== 'function' && typeof v !== 'object') continue;
    members(v as object, r);
    const proto = typeof v === 'function' ? (v as { prototype?: unknown }).prototype : undefined;
    if (typeof proto === 'object' && proto !== null) {
      add(proto, `${r}.prototype`);
      members(proto, `${r}.prototype`);
    }
  }
  return names;
}

/** Records a training run's feedback on the ign interpreter: set it as the runtime's `feedback` (ProfileRecorder.on). */
export class ProfileRecorder implements FeedbackRecorder {
  declare module: ModuleOf<IgnIR>;
  declare global: object;
  declare recs: Map<object, Rec>;
  declare invocations: Map<string, number>;
  declare jumps: Map<object, number>;
  declare maps: Map<string, MapPath>;
  /** the map paths of objects with many own keys (a large array): reused while the length stays (see mapPath) */
  declare large: WeakMap<object, { length: number; seen: number; path: MapPath }>;
  declare names: Map<unknown, string> | null;
  declare keys: Map<string, string>;
  /** how each object the program made was made (MapPath.made) */
  declare made: WeakMap<object, string>;

  constructor(module: ModuleOf<IgnIR>, global: object = globalThis) {
    this.module = module;
    this.global = global;
    this.recs = new Map();
    this.invocations = new Map();
    this.jumps = new Map();
    this.maps = new Map();
    this.large = new WeakMap();
    this.names = null;
    this.keys = new Map(module.fns.map(f => [f.name, (f.meta.key as string | undefined) ?? f.name]));
    this.made = new WeakMap();
  }

  allocated(o: object, how: string): void {
    if (this.made.has(o)) return;
    this.made.set(o, how.startsWith('new:') ? `new:${this.keys.get(how.slice(4)) ?? how.slice(4)}` : how);
  }

  /** a recorder for this runtime, installed as its feedback recorder */
  static on(rt: HostRuntime): ProfileRecorder {
    const r = new ProfileRecorder(rt.module, rt.global);
    rt.feedback = r;
    return r;
  }

  invoke(fn: string): void {
    this.invocations.set(fn, (this.invocations.get(fn) ?? 0) + 1);
  }
  backEdge(jump: object): void {
    this.jumps.set(jump, (this.jumps.get(jump) ?? 0) + 1);
  }

  before(op: string, attrs: object, args: readonly unknown[]): unknown {
    let r = this.recs.get(attrs);
    if (!r) {
      this.recs.set(attrs, (r = new Rec(op)));
      if (r.kind === 'load' || r.kind === 'store' || r.kind === 'define' || r.kind === 'global-load' || r.kind === 'global-store') r.key = (attrs as { key: string }).key;
    }
    r.count++;
    switch (r.kind) {
      case 'binary':
      case 'compare': {
        const a = bit(args[0]);
        const b = bit(args[1]);
        r.operands |= a | b;
        return a === SMI && b === SMI ? r : r.other;
      }
      case 'unary':
      case 'test': {
        const a = bit(args[0]);
        r.operands |= a;
        return a === SMI ? r : r.other;
      }
      case 'call':
      case 'construct':
        this.target(r, args[0]);
        // Object.create's object: made `create`
        return r.kind === 'call' && args[0] === (this.global as { Object?: { create?: unknown } }).Object?.create ? { rec: r, create: true } : r;
      case 'load': {
        const seen = this.receiver(r, args[0]);
        const where = this.holder(r, args[0], r.key!);
        if (seen && where !== undefined) seen.holder = seen.holder === undefined || seen.holder === where ? where : false;
        return { rec: r, seen };
      }
      case 'store':
      case 'define':
        this.receiver(r, args[0]);
        r.operands |= bit(args[1]);
        return null;
      case 'keyed-load':
      case 'keyed-store':
        this.receiver(r, args[0]);
        this.keyed(r, args[0], args[1]);
        if (r.kind === 'keyed-store') r.operands |= bit(args[2]);
        return r.kind === 'keyed-load' ? r : null;
      case 'global-load':
        return r;
      case 'global-store':
        r.operands |= bit(args[0]);
        return null;
      default:
        return null;
    }
  }

  after(handle: unknown, result: unknown): void {
    if (handle === null) return;
    const smiInputs = handle instanceof Rec;
    const r = smiInputs ? handle : (handle as { rec: Rec }).rec;
    if (!RESULTS.has(r.kind)) return;
    const b = bit(result);
    r.results |= b;
    if (smiInputs && b !== SMI && (r.kind === 'binary' || r.kind === 'unary')) r.overflow = true;
    if (r.kind === 'load' || r.kind === 'global-load') this.constantOf(r, result);
    const h = handle as { seen?: Seen | null; create?: boolean };
    if (h.seen && h.seen.constant !== false) {
      const ref = typeof result === 'function' ? this.functionRef(result) : null;
      h.seen.constant = ref && (h.seen.constant === undefined || sameRef(h.seen.constant, ref)) ? ref : false;
    }
    if (h.create && typeof result === 'object' && result !== null) this.allocated(result, 'create');
  }

  // ---- what calls, loads and stores see
  builtinName(v: unknown): string | undefined {
    this.names ??= builtinNames(this.global);
    return this.names.get(v);
  }
  /** a short description of a function value: a function of the program by key, or a built-in by name */
  functionRef(v: unknown): { fn?: string; builtin?: string } | null {
    const fn = closureFunction(v);
    if (fn !== undefined) return { fn: this.keys.get(fn) ?? fn };
    const b = typeof v === 'function' ? this.builtinName(v) : undefined;
    return b !== undefined ? { builtin: b } : null;
  }
  /** the id of a group of targets or receivers, until there are too many */
  see(r: Rec, id: string, make: () => { target?: Target; receiver?: Receiver }, closure?: unknown): Seen | null {
    if (r.megamorphic) return null;
    r.seen ??= new Map();
    let s = r.seen.get(id);
    if (!s) {
      if (r.seen.size === MAX_POLYMORPHISM) {
        r.megamorphic = true;
        r.seen = null;
        return null;
      }
      r.seen.set(id, (s = { count: 0, closure, many: false, ...make() }));
    } else if (closure !== undefined && s.closure !== closure) s.many = true;
    s.count++;
    return s;
  }
  target(r: Rec, callee: unknown): void {
    const ref = this.functionRef(callee);
    if (ref?.fn !== undefined) this.see(r, `fn:${ref.fn}`, () => ({ target: { fn: ref.fn!, count: 0 } }), callee);
    else if (ref?.builtin !== undefined) this.see(r, `builtin:${ref.builtin}`, () => ({ target: { builtin: ref.builtin!, count: 0 } }));
    else {
      const other = typeof callee === 'function' ? 'function' : kindOf(callee);
      this.see(r, `other:${other}`, () => ({ target: { other, count: 0 } }));
    }
  }
  receiver(r: Rec, o: unknown): Seen | null {
    if (r.megamorphic) return null;
    if ((typeof o !== 'object' || o === null) && typeof o !== 'function') {
      const k = kindOf(o);
      return this.see(r, `primitive:${k}`, () => ({ receiver: { primitive: k, count: 0 } }));
    }
    // a Proxy's keys, extensibility, descriptors and prototype are its traps, the program's code: recording never runs
    // them (#57's review), and a site that saw a proxy has no map to speculate on (megamorphic: none listed)
    if (opaqueReceiver(o)) {
      r.megamorphic = true;
      r.seen = null;
      return null;
    }
    const path = this.mapPath(o);
    const text = mapPathText(path);
    if (!this.maps.has(text)) this.maps.set(text, path);
    return this.see(r, `map:${text}`, () => ({ receiver: { map: text, count: 0 } }));
  }
  /** the name of a prototype: a built-in's (`String.prototype`), a program function's (`<key>.prototype`), or `prototype` */
  protoName(p: object | null): string {
    if (p === null) return 'null';
    const b = this.builtinName(p);
    if (b !== undefined) return b;
    // a Proxy as a prototype: its constructor's descriptor would be a trap
    if (opaqueReceiver(p)) return 'proxy';
    const ctor = Reflect.getOwnPropertyDescriptor(p, 'constructor')?.value as unknown;
    const fn = closureFunction(ctor);
    if (fn !== undefined && (ctor as { prototype?: unknown }).prototype === p) return `${this.keys.get(fn) ?? fn}.prototype`;
    return 'prototype';
  }
  /**
   * An object's map path: its own keys in order, their attributes, its prototype, its elements' kind. The keys of a
   * large array are its indices, and listing them at every access the array is the receiver of made recording
   * quadratic (navier-stokes' grids of 16 900 numbers: over an hour for one training frame, CTK-JS-016). An object of
   * more than LARGE own keys keeps its path while its length stays the same, recomputed at its 2nd, 4th, 8th, …
   * sighting: a change the program makes later shows up at the next power of two, which is enough for a profile (the
   * compiled code guards what it speculates).
   */
  mapPath(o: object): MapPath {
    const length = Array.isArray(o) ? o.length : -1;
    const cached = this.large.get(o);
    if (cached && cached.length === length && (++cached.seen & (cached.seen - 1)) !== 0) return cached.path;
    const keys = Reflect.ownKeys(o);
    const path = this.pathOf(o, keys);
    if (cached && cached.length === length) cached.path = path;
    else if (keys.length > LARGE) this.large.set(o, { length, seen: 1, path });
    return path;
  }
  pathOf(o: object, keys: (string | symbol)[]): MapPath {
    const type = Array.isArray(o) ? 'array' : typeof o === 'function' ? 'function' : 'object';
    const indices = keys.filter(isIndex).length;
    const elements = type === 'array' ? (indices === (o as unknown[]).length ? 'PACKED_ELEMENTS' : 'HOLEY_ELEMENTS') : 'HOLEY_ELEMENTS';
    const extensible = Object.isExtensible(o) ? {} : { extensible: false as const };
    const how = this.made.get(o);
    const made = how !== undefined && type === 'object' ? { made: how } : {};
    if (keys.length - indices > 128) return { root: 'dictionary', transitions: [], elements, ...extensible };
    const transitions: [string, number][] = [];
    for (const k of keys) {
      if (isIndex(k)) continue;
      const d = Reflect.getOwnPropertyDescriptor(o, k)!;
      const accessor = !('value' in d);
      transitions.push([typeof k === 'symbol' ? `@@${k.description ?? ''}` : k, (!accessor && !d.writable ? 1 : 0) | (d.enumerable ? 0 : 2) | (d.configurable ? 0 : 4) | (accessor ? 8 : 0)]);
    }
    return { root: `${type}:${this.protoName(Object.getPrototypeOf(o) as object | null)}`, transitions, elements, ...extensible, ...made };
  }
  holder(r: Rec, o: unknown, key: string): string | undefined {
    if (o === null || o === undefined) return undefined;
    let p: object | null = Object(o) as object;
    let where = 'absent';
    for (let depth = 0; p !== null; depth++, p = Object.getPrototypeOf(p) as object | null) {
      // a Proxy on the chain: its own properties and its prototype are traps; the holder is unknown
      if (opaqueReceiver(p)) {
        where = 'unknown';
        break;
      }
      if (Object.prototype.hasOwnProperty.call(p, key)) {
        where = depth === 0 ? 'own' : this.protoName(p);
        break;
      }
    }
    (r.holders ??= new Set()).add(where);
    return where;
  }
  constantOf(r: Rec, v: unknown): void {
    if (r.constant === false) return;
    const ref = typeof v === 'function' ? this.functionRef(v) : null;
    if (!ref) {
      r.constant = false;
      return;
    }
    if (r.constant === null) r.constant = ref;
    else if (r.constant.fn !== ref.fn || r.constant.builtin !== ref.builtin) r.constant = false;
  }
  keyed(r: Rec, o: unknown, k: unknown): void {
    const kind = kindOf(k);
    const index = kind === 'smi' ? (k as number) : kind === 'string' && isIndex(k as string) ? Number(k) : -1;
    r.keys |= 1 << KINDS.indexOf(kind);
    // an array Proxy's length and own indices are traps (Array.isArray sees through it)
    if (index < 0 || opaqueReceiver(o)) return;
    const length = typeof o === 'string' ? o.length : Array.isArray(o) ? o.length : -1;
    if (length < 0) return;
    if (index >= length) r.outOfBounds = true;
    else if (typeof o !== 'string' && !Object.prototype.hasOwnProperty.call(o, index)) r.hole = true;
  }

  // ---- the profile
  /** What the run saw, as a profile (`label`: what the training run was, such as its size; `program`: its source). */
  finish(opts: { label?: string; program?: { sha256: string; bytes: number } } = {}): Profile {
    // maps get their ids in the order the slots list them
    const mapIds = new Map<string, string>();
    const maps: Record<string, MapPath> = {};
    const mapId = (text: string): string => {
      let id = mapIds.get(text);
      if (!id) {
        mapIds.set(text, (id = `m${mapIds.size + 1}`));
        maps[id] = this.maps.get(text)!;
      }
      return id;
    };
    const out = (r: Rec): SlotFeedback => {
      const s: SlotFeedback = { kind: r.kind, op: r.op, count: r.count };
      if (r.key !== undefined) s.key = r.key;
      if (r.operands) s.operands = kindsOf(r.operands);
      if (r.results) s.results = kindsOf(r.results);
      if (r.overflow) s.overflow = true;
      if (r.megamorphic) s.megamorphic = true;
      const seen = r.seen ? [...r.seen.values()].sort((a, b) => b.count - a.count) : [];
      if (r.kind === 'call' || r.kind === 'construct') {
        if (!r.megamorphic) s.targets = seen.map(x => ({ ...x.target!, count: x.count, ...(x.target!.fn !== undefined ? { closures: x.many ? ('many' as const) : ('one' as const) } : {}) }));
      } else if (seen.length)
        s.receivers = seen.map(x => {
          if (x.receiver!.map === undefined) return { primitive: x.receiver!.primitive!, count: x.count };
          const rv: Receiver = { map: mapId(x.receiver!.map), count: x.count };
          if (r.kind === 'load' && typeof x.holder === 'string') rv.holder = x.holder;
          if (r.kind === 'load' && x.constant && x.holder !== 'own') rv.constant = x.constant;
          return rv;
        });
      if (r.holders) s.holders = [...r.holders].sort();
      if (r.constant && !(r.holders?.has('own') ?? false)) s.constant = r.constant;
      if (r.keys) s.keys = kindsOf(r.keys);
      if (r.outOfBounds) s.outOfBounds = true;
      if (r.hole) s.hole = true;
      return s;
    };
    const functions: Record<string, FunctionProfile> = {};
    for (const f of this.module.fns) {
      const key = this.keys.get(f.name)!;
      const fp: FunctionProfile = { invocations: this.invocations.get(f.name) ?? 0, backedges: 0, slots: {} };
      const sites: Record<string, SlotFeedback> = {};
      for (const v of f.values() as { kind: string; attrs: Record<string, unknown>; loc?: { where: string; text: string } }[]) {
        if (v.kind === 'jump') {
          if (v.loc?.text.startsWith('JumpLoop')) fp.backedges += this.jumps.get(v) ?? 0;
          continue;
        }
        const r = this.recs.get(v.attrs);
        if (!r) continue;
        const s = out(r);
        if (r.kind === 'test') {
          // one bytecode may make two tests (ToBooleanLogicalNot: to_boolean, then not of its result): the first one,
          // on the bytecode's operand, is the site's
          const at = v.loc?.where.split('@').pop();
          if (at === undefined) continue;
          const old = sites[at];
          sites[at] = !old ? s : old.op === s.op ? mergeSlot(old, s, `${key}@${at}`) : old;
        } else {
          const n = String(v.attrs['slot']);
          fp.slots[n] = fp.slots[n] ? mergeSlot(fp.slots[n]!, s, `${key}/${n}`) : s;
        }
      }
      if (Object.keys(sites).length) fp.sites = sites;
      if (fp.invocations || fp.backedges || Object.keys(fp.slots).length || fp.sites) functions[key] = fp;
    }
    return {
      format: PROFILE_FORMAT,
      v8: V8_VERSION,
      training: { recorder: 'ign', runs: 1, ...(opts.label !== undefined ? { labels: [opts.label] } : {}) },
      ...(opts.program ? { program: opts.program } : {}),
      functions: sortFunctions(functions),
      maps,
      bailouts: [],
    };
  }
}

/**
 * Run a translated program on the ign interpreter with a recorder, as the capture's driver runs it (runMain: an
 * uncaught exception is printed, not thrown), and give its profile and what it printed through `write`. `global`: the
 * program's global object (the host's by default; give one with its own console to collect the output).
 */
export function recordProfile(module: ModuleOf<IgnIR>, opts: { global?: object; write?: (text: string) => void; label?: string; program?: { sha256: string; bytes: number } } = {}): Profile {
  const rt = new HostRuntime(module, opts.global);
  const rec = ProfileRecorder.on(rt);
  rt.runMain(opts.write ?? (() => {}));
  return rec.finish({ label: opts.label, program: opts.program });
}

// ---------------------------------------------------------------- reading a profile for a compile
/** a profile matched with a program's functions (§4.5: stale entries are reported, not used) */
export interface ProfileMatch {
  profile: Profile;
  /** each IR function's entry, by its apps/js name */
  of: Map<string, FunctionProfile>;
  /** the program's functions without an entry: never run in training, or changed since */
  unprofiled: string[];
  /** entries that match no function of the program: stale, or of another program */
  unused: string[];
}

/** Find each function's entry in a profile by its key (fn.meta.key, set by translate). */
export function matchProfile(module: ModuleOf<IgnIR>, profile: Profile): ProfileMatch {
  const of = new Map<string, FunctionProfile>();
  const used = new Set<string>();
  const unprofiled: string[] = [];
  for (const f of module.fns) {
    const key = (f.meta.key as string | undefined) ?? f.name;
    const fp = profile.functions[key];
    if (fp) {
      of.set(f.name, fp);
      used.add(key);
    } else unprofiled.push(f.name);
  }
  return { profile, of, unprofiled, unused: Object.keys(profile.functions).filter(k => !used.has(k)) };
}

/** the feedback a profile has for an ign value: by its slot, or for a test without one by its bytecode offset */
export function feedbackOf(fp: FunctionProfile | undefined, v: { kind: string; attrs: Record<string, unknown>; loc?: { where: string } | null }): SlotFeedback | undefined {
  if (!fp) return undefined;
  if (SLOT_KINDS[v.kind] === 'test') {
    const at = v.loc?.where.split('@').pop();
    const s = at === undefined ? undefined : fp.sites?.[at];
    return s?.op === v.kind ? s : undefined;
  }
  const slot = v.attrs['slot'];
  return typeof slot === 'number' && v.kind !== 'ctx_get' && v.kind !== 'ctx_set' ? fp.slots[String(slot)] : undefined;
}

/** a one-line summary of a match, as `--stats` prints it */
export const describeMatch = (m: ProfileMatch): string =>
  `profile: ${m.of.size} of ${m.of.size + m.unprofiled.length} functions profiled${m.unused.length ? `, ${m.unused.length} entries unused (stale or of another program)` : ''}`;

// ---------------------------------------------------------------- reading a profile as text
const kinds = (ks: readonly Kind[] | undefined): string => (ks?.length ? ks.join('|') : '-');
const refText = (c: { fn?: string; builtin?: string }): string => c.fn ?? c.builtin ?? '?';

/** one slot's feedback in a line */
export function describeSlot(s: SlotFeedback, maps: Record<string, MapPath> = {}): string {
  const parts = [`${s.kind} ${s.op}`];
  if (s.key !== undefined) parts.push(`.${s.key}`);
  if (s.kind === 'binary' || s.kind === 'unary') parts.push(`${kinds(s.operands)} -> ${kinds(s.results)}${s.overflow ? ' (Smi inputs overflowed)' : ''}`);
  else if (s.kind === 'compare' || s.kind === 'test') parts.push(kinds(s.operands));
  if (s.targets) parts.push(s.targets.map(t => `${t.fn ?? t.builtin ?? t.other} x${t.count}${t.closures === 'many' ? ' (many closures)' : ''}`).join(', '));
  if (s.receivers)
    parts.push(`on ${s.receivers.map(r => (r.map !== undefined ? `${r.map} ${maps[r.map]?.root ?? ''}${r.holder !== undefined && r.holder !== 'own' ? ` (${r.holder}${r.constant ? `: ${refText(r.constant)}` : ''})` : ''}`.trim() : r.primitive)).join(', ')}`);
  if (s.megamorphic) parts.push('megamorphic');
  if (s.holders) parts.push(`holder ${s.holders.join('|')}`);
  if (s.constant) parts.push(`constant ${refText(s.constant)}`);
  if (s.keys) parts.push(`keys ${kinds(s.keys)}${s.outOfBounds ? ', out of bounds' : ''}${s.hole ? ', holes' : ''}`);
  if ((s.kind === 'call' || s.kind === 'construct' || s.kind === 'load' || s.kind === 'keyed-load' || s.kind === 'global-load') && s.results) parts.push(`-> ${kinds(s.results)}`);
  parts.push(`(${s.count})`);
  return parts.join('  ');
}

/** A profile as text: per function its hotness, then each slot (and each test without a slot) in a line. */
export function describeProfile(p: Profile): string {
  const lines = [`${p.format}, V8 ${p.v8}, recorded by ${p.training.recorder}, ${p.training.runs} run${p.training.runs === 1 ? '' : 's'}${p.training.labels ? ` (${p.training.labels.join('; ')})` : ''}`];
  for (const [key, f] of Object.entries(p.functions)) {
    lines.push(`${key}  invocations ${f.invocations}, back edges ${f.backedges}`);
    for (const [n, s] of Object.entries(f.slots)) lines.push(`  /${n.padEnd(4)} ${describeSlot(s, p.maps)}`);
    for (const [n, s] of Object.entries(f.sites ?? {})) lines.push(`  @${n.padEnd(4)} ${describeSlot(s, p.maps)}`);
  }
  for (const [id, m] of Object.entries(p.maps)) lines.push(`${id}: ${m.root} [${m.transitions.map(([k, a]) => (a ? `${k}:${a}` : k)).join(', ')}] ${m.elements}${m.extensible === false ? ' not extensible' : ''}${m.made ? ` made ${m.made}` : ''}`);
  for (const b of p.bailouts) lines.push(`bailout ${b.site} ${b.guard} x${b.count}`);
  return lines.join('\n');
}
