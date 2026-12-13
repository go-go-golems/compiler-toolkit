// passes.ts — Tix's transformations, as toolkit passes and rule sets over the Tix IR (the workbench's
// src/tensor/passes.ts and split-k.ts):
//   - inline: a pointwise statement read exactly once, and not the result, is substituted into its reader (exact);
//   - split-sum: a sum over one dimension becomes a sum over blocks of 4 of a sum over each block's lanes (it changes
//     the rounding: checked against the origin within the error bound);
//   - split-k:W, split-max:W: the same split with width W, of sums or of maxes (a split max is exact), optionally of
//     named statements only;
//   - contract: `x * y + z` and `z + x * y` become `fma(x, y, z)`, and a sum of a product becomes a fused sum (one
//     rounding per term; checked within the error bound).
// The rules see the reduction they match through the toolkit's matched-value argument (`.when((b, v) => …)`), because
// a pattern binds an attribute only for an op with exactly one, and a reduction has its axes and its fused mark.
import { tk } from '@go-go-golems/compiler-toolkit';
import type { AnyValue } from '@go-go-golems/compiler-toolkit';
import { add, variable } from './affine.ts';
import { Tix, defaultWidth, isReduce, metaOf, statements, visit, type Axis, type TixFn, type TixModule } from './ir.ts';

/** The statement (define) an expression value belongs to, or undefined for a value nothing uses any more. */
function statementOf(v: AnyValue): string | undefined {
  let x = v;
  while (x.kind !== 'define') {
    if (x.uses.length !== 1) return undefined;
    x = x.uses[0];
  }
  return x.attrs.tensor;
}

// ---- inline ----

/** `inline`: substitute each pointwise, single-use statement that is not the result into its one reader. */
export const inline = tk
  .pass('inline')
  .doc({ summary: 'substitute a pointwise statement read once into its reader' })
  .run(fn => {
    const f = fn as TixFn;
    const result = metaOf(f).result;
    for (let i = 0; ; i++) {
      const all = statements(f);
      if (i >= all.length) break;
      const p = all[i];
      if (p.name === result) continue;
      let pointwise = true;
      visit(p.expr, e => {
        if (isReduce(e)) pointwise = false;
      });
      if (!pointwise || p.def.uses.length !== 1) continue;
      const read = p.def.uses[0];
      const subst = new Map(p.axes.map((a, k) => [a.id, read.attrs.indices[k]]));
      read.replaceWith(b => b.copyExpr(p.expr, subst));
      const dead: AnyValue[] = [p.def];
      visit(p.expr, e => void dead.push(e));
      f.eraseAll(dead as any);
      i--;
    }
  });

// ---- split ----

/** A split rule: a reduction of `op` over one `dim` axis becomes blocks of `width` lanes (`width` undefined: 4, unmarked). */
function splitRules(op: 'sum' | 'max', width: number | undefined, only?: readonly string[]) {
  const kind = op === 'sum' ? 'reduce.sum' : 'reduce.max';
  const name = width === undefined ? 'split-sum' : op === 'sum' ? 'split-k' : 'split-max';
  const [chunkTag, laneTag] = width === undefined ? ['block', 'lane'] : ['chunk', 'lane'];
  const w = width ?? defaultWidth;
  return tk
    .rules(name, Tix)
    .rule(name)
    .match(`${kind}(body)`)
    .when((_, v) => {
      const axes = v.attrs.axes as Axis[];
      // a fused sum is another operator (the workbench's IRWB-078-A): splitting it would drop the mark
      if (axes.length !== 1 || axes[0].extent.kind !== 'dim' || v.attrs.fused) return false;
      const s = statementOf(v);
      return s !== undefined && (!only || only.includes(s));
    })
    .to(({ body }, b, v) => {
      const [{ id, extent }] = v.attrs.axes as Axis[];
      const { dim } = extent;
      const chunk = `${id}/${chunkTag}`,
        lane = `${id}/${laneTag}`;
      const copy = b.copyExpr(body, new Map([[id, add(variable(lane), variable(chunk), w)]]));
      const widthField = width === undefined ? {} : { width };
      const inner = b[kind](copy, { axes: [{ id: lane, extent: { kind: 'tail', dim, block: chunk, ...widthField } }] });
      return b[kind](inner, {
        axes: [{ id: chunk, extent: { kind: 'blocks', dim, rounding: 'ceil', ...widthField } }],
      });
    });
}
/** `split-sum`: every sum over one dimension, split into blocks of 4 (the workbench's tolerance pass). */
export const splitSum = tk.seq(tk.pass('split-sum').rules(splitRules('sum', undefined)), tk.std.dce);
/**
 * `split-k` (sums) or `split-max` (maxes) at `width`, optionally of the named statements only. Naming a statement
 * whose reduction is already split is an error: a second level would need a lane extent the IR cannot state.
 */
export function splitPass(op: 'sum' | 'max', width: number, only?: readonly string[]) {
  if (!Number.isInteger(width) || width < 1) throw Error(`split-${op === 'sum' ? 'k' : 'max'}: the width must be a positive integer`);
  const name = op === 'sum' ? 'split-k' : 'split-max';
  const kind = op === 'sum' ? 'reduce.sum' : 'reduce.max';
  const check = tk.pass(`${name}-nested`).run(fn => {
    if (!only) return;
    for (const s of statements(fn as TixFn)) {
      if (!only.includes(s.name)) continue;
      let open = false,
        nested = false;
      visit(s.expr, e => {
        if (e.kind !== kind) return;
        const axes = e.attrs.axes as Axis[];
        if (axes.length === 1 && axes[0].extent.kind === 'dim' && !e.attrs.fused) open = true;
        if (axes.some(a => a.extent.kind !== 'dim')) nested = true;
      });
      if (!open && nested)
        throw Error(
          `${name}: ${fn.name}/${s.name}'s ${op} is already split; a nested split needs an extent whose length is ` +
            "the enclosing lane axis's, which the model does not have",
        );
    }
  });
  return tk.seq(check, tk.pass(name).rules(splitRules(op, width, only)), tk.std.dce);
}

// ---- contract ----

export const contractRules = tk
  .rules('contract', Tix)
  .rule('fma-add')
  .match('add(mul(x, y), z)')
  .to(({ x, y, z }, b) => b.fma(x, y, z))
  .rule('fma-add-right')
  .match('add(z, mul(x, y))')
  .to(({ x, y, z }, b) => b.fma(x, y, z))
  .rule('fused-sum')
  .match('reduce.sum(mul(x, y))')
  .when((_, v) => v.is('reduce.sum') && !v.fused)
  .to((_, b, v) => (v.is('reduce.sum') ? b['reduce.sum'](v.arg(0), { axes: v.axes, fused: true }) : null));
/** `contract`: fuse multiply-add pairs; the lowering then prints `__fmaf_rn` exactly at its marks. */
export const contract = tk.seq(tk.pass('contract').rules(contractRules), tk.std.dce);

// ---- by name ----

/** Which passes change rounding (checked against the origin within the error bound) and which are exact. */
export const relation = (pass: string): 'exact' | 'tolerance' =>
  pass === 'inline' || pass.startsWith('split-max') ? 'exact' : 'tolerance';

/**
 * A pass by its command-line name: `inline`, `split-sum`, `contract`, `split-k:W`, `split-max:W`, and the last two
 * with the statements to split: `split-k:W:y,z`.
 */
export function passNamed(name: string) {
  if (name === 'inline') return inline;
  if (name === 'split-sum') return splitSum;
  if (name === 'contract') return contract;
  const m = /^split-(k|max):(\d+)(?::([\w,]+))?$/.exec(name);
  if (m) return splitPass(m[1] === 'k' ? 'sum' : 'max', Number(m[2]), m[3]?.split(','));
  throw Error(`Unknown pass ${name}: inline, split-sum, contract, split-k:W[:stmts], split-max:W[:stmts]`);
}
/** A copy of the module with the named passes applied in order. */
export function optimize(mod: TixModule, passes: readonly string[]): TixModule {
  const out = mod.clone();
  for (const p of passes) out.apply(passNamed(p));
  return out;
}
