import type { AnyBuilder, AnyValue, Block as TkBlock, Fn } from '@go-go-golems/compiler-toolkit';
import { COLD } from '@go-go-golems/ctk-mid';
import { TAGGING } from '../rtq/representation.ts';
import { isSmiNumber } from '../rtq/heap.ts';
import type { Rt } from '../rtq/lib.ts';
import { tagged } from '../rtq/gc.ts';
import { keyedBailout } from '../maps.ts';
import { KNOWN_BY_WORK } from '../known.ts';
import { ALL_LOAD_KINDS, onlyInt32 } from './access-plan.ts';
import type { StoredValue } from '../ic/context.ts';
import { lowerNamedLoad, lowerNamedStore } from '../ic/named.ts';
import { lowerGlobalLoad } from '../ic/global.ts';
import { lowerKeyedLoad, lowerKeyedStore } from '../ic/indexed.ts';
import { lowerCharCodeAt, lowerStringAdd } from '../ic/strings.ts';
import { lowerEmptyObject } from '../ic/construct.ts';
import type { CellRef } from '../ic/fields.ts';
import { cellHit, cellWord, lowerCheckMaps, lowerLoadField, lowerStoreField, lowerStoreTransition } from '../ic/fields.ts';
import type { WholeLowering } from './lower.ts';
import type { Exits } from './exits.ts';

type V = AnyValue;
type Block = TkBlock<any>;
type AnyFn = Fn<any>;
type B = AnyBuilder & Record<string, any>;

/** tjs ops whose value is never a number: stored, it needs no Double field's or double element's path (CTK-JS-015: an
 * object literal's definitions of strings, functions and objects stay small) */
const NOT_NUMBERS = new Set(['string_constant', 'oddball_constant', 'bit_to_tagged', 'create_closure', 'empty_object']);
const NOT_NUMBER_BUILTINS = new Set(['JSAllocateObjectLiteral', 'JSAllocateArrayLiteral', 'JSNewObject', 'JSNewArray', 'JSCreateRegExpLiteral', 'CreateClosure', 'Typeof']);

/** Choose the slow continuation at the original operation. A data miss may
 * resume generic code, while a returning miss can run arbitrary JavaScript. */
export function propertyLowering(rt: Rt, f: AnyFn, w: WholeLowering, exits: Exits, of: (v: V) => V) {
  const { guard, threwTagged, builtin, edge, bailIf, bailOut, forcedNext, next: nextId } = exits;
  const b = rt.b as B;
  const m = rt.module;
  const eq = (x: V, t: V): V => rt.compareTagged('eq', x, t);
  /** the map cells of a check's or dispatch's paths (CTK-JS-018 §3.3) */
  const cellsFor = (fn: AnyFn, v: V): Map<string, CellRef> => {
    const mine = w.cellsOf.get(fn)!;
    return new Map((v.attrs.paths as string).split(/[;,]/).map(p => [p, mine.get(p)!]));
  };
  const cellRefs = (v: V): CellRef[] => [...cellsFor(f, v).values()];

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

  /** a stored value: a double boxed by the store, a value known to be a Smi (an int32 tagged: a Smi with the i64
   * tagging; a Smi constant), or a tagged value */
  const stored = (x: V): StoredValue =>
    storedDoubles.has(x) ? { f64: of(x.args[0] as V) }
    : (x.kind === 'int32_to_tagged' && TAGGING.type === 'i64') || (x.kind === 'tagged_constant' && isSmiNumber(x.attrs.value)) ? { smi: of(x) }
    : NOT_NUMBERS.has(x.kind) || (x.kind === 'runtime_call' && NOT_NUMBER_BUILTINS.has(x.attrs.builtin as string)) ? { other: of(x) }
    : { tagged: of(x) };
  const emitProperty = (v: V, a: (i: number) => V): V | undefined => {
    const k = v.kind;
    let r: V | undefined;
    // ---- split property accesses (CTK-JS-018 §4.7; ic/)
    if (k === 'check_maps') {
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
        const fill = b.block(`fill${nextId()}`) as Block;
        COLD.set(fill, true);
        const notSmi = b.block(`dispatch${nextId()}`) as Block;
        b.br(rt.isSmi(o), fill.to(), notSmi.to());
        b.at(notSmi);
        const map = rt.loadMap(o);
        const cells = cellsFor(f, v);
        groups.forEach((g, gi) =>
          g.forEach(p => {
            const next = b.block(`dispatch${nextId()}`) as Block;
            b.br(cellHit(rt, w.ic, map, cells.get(p)!), edge(v.edges[gi]), next.to());
            b.at(next);
          }),
        );
        b.jump(fill.to());
        b.at(fill);
        const ri = rt.call('FillMapCell', o, rt.taggedConst(w.sets.get(v)!));
        groups.flat().forEach((p, j) => {
          const next = b.block(`dispatch${nextId()}`) as Block;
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
    // ---- property access through inline caches (CTK-JS-007 design-doc/01 §5; ic/)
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
    else throw new Error(`${f.name}: no mid lowering for tjs op ${k} in a whole program`);
    return r;
  };
  return { emitProperty, storedDoubles, fusedUntags };
}
