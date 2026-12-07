// stmt.ts — FuncLower's statements (a part of the FuncLower class, attached in function.ts): each statement to
// blocks and jumps. Blocks give back the stack of the variable length arrays declared in them; `if`; loops, rotated
// (the test at the bottom, a copy of it guarding the entry); `switch`, a mid `switch` when dense and compares when
// sparse (`dispatch`); `break`, `continue` and `goto` (a label is a block); `return`; declarations, with a local's
// initializer stored item by item and zero where the items do not cover it. `vlaScopes` refuses a goto or case label
// that would enter a variable length array's scope.

import { fail } from '../diag.ts';
import type { Pos } from '../diag.ts';
import { sizeOf } from '../sema/types.ts';
import type { CType } from '../sema/types.ts';
import type { InitItem, TExpr, TStmt } from '../sema/tast.ts';
import { SKIP } from '../sema/tast.ts';
import type { FuncLower, Value, Block } from './function.ts';
import type { LV } from './memory.ts';
import { G_SP, wt } from './layout.ts';
import { findSetjmp } from './sjlj.ts';

const labelCache = new WeakMap<object, boolean>();
/** whether a statement or expression holds a label or a case label (code after a jump that is reachable again) */
function hasLabels(x: unknown): boolean {
  if (!x || typeof x !== 'object') return false;
  const cached = labelCache.get(x);
  if (cached !== undefined) return cached;
  let r = false;
  if (Array.isArray(x)) r = x.some(hasLabels);
  else {
    const o = x as Record<string, unknown>;
    if ((o.k === 'label' || o.k === 'case') && !('type' in o)) r = true;
    else for (const k of Object.keys(o)) if (!SKIP.has(k) && hasLabels(o[k])) {
      r = true;
      break;
    }
  }
  labelCache.set(x, r);
  return r;
}

/**
 * the variable length arrays in scope at each label of a function body, outermost first (the declarations; their scope
 * is the rest of their block or statement expression). A goto that leaves some gives their stack back; one that would
 * enter one's scope is refused (C11 6.8.6.1p1), as is a case label inside one that its switch is outside (6.8.4.2p2).
 * Walks the tree as stmt_ lowers it: blocks and statement expressions end scopes, a declaration starts one.
 */
export function vlaScopes(body: TStmt): Map<string, TStmt[]> {
  const labels = new Map<string, TStmt[]>();
  const gotos: { name: string; pos: Pos; chain: TStmt[] }[] = [];
  const chain: TStmt[] = [];
  const switches: number[] = [];
  const scope = (items: unknown[], last?: unknown): void => {
    const mark = chain.length;
    for (const x of items) walk(x);
    walk(last);
    chain.length = mark;
  };
  const walk = (x: unknown): void => {
    if (!x || typeof x !== 'object') return;
    if (Array.isArray(x)) {
      for (const y of x) walk(y);
      return;
    }
    const o = x as Record<string, unknown>;
    const stmt = !('type' in o);
    if (stmt && o.k === 'block') return scope(o.items as unknown[]);
    if (o.k === 'stmtexpr') return scope(o.body as unknown[], o.last);
    if (stmt && o.k === 'label') labels.set(o.name as string, [...chain]);
    if (stmt && o.k === 'goto') gotos.push({ name: o.name as string, pos: o.pos as Pos, chain: [...chain] });
    if (stmt && o.k === 'case' && chain.length > switches[switches.length - 1])
      fail(o.pos as Pos, 'cannot jump from switch statement to this case label: it bypasses the declaration of a variable length array');
    if (stmt && o.k === 'switch') {
      walk(o.e);
      switches.push(chain.length);
      walk(o.body);
      switches.pop();
      return;
    }
    for (const k of Object.keys(o)) if (!SKIP.has(k)) walk(o[k]);
    if (stmt && o.k === 'decl' && o.vlaSize) chain.push(o as unknown as TStmt);
  };
  walk(body);
  for (const g of gotos) {
    const there = labels.get(g.name) ?? [];
    if (there.length > g.chain.length || there.some((d, i) => g.chain[i] !== d))
      fail(g.pos, 'cannot jump from this goto statement to its label: it bypasses the declaration of a variable length array');
  }
  return labels;
}

export const stmtMethods = {
  // ------------------------------------------------------------------ initializers
  /** initialize an object in memory at base+off: zero it, then store each item */
  initObject(this: FuncLower, t: CType, base: Value, off: number, items: InitItem[]): void {
    const size = sizeOf(t);
    const whole = items.length === 1 && items[0].offset === 0 && (items[0].type.k === 'struct' ? sizeOf(items[0].type) === size : false);
    if ((t.k === 'struct' || t.k === 'array') && !whole && !coversAll(t, items))
      this.b['memory.fill'](this.addrOf({ k: 'mem', base, offset: off, type: t, bits: null }), this.i32(0), this.i32(size));
    for (const it of items) this.initItem(base, off, it);
  },

  initItem(this: FuncLower, base: Value, off: number, it: InitItem): void {
    this.at(it.e.pos, () => {
      this.ensureOpen();
      const o = off + it.offset;
      const lv: LV & { k: 'mem' } = { k: 'mem', base, offset: o, type: it.type, bits: it.bits };
      if (it.e.k === 'str' && it.type.k === 'array') {
        const lit = it.e.lit;
        const n = Math.min(it.type.n ?? lit.units.length, lit.units.length) * lit.size;
        return this.copy(this.addrOf(lv), this.strAddr(lit), n);
      }
      if (it.type.k === 'struct') {
        const v = this.gen(it.e);
        return this.copy(this.addrOf(lv), v, sizeOf(it.type));
      }
      this.store(lv, this.gen(it.e));
    });
  },

  // ------------------------------------------------------------------ statements
  stmt(this: FuncLower, s: TStmt): void {
    // code after a jump that no label makes reachable again is not lowered
    if (!this.open && !hasLabels(s)) return;
    this.at(s.pos, () => this.stmt_(s));
  },

  stmt_(this: FuncLower, s: TStmt): void {
    switch (s.k) {
      case 'block': {
        // a block that declares a variable length array gives the stack back where it ends
        const mark = this.vla.length;
        for (const x of s.items) this.stmt(x);
        this.endVlaScope(mark);
        return;
      }
      case 'expr':
        this.ensureOpen();
        this.sjSplit(s.e);
        return this.genVoid(s.e);
      case 'empty':
        return;
      case 'decl':
        this.ensureOpen();
        this.sjSplit(s.init);
        return this.decl(s);
      case 'if': {
        this.ensureOpen();
        this.sjSplit(s.cond);
        const then = this.block('then'),
          join = this.block('join');
        const els = s.else ? this.block('else') : join;
        this.condBranch(s.cond, then, els);
        this.ssa.seal(then);
        this.b.at(then);
        this.stmt(s.then);
        if (s.else) {
          if (this.open) this.jump(join);
          this.ssa.seal(els);
          this.b.at(els);
          this.stmt(s.else);
        }
        return this.enterSealed(join);
      }
      case 'while':
      case 'for':
      case 'do':
        return this.loop(s);
      case 'switch':
        return this.switch_(s);
      case 'case':
        this.enter(this.caseBlocks.get(s.label.id)!);
        return this.stmt(s.body);
      case 'label':
        this.enter(this.labelBlock(s.name));
        return this.stmt(s.body);
      case 'goto': {
        // the arrays in scope here and not at the label (vlaScopes refused a jump into a scope) give their stack back
        const there = this.labelVla.get(s.name) ?? [];
        const k = this.vla.findIndex(v => !there.includes(v.decl));
        if (this.open && k >= 0) this.globalSet(G_SP, this.vla[k].sp);
        if (this.open) this.jump(this.labelBlock(s.name));
        return;
      }
      case 'break': {
        const j = this.jumps[this.jumps.length - 1];
        if (this.open && this.vla.length > j.vla) this.globalSet(G_SP, this.vla[j.vla].sp);
        if (this.open) this.jump(j.brk);
        return;
      }
      case 'continue': {
        for (let k = this.jumps.length - 1; k >= 0; k--)
          if (this.jumps[k].cont) {
            if (this.open && this.vla.length > this.jumps[k].vla) this.globalSet(G_SP, this.vla[this.jumps[k].vla].sp);
            if (this.open) this.jump(this.jumps[k].cont!);
            return;
          }
        return fail(s.pos, "internal: 'continue' outside a loop");
      }
      case 'return':
        this.ensureOpen();
        this.sjSplit(s.e);
        return this.returnStmt(s.e);
    }
  },

  returnStmt(this: FuncLower, e: TExpr | null): void {
    if (!e) return this.ret(null);
    const ft = this.f.sym.type as CType & { k: 'func' };
    if (ft.ret.k === 'struct') {
      const v = this.gen(e);
      this.copy(this.sretPtr!, v, sizeOf(ft.ret));
      return this.ret(null);
    }
    if (e.type.k === 'void') {
      this.genVoid(e);
      this.ensureOpen();
      return this.ret(null);
    }
    const v = this.gen(e);
    this.ensureOpen();
    this.ret(this.coerce(this.r(v), this.results[0]));
  },

  decl(this: FuncLower, s: TStmt & { k: 'decl' }): void {
    const sym = s.sym;
    const st = this.storage.get(sym);
    if (s.vlaSize && st?.k === 'var') {
      // allocated below the stack pointer as alloca does; the end of its scope (the enclosing block's, a jump out of
      // it, the function's return) gives the stack back to where it was before
      this.ensureOpen();
      const size = this.r(this.gen(s.vlaSize));
      const before = this.globalGet(G_SP);
      this.vla.push({ decl: s, sp: before });
      const sp = this.op('i32.and', this.op('i32.sub', before, this.op('i32.add', size, this.i32(47))), this.i32(-16));
      this.globalSet(G_SP, sp);
      this.writeVar(st.x, this.ptrAdd(sp, this.i32(16), true));
      return;
    }
    if (!s.init) {
      // C11 6.2.4p6: without an initializer the value "becomes indeterminate each time the declaration is reached". A
      // variable in SSA gets a zero there; otherwise a read on a path that never assigned it would find the value of
      // the loop's previous iteration, and the variable would become a parameter of every loop head around it
      if (st?.k === 'var') {
        this.ensureOpen();
        this.writeVar(st.x, this.zero(wt(sym.type)));
      }
      return;
    }
    if (!st) return fail(s.pos, `internal: no storage for '${sym.name}'`);
    if (st.k === 'var') {
      const it = s.init[0];
      this.writeVar(st.x, it ? this.r(this.gen(it.e)) : this.zero(wt(sym.type)));
      return;
    }
    if (sym.type.k !== 'struct' && sym.type.k !== 'array' && s.init.length === 1 && !s.init[0].bits)
      return this.storeNode(sym.type, st.base, st.offset, this.gen(s.init[0].e));
    this.initObject(sym.type, st.base, st.offset, s.init);
  },

  /**
   * while (cond) body; for (init; cond; step) body; do body while (cond) — rotated: the body is the loop's header, the
   * test is at the bottom, and a copy of it guards the entry. A condition with a setjmp or a label is not copied: its
   * loop tests at the top.
   */
  loop(this: FuncLower, s: TStmt & { k: 'while' | 'for' | 'do' }): void {
    this.ensureOpen();
    if (s.k === 'for' && s.init) this.stmt(s.init);
    const cond = s.cond;
    const body = this.block('loop'),
      cont = this.block('cont'),
      exit = this.block('exit');
    const rotate = s.k !== 'do' && cond !== null && !(this.sj && findSetjmp(cond)) && !hasLabels(cond);
    let head: Block | null = null;
    if (s.k === 'do' || !cond) this.enter(body);
    else if (rotate) {
      this.condBranch(cond, body, exit);
      this.b.at(body);
    } else {
      head = this.block('head');
      this.enter(head);
      this.sjSplit(cond);
      this.condBranch(cond, body, exit);
      this.ssa.seal(body);
      this.b.at(body);
    }
    this.jumps.push({ brk: exit, cont, vla: this.vla.length });
    this.stmt(s.body);
    this.jumps.pop();
    this.enterSealed(cont);
    if (s.k === 'for' && s.step) {
      this.sjSplit(s.step);
      this.genVoid(s.step);
    }
    if (s.k === 'do') {
      this.sjSplit(cond);
      this.condBranch(cond!, body, exit);
    } else if (!cond) {
      if (this.open) this.jump(body);
    } else if (rotate) this.condBranch(cond, body, exit);
    else if (this.open) this.jump(head!);
    if (head) this.ssa.seal(head);
    else this.ssa.seal(body);
    this.b.at(exit);
    this.ssa.seal(exit);
  },

  switch_(this: FuncLower, s: TStmt & { k: 'switch' }): void {
    this.ensureOpen();
    this.sjSplit(s.e);
    const v = this.gen(s.e);
    const wide = wt(s.e.type) === 'i64';
    const exit = this.block('swexit');
    let dflt = exit;
    const cases: { lo: bigint; hi: bigint; to: Block }[] = [];
    const blocks: Block[] = [];
    for (const c of s.cases) {
      const blk = this.block(c.isDefault ? 'default' : 'case');
      this.caseBlocks.set(c.id, blk);
      blocks.push(blk);
      if (c.isDefault) dflt = blk;
      else cases.push({ lo: c.lo, hi: c.hi, to: blk });
    }
    this.ensureOpen();
    this.dispatch(this.r(v), wide, cases, dflt);
    this.jumps.push({ brk: exit, cont: null, vla: this.vla.length });
    this.stmt(s.body);
    this.jumps.pop();
    for (const blk of blocks) this.ssa.seal(blk);
    this.enterSealed(exit);
  },

  /**
   * a switch's dispatch: a dense i32 switch as a mid `switch` over its values minus the smallest (a jump table: at
   * least 4 cases, a range of at most 4096 values and at most 3 per case value plus 4), else a chain of compares
   */
  dispatch(this: FuncLower, v: Value, wide: boolean, cases: { lo: bigint; hi: bigint; to: Block }[], dflt: Block): void {
    const b = this.b;
    let n = 0;
    let min = 0n,
      max = 0n;
    for (const c of cases) {
      n += Number(c.hi - c.lo) + 1;
      if (c === cases[0] || c.lo < min) min = c.lo;
      if (c === cases[0] || c.hi > max) max = c.hi;
    }
    const range = Number(max - min) + 1;
    if (!wide && cases.length >= 4 && n <= 4096 && range <= 4096 && range <= 3 * n + 4) {
      const targets: Block[] = new Array(range).fill(dflt);
      for (const c of cases) for (let x = c.lo; x <= c.hi; x++) targets[Number(x - min)] = c.to;
      const idx = min === 0n ? v : this.op('i32.sub', v, this.i32(Number(BigInt.asIntN(32, min))));
      b.switch(idx, targets.map((t, k) => [k, t.to()]), dflt.to());
      this.ssa.edgesOut();
      return;
    }
    const w = wide ? 'i64' : 'i32';
    const k = (x: bigint) => (wide ? this.i64(x) : this.i32(Number(BigInt.asIntN(32, x))));
    for (const c of cases) {
      const test = c.lo === c.hi ? this.op(`${w}.eq`, v, k(c.lo)) : this.op(`${w}.le_u`, this.op(`${w}.sub`, v, k(c.lo)), k(c.hi - c.lo));
      const next = this.block('next');
      this.br(test, c.to, next);
      this.ssa.seal(next);
      b.at(next);
    }
    this.jump(dflt);
  },
};

/** do the items write every byte of the object? (then it needs no zeroing first) */
function coversAll(t: CType, items: InitItem[]): boolean {
  const size = sizeOf(t);
  if (size > 256) return false;
  const seen = new Uint8Array(size);
  for (const it of items) {
    if (it.bits) return false;
    const n = sizeOf(it.type);
    if (it.e.k === 'str' && it.type.k === 'array' && (it.type.n ?? 0) > it.e.lit.units.length) return false;
    for (let i = 0; i < n; i++) seen[it.offset + i] = 1;
  }
  return seen.every(x => x === 1);
}
