// named-spec.ts — specialization on facts about how a function is called (bindings), the part `specialize` and `pe`
// share. Port of the workbench's src/typed/specialize.ts, with one difference: the workbench takes the facts as a
// `typed.bindings` artifact (`params.bindings`) and restricts the program's contract to them (`Program.assume`); a
// pass run by name has no parameters, so the facts come from the module (`bindingsFor`):
//
//   1. `fn.meta.bindings`: facts a pass recorded on a function it made (a variant, below);
//   2. `mod.meta.bindings`: facts a host states, the workbench's bindings (`{fn, param, value | cells}` or
//      `{record, field, value}`);
//   3. the project's inputs (`mod.meta.inputs`), for a function no function of the program calls (the host is its
//      only caller, and the host calls it with those inputs, which is also what every check draws its cases from):
//      a number pins an integer parameter, `cells` (or `string`) a buffer's contents, `oneOf` a set of values.
//
// A single value or a buffer's cells is used as the workbench uses its bindings: unguarded, the function then means
// what it meant on the calls that satisfy them. A `oneOf` set is polyvariant: each value gets a copy of the function
// with that value bound (`<fn>__<param>_<value>`, its facts in its meta), and the function itself first tests the
// parameter and calls the copy (a guarded dispatch, so it holds for any argument).

import { metaOf, stmtsOf, sweep, treeOf, typeClass, type TypedBlock, type TypedFn, type TypedModule, type TypedValue } from '../ir.ts';
import { reaching } from './analyses.ts';
import { calledFns, cloneFn, freshFnName } from './named-util.ts';

export interface Binding {
  /** the function whose parameter is bound (parameter forms) */
  fn?: string;
  /** the parameter's name */
  param?: string;
  /** its value (an integer parameter, or a field) */
  value?: number;
  /** a buffer parameter's cells (u16) for the whole call */
  cells?: readonly number[];
  /** field form: every record of this type a function receives as a parameter has this field's value */
  record?: string;
  field?: string;
  /** where the fact comes from */
  entity?: string;
}
export interface Choice {
  param: string;
  values: number[];
}

/** variants a oneOf dispatch makes at most (the product of the sets) */
export const MAX_VARIANTS = 8;

/** the facts that hold for every call of `f`, and the oneOf sets of its parameters */
export function bindingsFor(mod: TypedModule, f: TypedFn, called = calledFns(mod)): { fixed: Binding[]; choices: Choice[] } {
  const fixed: Binding[] = [...((f.meta.bindings as Binding[] | undefined) ?? [])];
  for (const b of (mod.meta.bindings as Binding[] | undefined) ?? []) if (b.fn === f.name || (b.record && b.field)) fixed.push(b);
  const choices: Choice[] = [];
  const spec = (mod.meta.inputs as Record<string, Record<string, any>> | undefined)?.[f.name];
  if (spec && !called.has(f.name) && !f.meta.bindings) {
    const { sig, locals } = metaOf(f);
    sig.params.forEach((t, i) => {
      const s = spec[locals[i].name];
      const entity = `project.json#inputs.${f.name}.${locals[i].name}`;
      if (s === undefined || fixed.some(b => b.fn === f.name && b.param === locals[i].name)) return;
      if (typeof s === 'number' && typeClass(t) === 'i32') fixed.push({ fn: f.name, param: locals[i].name, value: s | 0, entity });
      else if (s && Array.isArray(s.cells) && (t === 'buffer' || t === 'string'))
        fixed.push({ fn: f.name, param: locals[i].name, cells: s.cells.map((c: number) => c & 65535), entity });
      else if (s && typeof s.string === 'string' && (t === 'buffer' || t === 'string'))
        fixed.push({ fn: f.name, param: locals[i].name, cells: Array.from(s.string as string, ch => ch.charCodeAt(0)), entity });
      else if (s && Array.isArray(s.oneOf) && typeClass(t) === 'i32' && !f.meta.dispatch)
        choices.push({ param: locals[i].name, values: [...new Set<number>(s.oneOf.map((x: number) => x | 0))] });
    });
  }
  return { fixed, choices };
}

/**
 * True when an address is rooted at the frame array area: `aaddr`, an `add` with exactly one rooted operand, or a
 * read of a local every assignment of which is rooted. The front end checks every array index against the array's
 * length before the access, so a rooted address stays inside the area.
 */
export function frameRooted(f: TypedFn, v: TypedValue, seen = new Set<number>()): boolean {
  if (v.kind === 'aaddr') return true;
  if (v.kind === 'add') return v.args.filter((a: TypedValue) => frameRooted(f, a, seen)).length === 1;
  if (v.kind !== 'get' || metaOf(f).locals[v.attrs.local].param) return false;
  const l = v.attrs.local;
  // a cycle through assignments (p = p + 4) is refused: its first value would need its own argument
  if (seen.has(l)) return false;
  seen = new Set(seen).add(l);
  let sets = 0;
  for (const b of f.blocks as TypedBlock[])
    for (const s of stmtsOf(b)) {
      if (s.kind !== 'set' || s.attrs.local !== l) continue;
      sets++;
      if (!frameRooted(f, s.args[0], seen)) return false;
    }
  return sets > 0;
}

/**
 * The static check of a buffer promise: refuse when `f` assigns the parameter, or when any function of the program
 * stores to an address not rooted at its own frame arrays (such a store could write the buffer). The reason it
 * cannot hold, or null.
 */
export function bufferPromiseBroken(mod: TypedModule, f: TypedFn, param: number): string | null {
  for (const b of f.blocks as TypedBlock[])
    for (const s of stmtsOf(b))
      if (s.kind === 'set' && s.attrs.local === param) return `${f.name} assigns ${metaOf(f).locals[param].name}`;
  for (const g of mod.fns)
    for (const b of g.blocks as TypedBlock[])
      for (const s of stmtsOf(b))
        if (s.kind === 'store' && !frameRooted(g, s.args[0])) return `${g.name} stores outside its frame arrays`;
  return null;
}

/** a read of a bound buffer: the parameter, the `get` that reads it, the position (a value, a constant, or null: the length) */
export interface BufferLoad {
  param: number;
  base: TypedValue;
  position: TypedValue | number | null;
  checked: boolean;
}
const lit = (v: TypedValue): number | undefined => (v.kind === 'const' ? v.attrs.value : undefined);

/**
 * A load from a bound buffer, in the forms the front end lifts `charCodeAt` to: the checked
 * `load16u(caddr(get b, p)) +4`, the unchecked `load16u(get b + (p << 1)) +4` after an explicit length check, and the
 * folded `load16u(get b + 2k) +4` / `load16u(get b) +(4 + 2k)`; or `load(get b) +0`, the length.
 */
export function bufferLoad(v: TypedValue, bound: ReadonlyMap<number, readonly number[]>): BufferLoad | undefined {
  const param = (x: TypedValue) => (x.kind === 'get' && bound.has(x.attrs.local) ? (x.attrs.local as number) : undefined);
  if (v.kind === 'load' && v.attrs.offset === 0) {
    const b = param(v.args[0]);
    return b === undefined ? undefined : { param: b, base: v.args[0], position: null, checked: false };
  }
  if (v.kind !== 'load16u') return;
  const a = v.args[0] as TypedValue;
  const off = v.attrs.offset as number;
  if (a.kind === 'caddr' && off === 4) {
    const b = param(a.args[0]);
    return b === undefined ? undefined : { param: b, base: a.args[0], position: a.args[1], checked: true };
  }
  const direct = param(a);
  if (direct !== undefined)
    return off >= 4 && off % 2 === 0 ? { param: direct, base: a, position: (off - 4) / 2, checked: false } : undefined;
  if (a.kind !== 'add' || off !== 4) return;
  const b = param(a.args[0]);
  if (b === undefined) return;
  const o = a.args[1] as TypedValue;
  const k = lit(o);
  if (k !== undefined) return k >= 0 && k % 2 === 0 ? { param: b, base: a.args[0], position: k / 2, checked: false } : undefined;
  if (o.kind === 'shl' && lit(o.args[1]) === 1) return { param: b, base: a.args[0], position: o.args[0], checked: false };
  return;
}

/** the parameter index of a parameter binding of `f`, or -1 */
export const paramIndex = (f: TypedFn, b: Binding): number =>
  b.fn === f.name && b.param ? metaOf(f).locals.findIndex(l => l.param && l.name === b.param) : -1;

/**
 * The `specialize` rewrite on one function: each read of a bound parameter whose only reaching definition is the
 * parameter itself becomes the constant; a load of a bound buffer at a constant position (or of its length) becomes
 * the cell; a load of a bound field from a parameter of that record type becomes the value.
 */
export function specializeFn(mod: TypedModule, f: TypedFn, bindings: readonly Binding[]): boolean {
  if (!bindings.length) return false;
  const { sig, locals } = metaOf(f);
  const reach = f.get(reaching);
  const own = (s: TypedValue, i: number) => {
    const d = reach.at(s, i);
    return d.length === 1 && d[0] === `param:${i}`;
  };
  const todo: [TypedValue, number][] = [];
  const reads: [TypedValue, TypedValue][] = []; // every value, with its statement
  for (const b of f.blocks as TypedBlock[])
    for (const s of stmtsOf(b)) for (const t of s.args as TypedValue[]) for (const v of treeOf(t)) reads.push([v, s]);
  for (const bnd of bindings) {
    if (bnd.record && bnd.field) {
      const fld = (mod.meta.records as Record<string, Record<string, { type: string; offset: number }>> | undefined)?.[bnd.record]?.[bnd.field];
      if (!fld || fld.type === 'f32' || bnd.value === undefined) continue;
      const ps = sig.params.map((t, i) => (t === bnd.record ? i : -1)).filter(i => i >= 0);
      if (!ps.length) continue;
      // a store to the field would make the fact false inside the program: refuse rather than assume
      const writes = reads.some(
        ([, s]) => s.kind === 'store' && s.attrs.offset === fld.offset && s.args[0].kind === 'get' && ps.includes(s.args[0].attrs.local),
      );
      if (writes) continue;
      for (const [v, s] of reads)
        if (v.kind === 'load' && v.attrs.offset === fld.offset && v.args[0].kind === 'get' && ps.includes(v.args[0].attrs.local) && own(s, v.args[0].attrs.local))
          todo.push([v, bnd.value]);
      continue;
    }
    const i = paramIndex(f, bnd);
    if (i < 0) continue;
    if (bnd.cells) {
      if (sig.params[i] !== 'buffer' && sig.params[i] !== 'string') continue;
      if (bufferPromiseBroken(mod, f, i)) continue;
      const cells = bnd.cells,
        bound = new Map([[i, cells]]);
      // a load at a constant position (or of the length) becomes the cell; a position past the end still traps
      for (const [v, s] of reads) {
        const at = bufferLoad(v, bound);
        if (!at || !own(s, i)) continue;
        let k: number | null = null;
        if (typeof at.position === 'number') k = at.position;
        else if (at.position !== null) {
          const p = lit(at.position);
          if (p === undefined) continue;
          k = p;
        }
        if (k !== null && k >>> 0 >= cells.length) continue;
        todo.push([v, k !== null ? cells[k] : cells.length]);
      }
      continue;
    }
    if (bnd.value === undefined || typeClass(locals[i].type) !== 'i32') continue;
    for (const [v, s] of reads) if (v.kind === 'get' && v.attrs.local === i && own(s, i)) todo.push([v, bnd.value]);
  }
  // a value both a field load and inside a buffer load cannot happen; still, replace each value once, outermost last
  const seen = new Set<TypedValue>();
  let n = 0;
  for (const [v, c] of todo) {
    if (seen.has(v) || v.erased) continue;
    seen.add(v);
    v.replaceWith((b: any) => b.const({ value: c | 0 }));
    n++;
  }
  if (n) sweep(f);
  return n > 0;
}

/**
 * The polyvariant part: for each combination of the oneOf values (at most MAX_VARIANTS), a copy of `f` whose facts
 * are `fixed` plus the combination, and a dispatch at the head of `f` that calls the copy when the parameters equal
 * the combination. The copies' inputs are `f`'s with the combination pinned. `accept` filters the combinations
 * (given as bindings of `f`). The copies made (none when `f` returns a value record, whose leaves a dispatch cannot
 * pass on).
 */
export function makeVariants(
  mod: TypedModule,
  f: TypedFn,
  fixed: readonly Binding[],
  choices: readonly Choice[],
  accept: (bindings: Binding[]) => boolean = () => true,
): TypedFn[] {
  const { sig, locals } = metaOf(f);
  if (!choices.length || f.meta.dispatch || sig.results) return [];
  const use: Choice[] = [];
  let product = 1;
  for (const c of choices)
    if (product * c.values.length <= MAX_VARIANTS) {
      use.push(c);
      product *= c.values.length;
    }
  if (!use.length) return [];
  let combos: [string, number][][] = [[]];
  for (const c of use) combos = combos.flatMap(k => c.values.map(v => [...k, [c.param, v] as [string, number]]));
  // only the combinations the caller accepts (pe: those it can specialize), on `f` itself with the combination bound
  combos = combos.filter(combo => accept([...fixed, ...combo.map(([p, v]) => ({ fn: f.name, param: p, value: v }))]));
  if (!combos.length) return [];
  const inputs = mod.meta.inputs as Record<string, Record<string, unknown>> | undefined;
  const made: TypedFn[] = [];
  for (const combo of combos) {
    const name = freshFnName(mod, `${f.name}__${combo.map(([p, v]) => `${p}_${v < 0 ? 'm' + -v : v}`).join('__')}`);
    const g = cloneFn(mod, f, name);
    g.meta.bindings = [
      ...fixed.filter(b => !b.record).map(b => ({ ...b, fn: name })),
      ...fixed.filter(b => b.record),
      ...combo.map(([p, v]) => ({ fn: name, param: p, value: v, entity: `dispatch in ${f.name}` })),
    ];
    if (inputs?.[f.name]) inputs[name] = { ...inputs[f.name], ...Object.fromEntries(combo) };
    made.push(g);
  }
  // the dispatch: test each combination in turn, then the general body
  const body = f.entry as TypedBlock;
  const tests = combos.map((_, k) => f.addBlock(`dispatch${k}`, k === 0 ? { before: body } : {}) as TypedBlock);
  const calls = combos.map((_, k) => f.addBlock(`call${k}`) as TypedBlock);
  combos.forEach((combo, k) => {
    const b = f.builder(tests[k]) as any;
    let cond: TypedValue | null = null;
    for (const [p, v] of combo) {
      const i = locals.findIndex(l => l.param && l.name === p);
      const eq = b.eq(b.get({ local: i }), b.const({ value: v }));
      cond = cond ? b.and(cond, eq) : eq;
    }
    b.br(cond, calls[k].to(), (k + 1 < combos.length ? tests[k + 1] : body).to());
    const c = f.builder(calls[k]) as any;
    const call = c.call(...sig.params.map((_t, i) => c.get({ local: i })), { callee: made[k].name });
    if (sig.result === 'void') {
      c.eval(call);
      c.ret(c.const({ value: 0 }));
    } else c.ret(call);
  });
  f.meta.dispatch = made.map(g => g.name);
  return made;
}

/** whether a binding pins a parameter (a value or cells), as `pe` takes them */
export const pins = (b: Binding): boolean => !!b.param && (b.value !== undefined || !!b.cells);
