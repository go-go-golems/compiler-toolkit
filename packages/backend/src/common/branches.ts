// common/branches.ts — branches on combined conditions split into chains of branches, a pass on mid that every native
// pipeline runs last before selection (x86-64 and AArch64 in ../compile.ts, RV32 in ../rv32/legal/prepare.ts; CTK-JS-017
// D10). Each selector fuses a branch with the one compare that computes its condition (cmp and a conditional jump), but
// a condition that is an `and` or `or` of compares was computed as setcc, setcc, and, test and a branch. Split, each
// compare gets a branch of its own, which the selector fuses:
//
//   br (i32.and c1 c2) T F       →  br c1 B F;  B: br c2 T F
//   br (i32.or c1 c2) T F        →  br c1 T B;  B: br c2 T F
//   br (select a b c) T F        →  br c A' B'; A': br a T F;  B': br b T F   (a constant arm is its target directly)
//   br (i32.eqz x) T F           →  br x F T, when x is one of the above (Wasm's `while (a && b)` exits on the eqz)
//
// and again on the new branches, so chains and nested combinations split fully. T's and F's edge arguments are copied
// to every new edge that goes there. The rules apply when the combined value has no other use (it is erased) and its
// operands are conditions: compares, overflow predicates, constants 0 and 1, or such combinations (an `and` of values
// that are not 0 or 1 is not a logical and; the select rule takes any constant arm). A branch with a hint is left as
// it is (the hint describes the combined condition).
//
// c2 is then evaluated only when c1 does not decide. That is safe because only conditions move: c2, and the
// combinations and compares under it that nothing else uses, move from the branch's block into the new block (B, A',
// B'), whose only predecessor is that block, so the operands they read still dominate them; a compare neither traps
// nor has an effect. Values defined in other blocks stay where they are (x86-64's and AArch64's selectors redo a
// compare at a branch in another block). The new blocks follow their predecessor and inherit its cold mark (mid's
// COLD): a split hot branch stays hot. Wasm keeps the combined form: `br_if` of an `and` is shorter there, and the
// engine selects.

import { tk } from '@go-go-golems/compiler-toolkit';
import type { AnyBuilder, AnyValue, Block } from '@go-go-golems/compiler-toolkit';
import { COLD, F32_REL, F64_REL, I32_REL, I64_REL, OVERFLOW_OPS } from '@go-go-golems/ctk-mid';

type V = AnyValue;
type AnyBlock = Block<any>;
interface Edge {
  block: AnyBlock;
  args: V[];
}

/** the ops whose value is 0 or 1 and that have no effect: the compares, the zero tests and the overflow predicates */
const PREDICATES: ReadonlySet<string> = new Set<string>([...I32_REL, ...I64_REL, ...F32_REL, ...F64_REL, 'i32.eqz', 'i64.eqz', 'ref.is_null', ...OVERFLOW_OPS]);
/** how deep a condition's combinations are looked through (deeper ones are left combined) */
const DEPTH = 8;

/** the combinations the rules split */
const COMBINED: ReadonlySet<string> = new Set(['i32.and', 'i32.or', 'select']);
const isConst = (v: V): boolean => v.kind === 'i32.const';
/** whether v is 0 or 1: a predicate, the constant 0 or 1, or an and, or or select of such */
function bool(v: V, depth = 0): boolean {
  if (PREDICATES.has(v.kind)) return true;
  if (isConst(v)) return v.attrs.value === 0 || v.attrs.value === 1;
  if (depth >= DEPTH) return false;
  if (v.kind === 'i32.and' || v.kind === 'i32.or' || (v.kind === 'select' && v.type === 'i32'))
    return bool(v.args[0] as V, depth + 1) && bool(v.args[1] as V, depth + 1);
  return false;
}
/** whether a select's arm can become a branch: a condition, or any constant (its target directly) */
const arm = (v: V): boolean => isConst(v) || bool(v);

/**
 * Move v, a condition that only `user` reads, from block `from` into `user`'s block before `user`, with the parts of its
 * condition tree that only it reads. Anything else stays: a value of another block, one with other uses, an operand of
 * a compare.
 */
function sink(v: V, from: AnyBlock, user: V): void {
  if (v.block !== from || !v.pure || v.uses.length !== 1 || v.uses[0] !== user) return;
  if (!PREDICATES.has(v.kind) && !isConst(v) && !(v.kind === 'i32.and' || v.kind === 'i32.or' || v.kind === 'select')) return;
  v.moveTo(user.block as AnyBlock, { before: user });
  if (!PREDICATES.has(v.kind)) for (const a of [...(v.args as V[])]) sink(a, from, v);
}

/** a new block after `after` (cold if it is) */
function blockAfter(after: AnyBlock, tag: string): AnyBlock {
  const blk = after.fn.addBlock(`${after.name}.${tag}`, { after }) as AnyBlock;
  if (COLD.has(after)) COLD.set(blk, true);
  return blk;
}
const builderAt = (x: AnyBlock | V): AnyBuilder => ((x as V).fn ?? (x as AnyBlock).fn).builder(x as never) as unknown as AnyBuilder;
const to = (e: Edge) => e.block.to(...e.args);

/** split branch t once, if a rule applies; returns the branches it made (to split further). `pruned` is set when a
 * constant arm took an edge's place, which can leave a target without predecessors */
function split(t: V, pruned: { any: boolean }): V[] {
  const c = t.args[0] as V;
  if (t.attrs.hint !== undefined || c.uses.length !== 1) return [];
  const A = t.block as AnyBlock;
  const [T, F] = t.edges as Edge[];
  const [x, y] = c.args as V[];
  /** the new blocks, each with the branch on the condition that moves there */
  const added: AnyBlock[] = [];
  if (c.kind === 'i32.eqz' && COMBINED.has(x!.kind) && x!.uses.length === 1) {
    // a negated combination (`while (a && b)` exits on its eqz): the branch on it with the targets swapped
    builderAt(t).br(x!, to(F!), to(T!));
  } else if ((c.kind === 'i32.and' || c.kind === 'i32.or') && bool(x!) && bool(y!)) {
    const B = blockAfter(A, c.kind === 'i32.and' ? 'and' : 'or');
    builderAt(B).br(y!, to(T!), to(F!));
    added.push(B);
    if (c.kind === 'i32.and') builderAt(t).br(x!, B.to(), to(F!));
    else builderAt(t).br(x!, to(T!), B.to());
  } else if (c.kind === 'select' && arm(x!) && arm(y!)) {
    const target = (a: V, tag: string) => {
      if (isConst(a)) return (pruned.any = true), to(a.attrs.value !== 0 ? T! : F!);
      const X = blockAfter(A, tag);
      builderAt(X).br(a, to(T!), to(F!));
      added.push(X);
      return X.to();
    };
    const ex = target(x!, 'then'),
      ey = target(y!, 'else');
    builderAt(t).br(c.args[2] as V, ex, ey);
  } else return [];
  t.erase();
  c.erase();
  // the conditions the new blocks branch on move there
  const made = [A.terminator as V, ...added.map(X => X.terminator as V)];
  for (const n of made.slice(1)) sink(n.args[0] as V, A, n);
  return made;
}

/** the pass: every branch of a function, and the branches its splits make */
export const splitBranches = tk
  .pass('split-branches')
  .doc({ summary: 'branches on and, or and select of compares become chains of branches on the compares' })
  .run(fn => {
    const work = (fn.values('br') as V[]).slice();
    const pruned = { any: false };
    while (work.length) {
      const t = work.pop()!;
      if (!t.erased) work.push(...split(t, pruned));
    }
    // a select with two constant arms that go one way leaves the other target unreachable (Wasm's select.0 spec module)
    if (pruned.any) {
      const reached = new Set(tk.std.depthFirst(fn).rpo);
      fn.removeBlocks(fn.blocks.filter(b => !reached.has(b)));
    }
  });
