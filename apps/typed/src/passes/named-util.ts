// named-util.ts — helpers the named passes share (named.ts, named-*.ts): constant evaluation with the ops' own eval
// lambdas, fresh locals, a function's copy under a new name, the call graph, residual trees as plain nodes and their
// materialization. Candidates for a shared module (pass.ts or ir.ts) once the other passes need them too.

import { Trap, Typed, I32_BINARY, isStmt, metaOf, stmtsOf, sweep, type LocalInfo, type TypedBlock, type TypedFn, type TypedModule, type TypedValue } from '../ir.ts';
import { F32_FOLDABLE } from '../f32.ts';

/** the operators whose constant operands give a constant: eqz, every i32 operator, the f32 operators fold evaluates */
export const FOLDS: ReadonlySet<string> = new Set(['eqz', ...I32_BINARY, ...F32_FOLDABLE]);

/** a pure operator on constant operands, by its eval lambda (the meaning); null when it traps there */
export function evalOp(kind: string, xs: readonly number[]): number | null {
  try {
    return (Typed.ops().get(kind).spec.eval!(xs as number[], {} as never, undefined as never) as number) | 0;
  } catch (e) {
    if (e instanceof Trap) return null;
    throw e;
  }
}

/** a new local of `f` (appended to fn.meta.locals); its index */
export function freshLocal(f: TypedFn, info: Omit<LocalInfo, 'param' | 'mutable'> & Partial<LocalInfo>): number {
  const locals = metaOf(f).locals;
  locals.push({ param: false, mutable: true, ...info });
  return locals.length - 1;
}

/** the functions each function calls */
export function callGraph(mod: TypedModule): Map<string, Set<string>> {
  const g = new Map<string, Set<string>>();
  for (const f of mod.fns) {
    const out = new Set<string>();
    for (const v of f.values()) if (v.kind === 'call') out.add(v.attrs.callee);
    g.set(f.name, out);
  }
  return g;
}

/** the functions some function of the module calls */
export function calledFns(mod: TypedModule): Set<string> {
  const out = new Set<string>();
  for (const s of callGraph(mod).values()) for (const c of s) out.add(c);
  return out;
}

/** a name no function of the module has: `base`, else `base_2`, … */
export function freshFnName(mod: TypedModule, base: string): string {
  const has = (n: string) => mod.fns.some(f => f.name === n);
  if (!has(base)) return base;
  for (let k = 2; ; k++) if (!has(`${base}_${k}`)) return `${base}_${k}`;
}

/** build a value of `kind` with these operands and attributes at the builder's place */
export function make(b: any, kind: string, args: readonly TypedValue[], attrs: Record<string, unknown> = {}): TypedValue {
  return Object.keys(attrs).length ? b[kind](...args, { ...attrs }) : b[kind](...args);
}

/** a copy of `f` as a new function `name` of the module: the same blocks, statements, metadata */
export function cloneFn(mod: TypedModule, f: TypedFn, name: string): TypedFn {
  let g!: TypedFn;
  const meta = structuredClone(f.meta);
  mod.fn(
    name,
    metaOf(f).sig.paramNames,
    (b: any) => {
      g = b.fn as TypedFn;
      Object.assign(g.meta, meta);
      const bmap = new Map<TypedBlock, TypedBlock>([[f.entry as TypedBlock, b.current as TypedBlock]]);
      for (const blk of f.blocks as TypedBlock[]) if (blk !== f.entry) bmap.set(blk, g.addBlock(blk.name) as TypedBlock);
      for (const blk of f.blocks as TypedBlock[]) {
        b.at(bmap.get(blk));
        const map = new Map<TypedValue, TypedValue>();
        for (const v of blk.values() as TypedValue[]) {
          if (v.kind === 'param' || v.kind === 'arg') continue;
          const args = v.args.map((a: TypedValue) => map.get(a)!);
          const to = (v.targets ?? []).map((t: TypedBlock) => bmap.get(t)!.to());
          map.set(v, to.length ? b[v.kind](...args, ...to) : make(b, v.kind, args, v.attrs));
        }
      }
    },
    { entry: (f.entry as TypedBlock).name },
  );
  return g;
}

// ------------------------------------------------------------------ residual code as plain trees

/** a value tree to build (attrs as the op takes them) */
export interface Node {
  kind: string;
  attrs: Record<string, unknown>;
  args: Node[];
}
export const node = (kind: string, args: Node[] = [], attrs: Record<string, unknown> = {}): Node => ({ kind, attrs, args });
/** a plain copy of a value tree */
export const nodeOf = (v: TypedValue): Node => node(v.kind, v.args.map(nodeOf), { ...v.attrs });

/** a block to build: its statements, then its terminator */
export interface RBlock {
  name: string;
  stmts: Node[];
  term?: { kind: 'jump'; to: RBlock } | { kind: 'br'; cond: Node; then: RBlock; else: RBlock } | { kind: 'ret'; value: Node } | { kind: 'trap' };
}

/** build a tree at the builder's place; its root */
export function build(b: any, n: Node): TypedValue {
  return make(b, n.kind, n.args.map(a => build(b, a)), n.attrs);
}

/**
 * Replace the body of `f` with these blocks (the first is the new start): the old entry keeps its name and jumps to
 * the start; every old block it no longer reaches is removed.
 */
export function replaceBody(f: TypedFn, blocks: readonly RBlock[]): void {
  const entry = f.entry as TypedBlock;
  const made = new Map<RBlock, TypedBlock>();
  for (const r of blocks) made.set(r, f.addBlock(r.name) as TypedBlock);
  for (const r of blocks) {
    const b = f.builder(made.get(r)!) as any;
    for (const s of r.stmts) build(b, s);
    const t = r.term!;
    if (t.kind === 'jump') b.jump(made.get(t.to)!.to());
    else if (t.kind === 'br') b.br(build(b, t.cond), made.get(t.then)!.to(), made.get(t.else)!.to());
    else if (t.kind === 'ret') b.ret(build(b, t.value));
    else b.trap();
  }
  f.eraseAll(entry.values());
  (f.builder(entry) as any).jump(made.get(blocks[0])!.to());
  prune(f);
}

/** remove the blocks the entry cannot reach (the lifter's `prune`) */
export function prune(f: TypedFn): number {
  const reach = new Set<TypedBlock>(),
    work: TypedBlock[] = [f.entry as TypedBlock];
  while (work.length) {
    const blk = work.pop()!;
    if (reach.has(blk)) continue;
    reach.add(blk);
    work.push(...(blk.succs as TypedBlock[]));
  }
  const gone = (f.blocks as TypedBlock[]).filter(blk => !reach.has(blk));
  return gone.length ? f.removeBlocks(gone) : 0;
}

/** replace value `v` by the tree `n` (built just before it), and drop what is left of the old tree */
export function replaceValue(v: TypedValue, n: Node): TypedValue {
  return v.replaceWith((b: any) => build(b, n)) as TypedValue;
}

/** every statement of a function, in block order */
export const allStmts = (f: TypedFn): TypedValue[] => (f.blocks as TypedBlock[]).flatMap(stmtsOf);

export { isStmt, sweep };
