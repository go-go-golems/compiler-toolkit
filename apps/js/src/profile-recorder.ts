import { opaqueReceiver } from '#js-host';
import { SLOT_KINDS } from './feedback.ts';
import type { ModuleOf } from '@go-go-golems/compiler-toolkit';
import { V8_VERSION } from './bytecodes.ts';
import { HOLE } from './ir.ts';
import type { FeedbackRecorder, IgnIR } from './ir.ts';
import { HostRuntime, closureFunction } from './runtime.ts';
import { KINDS, MAX_POLYMORPHISM, PROFILE_FORMAT, kindsOf, mapPathText, mergeSlot, sameRef, sortFunctions } from './profile.ts';
import type { FunctionProfile, Kind, MapPath, Profile, Receiver, SlotFeedback, SlotKind, Target } from './profile.ts';

// The recorder is the ign interpreter (decision D2: training builds of compiled code follow with CTK-JS-007's feedback
// vectors). A HostRuntime with `feedback` set to a ProfileRecorder tells it, for every op with a feedback slot, the
// tests without one (to_boolean, typeof, not) and every back edge, what it sees (ir.ts, FEEDBACK_OPS); `finish` turns
// that into a Profile.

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

/** an object of more own keys than this keeps its map path across sightings (ProfileRecorder.mapPath) */
const LARGE = 256;

// ---------------------------------------------------------------- recording on the ign interpreter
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

  declare observeAllocation?: (kind: string, site?: object) => void;

  allocated(o: object, how: string, site?: object): void {
    if (this.made.has(o)) return;
    this.observeAllocation?.(how, site);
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
export function recordProfile(module: ModuleOf<IgnIR>, opts: { allocated?: ProfileRecorder['observeAllocation']; global?: object; write?: (text: string) => void; label?: string; program?: { sha256: string; bytes: number } } = {}): Profile {
  const rt = new HostRuntime(module, opts.global);
  const rec = ProfileRecorder.on(rt);
  rec.observeAllocation = opts.allocated;
  rt.runMain(opts.write ?? (() => {}));
  return rec.finish({ label: opts.label, program: opts.program });
}
