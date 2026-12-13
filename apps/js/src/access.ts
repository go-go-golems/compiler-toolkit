// access.ts — R1 (CTK-JS-018 design-doc/01 §4): the named accesses of the speculative region that the translation gave a
// plan (whole/access-plan.ts planOf: per profiled receiver map, how the key is accessed) split into a map check and accesses at
// constant places, after virtual.ts (which wants accesses by key) and before maps.ts (which removes what repeats).
//
//   one way         every map accessed the same way (an own field at one place and representation, a key found nowhere):
//                   `check_maps o, state {paths}`, then `load_field`/`store_field` or the constant `undefined`
//   prototype       a prototype's method: `check_maps` and `cell_constant {path}` (a cell holds each map's constant, so
//                   two maps are two ways)
//   addition        `check_maps {path}` and `store_transition {path}` (the target map is the cell's)
//   several ways    `map_dispatch o {groups}`: an arm per way, the values joined in a block parameter; `else` bails out
//   claims          each split access adds to its function's claims (fn.meta.claims, per profile map id: what its code
//                   assumes of that path's maps), from which compileWhole makes the map cells (§3.2)
//
// A Double field's `load_field` gives a double: an untag_float64 of the load goes, an untag_int32 becomes
// checked_float64_to_int32 of it (the fused narrowed load of CTK-JS-015, now an op of its own); other uses take it boxed.

import type { AnyBuilder, AnyValue, Block as TkBlock, Fn, ModuleOf } from '@go-go-golems/compiler-toolkit';
import { COLD } from '@go-go-golems/ctk-mid';
import { simplify } from './inline.ts';
import { ARG_REP } from './tjs.ts';
import type { TjsIR } from './tjs.ts';
import type { ClaimEntry } from './whole/cells.ts';
import type { PathAccess } from './whole/access-plan.ts';

type V = AnyValue;
type Block = TkBlock<any>;
type AnyFn = Fn<any>;
type B = AnyBuilder & Record<string, any>;

export interface SplitStats {
  /** named loads and stores split */
  loads: number;
  stores: number;
  /** of them, those dispatched on several ways */
  dispatched: number;
}

/** the way a path is accessed: paths of one way share their code */
const wayOf = (p: PathAccess): string =>
  p.kind === 'own' || p.kind === 'store' ? `${p.kind}:${p.place!.space}:${p.place!.offset}:${p.place!.double ? 1 : 0}` : p.kind === 'absent' ? 'absent' : `${p.kind}:${p.map}`;

let splits = 0;

/** Split the planned named accesses of every function (see the file's header). */
export function splitAccesses(tjs: ModuleOf<TjsIR>): SplitStats {
  const stats: SplitStats = { loads: 0, stores: 0, dispatched: 0 };
  splits = 0;
  for (const f of tjs.fns as AnyFn[]) {
    const claims: Record<string, ClaimEntry[]> = {};
    const claim = (path: string, e: ClaimEntry): void => {
      const cs = (claims[path] ??= []);
      if (!cs.some(x => x.key === e.key && x.kind === e.kind)) cs.push(e);
    };
    // R3's method dispatches (whole/build.ts): each map's cell holds the method, a prototype's constant
    for (const c of f.values('cell_constant') as V[]) claim(c.attrs.path as string, { key: c.attrs.key as string, kind: 'const', fn: c.attrs.function as string });
    const sites = (f.values() as V[]).filter(v => (v.kind === 'named_load' || v.kind === 'named_store') && v.attrs.plan);
    for (const v of sites) split(f, v, claim, stats);
    if (Object.keys(claims).length) f.meta.claims = claims;
    if (sites.length) simplify(f);
  }
  return stats;
}

function split(f: AnyFn, v: V, claim: (path: string, e: ClaimEntry) => void, stats: SplitStats): void {
  const plan = JSON.parse(v.attrs.plan as string) as PathAccess[];
  const key = v.attrs.key as string;
  const load = v.kind === 'named_load';
  const [o, x] = v.args as V[];
  const state = (v.args as V[])[load ? 1 : 2]!;
  for (const p of plan) {
    if (p.kind === 'const') claim(p.map, { key, kind: 'const', fn: p.fn! });
    else if (p.kind === 'absent') claim(p.map, { key, kind: 'absent' });
    else claim(p.map, { key, kind: p.kind, handler: p.place!.handler });
  }
  const ways = new Map<string, PathAccess[]>();
  for (const p of plan) ways.set(wayOf(p), [...(ways.get(wayOf(p)) ?? []), p]);
  if (load) stats.loads++;
  else stats.stores++;
  /** one way's access; a load's value (and whether it is a double) */
  const access = (b: B, way: PathAccess[]): { value: V; double: boolean } | null => {
    const p = way[0]!;
    if (p.kind === 'own') return { value: b.load_field(o, { key, space: p.place!.space, offset: p.place!.offset, double: p.place!.double ? 1 : 0 }), double: p.place!.double };
    if (p.kind === 'absent') return { value: b.oddball_constant({ which: 'undefined' }), double: false };
    if (p.kind === 'const') return { value: b.cell_constant({ path: p.map, key, function: p.fn }), double: false };
    if (p.kind === 'store') b.store_field(o, x, state, { key, space: p.place!.space, offset: p.place!.offset, double: p.place!.double ? 1 : 0 });
    else b.store_transition(o, x, state, { key, path: p.map, offset: p.place!.offset, double: p.place!.double ? 1 : 0 });
    return null;
  };
  const before = (u: V): B => {
    const b = f.builder(u) as B;
    b.loc(u.loc?.where ?? null, u.loc?.text);
    b.origin(u);
    return b;
  };
  if (ways.size === 1) {
    const b = before(v);
    b.check_maps(o, state, { paths: plan.map(p => p.map).join(',') });
    const r = access(b, [...ways.values()][0]!);
    if (r) replaceLoad(f, v, r.value, r.double, b);
    v.erase();
    return;
  }
  // several ways: the block split at v, an arm per way, `else` a bailout
  stats.dispatched++;
  const n = ++splits;
  const home = v.block as Block;
  const join = f.addBlock(`${home.name}.m${n}`, { after: home }) as Block;
  const vs = home.values() as V[];
  for (const u of vs.slice(vs.indexOf(v) + 1)) u.moveTo(join);
  const [r] = load ? ((f.builder(join) as B).params(join, 1) as V[]) : [];
  if (r) ARG_REP.set(r, 'tagged');
  const arms: Block[] = [];
  let last = home;
  for (const way of ways.values()) {
    const arm = f.addBlock(`${home.name}.way${n}`, { after: last }) as Block;
    last = arm;
    arms.push(arm);
    const b = f.builder(arm) as B;
    b.loc(v.loc?.where ?? null, v.loc?.text);
    b.origin(v);
    const a = access(b, way);
    if (a) b.jump(join.to(a.double ? b.float64_to_tagged(a.value) : a.value));
    else b.jump(join.to());
  }
  const els = f.addBlock(`${home.name}.nomap${n}`, { after: last }) as Block;
  COLD.set(els, true);
  (f.builder(els) as B).branch('deopt', [state], []);
  const b = f.builder(home) as B;
  b.loc(v.loc?.where ?? null, v.loc?.text);
  b.origin(v);
  b.branch('map_dispatch', [o], [...arms.map(arm => arm.to()), els.to()], { paths: [...ways.values()].map(w => w.map(p => p.map).join(',')).join(';') });
  if (r) v.replaceUses(r);
  v.erase();
}

/** a split load's uses: a Double field's double untagged where it is untagged, boxed for its other uses */
function replaceLoad(f: AnyFn, v: V, x: V, double: boolean, b: B): void {
  if (!double) {
    v.replaceUses(x);
    return;
  }
  const boxed = b.float64_to_tagged(x);
  v.replaceUses(boxed);
  for (const u of [...(boxed.uses as V[])]) {
    if (u.args[0] !== boxed) continue;
    if (u.kind === 'untag_float64') {
      u.replaceUses(x);
      u.erase();
    } else if (u.kind === 'untag_int32') {
      const c = (f.builder(u) as B).checked_float64_to_int32(x, u.args[1]);
      u.replaceUses(c);
      u.erase();
    }
  }
}
