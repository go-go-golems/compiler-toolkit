// CTK-JS-035. A dependency slice, not a sequential replacement: calls and
// mutations between next and read stay exactly where they were.
import { tk } from '@go-go-golems/compiler-toolkit';
import type { AnyValue, ModuleOf } from '@go-go-golems/compiler-toolkit';
import { allowsReturningCall } from './maps.ts';
import type { TjsIR } from './tjs.ts';

const Indexed = tk.ir('indexed').use(tk.frag.cfg)
  .op('next', { args: 3, effect: 'call' })
  .op('read', { args: 2, effect: 'call' })
  .op('checked_read', { args: 3, effect: 'call' });

const hint = tk.pass('indexed-position').rules(
  tk.rules('indexed', Indexed).rule('same-receiver')
    .match('read(o, key@next(o, i, list))')
    .to(({ o, key, i }, b) => b.checked_read(o, key, i)),
);

const call = (v: AnyValue, name: string) => v.kind === 'runtime_call' && v.attrs.builtin === name;

export function selectIndexed(tjs: ModuleOf<TjsIR>): number {
  let selected = 0;
  tjs.apply(tk.pass('ssr-indexed').each(site => {
    // A bailing keyed_load was neutral for load elimination. A getter on
    // its miss would invalidate facts already used by maps.ts.
    if (!call(site, 'JSGetKeyed') && site.kind !== 'keyed_load') return;
    if (!allowsReturningCall(site) || site.args.length !== 2) return;
    const receiver = site.arg(0), key = site.arg(1);
    if (!call(key, 'ForInNext')) return;
    const holder = key.arg(0), position = key.arg(1);
    // ToObject(x) preserves object identity. Primitive reads take the fallback.
    const same = holder === receiver || (call(holder, 'ToObject') && holder.arg(0) === receiver);
    const region = Indexed.module().fn('indexed', ['object', 'position', 'keys', 'other'], (b, o, i, list, other) => {
      b.origin(key);
      const name = b.next(o, i, list);
      b.origin(site);
      b.ret(b.read(same ? o : other, name));
    });
    region.apply(hint).apply(tk.std.verifySSA);
    const ops = region.values();
    const [next, read, ret] = ops;
    if (read.kind === 'read') return;
    if (!same || ops.length !== 3 || next.kind !== 'next' || read.kind !== 'checked_read' ||
        read.arg(0) !== next.arg(0) || read.arg(1) !== next || read.arg(2) !== next.arg(1) ||
        ret.kind !== 'ret' || ret.arg(0) !== read) throw new Error('invalid indexed read projection');
    site.replaceWith(b => {
      if (site.loc) b.loc(site.loc.where, site.loc.text);
      return b.runtime_call(receiver, key, position, { builtin: 'SSRGetEnumerated' });
    });
    selected++;
  }));
  return selected;
}
