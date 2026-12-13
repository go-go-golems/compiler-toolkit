import { resolveType } from './declarations.ts';
import { typeTest } from './narrowing.ts';
import { RtqError } from './ast.ts';
import type { CallExpr, Otherwise } from './ast.ts';
import { isSubtype, isTagged, machine, narrow, show, tagged } from './types.ts';
import type { Type } from './types.ts';
import type { Checker, Callable, Intrinsic } from './check.ts';
import type { Ctx } from './scope.ts';

function intrinsic(checker: Checker, e: CallExpr, ctx: Ctx): Type {
  const kind = e.callee as Intrinsic['kind'];
  const call = checker.text(e.pos);
  if (e.typeArgs.length !== 1 || e.args.length !== 1) throw new RtqError(e.pos, `${call}: ${kind}<T>(x) takes one type and one value`);
  const to = resolveType(checker, e.typeArgs[0]);
  const from = checker.expr(e.args[0], ctx);
  if (!isTagged(to) || !isTagged(from)) throw new RtqError(e.pos, `${call}: ${kind} is between tagged types`);
  const test = typeTest(checker, from, to, e.pos);
  checker.out.intrinsics.set(e, { kind, type: to, test });
  if (kind === 'Cast') {
    const o = e.otherwise;
    if (!o) throw new RtqError(e.pos, `${call} can fail: say where with otherwise`);
    if (o.kind === 'label') {
      const target = ctx.labels.get(o.label);
      if (!target) throw new RtqError(o.pos, `otherwise ${o.label}: no label ${o.label} here`);
      if (target.types.length) throw new RtqError(o.pos, `otherwise ${o.label}: Cast passes no values, and ${o.label} takes ${target.types.length}`);
      target.used = true;
    } else if (o.kind === 'goto') checker.goto(o.label, o.args, o.pos, ctx);
    else checker.ret(o.value, o.pos, ctx);
  } else if (e.otherwise) throw new RtqError(e.otherwise.pos, `${call}: ${kind} cannot fail, so otherwise has nothing to bind`);
  return kind === 'Is' ? machine('bool') : narrow(from, to).atoms.length ? { ...narrow(from, to), alias: to.alias } : to;
}

export function call(checker: Checker, e: CallExpr, ctx: Ctx, _expected?: Type): Type {
  if ((e.callee === 'UnsafeCast' || e.callee === 'Cast' || e.callee === 'Is') && !checker.out.callables.has(e.callee)) return intrinsic(checker, e, ctx);
  const c = checker.out.callables.get(e.callee);
  if (!c) throw new RtqError(e.pos, `unknown macro or builtin ${e.callee}`);
  if (e.typeArgs.length) throw new RtqError(e.pos, `${e.callee}<…>: generic calls come in phase 4`);
  const call = `${e.callee}(${e.args.map(a => checker.text(a.pos)).join(', ')})`;
  if (e.args.length !== c.params.length)
    throw new RtqError(e.pos, `${call}: ${c.name} takes ${c.params.length} argument${c.params.length === 1 ? '' : 's'} (${c.params.map(p => show(p.type)).join(', ')}), not ${e.args.length}`);
  e.args.forEach((a, k) => {
    const want = c.params[k].type;
    const t = checker.expr(a, ctx, want);
    if (!isSubtype(t, want)) throw new RtqError(a.pos, `argument ${k + 1} of ${c.name}, ${checker.text(a.pos)}: ${show(t)} is not ${show(want)}${checker.hint(t, want)}`);
  });
  if (c.transitioning && !ctx.callable.transitioning)
    throw new RtqError(e.pos, `${call}: ${c.name} is transitioning (it may run JavaScript), so ${ctx.callable.name} must be declared transitioning too`);
  if (c.kind === 'macro' && ctx.callable.kind === 'macro') {
    let m = checker.macroCalls.get(ctx.callable.name);
    if (!m) checker.macroCalls.set(ctx.callable.name, (m = new Map()));
    if (!m.has(c.name)) m.set(c.name, e.pos);
  }
  if (c.kind === 'macro' && ctx.callable.name === c.name) throw new RtqError(e.pos, `${c.name} calls itself: a macro is copied into each caller, so it cannot recurse (make it a builtin)`);
  otherwise(checker, e, c, call, ctx);
  checker.out.callees.set(e, c);
  let calls = checker.calls.get(ctx.callable.name);
  if (!calls) checker.calls.set(ctx.callable.name, (calls = new Set()));
  calls.add(c.name);
  return c.result;
}

function otherwise(checker: Checker, e: CallExpr, c: Callable, call: string, ctx: Ctx): void {
  const o: Otherwise | null = e.otherwise;
  if (!c.labels.length) {
    if (o) throw new RtqError(o.pos, `${call}: ${c.name} has no labels, so otherwise has nothing to bind`);
    return;
  }
  if (c.labels.length > 1) throw new RtqError(e.pos, `${call}: ${c.name} has ${c.labels.length} labels (${c.labels.map(l => l.name).join(', ')}), and otherwise binds one`);
  const l = c.labels[0];
  if (!o) throw new RtqError(e.pos, `${call} can leave through its label ${l.name}: say where with otherwise`);
  if (o.kind === 'label') {
    const target = ctx.labels.get(o.label);
    if (!target) throw new RtqError(o.pos, `otherwise ${o.label}: no label ${o.label} here`);
    target.used = true;
    if (target.types.length !== l.types.length || l.types.some((t, k) => !isSubtype(t, target.types[k])))
      throw new RtqError(o.pos, `otherwise ${o.label}: ${c.name}'s label ${l.name} passes (${l.types.map(show).join(', ')}), and ${o.label} takes (${target.types.map(show).join(', ')})`);
    return;
  }
  if (l.types.length) throw new RtqError(o.pos, `otherwise ${o.kind}: ${c.name}'s label ${l.name} passes values (${l.types.map(show).join(', ')}); bind it to a label that takes them`);
  if (o.kind === 'goto') checker.goto(o.label, o.args, o.pos, ctx);
  else checker.ret(o.value, o.pos, ctx);
}
