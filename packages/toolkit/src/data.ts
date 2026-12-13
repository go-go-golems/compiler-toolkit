// data.ts — side tables: data attached to values without changing the IR. With { follows: 'replace' } an entry moves
// to the value that replaces its value; every table's entries are copied by module.clone().

import { strict } from './diag.ts';
import { FOLLOWING, ALL_ATTRS } from './attributes.ts';
import type { SideTable } from './attributes.ts';

/** a side table of T for values (or any object): tk.attr<string>('home', { follows: 'replace' }) */
export function attr<T = any>(name: string, { follows }: { follows?: 'replace' } = {}): SideTable<T> {
  if (follows !== undefined && follows !== 'replace')
    throw new TypeError(`tk.attr('${name}', { follows }): follows is 'replace' or nothing`);
  const m = new WeakMap<object, T>();
  const a: SideTable<T> = {
    name,
    set(v, x) {
      m.set(v, x);
      return a;
    },
    get: v => m.get(v),
    has: v => m.has(v),
    delete: v => m.delete(v),
  };
  ALL_ATTRS.add(a);
  if (follows) FOLLOWING.add(a);
  return strict(a, t => `attr ${t.name}`);
}
