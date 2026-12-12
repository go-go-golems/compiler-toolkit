import { tk } from '@go-go-golems/compiler-toolkit';
import type { ModuleOf } from '@go-go-golems/compiler-toolkit';
import type { TjsIR } from './tjs.ts';

/** Select the guarded list producer after TJS retyping. ForInNext still checks for deletion at each iteration. */
export function selectTjsEnumeration(tjs: ModuleOf<TjsIR>): number {
  let selected = 0;
  tjs.apply(tk.pass('ssr-tjs-enumeration').each(v => {
    if (v.kind !== 'runtime_call' || v.attrs.builtin !== 'ForInEnumerate') return;
    if (v.args.length !== 1 || v.arg(0).rep !== 'tagged') return;
    v.replaceWith(b => {
      if (v.loc) b.loc(v.loc.where, v.loc.text);
      return b.ssr_enumerate(v.arg(0));
    });
    selected++;
  }));
  return selected;
}
