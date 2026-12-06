// named-frame.ts — two passes that turn a function's memory cells and reused locals into separate scalars, as `pe`
// leaves the bytecode VM: `promote` (frame cells at constant addresses become locals) and `webs` (live-range
// splitting). Ports of the workbench's src/typed/promote.ts and src/typed/webs.ts.

import { metaOf, stmtsOf, sweep, treeOf, typeClass, type TypedBlock, type TypedFn, type TypedValue } from '../ir.ts';
import { reaching, type Def } from './analyses.ts';
import { allStmts, freshLocal } from './named-util.ts';

/**
 * Frame-array promotion. When every access to a function's frame array area has a constant address (`aaddr` as the
 * whole address of a 32-bit store or an i32 load, naming one 4-byte cell), each cell becomes a local: the store a
 * `set`, the load a `get`, `zero` a `set` of 0 per cell something reads. Valid because the area is private to the
 * call (the meaning compares guest memory only) and each access names exactly one cell. Any other use of a frame
 * address (a dynamic index, an address in arithmetic or a call, an f32 or 16-bit access, an access across cells)
 * leaves the function unchanged. The function then has no frame array area.
 */
export function promoteFn(f: TypedFn): boolean {
  const sig = metaOf(f).sig;
  const area = sig.arrayBytes ?? 0;
  if (!area) return false;
  const cellOf = (byte: number) => (byte % 4 === 0 && byte >= 0 && byte + 4 <= area ? byte / 4 : null);
  const used = new Set<number>();
  // every aaddr must be the whole address of a 32-bit store or of an i32 load, naming one cell
  const ok = (v: TypedValue, allowed: boolean, extra: number): boolean => {
    if (v.kind === 'aaddr') {
      const c = allowed ? cellOf(v.attrs.offset + extra) : null;
      if (c === null) return false;
      used.add(c);
      return true;
    }
    if (v.kind === 'load' && v.args[0].kind === 'aaddr') return ok(v.args[0], true, v.attrs.offset);
    return v.args.every((a: TypedValue) => ok(a, false, 0));
  };
  const stmts = allStmts(f);
  for (const s of stmts) {
    if (s.kind === 'zero') {
      if (s.attrs.offset % 4 || s.attrs.bytes % 4) return false;
      continue;
    }
    if (s.kind === 'store') {
      const [a, x] = s.args as TypedValue[];
      if (!(s.attrs.width === 32 && a.kind === 'aaddr' ? ok(a, true, s.attrs.offset) : ok(a, false, 0))) return false;
      if (!ok(x, false, 0)) return false;
      continue;
    }
    for (const a of s.args as TypedValue[]) if (!ok(a, false, 0)) return false;
  }
  if (!used.size) return false;
  const locals = new Map<number, number>();
  const local = (c: number) => {
    let l = locals.get(c);
    if (l === undefined) locals.set(c, (l = freshLocal(f, { name: `frame${4 * c}`, type: 'i32', temp: 'a frame cell', madeBy: 'promote' })));
    return l;
  };
  for (const s of stmts) {
    for (const t of s.args as TypedValue[])
      for (const v of treeOf(t))
        if (v.kind === 'load' && v.args[0].kind === 'aaddr') {
          const c = (v.args[0].attrs.offset + v.attrs.offset) / 4;
          v.replaceWith((b: any) => b.get({ local: local(c) }));
        }
    // only the frame's own stores: the workbench turned every store into a `set` (a buffer store too, which its
    // meaning check then rejected); here a store to any other address stays a store
    if (s.kind === 'store' && s.args[0].kind === 'aaddr') {
      const [a, x] = s.args as TypedValue[];
      const c = (a.attrs.offset + s.attrs.offset) / 4;
      (f.builder(s) as any).set(x, { local: local(c) });
      s.erase();
    } else if (s.kind === 'zero') {
      const b = f.builder(s) as any;
      for (let byte = s.attrs.offset; byte < s.attrs.offset + s.attrs.bytes; byte += 4)
        if (used.has(byte / 4)) b.set(b.const({ value: 0 }), { local: local(byte / 4) });
      s.erase();
    }
  }
  sweep(f);
  // every access was promoted: the function no longer needs its frame array area
  delete sig.arrayBytes;
  return true;
}

/**
 * Live-range splitting. A local's definitions and uses fall into webs: the definitions that reach one use belong
 * together. When a local has several webs, every web but the one holding the local's initial value gets a fresh
 * local. Each use still reads exactly the definitions that reached it, so the meaning is unchanged; the point is
 * that a reused slot (the operand stack's frame0 after `promote`) becomes one single-definition temporary per push,
 * which `subst` can forward. Parameters and f32 locals are left alone, as in the workbench.
 */
export function websFn(f: TypedFn): boolean {
  const locals = metaOf(f).locals;
  if (!locals.length) return false;
  const reach = f.get(reaching);
  const stmts = allStmts(f);
  const renames = new Map<TypedValue, number>(); // set statement or get value -> new local
  const n0 = locals.length;
  for (let l = 0; l < n0; l++) {
    if (locals[l].param || typeClass(locals[l].type) === 'f32') continue;
    const defs = reach.defsOf(l);
    if (defs.length < 2) continue;
    const init = `init:${l}`;
    const parent = new Map<Def, Def>([...defs, init].map(d => [d, d]));
    const find = (x: Def): Def => {
      let r = x;
      while (parent.get(r) !== r) r = parent.get(r)!;
      return r;
    };
    const uses: { v: TypedValue; defs: Def[] }[] = [];
    for (const s of stmts)
      for (const t of s.args as TypedValue[])
        for (const v of treeOf(t)) {
          if (v.kind !== 'get' || v.attrs.local !== l) continue;
          const ds = reach.at(s, l).map(d => (parent.has(d) ? d : init));
          uses.push({ v, defs: ds });
          for (const d of ds.slice(1)) parent.set(find(d), find(ds[0]));
        }
    const root = find(init);
    const webs = new Map<Def, number>();
    const web = (d: Def): number | null => {
      const r = find(d);
      if (r === root) return null;
      let n = webs.get(r);
      if (n === undefined) webs.set(r, (n = freshLocal(f, { ...locals[l], param: false, temp: `a web of ${locals[l].name}`, madeBy: 'webs' })));
      return n;
    };
    for (const d of defs) {
      const n = web(d);
      if (n !== null) renames.set(d, n);
    }
    for (const u of uses) {
      const n = u.defs.length ? web(u.defs[0]) : null;
      if (n !== null) renames.set(u.v, n);
    }
  }
  if (!renames.size) return false;
  for (const [v, n] of renames) v.setAttr('local', n);
  return true;
}

export const blocksOf = (f: TypedFn) => f.blocks as TypedBlock[];
export { stmtsOf };
