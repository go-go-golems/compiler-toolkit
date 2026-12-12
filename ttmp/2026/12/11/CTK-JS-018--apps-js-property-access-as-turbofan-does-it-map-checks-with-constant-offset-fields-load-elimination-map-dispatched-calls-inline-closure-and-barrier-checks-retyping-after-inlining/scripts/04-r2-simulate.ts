// 04-r2-simulate.ts PROGRAM.js PROFILE.json FUNCTION — what CTK-JS-018's R1 + R2 would leave of one hot function's
// property accesses, simulated on today's tjs (after inline.ts and virtual.ts) without building them: every
// named_load / named_store of the speculative region counted as R1 would split it (a map check on its receiver, then
// a field access; a load from a prototype: a check and a constant), then the load-elimination dataflow of the design
// (design-doc §R2) run over the region, reporting how many checks and loads it removes, statically (TurboFan's counts
// in analysis/01 are static too) and per unit of work (each tjs op weighted by its ign site's count per unit, from a
// second profile; a site copied k times by inlining is charged 1/k per copy: an approximation).
//
// The simulation's assumptions, which are the design's (it is not the pass):
//   - a site's per-unit count is its feedback slot's (V8 shares one slot between loads of one name from one register:
//     the copies of every tjs op of that slot share it);
//   - a store adds its key (and forgets its receiver's map) only when a receiver's profiled map path lacks the key;
//   - a receiver is known by its SSA value; `ConvertReceiver(x)` is x (R2 folds it once x's map is known);
//   - map knowledge is a set of the profile's map ids; a check of o with the site's set S is removed when o's known
//     set is within S; a check makes o's set S (or the intersection with what was known);
//   - fields are keyed by (object, key) (the offset's stand-in); a store records its value and kills the key on every
//     object that may alias (known map sets intersect, or one unknown); a load of a known (object, key) is removed;
//   - ops that run no JavaScript and change no map kill nothing: arithmetic, conversions, guards, allocations,
//     closure_is, load_context_slot, the split accesses, and (as the design makes them) keyed accesses, global loads,
//     known calls and string adds of the speculative region, whose slow paths bail out; anything else kills all;
//   - a named access the training run never reached (today a GetProperty call) is a bailout (V8's soft deopt);
//   - a cold predecessor (a call's generic fallback) is a bailout in the design (D3's fallback): not merged;
//   - at a loop header, the state from the entering edges minus every kill of the loop's body (TurboFan's
//     ComputeLoopState); no loop peeling.
//
//   cd apps/js && node --conditions=ctk-source --stack-size=4000 $T/scripts/04-r2-simulate.ts sched-2000.js sched-2000.prof.json Scheduler.schedule [sched-4000.prof.json 2000]
import { readFileSync } from 'node:fs';
import { tk } from '@go-go-golems/compiler-toolkit';
import { COLD } from '@go-go-golems/ctk-mid';
import { capture, importProgram, speculateWhole, translate } from '../../../../../../apps/js/src/index.ts';
import { feedbackOf, readProfile } from '../../../../../../apps/js/src/profile.ts';

type V = { id: number; kind: string; attrs: Record<string, any>; args: V[]; uses: V[]; fn: any; block: Blk; origin(): V[]; edges?: { block: Blk; args: V[] }[]; loc?: { where: string } | null };
type Blk = { name: string; values(): V[]; preds: Blk[]; terminator: V | null };
const [file, prof, fnName, prof2, per2] = process.argv.slice(2);
const c = capture(file!, { timeout: 600000 });
const profile = readProfile(readFileSync(prof!, 'utf8'));
const spec = speculateWhole(translate(importProgram(c.listing, readFileSync(file!, 'utf8'))).module, { profile });
const f = (spec.tjs.fns as any[]).find(g => g.name === fnName)!;
const match = spec.profile!;
// per-unit weights: (profile2 count - profile count) / per2 for each ign site
const p2 = prof2 ? readProfile(readFileSync(prof2, 'utf8')) : null;

/** the ign op a tjs op came from (through inlined copies' origins) */
const ignOf = (v: V): V | null => {
  let xs = [v];
  const seen = new Set<V>();
  for (let d = 0; d < 20 && xs.length; d++) {
    const next: V[] = [];
    for (const x of xs) {
      if (seen.has(x)) continue;
      seen.add(x);
      if (x !== v && /^(get_named|set_named|define_own|get_keyed|set_keyed|call|construct)$/.test(x.kind)) return x;
      for (const o of x.origin()) next.push(o as V);
    }
    xs = next;
  }
  return null;
};
const slotOf = (v: V) => {
  const ig = ignOf(v);
  if (!ig) return null;
  const fp = match.of.get(ig.fn.name);
  const s = feedbackOf(fp, ig as never);
  return s ? { ig, s, fkey: ig.fn.meta.key as string, slot: String(ig.attrs.slot) } : null;
};
const copies = new Map<string, number>();
const siteKey = (v: V): string | null => {
  const s = slotOf(v);
  return s ? `${s.fkey}:${s.slot}` : null;
};
const ACCESS = new Set(['named_load', 'named_store']);
const blocks = (tk.std.depthFirst(f).rpo as Blk[]).filter(b => !COLD.has(b as never));
const hot = new Set(blocks);
for (const b of blocks) for (const v of b.values()) if (ACCESS.has(v.kind) || v.kind === 'keyed_load') {
  const k = siteKey(v);
  if (k) copies.set(k, (copies.get(k) ?? 0) + 1);
}
const weight = (v: V): number => {
  if (!p2) return 0;
  const s = slotOf(v);
  if (!s) return 0;
  const b2 = p2.functions[s.fkey]?.slots[s.slot]?.count ?? 0;
  return (b2 - s.s.count) / Number(per2) / (copies.get(siteKey(v)!) ?? 1);
};

/** a store that adds its key: a receiver's map path (the profile's) does not have it yet */
const adds = (v: V): boolean => {
  const s = slotOf(v)?.s;
  const maps = (s?.receivers ?? []).filter(r => r.map !== undefined).map(r => match.profile.maps[r.map!]);
  return maps.some(m => !m || !m.transitions.some(([k]) => k === v.attrs.key));
};
// ---- the receiver of an access, through ConvertReceiver
const root = (x: V): V => (x.kind === 'runtime_call' && x.attrs.builtin === 'ConvertReceiver' ? root(x.args[0]!) : x);
const NO_KILL = new Set([
  'int32_constant', 'float64_constant', 'bit_constant', 'tagged_constant', 'oddball_constant', 'string_constant',
  'int32_to_tagged', 'float64_to_tagged', 'bit_to_tagged', 'int32_to_float64', 'uint32_to_float64', 'float64_to_int32', 'int32_to_bit', 'float64_to_bit', 'bit_not', 'number_to_float64',
  'int32_add', 'int32_sub', 'int32_mul', 'int32_and', 'int32_or', 'int32_xor', 'int32_shl', 'int32_sar', 'int32_shr_logical', 'int32_neg',
  'int32_eq', 'int32_lt', 'int32_le', 'int32_gt', 'int32_ge', 'float64_add', 'float64_sub', 'float64_mul', 'float64_div', 'float64_neg', 'float64_mod',
  'float64_eq', 'float64_lt', 'float64_le', 'float64_gt', 'float64_ge', 'closure_is', 'load_context_slot',
  'checked_int32_add', 'checked_int32_sub', 'checked_int32_mul', 'checked_int32_div', 'checked_int32_mod', 'checked_int32_neg', 'checked_int32_shr_logical',
  'bailout_state', 'untag_int32', 'untag_float64', 'untag_bit', 'checked_float64_to_int32', 'addition_guard', 'empty_object', 'new_receiver', 'construct_result',
  'jump', 'br', 'switch', 'ret', 'deopt', 'throw', 'generic_is', 'arg', 'argument',
  // the design's speculative slow paths bail out instead of calling (R2 §"slow paths")
  'keyed_load', 'global_load', 'known_call', 'string_add', 'char_code_at',
]);
const unreached = (v: V): boolean => {
  const ig = v.origin().find(o => (o as V).kind === 'get_named' || (o as V).kind === 'set_named') as V | undefined;
  const s = ig ? feedbackOf(match.of.get(ig.fn.name), ig as never) : undefined;
  return !!ig && (!s || s.count === 0);
};
const killsAll = (v: V): boolean => {
  if (NO_KILL.has(v.kind) || ACCESS.has(v.kind)) return false;
  if (v.kind === 'runtime_call' && ['ConvertReceiver', 'FunctionContext'].includes(v.attrs.builtin)) return false;
  // a named access the training run never reached is a bailout in the design (V8's soft deopt): nothing follows it
  if (v.kind === 'runtime_call' && ['GetProperty', 'JSSetNamed'].includes(v.attrs.builtin) && unreached(v)) return false;
  return true;
};
type State = { maps: Map<V, Set<string>>; fields: Map<string, { o: V; key: string; v: V }> } | null;
const copy = (s: State): State => (s ? { maps: new Map([...s.maps].map(([k, x]) => [k, new Set(x)])), fields: new Map(s.fields) } : null);
const empty = (): State => ({ maps: new Map(), fields: new Map() });
const pathsOf = (v: V): Set<string> | null => {
  const s = slotOf(v)?.s;
  const ms = (s?.receivers ?? []).filter(r => r.map !== undefined).map(r => r.map!);
  return ms.length && !s!.megamorphic && !(s!.receivers ?? []).some(r => r.primitive) ? new Set(ms) : null;
};
const mayAlias = (s: NonNullable<State>, a: V, b: V): boolean => {
  if (a === b) return true;
  const ma = s.maps.get(a), mb = s.maps.get(b);
  if (ma && mb && ![...ma].some(m => mb.has(m))) return false;
  return true;
};
const merge = (xs: NonNullable<State>[]): NonNullable<State> => {
  const [first, ...rest] = xs;
  const r = copy(first!)!;
  for (const s of rest) {
    for (const [o, m] of [...r.maps]) {
      const n = s.maps.get(o);
      if (!n) r.maps.delete(o);
      else for (const x of n) m.add(x);
    }
    for (const [k, fv] of [...r.fields]) if (s.fields.get(k)?.v !== fv.v) r.fields.delete(k);
  }
  return r;
};
// ---- loops: the back edges' headers and each loop's body
const order = new Map(blocks.map((b, i) => [b, i]));
const loopBody = new Map<Blk, Set<Blk>>();
for (const b of blocks)
  for (const p of b.preds)
    if (hot.has(p) && (order.get(p) ?? -1) >= order.get(b)!) {
      const body = loopBody.get(b) ?? new Set<Blk>([b]);
      const work = [p];
      while (work.length) {
        const x = work.pop()!;
        if (body.has(x) || !hot.has(x)) continue;
        body.add(x);
        work.push(...x.preds);
      }
      loopBody.set(b, body);
    }
const stats = { checks: 0, checksLeft: 0, loads: 0, loadsLeft: 0, stores: 0, wChecks: 0, wChecksLeft: 0, wLoads: 0, wLoadsLeft: 0, wStores: 0, holderLoads: 0, unsplit: 0 };
const out = new Map<Blk, NonNullable<State>>();
/** the checks and loads the dataflow leaves, for the hoisting estimate */
const left: { v: V; o: V; key: string | null; w: number }[] = [];
const transfer = (s: NonNullable<State>, v: V, count: boolean): void => {
  if (ACCESS.has(v.kind)) {
    const o = root(v.args[0]!);
    const S = pathsOf(v);
    const w = weight(v);
    if (!S) {
      if (count) stats.unsplit++;
      s.maps.clear();
      s.fields.clear();
      return;
    }
    const known = s.maps.get(o);
    const removable = !!known && [...known].every(m => S.has(m));
    if (count) {
      stats.checks++;
      stats.wChecks += w;
      if (!removable) {
        stats.checksLeft++;
        stats.wChecksLeft += w;
        left.push({ v, o, key: null, w });
      }
    }
    s.maps.set(o, removable ? known! : known ? new Set([...S].filter(m => known.has(m))) : new Set(S));
    const key = v.attrs.key as string;
    const holder = v.kind === 'named_load' && (slotOf(v)?.s.holders ?? []).some(h => h !== 'own');
    if (v.kind === 'named_load') {
      if (holder) {
        if (count) stats.holderLoads++;
        return;
      }
      const k = `${o.id}:${key}`;
      if (count) {
        stats.loads++;
        stats.wLoads += w;
        if (!s.fields.has(k)) {
          stats.loadsLeft++;
          stats.wLoadsLeft += w;
          left.push({ v, o, key, w });
        }
      }
      if (!s.fields.has(k)) s.fields.set(k, { o, key, v });
    } else {
      if (count) {
        stats.stores++;
        stats.wStores += w;
      }
      for (const [k, fv] of [...s.fields]) if (fv.key === key && mayAlias(s, fv.o, o)) s.fields.delete(k);
      s.fields.set(`${o.id}:${key}`, { o, key, v: v.args[1]! });
      // a store that adds the key changes o's map: what the profile's next site says is re-checked there
      if (adds(v)) s.maps.delete(o);
    }
    return;
  }
  if (killsAll(v)) {
    s.maps.clear();
    s.fields.clear();
  }
};
for (const b of blocks) {
  const preds = b.preds.filter(p => hot.has(p) && (order.get(p) ?? Infinity) < order.get(b)! && out.has(p));
  let s: NonNullable<State> = b === f.entry ? empty()! : preds.length ? merge(preds.map(p => out.get(p)!)) : empty()!;
  const body = loopBody.get(b);
  if (body) {
    // kill what the loop body may change (a second pass that only kills)
    for (const x of body)
      for (const v of x.values()) {
        if (killsAll(v) || (ACCESS.has(v.kind) && !pathsOf(v))) {
          s.maps.clear();
          s.fields.clear();
        } else if (v.kind === 'named_store') {
          const o = root(v.args[0]!);
          for (const [k, fv] of [...s.fields]) if (fv.key === v.attrs.key && mayAlias(s, fv.o, o)) s.fields.delete(k);
          if (adds(v)) s.maps.delete(o);
        }
      }
  }
  for (const v of b.values()) transfer(s, v, true);
  out.set(b, s);
}
// ---- hoisting (design §R2, phase c): a check or load left in a loop whose object is defined outside the loop, in a
// loop that kills nothing it depends on, moves to the loop's entry (the loop-entry bailout state). Counted as removed
// from the loop (its entry's one execution is not charged: an upper bound)
let hc = 0, hl = 0, whc = 0, whl = 0;
for (const x of left) {
  const loops = [...loopBody].filter(([, body]) => body.has(x.v.block));
  const ok = loops.some(([, body]) => {
    if (body.has(x.o.block)) return false;
    for (const b of body)
      for (const v of b.values()) {
        if (killsAll(v) || (ACCESS.has(v.kind) && !pathsOf(v))) return false;
        if (v.kind === 'named_store' && root(v.args[0]!) === x.o && adds(v)) return false;
        if (x.key !== null && v.kind === 'named_store' && v.attrs.key === x.key) return false;
      }
    return true;
  });
  if (!ok) continue;
  if (x.key === null) (hc++, (whc += x.w));
  else (hl++, (whl += x.w));
}
const n = (x: number) => x.toFixed(1);
console.log(`${fnName}: speculative region ${blocks.length} blocks, ${loopBody.size} loop(s)`);
console.log(`  static: map checks ${stats.checks} -> ${stats.checksLeft} (removed ${stats.checks - stats.checksLeft}); own-field loads ${stats.loads} -> ${stats.loadsLeft} (removed ${stats.loads - stats.loadsLeft}); stores ${stats.stores}; prototype loads (constants after R1) ${stats.holderLoads}; accesses not split ${stats.unsplit}`);
if (p2) console.log(`  per unit (estimate): map checks ${n(stats.wChecks)} -> ${n(stats.wChecksLeft)}; own-field loads ${n(stats.wLoads)} -> ${n(stats.wLoadsLeft)}; stores ${n(stats.wStores)}`);
console.log(`  hoistable out of loops: ${hc} checks, ${hl} loads${p2 ? ` (per unit, at most: ${n(whc)} checks, ${n(whl)} loads)` : ''}`);
