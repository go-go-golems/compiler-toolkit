// stmt.ts — Sema's statements (a part of the `Sema` class, attached in sema.ts): blocks and their scopes, if, the
// loops, switch with its case labels (checked, numbered, and whether a case nested in another statement makes the
// function need the basic-block scheme), break and continue, goto and labels, return, and the inline assembly ctk-c
// accepts. Expressions in them are typed by expr.ts, declarations by decl.ts.

import { fail } from '../diag.ts';
import type { Decl, Expr, Stmt } from '../front/ast.ts';
import { T, isComplex, isInteger, isScalar, promote, typeStr, VOIDP } from './types.ts';
import type { CType } from './types.ts';
import type { CaseLabel, TExpr, TStmt } from './tast.ts';
import { wrapInt } from './const.ts';
import type { Sema, SwitchCtx } from './sema.ts';

export const stmtMethods = {
  block(this: Sema, b: Stmt & { k: 'block' }, scope = true): TStmt {
    if (scope && !b.noScope) this.push();
    const items: TStmt[] = [];
    for (const it of b.items) {
      if (it.k === 'decl' || it.k === 'static_assert') items.push(...this.decl(it as Decl, false));
      else items.push(this.stmt(it as Stmt));
    }
    if (scope && !b.noScope) this.pop();
    return { k: 'block', items, pos: b.pos };
  },

  cond(this: Sema, e: Expr): TExpr {
    let c = this.value(e);
    if (isComplex(c.type)) c = this.convert(c, T.bool);
    if (!isScalar(c.type)) fail(e.pos, `statement requires expression of scalar type ('${typeStr(c.type)}' invalid)`);
    return c;
  },

  /**
   * An asm statement. ctk-c assembles nothing: it accepts the two forms wasi-libc's members use, which need no
   * assembler. An empty template is a compiler barrier (musl's explicit_bzero: `__asm__ __volatile__ ("" : : "r"(d) :
   * "memory")`): its inputs are evaluated and nothing is emitted, which holds as long as no pass removes the stores
   * before it (there, the call to memset, which no pass removes). The Wasm text `global.get __stack_pointer; local.set %0` (musl's
   * __init_tls.c) reads the stack pointer, which `__builtin_frame_address(0)` is. Anything else is refused.
   */
  asm(this: Sema, s: Stmt & { k: 'asm' }): TStmt {
    const pos = s.pos;
    const lines = s.template
      .split('\n')
      .map(l => l.trim())
      .filter(l => l);
    if (!lines.length && !s.outputs.length) {
      const items: TStmt[] = s.inputs.map(o => ({ k: 'expr', e: { k: 'cast', e: this.value(o.e), type: T.void, pos }, pos }));
      return { k: 'block', items, pos };
    }
    const spRead = ['.globaltype __stack_pointer, i32', 'global.get __stack_pointer', 'local.set %0'];
    if (s.outputs.length === 1 && !s.inputs.length && (lines.join('\n') === spRead.join('\n') || lines.join('\n') === spRead.slice(1).join('\n'))) {
      const sp: TExpr = { k: 'builtin', name: 'frame_address', args: [], type: VOIDP, pos };
      const out = this.expr(s.outputs[0].e);
      return { k: 'expr', e: { k: 'assign', l: out, r: this.convert(sp, out.type), type: out.type, pos }, pos };
    }
    return fail(pos, 'inline assembly is not supported (only an empty template, a compiler barrier, and reading __stack_pointer)');
  },

  stmt(this: Sema, s: Stmt): TStmt {
    const mark = this.vlaStmts.length;
    const r = this.stmt0(s);
    if (this.vlaStmts.length > mark) return { k: 'block', items: [...this.vlaStmts.splice(mark), r], pos: s.pos };
    return r;
  },

  stmt0(this: Sema, s: Stmt): TStmt {
    const fn = this.fn!;
    const pos = s.pos;
    switch (s.k) {
      case 'block':
        return this.block(s);
      case 'expr':
        return { k: 'expr', e: this.expr(s.e), pos };
      case 'asm':
        return this.asm(s);
      case 'empty':
        return { k: 'empty', pos };
      case 'if': {
        const cond = this.cond(s.cond);
        this.push();
        const then = this.stmt(s.then);
        this.pop();
        this.push();
        const els = s.else ? this.stmt(s.else) : null;
        this.pop();
        return { k: 'if', cond, then, else: els, pos };
      }
      case 'while': {
        const cond = this.cond(s.cond);
        return { k: 'while', cond, body: this.loopBody(s.body), pos };
      }
      case 'do': {
        const body = this.loopBody(s.body);
        return { k: 'do', body, cond: this.cond(s.cond), pos };
      }
      case 'for': {
        this.push();
        let init: TStmt | null = null;
        if (s.init) {
          if ((s.init as Decl).k === 'decl' || (s.init as Decl).k === 'static_assert') {
            const ds = this.decl(s.init as Decl, false);
            init = { k: 'block', items: ds, pos };
          } else init = { k: 'expr', e: this.expr(s.init as Expr), pos };
        }
        const cond = s.cond ? this.cond(s.cond) : null;
        const step = s.step ? this.expr(s.step) : null;
        const body = this.loopBody(s.body);
        this.pop();
        return { k: 'for', init, cond, step, body, pos };
      }
      case 'switch': {
        let e = this.value(s.e);
        if (!isInteger(e.type)) fail(s.e.pos, `statement requires expression of integer type ('${typeStr(e.type)}' invalid)`);
        e = this.convert(e, promote(e.type));
        const ctx: SwitchCtx = { cases: [], values: new Map(), hasDefault: false };
        fn.switches.push(ctx);
        fn.breakables++;
        const saved = fn.flatCases;
        fn.flatCases = new Set();
        // the case labels that keep the switch flat: at the top level of its body, possibly chained (case 1: case 2:)
        const top = s.body.k === 'block' ? s.body.items : [s.body];
        for (let it of top as Stmt[]) {
          while (it && (it.k === 'case' || it.k === 'default' || it.k === 'label')) {
            fn.flatCases.add(it);
            it = it.body;
          }
        }
        const sw = (e.type as CType);
        (ctx as SwitchCtx & { type?: CType }).type = sw;
        this.push();
        const body = this.stmt(s.body);
        this.pop();
        const flat = (ctx as SwitchCtx & { flat?: boolean }).flat !== false;
        fn.flatCases = saved;
        fn.breakables--;
        fn.switches.pop();
        if (!flat) fn.needsCfg = true;
        return { k: 'switch', e, body, cases: ctx.cases, flat, pos };
      }
      case 'case':
      case 'default': {
        const ctx = fn.switches[fn.switches.length - 1];
        if (!ctx) fail(pos, `'${s.k}' statement not in switch statement`);
        if (!fn.flatCases.has(s)) (ctx as SwitchCtx & { flat?: boolean }).flat = false;
        let label: CaseLabel;
        if (s.k === 'default') {
          if (ctx.hasDefault) fail(pos, 'multiple default labels in one switch');
          ctx.hasDefault = true;
          label = { id: this.caseIds++, lo: 0n, hi: 0n, isDefault: true };
        } else {
          const st = (ctx as SwitchCtx & { type?: CType }).type!;
          const lo = wrapInt(this.intConst(s.value), st);
          const hi = s.last ? wrapInt(this.intConst(s.last), st) : lo;
          for (let v = lo; v <= hi && v - lo < 100000n; v++) {
            const key = String(v);
            if (ctx.values.has(key)) fail(pos, `duplicate case value '${key}'`);
            ctx.values.set(key, pos);
          }
          label = { id: this.caseIds++, lo, hi, isDefault: false };
        }
        ctx.cases.push(label);
        return { k: 'case', label, body: this.stmt(s.body), pos };
      }
      case 'label': {
        if (fn.labels.has(s.name)) fail(pos, `redefinition of label '${s.name}'`);
        fn.labels.set(s.name, pos);
        return { k: 'label', name: s.name, body: this.stmt(s.body), pos };
      }
      case 'goto':
        fn.gotos.push({ name: s.name, pos });
        fn.needsCfg = true;
        return { k: 'goto', name: s.name, pos };
      case 'break':
        if (!fn.breakables) fail(pos, "'break' statement not in loop or switch statement");
        return { k: 'break', pos };
      case 'continue':
        if (!fn.loops) fail(pos, "'continue' statement not in loop statement");
        return { k: 'continue', pos };
      case 'return': {
        if (!s.e) {
          if (fn.ret.k !== 'void') this.warn(pos, `non-void function '${fn.sym.name}' should return a value`);
          // (C89 allows it, the value is then indeterminate: 0 here, as for falling off the end)
          if (isScalar(fn.ret)) return { k: 'return', e: this.zero(fn.ret, pos), pos };
          return { k: 'return', e: null, pos };
        }
        const e = this.value(s.e);
        if (fn.ret.k === 'void') {
          if (e.type.k !== 'void') this.warn(pos, `void function '${fn.sym.name}' should not return a value`);
          return { k: 'return', e: { k: 'cast', e, type: T.void, pos: e.pos }, pos };
        }
        if (fn.ret.k === 'struct' && !isComplex(fn.ret)) {
          if (e.type.k !== 'struct' || e.type.s !== fn.ret.s) fail(pos, `returning '${typeStr(e.type)}' from a function with incompatible result type '${typeStr(fn.ret)}'`);
          return { k: 'return', e, pos };
        }
        return { k: 'return', e: this.assignConv(e, fn.ret, pos, 'returning'), pos };
      }
    }
  },

  loopBody(this: Sema, s: Stmt): TStmt {
    const fn = this.fn!;
    fn.loops++;
    fn.breakables++;
    // a case label inside a loop inside a switch is not at the switch's top level
    const saved = fn.flatCases;
    fn.flatCases = new Set();
    this.push();
    const r = this.stmt(s);
    this.pop();
    fn.flatCases = saved;
    fn.loops--;
    fn.breakables--;
    return r;
  },
};
