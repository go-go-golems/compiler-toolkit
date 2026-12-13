import type { ProfileMatch } from './feedback.ts';

// profile.ts — training-run profiles (CTK-JS-014; CTK-JS-012 design-doc/01 §4): what each operation of a program saw
// during a run, keyed so that a later compile of the same program finds it for its ign ops, and written as the JSON
// format `ctk-js-profile/1`.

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

export const PROFILE_FORMAT = 'ctk-js-profile/1';

export type Kind = 'smi' | 'heapnumber' | 'string' | 'oddball' | 'bigint' | 'symbol' | 'receiver';
/** the kinds, in the order a profile lists them (bit k of a kind set is KINDS[k]) */
export const KINDS: readonly Kind[] = ['smi', 'heapnumber', 'string', 'oddball', 'bigint', 'symbol', 'receiver'];

export const kindsOf = (bits: number): Kind[] => KINDS.filter((_, k) => bits & (1 << k));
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

export const sameRef = (x: SlotFeedback['constant'], y: SlotFeedback['constant']): boolean => !!x && !!y && x.builtin === y.builtin && x.fn === y.fn;

export function mergeSlot(a: SlotFeedback, b: SlotFeedback, where: string): SlotFeedback {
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

export const sortFunctions = (fs: Record<string, FunctionProfile>): Record<string, FunctionProfile> =>
  Object.fromEntries(Object.entries(fs).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)).map(([k, f]) => [k, { ...f, slots: sortSlots(f.slots), ...(f.sites ? { sites: sortSlots(f.sites) } : {}) }]));
const sortSlots = (s: Record<string, SlotFeedback>): Record<string, SlotFeedback> => Object.fromEntries(Object.entries(s).sort(([a], [b]) => Number(a) - Number(b)));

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
