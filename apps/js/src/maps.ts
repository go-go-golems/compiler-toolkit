// maps.ts — R2, load elimination in tjs (CTK-JS-018 design-doc/01 §5): after access.ts, a forward dataflow over each
// function's speculative region (the blocks its entry reaches by edges, in reverse postorder) keeps what is known about
// objects, and removes the checks and loads that repeat what is known.
//
//   state        maps: an object value → the map paths whose claims its map satisfies (§3.4: facts are about claims,
//                never about what a cell holds, so a cell's fill changes no fact); fields: (object, place, representation)
//                → the value the field holds; constants: (path, key) → a cell_constant read before
//   check_maps   removed when the object's maps are within the check's paths; else they become the intersection
//   map_dispatch a jump when the object's maps are within one arm's paths; on each arm's edge, that arm's paths
//   load_field   the known value (converted to the load's representation), else it becomes known
//   store_field  kills the field for every object that may be the same one, then is known
//   transition   as a store; the object's maps are forgotten
//   folds        ConvertReceiver of an object whose maps are known (a JS receiver), closure_is of a cell_constant
//   neutral      ops that run no JavaScript, change no map and write no named field: arithmetic, conversions, guards,
//                bailout states, allocations, context loads, the slow paths that bail out (§4.6)
//   kill-all     anything else (a call, a generic op, an access left to the inline caches)
//
// Aliasing (TurboFan's MayAlias): two values may be one object unless their known map sets are disjoint, or both are
// distinct allocations of the function. Joins keep a map fact known on every incoming edge (the union of the sets) and
// a field known to hold the same value on every edge. A loop header starts from the state entering the loop less what
// the loop's body can change (TurboFan's ComputeLoopState): fields at the offsets it stores, the maps of objects it
// transitions, everything when it has a kill-all op. No fixpoint is needed.

import { tk } from '@go-go-golems/compiler-toolkit';
import type { AnyBuilder, AnyValue, Block as TkBlock, Fn, ModuleOf } from '@go-go-golems/compiler-toolkit';
import { simplify } from './inline.ts';
import type { TjsIR } from './tjs.ts';

type V = AnyValue;
type Block = TkBlock<any>;
type AnyFn = Fn<any>;
type B = AnyBuilder & Record<string, any>;

const DEBUG = typeof process !== 'undefined' && !!process.env?.['CTK_JS_MAPS_DEBUG'];

export interface MapsStats {
  checksHoisted: number;
  loadsHoisted: number;
  checks: number;
  checksRemoved: number;
  dispatchesFolded: number;
  loads: number;
  loadsRemoved: number;
  receiversFolded: number;
  closuresFolded: number;
}

/** ops that run no JavaScript, change no map, write no named field and leave the epoch alone */
const NEUTRAL = new Set([
  'int32_constant', 'float64_constant', 'bit_constant', 'tagged_constant', 'oddball_constant', 'string_constant',
  'int32_to_tagged', 'float64_to_tagged', 'bit_to_tagged', 'int32_to_float64', 'uint32_to_float64', 'float64_to_int32', 'int32_to_bit', 'float64_to_bit', 'bit_not', 'number_to_float64',
  'int32_add', 'int32_sub', 'int32_mul', 'int32_div', 'int32_mod', 'int32_and', 'int32_or', 'int32_xor', 'int32_shl', 'int32_sar', 'int32_shr_logical', 'int32_neg',
  'int32_eq', 'int32_lt', 'int32_le', 'int32_gt', 'int32_ge', 'float64_add', 'float64_sub', 'float64_mul', 'float64_div', 'float64_neg', 'float64_mod',
  'float64_eq', 'float64_lt', 'float64_le', 'float64_gt', 'float64_ge', 'check_internalized_string', 'string_identity', 'closure_is', 'load_context_slot', 'construct_result',
  'checked_int32_add', 'checked_int32_sub', 'checked_int32_mul', 'checked_int32_div', 'checked_int32_mod', 'checked_int32_neg', 'checked_int32_shr_logical',
  'bailout_state', 'untag_int32', 'untag_float64', 'untag_bit', 'checked_float64_to_int32', 'empty_object', 'new_receiver', 'argument',
  'generic_is', 'cell_constant', 'create_closure', 'take_exception',
]);
/** builtins that run no JavaScript and change no map */
const NEUTRAL_CALLS = new Set(['FunctionContext', 'AllocateContext', 'StringAdd']);

/** what is known at a point */
interface State {
  maps: Map<V, Set<string>>;
  fields: Map<string, { o: V; at: string; value: V }>;
  consts: Map<string, V>;
}
const empty = (): State => ({ maps: new Map(), fields: new Map(), consts: new Map() });
const copy = (s: State): State => ({ maps: new Map([...s.maps].map(([o, ps]) => [o, new Set(ps)])), fields: new Map(s.fields), consts: new Map(s.consts) });
const placeOf = (v: V): string => `${v.attrs.space ?? 'object'}:${v.attrs.offset}`;
const fieldKey = (o: V, v: V): string => `${o.id}|${placeOf(v)}|${v.attrs.double ? 1 : 0}`;
const isAllocation = (v: V): boolean => v.kind === 'empty_object' || v.kind === 'new_receiver';

/** whether two values may be the same object */
function mayAlias(s: State, a: V, b: V): boolean {
  if (a === b) return true;
  if (isAllocation(a) && isAllocation(b)) return false;
  const ma = s.maps.get(a);
  const mb = s.maps.get(b);
  if (ma && mb && ![...ma].some(p => mb.has(p))) return false;
  return true;
}

/** a store to field `place` of o: every field there of an object that may be o forgotten */
function killStore(s: State, o: V, place: string): void {
  for (const [k, f] of s.fields) if (f.at === place && mayAlias(s, f.o, o)) s.fields.delete(k);
}

/** the meet of the states on a block's incoming edges */
function meet(states: State[]): State {
  if (!states.length) return empty();
  const [first, ...rest] = states;
  const out = copy(first!);
  for (const s of rest) {
    for (const [o, ps] of out.maps) {
      const other = s.maps.get(o);
      if (!other) out.maps.delete(o);
      else for (const p of other) ps.add(p);
    }
    for (const [k, f] of out.fields) if (s.fields.get(k)?.value !== f.value) out.fields.delete(k);
    for (const [k, c] of out.consts) if (s.consts.get(k) !== c) out.consts.delete(k);
  }
  return out;
}

const edgesOf = (t: V | null | undefined): { block: Block; args: V[] }[] => (t?.edges ?? []) as { block: Block; args: V[] }[];

// A terminal miss cannot bring new heap effects back to the optimized
// successor. Keep lowering and load elimination on the same continuation.
export function keyedBailout(v: V): V | undefined {
  if (!v.attrs.bail) return;
  const state = v.args[v.args.length - 1] as V;
  if (state?.kind !== 'bailout_state') throw new Error(`${v.kind}: missing bailout state`);
  return state;
}

// A late replacement may run arbitrary JavaScript and return only where
// analysis already discarded the incoming heap facts. The caller still
// owns evaluation order, result representation and exception behavior.
export function allowsReturningCall(v: V): boolean {
  return effectOf(v) === 'kill';
}

/** A cached field descriptor (including representation) cannot survive a
 * store, transition or arbitrary JS. Truth testing and strict equality are
 * effectful in the interpreter but cannot change a JavaScript property. */
export function preservesFieldLayout(v: V): boolean {
  return effectOf(v) === 'neutral' || v.kind === 'generic_to_boolean' ||
    (v.kind === 'generic_compare' && v.attrs.operator === 'strict_eq');
}

/** the kind of change an op makes to the state */
function effectOf(v: V): 'neutral' | 'kill' | 'store' | 'transition' | 'special' {
  const k = v.kind;
  if (k === 'check_maps' || k === 'load_field' || k === 'map_dispatch' || k === 'cell_constant') return 'special';
  if (k === 'store_field') return 'store';
  if (k === 'store_transition') return 'transition';
  if (NEUTRAL.has(k)) return 'neutral';
  if (k === 'runtime_call' && (NEUTRAL_CALLS.has(v.attrs.builtin as string) || v.attrs.builtin === 'ConvertReceiver')) return 'neutral';
  // the slow paths that bail out in the speculative region (§4.6)
  if (k === 'keyed_load' || k === 'keyed_store') return keyedBailout(v) ? 'neutral' : 'kill';
  if ((k === 'named_load' || k === 'global_load' || k === 'char_code_at' || k === 'string_add') && v.attrs.bail) return 'neutral';
  if (k === 'known_call' && v.attrs.bail && v.attrs.work === 'f64.sqrt') return 'neutral';
  // a virtual object's addition guard may mark a prototype (CheckAddition): maps of other objects are not relied on
  if (k === 'addition_guard') return 'transition';
  if (k === 'arg' || k === 'loop_entry' || k === 'jump' || k === 'br' || k === 'switch' || k === 'deopt' || k === 'ret' || k === 'throw' || k === 'raise') return 'neutral';
  return 'kill';
}

/** Load elimination over one function (see the file's header). */
export function eliminateLoads(f: AnyFn, stats: MapsStats, reuse?: (load: V, producer: V) => void): void {
  const rpo = tk.std.depthFirst(f).rpo as Block[];
  if (!(f.values() as V[]).some(v => v.kind === 'check_maps' || v.kind === 'map_dispatch' || v.kind === 'load_field')) return;
  const index = new Map(rpo.map((b, i) => [b, i]));
  const dom = tk.std.dominators(f);
  // the loops: a header and the blocks of its body (natural loops of its back edges)
  const bodies = new Map<Block, Set<Block>>();
  for (const blk of rpo)
    for (const e of edgesOf(blk.terminator as V)) {
      const h = e.block;
      if (index.get(h)! > index.get(blk)! || !dom.dominates(h, blk)) continue;
      const body = bodies.get(h) ?? new Set<Block>([h]);
      bodies.set(h, body);
      const stack = [blk];
      while (stack.length) {
        const x = stack.pop()!;
        if (body.has(x)) continue;
        body.add(x);
        for (const p of x.preds as Block[]) if (index.has(p)) stack.push(p);
      }
    }
  /** the state entering a loop less what its body can change */
  const loopState = (h: Block, entering: State): State => {
    const s = copy(entering);
    const stores = new Set<string>();
    let transitions = false;
    for (const blk of bodies.get(h)!)
      for (const v of blk.values() as V[]) {
        const e = effectOf(v);
        if (e === 'kill') {
          if (DEBUG) console.error(`maps.ts ${f.name}: loop ${h.name}: ${v.kind}${v.attrs.builtin ? ` ${v.attrs.builtin}` : ''} in ${blk.name} forgets everything`);
          return empty();
        }
        if (e === 'store' || e === 'transition') stores.add(placeOf(v));
        if (e === 'transition') transitions = true;
      }
    for (const [k, fl] of s.fields) if (stores.has(fl.at)) s.fields.delete(k);
    if (transitions) s.maps.clear();
    return s;
  };
  // the state on each edge out of each block, by target
  const out = new Map<Block, Map<Block, State>>();
  for (const blk of rpo) {
    const preds = (blk.preds as Block[]).filter(p => index.has(p));
    const forward = preds.filter(p => index.get(p)! < index.get(blk)!);
    const incoming = forward.map(p => out.get(p)?.get(blk)).filter((s): s is State => !!s);
    // a block entered by a retreating edge that is not a loop's back edge (an irreducible cycle): nothing known
    const retreating = preds.some(p => index.get(p)! >= index.get(blk)!) && !bodies.has(blk);
    let s = blk === f.entry || retreating ? empty() : meet(incoming);
    // block parameters: their maps, when every incoming edge brings a value whose maps are known
    if (blk !== f.entry && incoming.length === forward.length && forward.length === preds.length)
      (blk.params as V[]).forEach((p, i) => {
        let ps: Set<string> | null = new Set();
        for (const pred of forward)
          for (const e of edgesOf(pred.terminator as V)) {
            if (e.block !== blk) continue;
            const known = out.get(pred)?.get(blk)?.maps.get(e.args[i]!);
            if (!known || !ps) ps = null;
            else for (const x of known) ps.add(x);
          }
        if (ps && ps.size) s.maps.set(p, ps);
      });
    if (bodies.has(blk)) s = loopState(blk, s);
    if (DEBUG) console.error(`maps.ts ${f.name}: ${blk.name}${retreating ? ' (retreating)' : ''}${bodies.has(blk) ? ' (loop)' : ''} from ${forward.map(p => p.name).join(',')}: ${[...s.maps].map(([o, ps]) => `${o.ref}:${[...ps]}`).join(' ')}`);
    const succ = new Map<Block, State>();
    out.set(blk, succ);
    for (const v of [...(blk.values() as V[])]) {
      if (v.kind === 'arg') continue;
      const k = v.kind;
      if (k === 'check_maps') {
        stats.checks++;
        const o = v.args[0] as V;
        const paths = new Set((v.attrs.paths as string).split(','));
        const known = s.maps.get(o);
        if (known && [...known].every(p => paths.has(p))) {
          v.erase();
          stats.checksRemoved++;
        } else s.maps.set(o, known ? new Set([...known].filter(p => paths.has(p))) : paths);
        continue;
      }
      if (k === 'map_dispatch') {
        const o = v.args[0] as V;
        const groups = (v.attrs.paths as string).split(';').map(g => new Set(g.split(',')));
        const known = s.maps.get(o);
        const one = known ? groups.findIndex(g => [...known].every(p => g.has(p))) : -1;
        const es = edgesOf(v);
        if (one >= 0) {
          const e = es[one]!;
          const to = e.block.to(...e.args);
          v.erase();
          (f.builder(blk) as B).jump(to);
          stats.dispatchesFolded++;
          succ.set(e.block, s);
          continue;
        }
        es.forEach((e, i) => {
          const t = copy(s);
          if (i < groups.length) t.maps.set(o, known ? new Set([...known].filter(p => groups[i]!.has(p))) : new Set(groups[i]));
          succ.set(e.block, t);
        });
        continue;
      }
      if (k === 'load_field') {
        stats.loads++;
        const o = v.args[0] as V;
        const known = s.fields.get(fieldKey(o, v));
        if (known) {
          reuse?.(v, known.value);
          v.replaceUses(known.value);
          v.erase();
          stats.loadsRemoved++;
        } else s.fields.set(fieldKey(o, v), { o, at: placeOf(v), value: v });
        continue;
      }
      if (k === 'cell_constant') {
        const id = `${v.attrs.path}|${v.attrs.key}`;
        const known = s.consts.get(id);
        if (known) {
          v.replaceUses(known);
          v.erase();
        } else s.consts.set(id, v);
        continue;
      }
      if (k === 'runtime_call' && v.attrs.builtin === 'ConvertReceiver' && s.maps.has(v.args[0] as V)) {
        v.replaceUses(v.args[0] as V);
        v.erase();
        stats.receiversFolded++;
        continue;
      }
      if (k === 'closure_is') {
        const fn = functionOf(v.args[0] as V);
        if (fn !== null) {
          const c = (f.builder(v) as B).bit_constant({ value: fn === v.attrs.target ? 1 : 0 });
          v.replaceUses(c);
          v.erase();
          stats.closuresFolded++;
        }
        continue;
      }
      const e = effectOf(v);
      if (e === 'store') {
        const o = v.args[0] as V;
        killStore(s, o, placeOf(v));
        // a Double field's stored value is a number (the store bails out otherwise): the load's double is made of it
        s.fields.set(fieldKey(o, v), { o, at: placeOf(v), value: v.attrs.double ? storedDouble(f, v) : (v.args[1] as V) });
      } else if (e === 'transition') {
        if (k === 'store_transition') {
          const o = v.args[0] as V;
          killStore(s, o, placeOf(v));
          for (const x of [...s.maps.keys()]) if (mayAlias(s, x, o)) s.maps.delete(x);
          s.fields.set(fieldKey(o, v), { o, at: placeOf(v), value: v.attrs.double ? storedDouble(f, v) : (v.args[1] as V) });
        } else s.maps.clear();
      } else if (e === 'kill') {
        if (DEBUG) console.error(`maps.ts ${f.name}: ${v.kind}${v.attrs.builtin ? ` ${v.attrs.builtin}` : ''} in ${blk.name} forgets everything`);
        s = empty();
      }
    }
    for (const e of edgesOf(blk.terminator as V)) if (!succ.has(e.block)) succ.set(e.block, s);
  }
  // values no one uses any more
  for (const v of f.values() as V[]) if ((v.kind === 'load_field' || v.kind === 'cell_constant') && v.uses.length === 0) v.erase();
  simplify(f);
}

/** the function of the program whose closure x is, when x is a cell_constant's, or a block parameter whose every incoming
 * value is a cell_constant of one function (a dispatch's arms joined); else null */
function functionOf(x: V): string | null {
  if (x.kind === 'cell_constant') return (x.attrs.function as string) || null;
  if (x.kind !== 'arg') return null;
  const blk = x.block as Block;
  const i = (blk.params as V[]).indexOf(x);
  let fn: string | null = null;
  for (const p of blk.preds as Block[])
    for (const e of edgesOf(p.terminator as V)) {
      if (e.block !== blk) continue;
      const a = e.args[i]!;
      if (a.kind !== 'cell_constant' || !a.attrs.function || (fn !== null && fn !== a.attrs.function)) return null;
      fn = a.attrs.function as string;
    }
  return fn;
}

/** the double a Double field holds after store_field or store_transition v (its value a number: a double unboxed) */
function storedDouble(f: AnyFn, v: V): V {
  const x = v.args[1] as V;
  if (x.kind === 'float64_to_tagged') return x.args[0] as V;
  const b = f.builder(v) as B;
  return b.number_to_float64(x);
}

/** R2c (CTK-JS-018 §5.2): in a loop whose body kills nothing and transitions no map, a check of an object defined
 * outside the loop moves to the loop's entry, with the loop-entry state: the header's state (its `loop_entry`) with the
 * entering edge's values for the header's parameters; then the loads of that object's fields the body never stores
 * follow it. Load elimination, run again, removes the copies left in the loop. A loop with several entering edges, or
 * whose entering block has other successors, is left alone. Every `loop_entry` is erased. */
export function hoistInvariants(f: AnyFn, stats: MapsStats): void {
  const entries = f.values('loop_entry') as V[];
  if (!entries.length) return;
  const rpo = tk.std.depthFirst(f).rpo as Block[];
  const index = new Map(rpo.map((b, i) => [b, i]));
  const dom = tk.std.dominators(f);
  const states = entries.map(le => le.args[0] as V);
  for (const le of entries) {
    const h = le.block as Block;
    const state = le.args[0] as V;
    le.erase();
    if (!index.has(h)) continue;
    const preds = (h.preds as Block[]).filter(p => index.has(p));
    const enter = preds.filter(p => index.get(p)! < index.get(h)!);
    const back = preds.filter(p => index.get(p)! >= index.get(h)!);
    if (enter.length !== 1 || !back.length || !back.every(p => dom.dominates(h, p))) continue;
    const pre = enter[0]!;
    const t = pre.terminator as V;
    if (t.kind !== 'jump') continue;
    // the loop's body
    const body = new Set<Block>([h]);
    const stack = [...back];
    while (stack.length) {
      const x = stack.pop()!;
      if (body.has(x)) continue;
      body.add(x);
      for (const p of x.preds as Block[]) if (index.has(p)) stack.push(p);
    }
    const stored = new Set<string>();
    let clean = true;
    for (const blk of body)
      for (const v of blk.values() as V[]) {
        const e = effectOf(v);
        if (e === 'kill' || e === 'transition') clean = false;
        if (e === 'store') stored.add(placeOf(v));
      }
    if (!clean) {
      if (DEBUG) console.error(`maps.ts ${f.name}: loop ${h.name} kills or transitions: nothing hoisted`);
      continue;
    }
    // a function's parameter has no block: it is defined before every block
    const outside = (x: V): boolean => !x.block || (!body.has(x.block as Block) && dom.dominates(x.block as Block, pre));
    // the state at the loop's entry: the header's parameters replaced by the entering edge's values
    const edgeArgs = edgesOf(t)[0]!.args;
    const params = h.params as V[];
    const mapped = (state.args as V[]).map(x => (params.includes(x) ? edgeArgs[params.indexOf(x)]! : x));
    if (!mapped.every(x => outside(x) || edgeArgs.includes(x))) {
      if (DEBUG) console.error(`maps.ts ${f.name}: loop ${h.name}: its state has values of the loop: nothing hoisted`);
      continue;
    }
    let entryState: V | null = null;
    const b = f.builder(t) as B;
    const checked = new Map<V, V>();
    for (const blk of [...body].sort((x, y) => index.get(x)! - index.get(y)!))
      for (const v of (blk.values() as V[]).filter(v => v.kind === 'check_maps')) {
        const o = v.args[0] as V;
        if (!outside(o) || checked.has(o)) continue;
        entryState ??= b.bailout_state(...mapped, { ...state.attrs });
        checked.set(o, b.check_maps(o, entryState, { paths: v.attrs.paths }));
        stats.checksHoisted++;
      }
    for (const blk of body)
      for (const v of (blk.values() as V[]).filter(v => v.kind === 'load_field')) {
        const o = v.args[0] as V;
        if (!checked.has(o) || stored.has(placeOf(v))) continue;
        b.load_field(o, { ...v.attrs });
        stats.loadsHoisted++;
      }
  }
  // the headers' states nothing else uses go: every state is some guard's (guards.test), and its resume block with it
  for (const s of states) if (s.uses.length === 0) s.erase();
}

/** Load elimination over every function. */
export function eliminateAllLoads(tjs: ModuleOf<TjsIR>, reuse?: (load: V, producer: V) => void): MapsStats {
  const stats: MapsStats = { checksHoisted: 0, loadsHoisted: 0, checks: 0, checksRemoved: 0, dispatchesFolded: 0, loads: 0, loadsRemoved: 0, receiversFolded: 0, closuresFolded: 0 };
  for (const f of tjs.fns as AnyFn[]) {
    eliminateLoads(f, stats, reuse);
    const before = stats.checksHoisted;
    hoistInvariants(f, stats);
    if (stats.checksHoisted > before) eliminateLoads(f, stats, reuse);
  }
  return stats;
}
