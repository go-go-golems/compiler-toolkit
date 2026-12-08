// sjlj.ts — setjmp and longjmp (CTK-011; design: CTK-015's design doc §4.6): methods of FuncLower and of ProgramLower,
// attached in function.ts and program.ts. WebAssembly cannot leave several frames at once, so a longjmp unwinds by
// returning: `__builtin_longjmp(env, v)` (the library's longjmp) stores the target in globals and sets $jtok, the
// target activation's token, which is never 0; every call to a function that may unwind is followed by
// `br $jtok, pad, cont`, and the function's pad returns (giving its frame back), or, in the function whose activation
// the token names, lands: the setjmp's value is set, the stack pointer is restored, and a `switch` on the site jumps to
// the block where the setjmp's statement continues, which takes the setjmp's value as a parameter. Which functions may
// unwind is decided over the whole program (`unwindAnalysis`), so a program that never calls longjmp compiles as if
// none of this existed.

import { fail } from '../diag.ts';
import type { CType } from '../sema/types.ts';
import type { Sym, TExpr, TFunc } from '../sema/tast.ts';
import { SKIP, walk } from '../sema/tast.ts';
import { SymSet } from '../link/link.ts';
import type { ProgramLower } from './program.ts';
import type { FuncLower, Block, Value } from './function.ts';
import { G_JTOK, G_JVAL, G_SP, G_JSP, G_JSITE, JB_TOKEN, JB_SITE, JB_SP } from './layout.ts';

export const unwindMethods = {
  /** a call's callee is a function called directly (else the call is a call_indirect); as FuncLower.call decides */
  isDirect(this: ProgramLower, e: TExpr & { k: 'call' }): boolean {
    return !!e.sym && e.f.k === 'decay' && e.f.e.k === 'var' && this.funcIndex.has(e.sym);
  },

  /** the signature a call_indirect of this call checks, as a key (as FuncLower.call computes it) */
  indirectKey(this: ProgramLower, e: TExpr & { k: 'call' }): string {
    const s = this.sig(e.ft.proto ? e.ft : { ...e.ft, params: e.args.map(a => a.type), proto: true });
    return `${s.params.join(',')}>${s.results.join(',')}`;
  },

  /**
   * the may-unwind analysis, over the whole program (the C library included: qsort's comparator may longjmp): a
   * function may unwind when it has a longjmp (`__builtin_longjmp`, which the library's longjmp is), calls one that
   * may, or makes a call_indirect whose signature is that of an address-taken function that may (a call_indirect of
   * another signature traps before it gets there). After each such call the caller tests the unwinding flag. Also
   * which functions have a setjmp, and the entry points: exported, and neither called nor address-taken here.
   */
  unwindAnalysis(this: ProgramLower, order: TFunc[]): void {
    const info = new Map<Sym, { direct: Sym[]; indirect: string[]; longjmp: boolean }>();
    const called = new SymSet(this.canon);
    for (const f of order) {
      const it = { direct: [] as Sym[], indirect: [] as string[], longjmp: false };
      walk(f.body, e => {
        if (e.k === 'builtin' && e.name === 'longjmp') it.longjmp = true;
        if (e.k === 'builtin' && e.name === 'setjmp') this.sjFuncs.add(f.sym);
        if (e.k === 'call') {
          if (this.isDirect(e)) {
            it.direct.push(this.canon(e.sym!));
            called.add(e.sym!);
          } else it.indirect.push(this.indirectKey(e));
        }
      });
      info.set(this.canon(f.sym), it);
    }
    for (const [s, it] of info) if (it.longjmp) this.unwinds.add(s);
    for (let changed = this.unwinds.size > 0; changed; ) {
      changed = false;
      for (const s of this.unwinds)
        if (this.tabled.has(s)) {
          const t = this.sig(s.type as CType & { k: 'func' });
          this.unwindTypes.add(`${t.params.join(',')}>${t.results.join(',')}`);
        }
      for (const [s, it] of info)
        if (!this.unwinds.has(s) && (it.direct.some(d => this.unwinds.has(d)) || it.indirect.some(k => this.unwindTypes.has(k)))) {
          this.unwinds.add(s);
          changed = true;
        }
    }
    for (const f of order) if (this.exportName(f.sym) && !called.has(f.sym) && !this.tabled.has(f.sym)) this.entries.add(f.sym);
    this.sjlj = this.unwinds.size > 0 || this.sjFuncs.size > 0;
  },
};

export const sjljMethods = {
  /** the unwinding pad (lowered at the end: lowerPad) */
  padBlock(this: FuncLower): Block {
    if (!this.pad) this.pad = this.block('unwind');
    return this.pad;
  },

  /** after a call that may unwind: leave for the pad when an unwinding is under way */
  unwindTest(this: FuncLower): void {
    const cont = this.block('cont');
    this.br(this.globalGet(G_JTOK), this.padBlock(), cont);
    this.b.at(cont);
    this.ssa.seal(cont);
  },

  /**
   * the pad: every call that may unwind branches here when it returns unwinding. In a function without setjmp it
   * returns (unwindAction); in one with setjmp an unwinding to this activation lands at its site (the setjmp's value,
   * the stack pointer of the setjmp's time, the unwinding over), any other one leaves.
   */
  lowerPad(this: FuncLower): void {
    const b = this.b;
    const pad = this.pad!;
    this.ssa.seal(pad);
    b.at(pad);
    b.loc(null);
    if (!this.sj || !this.sjSites.length) {
      this.unwindAction();
      return;
    }
    const land = this.block('land'),
      leave = this.block('leave');
    this.br(this.op('i32.eq', this.globalGet(G_JTOK), this.tok!), land, leave);
    this.b.at(leave);
    this.ssa.seal(leave);
    this.unwindAction();
    this.b.at(land);
    this.ssa.seal(land);
    const jv = this.globalGet(G_JVAL);
    this.globalSet(G_SP, this.globalGet(G_JSP));
    this.globalSet(G_JTOK, this.i32(0));
    const site = this.globalGet(G_JSITE);
    const trap = this.block('badsite');
    b.switch(site, this.sjSites.map((s, k) => [k, s.to(jv)]), trap.to());
    this.ssa.edgesOut();
    b.at(trap);
    this.ssa.seal(trap);
    b.unreachable();
  },

  /**
   * what the pad does when the unwinding is not for this activation: return (any value: the caller does not use it, it
   * tests the flag and leaves too), giving the frame back. An entry point has no caller to return to: the longjmp's
   * target is not active (its function has returned, or the jmp_buf was never set), which the library reports.
   */
  unwindAction(this: FuncLower): void {
    const b = this.b;
    if (!this.m.entries.has(this.f.sym)) {
      this.ret(this.results.length ? this.zero(this.results[0]) : null);
      return;
    }
    this.globalSet(G_JTOK, this.i32(0));
    const lost = this.m.lostSym ? this.m.funcIndex.get(this.m.lostSym) : undefined;
    if (lost !== undefined) b.call({ func: lost, ty: '' });
    b.unreachable();
  },

  /**
   * a statement-level expression (or initializer list) about to be lowered: if it has a setjmp, the setjmp's work
   * (store the activation's token, the site and the stack pointer in the jmp_buf) ends the current block, and the rest
   * of the statement continues in the site's block, whose parameter is the setjmp's value: 0 from here, the longjmp's
   * value from the pad
   */
  sjSplit(this: FuncLower, x: unknown): void {
    if (!this.sj || !x) return;
    const commas: TExpr[] = [];
    const site = findSetjmp(x, commas);
    if (!site) return;
    this.ensureOpen();
    // `(e, setjmp(env))`: e is evaluated before the setjmp, so it runs once, before the split; a longjmp lands after it
    // (MicroPython's nlr_push is `(nlr_push_tail(buf), setjmp(buf->jmpbuf))`, CTK-024)
    for (const c of commas) {
      this.genVoid((c as TExpr & { k: 'comma' }).l);
      this.sjCommas.add(c);
      this.ensureOpen();
    }
    this.at(site.pos, () => {
      const env = this.gen(site.args[0]);
      const k = this.sjSites.length;
      const blk = this.block('setjmp', ['i32']);
      this.sjSites.push(blk);
      this.lateSeal.push(blk);
      this.b['i32.store'](env, this.tok!, { offset: JB_TOKEN, align: 2 });
      this.b['i32.store'](env, this.i32(k), { offset: JB_SITE, align: 2 });
      this.b['i32.store'](env, this.globalGet(G_SP), { offset: JB_SP, align: 2 });
      this.jump(blk, this.i32(0));
      this.b.at(blk);
      this.sjValue = blk.params[0] as Value;
    });
    this.sjSite = site;
  },

  /** __builtin_longjmp(env, v): the target and the value into the globals, then unwind (to this function's pad) */
  longjmp(this: FuncLower, e: TExpr & { k: 'builtin' }): void {
    const env = this.gen(e.args[0]);
    const v = this.gen(e.args[1]);
    const word = (off: number) => this.b['i32.load'](this.r(env), { offset: off, align: 2 });
    this.globalSet(G_JSITE, word(JB_SITE));
    this.globalSet(G_JSP, word(JB_SP));
    // longjmp(env, 0) makes setjmp return 1 (C11 7.13.2.1p4)
    this.globalSet(G_JVAL, this.b.select(this.r(v), this.i32(1), this.r(v)));
    // a jmp_buf no setjmp has filled (token 0) gets a token no activation has: the unwinding reaches the entry point
    const t = word(JB_TOKEN);
    this.globalSet(G_JTOK, this.b.select(t, this.i32(-1), t));
    this.jump(this.padBlock());
  },
};

/**
 * the setjmp of a statement-level expression (or an initializer list), or null. It must be where it can be evaluated
 * before everything else in the statement, since the statement's rest runs again at each return of the setjmp:
 * not in the right operand of `&&` or `||`, not in an arm of `?:`, not in a statement expression; one per statement.
 * It may be the right operand of a comma that could itself come first (`(e, setjmp(env)) == 0`): the comma's left
 * operand is then evaluated before the setjmp, once; those commas go to `commas`, outermost first. (C11 7.13.1.1
 * allows less: the whole controlling expression, compared with a constant, negated, or a whole expression statement;
 * gcc and clang accept the comma, and MicroPython's setjmp-based nlr_push uses it.)
 */
export function findSetjmp(x: unknown, commas: TExpr[] = []): (TExpr & { k: 'builtin' }) | null {
  let found: (TExpr & { k: 'builtin' }) | null = null;
  const visit = (y: unknown, first: boolean): void => {
    if (!y || typeof y !== 'object') return;
    if (Array.isArray(y)) {
      for (const z of y) visit(z, first);
      return;
    }
    const o = y as Record<string, unknown>;
    if (typeof o.k === 'string' && 'type' in o && 'pos' in o) {
      const e = o as unknown as TExpr;
      if (e.k === 'builtin' && e.name === 'setjmp') {
        if (found) fail(e.pos, 'two setjmp calls in one statement are not supported');
        if (!first) fail(e.pos, 'setjmp is not supported here: it must be evaluated before the rest of its statement (C11 7.13.1.1), not after `&&` or `||`, in an arm of `?:` or in a statement expression');
        found = e;
        visit(e.args, false);
        return;
      }
      if (e.k === 'logic') {
        visit(e.l, first);
        visit(e.r, false);
        return;
      }
      if (e.k === 'comma') {
        visit(e.l, first);
        const before = found;
        visit(e.r, first);
        if (!before && found) commas.unshift(e);
        return;
      }
      if (e.k === 'cond') {
        visit(e.c, first);
        visit(e.a, false);
        visit(e.b, false);
        return;
      }
      if (e.k === 'stmtexpr') {
        visit(e.body, false);
        visit(e.last, false);
        return;
      }
    }
    for (const k of Object.keys(o)) if (!SKIP.has(k)) visit(o[k], first);
  };
  visit(x, true);
  return found;
}
