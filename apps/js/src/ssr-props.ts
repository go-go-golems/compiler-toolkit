// CTK-JS-036. Before an object escapes, literal data definitions form an
// ordered sequence. Keep the allocation and the first position of each key.
import { tk } from '@go-go-golems/compiler-toolkit';
import type { AnyValue, ModuleOf, ValueOf } from '@go-go-golems/compiler-toolkit';
import type { TjsIR } from './tjs.ts';

const Props = tk.ir('props').use(tk.frag.cfg)
  .op('fresh')
  .op('define', { args: 2, attrs: { key: 'str' } })
  .op('read', { args: 1, attrs: { key: 'str' } });

/** Project a single unobserved construction prefix and an optional first read.
 * The local values describe states of one object, never actual heap references. */
function simplifyPrefix(ops: AnyValue[], start: number): number {
  const object = ops[start];
  const writes: AnyValue[] = [];
  let read: AnyValue | undefined;
  for (let i = start + 1; i < ops.length; i++) {
    const v = ops[i];
    if (v.kind === 'oddball_constant' || v.kind === 'string_constant' || v.kind === 'tagged_constant') continue;
    if (v.args[0] !== object || v.attrs.key === '__proto__' || /^(0|[1-9]\d*)$/.test(v.attrs.key)) break;
    if (v.kind === 'named_store' && v.attrs.define && v.args.length === 2 && v.arg(1) !== object) {
      writes.push(v);
      continue;
    }
    if (v.kind === 'named_load' && v.args.length === 1) read = v;
    break;
  }
  if (!writes.length || (!read && new Set(writes.map(v => v.attrs.key)).size === writes.length)) return 0;

  // One parameter per definition lets projection recover its original operand.
  const region = Props.module().fn('build', writes.map(() => null), (b, ...values) => {
    b.origin(object);
    let state: ValueOf<typeof Props> = b.fresh();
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
