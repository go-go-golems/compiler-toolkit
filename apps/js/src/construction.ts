// Construction before and after an object needs identity. Private definitions
// form an ordered sequence. An assignment on a real object may call a setter:
// retain every such operation at its original TJS site, in its original block.
import { tk } from '@go-go-golems/compiler-toolkit';
import type { AnyValue, ModuleOf, ValueOf } from '@go-go-golems/compiler-toolkit';
import { allowsReturningCall } from './maps.ts';
import type { TjsIR } from './tjs.ts';

const Construction = tk.ir('object-construction').use(tk.frag.cfg)
  .op('fresh')
  .op('define', { args: 2, attrs: { key: 'str' } })
  .op('read', { args: 1, attrs: { key: 'str' } })
  .op('materialize', { args: 1 })
  .op('indexed', { args: 2 })
  .op('assign', { args: 3, effect: 'call' })
  .op('copy', { args: 3, effect: 'call' });

const special = (key: string) => key === '__proto__' || /^(0|[1-9]\d*)$/.test(key);

/** Uses admitted to the field analysis in virtual.ts. That pass must also
 * prove the object's shape at joins and guard additions before scalarizing.
 * A resume point can reconstruct the fields. A call needs real identity. */
export function constructionUse(object: AnyValue, use: AnyValue) {
  if (use.kind === 'bailout_state') return 'resume';
  if (use.args[0] === object) {
    if (use.kind === 'named_store' && use.args[1] !== object && !special(use.attrs.key))
      return use.attrs.define ? 'define' : 'assign';
    if (use.kind === 'named_load' && !special(use.attrs.key)) return 'read';
  }
  return 'escape';
}

/** Project a single unobserved construction prefix and an optional first read.
 * The local values describe states of one object, never actual heap references. */
function simplifyPrefix(ops: AnyValue[], start: number): number {
  const object = ops[start];
  const writes: AnyValue[] = [];
  let read: AnyValue | undefined;
  for (let i = start + 1; i < ops.length; i++) {
    const v = ops[i];
    if (v.kind === 'oddball_constant' || v.kind === 'string_constant' || v.kind === 'tagged_constant') continue;
    const use = constructionUse(object, v);
    if (use === 'define' && v.args.length === 2) {
      writes.push(v);
      continue;
    }
    if (use === 'read' && v.args.length === 1) read = v;
    break;
  }
  if (!writes.length || (!read && new Set(writes.map(v => v.attrs.key)).size === writes.length)) return 0;

  // One parameter per definition lets projection recover its original operand.
  const region = Construction.module().fn('build', writes.map(() => null), (b, ...values) => {
    b.origin(object);
    let state: ValueOf<typeof Construction> = b.fresh();
    for (const [i, store] of writes.entries()) {
      b.origin(store);
      state = b.define(state, values[i], { key: store.attrs.key });
    }
    if (read) {
      b.origin(read);
      b.ret(b.read(state, { key: read.attrs.key }));
    } else b.ret(state);
  });
  region.apply(tk.std.verifySSA);

  const last = new Map<string, AnyValue>();
  let changed = 0;
  for (const step of region.values('define')) {
    const store = writes[step.arg(1).attrs.index];
    const value = store.arg(1);
    const prior = last.get(step.attrs.key);
    // A value used here from outside the block already dominates the whole
    // block. An expression evaluated later in this block must stay later.
    if (prior && prior.arg(1).kind === 'oddball_constant' && prior.arg(1).attrs.which === 'undefined' &&
        (value.block !== object.block || ops.indexOf(value) < ops.indexOf(prior))) {
      prior.setArg(1, value);
      store.erase();
      changed++;
    } else last.set(step.attrs.key, store);
  }
  if (read) {
    const store = last.get(region.values('read')[0].attrs.key);
    if (store) {
      read.replaceUses(store.arg(1));
      read.erase();
      changed++;
    }
  }
  return changed;
}

export function selectProps(tjs: ModuleOf<TjsIR>): number {
  let changed = 0;
  for (const f of tjs.fns) for (const block of f.blocks) {
    const ops = [...block.values()] as AnyValue[];
    for (const [i, v] of ops.entries()) if (v.kind === 'empty_object') changed += simplifyPrefix(ops, i);
  }
  return changed;
}

// The iteration pass has already computed the source value, including any
// getter. Match its key by SSA identity. Nothing assumes equal field offsets.
const copies = tk.pass('construction-copy').rules(
  tk.rules('construction', Construction).rule('same-key')
    .match('assign(o@materialize(f), k, indexed(k, v))')
    .to(({ o, k, v }, b) => b.copy(o, k, v)),
);

// ConstructionStore masks the string hash, so the table must be a power of two.
// For the ten driver keys, 4/8/16/32 slots distinguish 4/7/9/9 buckets (CTK-JS-047).
// This is independent of the number of maps at an ordinary fixed-name store.
const COPY_SLOTS = 16;

/** Extract the dependency graph of assignments on one real object. The
 * graph takes a parameter per store's RHS and one per distinct key. Only
 * the private prefix above may coalesce writes or forward a field read. */
function selectAssignments(object: AnyValue, entries: number, kinds: number): number {
  const uses = [...new Set(object.uses as AnyValue[])].filter(v => v.kind === 'runtime_call' &&
    v.args[0] === object && !v.uses.length && allowsReturningCall(v));
  const keyed = uses.filter(v => v.attrs.builtin === 'JSSetKeyed' && v.arg(2).kind === 'iteration_load');
  if (!keyed.length) return 0;
  const named = uses.filter(v => v.attrs.builtin === 'JSSetNamed' && v.arg(1).kind === 'string_constant');
  const keys = [...new Set(keyed.flatMap(v => [v.arg(1), v.arg(2).arg(1)]))];
  const graph = Construction.module().fn('assignments', [...keyed, ...keys].map(() => null), (b, ...args) => {
    const key = new Map(keys.map((k, i) => [k, args[keyed.length + i]]));
    b.origin(object);
    const real = b.materialize(b.fresh());
    for (const [i, store] of keyed.entries()) {
      const read = store.arg(2);
      b.origin(read);
      const rhs = b.indexed(key.get(read.arg(1))!, args[i]);
      b.origin(store);
      b.assign(real, key.get(store.arg(1))!, rhs);
    }
    b.ret(real);
  });
  graph.apply(copies).apply(tk.std.verifySSA);
  const selected = graph.values('copy');
  if (!selected.length) return 0;
  for (const copy of selected) {
    const store = keyed[copy.arg(2).attrs.index];
    if (store.arg(1) !== store.arg(2).arg(1) || keys[copy.arg(1).attrs.index - keyed.length] !== store.arg(1))
      throw new Error('invalid construction key projection');
    store.replaceWith(b => {
      if (store.loc) b.loc(store.loc.where, store.loc.text);
      return b.construction_store(...store.args, { entries: COPY_SLOTS });
    });
  }
  let changed = selected.length;
  // Reuse the ordinary store IC for constant names on the same destination.
  // This remains valid regardless of which copies executed or called setters.
  for (const store of named) {
    const key = store.arg(1).attrs.value;
    if (special(key)) continue;
    store.replaceWith(b => {
      if (store.loc) b.loc(store.loc.where, store.loc.text);
      return b.named_store(object, store.arg(2), { key, entries, inline: 1, kinds, define: 0 });
    });
    changed++;
  }
  return changed;
}

export function selectConstruction(tjs: ModuleOf<TjsIR>, entries: number, kinds: number): number {
  let changed = 0;
  for (const f of tjs.fns) for (const object of f.values() as AnyValue[])
    if (object.kind === 'empty_object') changed += selectAssignments(object, entries, kinds);
  return changed;
}
