// named-pe.ts — polyvariant specialization of a function on its static data (`pe`). Port of the workbench's
// src/typed/pe.ts.
//
// `bindingTimes` is the binding-time analysis: which locals the bindings determine. `peFn` rebuilds a bound function
// as a residual CFG over pairs (original block, static store). Static statements run at specialization time, a branch
// on a static condition is decided, and dynamic statements are copied with their static subtrees folded.
// Specialization points (the entry, loop headers and the targets of dynamic branches) are memoized on the static
// locals live into the block, so a backward jump of the interpreted program to a store already seen closes a residual
// loop. A size budget (by default the function's own statement count) stops a specialization that would not close;
// the function is then left as it was. The residual is built as plain trees first (named-util.ts `RBlock`), so a
// refusal changes nothing.

import { tk } from '@go-go-golems/compiler-toolkit';
import { binop, metaOf, stmtsOf, Trap, typeClass, typeOf, type TypedBlock, type TypedFn, type TypedModule, type TypedValue } from '../ir.ts';
import { liveness } from './analyses.ts';
import { node, replaceBody, type Node, type RBlock } from './named-util.ts';
import { bufferLoad, bufferPromiseBroken, paramIndex, type Binding } from './named-spec.ts';

const STATIC_OPS = new Set([
  'add', 'sub', 'mul', 'div', 'rem', 'divu', 'remu', 'and', 'or', 'xor', 'shl', 'shr', 'shru',
  'eq', 'ne', 'lt', 'gt', 'le', 'ge', 'ltu', 'geu', 'gtu', 'leu', 'eqz',
]);

/** A static value's kind: an i32 (`n`), or a frame address whose offset is static (`f`; the value is the offset). */
export type Kind = 'n' | 'f';

export interface BindingTimes {
  /** the static locals and their kind: their value at every point is a function of the bindings alone */
  static: Map<number, Kind>;
  /** bound integer parameters and their values */
  scalars: Map<number, number>;
  /** bound buffer parameters and their cells */
  buffers: Map<number, readonly number[]>;
}

/** why pe leaves a function alone */
export class Unsupported extends Error {}

/** the pinning bindings of `f` (values and cells), by parameter index */
export function pinned(f: TypedFn, bindings: readonly Binding[]): { scalars: Map<number, number>; buffers: Map<number, readonly number[]> } {
  const scalars = new Map<number, number>(),
    buffers = new Map<number, readonly number[]>();
  const { sig, locals } = metaOf(f);
  for (const b of bindings) {
    const i = paramIndex(f, b);
    if (i < 0) continue;
    if (b.cells && (sig.params[i] === 'buffer' || sig.params[i] === 'string')) buffers.set(i, b.cells);
    else if (b.value !== undefined && typeClass(locals[i].type) === 'i32') scalars.set(i, b.value | 0);
  }
  return { scalars, buffers };
}

/** the kind of a static expression, or null when it is dynamic (`optimistic`: unknown locals count as `n`) */
function kindOf(v: TypedValue, S: ReadonlyMap<number, Kind>, buffers: ReadonlyMap<number, readonly number[]>, optimistic = false): Kind | null {
  if (typeOf(v) === 'f32') return null;
  if (v.kind === 'const') return 'n';
  if (v.kind === 'get') return S.get(v.attrs.local) ?? (optimistic ? 'n' : null);
  if (v.kind === 'aaddr') return 'f';
  const at = bufferLoad(v, buffers);
  if (at) return typeof at.position === 'number' || at.position === null || kindOf(at.position, S, buffers, optimistic) === 'n' ? 'n' : null;
  if (!STATIC_OPS.has(v.kind)) return null;
  const ks = v.args.map((a: TypedValue) => kindOf(a, S, buffers, optimistic));
  if (ks.every((k: Kind | null) => k === 'n')) return 'n';
  if (v.kind === 'add' && ks.includes('f') && ks.includes('n')) return 'f';
  return null;
}

/**
 * The binding-time analysis, flow-insensitive. A bound integer parameter is static, an unbound one dynamic. Any other
 * local is static when every assignment of it assigns a static expression of one kind: of kind `n` (its initial zero
 * is an `n` too), or of kind `f` when its initial value is never read (it is not live into the entry). Static
 * expressions: constants, reads of static locals, i32 operators over `n` operands, loads of a cell (at an `n`
 * position) or of the length of a bound buffer, which are `n`; and frame addresses `aaddr` plus an `n`, which are `f`.
 */
export function bindingTimes(f: TypedFn, scalars: Map<number, number>, buffers: Map<number, readonly number[]>, entryLive: ReadonlySet<number>): BindingTimes {
  const { locals } = metaOf(f);
  const sets = (f.blocks as TypedBlock[]).flatMap(b => stmtsOf(b).filter(s => s.kind === 'set'));
  // start from the most static guess (frame kind where a set suggests it) and remove locals until consistent
  const S = new Map<number, Kind>();
  locals.forEach((l, i) => {
    if (!l.param || scalars.has(i)) S.set(i, 'n');
  });
  for (const s of sets)
    if (S.has(s.attrs.local) && !entryLive.has(s.attrs.local) && kindOf(s.args[0], S, buffers, true) === 'f') S.set(s.attrs.local, 'f');
  for (let changed = true; changed; ) {
    changed = false;
    for (const s of sets)
      if (S.has(s.attrs.local) && kindOf(s.args[0], S, buffers) !== S.get(s.attrs.local)) {
        S.delete(s.attrs.local);
        changed = true;
      }
  }
  return { static: S, scalars, buffers };
}

/** the static value of a static expression (a frame address: its offset); throws Trap where the program would trap */
function staticValue(v: TypedValue, env: ReadonlyMap<number, number>, buffers: ReadonlyMap<number, readonly number[]>): number {
  if (v.kind === 'const') return v.attrs.value;
  if (v.kind === 'get') return env.get(v.attrs.local)!;
  if (v.kind === 'aaddr') return v.attrs.offset;
  const at = bufferLoad(v, buffers);
  if (at) {
    const cells = buffers.get(at.param)!;
    if (at.position === null) return cells.length;
    const p = typeof at.position === 'number' ? at.position : staticValue(at.position, env, buffers);
    // a checked load traps here; an unchecked one is only reached after the front end's own length check, which the
    // specialization has already decided, so past the end it is not folded (the Trap keeps it residual)
    if (p >>> 0 >= cells.length) throw new Trap('checked address out of range');
    return cells[p];
  }
  if (v.kind === 'eqz') return +(staticValue(v.args[0], env, buffers) === 0);
  return binop(v.kind, staticValue(v.args[0], env, buffers), staticValue(v.args[1], env, buffers));
}

export interface PeReport {
  fn: string;
  variants: number;
  statements: number;
  budget: number;
}

/** pe on one function with its bindings: the report, or why it was left alone (`dryRun`: build nothing) */
export function peFn(
  mod: TypedModule,
  f: TypedFn,
  bindings: readonly Binding[],
  opts: { budget?: number; dryRun?: boolean } = {},
): PeReport | string {
  const { scalars, buffers } = pinned(f, bindings);
  if (!scalars.size && !buffers.size) return `${f.name}: no bindings`;
  for (const i of buffers.keys()) {
    const broken = bufferPromiseBroken(mod, f, i);
    if (broken) return `${f.name}: ${broken}; the buffer binding cannot hold`;
  }
  const blocks = f.blocks as TypedBlock[];
  const limit = opts.budget ?? blocks.reduce((n, b) => n + stmtsOf(b).length, 0);
  const live = f.get(liveness);
  const entry = f.entry as TypedBlock;
  const bt = bindingTimes(f, scalars, buffers, live.in(entry));
  const S = bt.static;
  const locals = metaOf(f).locals;
  const loops = (tk.std.loops(f as any) as any).all as { header: TypedBlock }[];
  const heads = new Set<TypedBlock>([entry, ...loops.map(L => L.header)]);
  const staticLive = (b: TypedBlock) => [...live.in(b)].filter(l => S.has(l)).sort((x, y) => x - y);

  let emitted = 0;
  const made: RBlock[] = [];
  const memo = new Map<string, RBlock>();
  const queue: { b: TypedBlock; env: Map<number, number>; r: RBlock }[] = [];
  const variant = (b: TypedBlock, env: ReadonlyMap<number, number>): RBlock => {
    const key = `${b.name}|${staticLive(b).map(l => env.get(l)).join(',')}`;
    let r = memo.get(key);
    if (!r) {
      r = { name: `pe${made.length}`, stmts: [] };
      made.push(r);
      memo.set(key, r);
      queue.push({ b, env: new Map(env), r });
    }
    return r;
  };
  const count = () => {
    if (++emitted > limit) throw new Unsupported(`${f.name} needs more than ${limit} residual statements before its static stores repeat`);
  };

  // residual values: a static subtree becomes its constant; frame + constant becomes one frame address
  const residual = (v: TypedValue, env: ReadonlyMap<number, number>): Node => {
    const kind = kindOf(v, S, buffers);
    if (kind)
      try {
        const k = staticValue(v, env, buffers);
        return kind === 'f' ? node('aaddr', [], { offset: k | 0 }) : node('const', [], { value: k | 0 });
      } catch (e) {
        if (!(e instanceof Trap)) throw e;
        // it traps at run time; keep the computation (with its static leaves folded) so it still does
      }
    if (v.kind === 'get' && S.get(v.attrs.local) === 'n') {
      const x = env.get(v.attrs.local)! | 0;
      return typeClass(locals[v.attrs.local].type) === 'f32' ? node('fconst', [], { bits: x }) : node('const', [], { value: x });
    }
    const args = v.args.map((a: TypedValue) => residual(a, env));
    if (v.kind === 'add') {
      const [x, y] = args;
      const fr = x.kind === 'aaddr' ? [x, y] : y.kind === 'aaddr' ? [y, x] : null;
      if (fr && fr[1].kind === 'const') return node('aaddr', [], { offset: ((fr[0].attrs.offset as number) + (fr[1].attrs.value as number)) | 0 });
    }
    return node(v.kind, args, { ...v.attrs });
  };

  const run = (start: TypedBlock, env: Map<number, number>, r: RBlock) => {
    const emit = (n: Node) => {
      count();
      r.stmts.push(n);
    };
    const end = (t: RBlock['term']) => {
      count();
      r.term = t;
    };
    let b = start,
      walked = 0;
    for (;;) {
      // a walk between specialization points that visits more blocks than the function has went around a cycle
      // without a loop header (an irreducible loop): it would not stop
      if (++walked > blocks.length) throw new Unsupported(`${f.name} has a cycle through ${start.name} without a loop header`);
      let next: TypedBlock | undefined;
      for (const s of stmtsOf(b)) {
        const x = s.args[0] as TypedValue;
        switch (s.kind) {
          case 'set':
            if (S.has(s.attrs.local)) {
              try {
                env.set(s.attrs.local, staticValue(x, env, buffers));
              } catch (e) {
                if (!(e instanceof Trap)) throw e;
                return end({ kind: 'trap' });
              }
            } else emit(node('set', [residual(x, env)], { local: s.attrs.local }));
            break;
          case 'store':
            emit(node('store', [residual(x, env), residual(s.args[1], env)], { width: s.attrs.width, offset: s.attrs.offset }));
            break;
          case 'eval':
            if (!kindOf(x, S, buffers)) emit(node('eval', [residual(x, env)]));
            else
              try {
                staticValue(x, env, buffers);
              } catch (e) {
                // the workbench drops a static eval; one that traps still traps
                if (!(e instanceof Trap)) throw e;
                return end({ kind: 'trap' });
              }
            break;
          case 'zero':
            emit(node('zero', [], { offset: s.attrs.offset, bytes: s.attrs.bytes }));
            break;
          case 'ret':
            return end({ kind: 'ret', value: residual(x, env) });
          case 'trap':
            return end({ kind: 'trap' });
          case 'jump':
            next = s.targets![0];
            break;
          case 'br': {
            const c = residual(x, env);
            if (c.kind === 'const') next = s.targets![c.attrs.value ? 0 : 1];
            else return end({ kind: 'br', cond: c, then: variant(s.targets![0], env), else: variant(s.targets![1], env) });
            break;
          }
        }
      }
      if (!next) throw new Unsupported(`${f.name}: block ${b.name} has no successor`);
      if (heads.has(next)) return end({ kind: 'jump', to: variant(next, env) });
      b = next;
    }
  };

  const env0 = new Map<number, number>();
  for (const l of S.keys()) env0.set(l, bt.scalars.get(l) ?? 0);
  try {
    variant(entry, env0);
    while (queue.length) {
      const { b, env, r } = queue.shift()!;
      run(b, env, r);
    }
  } catch (e) {
    if (e instanceof Unsupported) return e.message;
    throw e;
  }
  if (!opts.dryRun) replaceBody(f, made);
  return { fn: f.name, variants: memo.size, statements: emitted, budget: limit };
}
