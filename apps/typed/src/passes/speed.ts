// speed.ts — the passes only `speed` uses: inline, thread, copies, guards, subst-mem, identities, rotate. Ports of the
// workbench's (src/typed/passes.ts, inline.ts, guards.ts, rotate.ts, rules/identities.ts) without the checking
// machinery (evidence, certificates, provenance notes). Inlining is in speed-inline.ts; the analyses behind copies and
// guards are in speed-guards.ts.

import { substitute } from './substitute.ts';
import { tk } from '@go-go-golems/compiler-toolkit';
import { copyTree, metaOf, stmtsOf, treeOf, Typed, type TypedBlock, type TypedFn, type TypedValue } from '../ir.ts';
import { liveness, ssa, type LiveView, type SsaView } from './analyses.ts';
import { fnPass, rulesPass, type TypedPass } from './pass.ts';
import { makeInline } from './speed-inline.ts';
import { copyReads, guardPlan } from './speed-guards.ts';

const loopHeads = (f: TypedFn): Set<TypedBlock> =>
  new Set(((tk.std.loops(f as any) as any).all as { header: TypedBlock }[]).map(L => L.header));

/** replace a block's terminator by `br cond' T, E`, with cond' a copy of `cond` (a tree of another block) */
function branchInstead(last: TypedValue, cond: TypedValue, T: TypedBlock, E: TypedBlock): void {
  const c = copyTree(cond, last);
  (last.fn.builder(last as any) as any).br(c, T.to(), E.to());
  last.fn.eraseAll(treeOf(last) as any);
}
/** replace a block's terminator (and its tree) by `jump to` */
function jumpInstead(last: TypedValue, to: TypedBlock): void {
  (last.fn.builder(last as any) as any).jump(to.to());
  last.fn.eraseAll(treeOf(last) as any);
}
/** the branch of a block that is only a `br` (the values of its condition, then the branch), or null */
const onlyBranch = (b: TypedBlock): TypedValue | null => {
  const ss = stmtsOf(b);
  return ss.length === 1 && ss[0].kind === 'br' ? ss[0] : null;
};

// ------------------------------------------------------------------ thread
/**
 * `J: br t, A, B`, with nothing else in J, is what the join of `a && b` or `a || b` lifts to: each arm sets `t` and
 * jumps to J. Every block that ends in `jump J` gets J's branch instead (tail duplication). When the predecessor's
 * own last assignment to `t` is a constant, the branch is decided there and the predecessor jumps straight to the
 * arm. Loop heads are left alone: copying a head is rotation, which runs after licm.
 */
export function threadTests(f: TypedFn): boolean {
  const heads = loopHeads(f);
  let changed = false;
  for (const J of f.blocks as TypedBlock[]) {
    if (J === f.entry || heads.has(J)) continue;
    const test = onlyBranch(J);
    if (!test) continue;
    const [T, E] = test.targets as TypedBlock[];
    if (T === E || T === J || E === J) continue;
    let c = test.args[0] as TypedValue,
      negated = false;
    if (c.kind === 'eqz') {
      c = c.args[0] as TypedValue;
      negated = true;
    }
    if (c.kind !== 'get' || metaOf(f).locals[c.attrs.local].type === 'f32') continue;
    for (const P of f.blocks as TypedBlock[]) {
      if (P === J) continue;
      const last = P.terminator as TypedValue | null;
      if (!last || last.kind !== 'jump' || last.targets![0] !== J) continue;
      // the value of t at the end of P, when P's last assignment to it is a constant
      const ss = stmtsOf(P);
      let known: TypedValue | undefined;
      for (let i = ss.length - 2; i >= 0 && !known; i--) if (ss[i].kind === 'set' && ss[i].attrs.local === c.attrs.local) known = ss[i];
      const k = known?.args[0] as TypedValue | undefined;
      if (k && k.kind === 'const') jumpInstead(last, (k.attrs.value !== 0) !== negated ? T : E);
      else branchInstead(last, test.args[0] as TypedValue, T, E);
      changed = true;
    }
  }
  return changed;
}

// ------------------------------------------------------------------ rotate
/**
 * Loop rotation by header duplication: a loop header (not the entry) that is only its test `br c, T, E` is copied into
 * every block that jumps to it: the preheader's copy is the guard, the latch's the bottom test. The header then has
 * no jump predecessor; cfg prunes it once nothing branches to it. The condition may not call or read a result leaf.
 */
export function rotateLoops(f: TypedFn): boolean {
  let changed = false;
  const done = new Set<TypedBlock>();
  for (const L of (tk.std.loops(f as any) as any).all as { header: TypedBlock }[]) {
    const H = L.header;
    if (done.has(H) || H === f.entry) continue;
    done.add(H);
    const test = onlyBranch(H);
    if (!test || treeOf(test.args[0] as TypedValue).some(v => v.kind === 'call' || v.kind === 'result')) continue;
    const [T, E] = test.targets as TypedBlock[];
    for (const P of f.blocks as TypedBlock[]) {
      if (P === H) continue;
      const last = P.terminator as TypedValue | null;
      if (!last || last.kind !== 'jump' || last.targets![0] !== H) continue;
      branchInstead(last, test.args[0] as TypedValue, T, E);
      changed = true;
    }
  }
  return changed;
}

// ------------------------------------------------------------------ identities
const identityRules = (tk.rules('identities', Typed as any) as any)
  .rule('shl-shr3-mask')
  .match('shl(shr(x, const a), const b)')
  .when(({ a, b }: any) => a === 3 && b === 3)
  .to(({ x }: any, b: any) => b.and(x, b.const({ value: -8 })))
  .rule('lt-and15-8')
  .match('lt(and(x, const m), const k)')
  .when(({ m, k }: any) => m === 15 && k === 8)
  .to(({ x }: any, b: any) => b.eqz(b.and(x, b.const({ value: 8 }))))
  .rule('shl-shl-one')
  .match('shl(shl(x, const a), const b)')
  .when(({ a, b }: any) => a === 1 && b === 1)
  .to(({ x }: any, b: any) => b.shl(x, b.const({ value: 2 })));

// ------------------------------------------------------------------ the passes
export const thread = fnPass(
  'thread',
  'test threading: a block that only branches on a local (the join of an && or ||) is copied into the blocks that jump to it',
  f => threadTests(f),
);

export const copies = fnPass('copies', 'copy propagation: a read of a copy x = y becomes a read of y while y still holds that value', f => {
  const plan = copyReads(f, f.get(ssa as any) as SsaView);
  for (const [get, from] of plan) get.setAttr('local', from);
  return plan.size > 0;
});

export const guards = fnPass(
  'guards',
  'guard facts: a check whose outcome dominating branches already decide becomes a jump, and x / 2^k, x % 2^k with x proven non-negative become a shift and a mask',
  f => {
    const plan = guardPlan(f, f.get(ssa as any) as SsaView);
    for (const d of plan.divisions) {
      const [x, c] = d.value.args as TypedValue[];
      d.value.replaceWith((b: any) => (d.op === 'div' ? b.shr(x, c) : b.and(x, c)));
      c.setAttr('value', d.op === 'div' ? Math.log2(d.divisor) : d.divisor - 1);
    }
    for (const ch of plan.checks) jumpInstead(ch.stmt, ch.to);
    return plan.divisions.length + plan.checks.length > 0;
  },
);

export const substMem = fnPass<{ live: LiveView }>(
  'subst-mem',
  'forward substitution as subst, and a temporary whose value reads memory moves into its reader when no store or call lies between',
  (f, _, { live }) => substitute(f, true, live),
  { live: liveness },
);

export const identities = rulesPass(
  'identities',
  'identities found from hot shapes: (x >> 3) << 3, (x & 15) < 8 and (x << 1) << 1 as one operation',
  identityRules,
);

export const rotate = fnPass('rotate', 'loop rotation: a header that is only its test is copied into the blocks that jump to it', f => rotateLoops(f));

export const inline = makeInline();

export const SPEED_PASSES: TypedPass[] = [inline, thread, copies, guards, substMem, identities, rotate];
