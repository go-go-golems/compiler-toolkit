// CTK-JS-033. Each region computes a for-in list once. The guarded operation
// includes the chain walk on a miss. Both observe mutable state and allocate.
import { tk } from '@go-go-golems/compiler-toolkit';
import type { AnyValue, ModuleOf } from '@go-go-golems/compiler-toolkit';
import { allowsReturningCall } from './maps.ts';
import type { TjsIR } from './tjs.ts';

const Ssr = tk.ir('ssr').use(tk.frag.cfg)
  .op('chain_keys', { args: 1, effect: 'call' })
  .op('guarded_own_keys', { args: 1, effect: 'call' });

const selectKeys = tk.pass('ssr-select-keys').rules(
  tk.rules('ssr-keys', Ssr)
    .rule('guard-empty-inheritance')
    .match('chain_keys(receiver)')
    .to(({ receiver }, b) => b.guarded_own_keys(receiver)),
);

/** Extract one receiver → keys region per TJS enumeration and count the selected sites. */
export function selectSsrEnumeration(tjs: ModuleOf<TjsIR>): number {
  let selected = 0;
  for (const f of tjs.fns) for (const site of f.values() as AnyValue[]) {
    if (site.kind !== 'runtime_call' || site.attrs.builtin !== 'ForInEnumerate' || site.args.length !== 1) continue;
    if (!allowsReturningCall(site)) continue;
    const region = Ssr.module().fn('keys', ['receiver'], (b, receiver) => {
      b.origin(site);
      b.ret(b.chain_keys(receiver));
    });
    region.apply(selectKeys).apply(tk.std.verifySSA);
    // SSA alone allows extra calls. Project only the single effect on our
    // parameter, with its result returned directly to the original users.
    const ops = region.values();
    const [keys, ret] = ops;
    if (ops.length !== 2 || keys.kind !== 'guarded_own_keys' || keys.arg(0) !== region.params[0] ||
        ret.kind !== 'ret' || ret.args.length !== 1 || ret.arg(0) !== keys)
      throw new Error('ssr: expected one guarded enumeration of the receiver and its return');
    // Same call contract. Keep the TJS value, location, users and effect order.
    site.setAttr('builtin', 'SSREnumerate');
    selected++;
  }
  return selected;
}
