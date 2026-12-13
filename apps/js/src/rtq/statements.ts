import { resolveType, requireValue } from './declarations.ts';
import { typeswitch } from './narrowing.ts';
import { RtqError } from './ast.ts';
import type { Expr, Pos, Stmt } from './ast.ts';
import { isMachine, isSubtype, isTagged, machine, show, tagged } from './types.ts';
import type { Type } from './types.ts';
import type { Checker } from './check.ts';
import { Scope, Labels } from './scope.ts';
import type { Ctx } from './scope.ts';

/** check a statement: whether control may reach its end */
export function stmt(this: Checker, s: Stmt, ctx: Ctx): boolean {
  switch (s.kind) {
    case 'block': {
      const inner = { ...ctx, scope: new Scope(ctx.scope) };
      let falls = true;
      for (const t of s.stmts) {
        if (!falls) throw new RtqError(t.pos, `unreachable: the statement before always leaves`);
        falls = this.stmt(t, inner);
      }
      return falls;
    }
    case 'let': {
      if (ctx.scope.vars.has(s.name)) throw new RtqError(s.pos, `${s.name} is declared twice in this block`);
      const declared = s.type ? requireValue(resolveType(this, s.type), s.pos, s.name) : undefined;
      const t = this.expr(s.init, ctx, declared);
      if (declared && !isSubtype(t, declared)) throw new RtqError(s.init.pos, `${this.text(s.init.pos)}: ${show(t)} is not ${show(declared)}${this.hint(t, declared)}`);
      const type = declared ?? t;
      if (isMachine(type, 'void') || isMachine(type, 'never')) throw new RtqError(s.pos, `${s.name} would hold no value: ${this.text(s.init.pos)} is ${show(type)}`);
      this.out.bindings.set(s, type);
      ctx.scope.vars.set(s.name, { type, mutable: s.mutable, what: s.mutable ? 'let' : 'const' });
      return true;
    }
    case 'assign': {
      const target = s.target;
      let want: Type;
      let what: string;
      if (target.kind === 'name') {
        const v = ctx.scope.get(target.name);
        if (!v) throw new RtqError(s.pos, `unknown name ${target.name}`);
        if (!v.mutable) throw new RtqError(s.pos, `${target.name} = …: ${target.name} is a ${v.what} (declare a variable with let to assign it)`);
        want = v.type;
        what = target.name;
      } else {
        want = this.expr(target, ctx);
        // a map is set by new; only a JavaScript object's changes afterwards (a map transition, CTK-JS-004 design-doc/01 §5.2)
        if (target.kind === 'field') {
          const why = this.catalog.assignmentError(this.out.fields.get(target)!, target.name);
          if (why) throw new RtqError(s.pos, `${this.text(target.pos)} = …: ${why}`);
        }
        this.out.stores.add(s);
        what = this.text(target.pos);
      }
      const t = this.expr(s.value, ctx, want);
      if (!isSubtype(t, want)) throw new RtqError(s.value.pos, `${what} = ${this.text(s.value.pos)}: ${show(t)} is not ${show(want)}${this.hint(t, want)}`);
      return true;
    }
    case 'if': {
      condition(this, s.cond, ctx, 'if');
      const a = this.stmt(s.then, { ...ctx, scope: new Scope(ctx.scope) });
      const b = s.else ? this.stmt(s.else, { ...ctx, scope: new Scope(ctx.scope) }) : true;
      return a || b;
    }
    case 'while': {
      condition(this, s.cond, ctx, 'while');
      const loop = { node: s, broke: false };
      this.stmt(s.body, { ...ctx, scope: new Scope(ctx.scope), loops: [...ctx.loops, loop] });
      const forever = s.cond.kind === 'bool' && s.cond.value && !loop.broke;
      if (forever) this.out.forever.add(s);
      return !forever;
    }
    case 'return':
      this.ret(s.value, s.pos, ctx);
      return false;
    case 'goto':
      this.goto(s.label, s.args, s.pos, ctx);
      return false;
    case 'try': {
      const labels = new Labels(ctx.labels);
      for (const l of s.labels) {
        if (labels.labels.has(l.name)) throw new RtqError(l.pos, `label ${l.name} is declared twice`);
        const types = l.params.map(p => resolveType(this, p.type));
        this.out.labelTypes.set(l, types);
        labels.labels.set(l.name, { types, used: false });
      }
      let falls = this.stmt(s.body, { ...ctx, labels });
      if (s.catch) {
        const type = resolveType(this, s.catch.type);
        if (!isTagged(type)) throw new RtqError(s.catch.pos, `catch (${s.catch.name}: ${show(type)}): a JavaScript exception is a tagged value`);
        this.out.catches.set(s.catch, type);
        const scope = new Scope(ctx.scope);
        scope.vars.set(s.catch.name, { type, mutable: false, what: 'const' });
        falls = this.stmt(s.catch.body, { ...ctx, scope }) || falls;
      }
      for (const l of s.labels) {
        if (!labels.labels.get(l.name)!.used) throw new RtqError(l.pos, `label ${l.name} is never used`);
        const scope = new Scope(ctx.scope);
        l.params.forEach((p, k) => scope.vars.set(p.name!, { type: this.out.labelTypes.get(l)![k], mutable: false, what: 'parameter' }));
        falls = this.stmt(l.body, { ...ctx, scope }) || falls;
      }
      return falls;
    }
    case 'typeswitch':
      return typeswitch(this, s.subject, s.cases, ctx);
    case 'break':
    case 'continue': {
      const loop = ctx.loops[ctx.loops.length - 1];
      if (!loop) throw new RtqError(s.pos, `${s.kind} outside a loop`);
      if (s.kind === 'break') loop.broke = true;
      return false;
    }
    case 'expr': {
      const t = this.expr(s.expr, ctx);
      if (s.expr.kind !== 'call') throw new RtqError(s.pos, `the value of ${this.text(s.expr.pos)} is unused`);
      return !isMachine(t, 'never');
    }
  }
}

function condition(checker: Checker, e: Expr, ctx: Ctx, what: string): void {
  const t = checker.expr(e, ctx, machine('bool'));
  if (!isMachine(t, 'bool')) throw new RtqError(e.pos, `${what} (${checker.text(e.pos)}): the condition is ${show(t)}, not bool`);
}

export function ret(this: Checker, value: Expr | null, pos: Pos, ctx: Ctx): void {
  const want = ctx.callable.result;
  if (isMachine(want, 'void')) {
    if (value) throw new RtqError(pos, `${ctx.callable.name} returns nothing (void), and this returns ${this.text(value.pos)}`);
    return;
  }
  if (!value) throw new RtqError(pos, `${ctx.callable.name} returns ${show(want)}: return a value`);
  const t = this.expr(value, ctx, want);
  if (!isSubtype(t, want)) throw new RtqError(value.pos, `return ${this.text(value.pos)}: ${show(t)} is not ${show(want)}, which ${ctx.callable.name} returns${this.hint(t, want)}`);
}

export function goto(this: Checker, name: string, args: Expr[], pos: Pos, ctx: Ctx): void {
  const l = ctx.labels.get(name);
  if (!l) {
    const here = ctx.labels.names();
    throw new RtqError(pos, `goto ${name}: no label ${name} here${here.length ? ` (labels here: ${here.join(', ')})` : ''}`);
  }
  l.used = true;
  if (args.length !== l.types.length)
    throw new RtqError(pos, `goto ${name}: ${name} takes ${l.types.length} value${l.types.length === 1 ? '' : 's'}${l.types.length ? ` (${l.types.map(show).join(', ')})` : ''}, not ${args.length}`);
  args.forEach((a, k) => {
    const t = this.expr(a, ctx, l.types[k]);
    if (!isSubtype(t, l.types[k])) throw new RtqError(a.pos, `goto ${name}: value ${k + 1}, ${this.text(a.pos)}, is ${show(t)}, not ${show(l.types[k])}${this.hint(t, l.types[k])}`);
  });
}
