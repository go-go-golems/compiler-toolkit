// lower.ts — rtq's lowering (the rtq document §8, "The lowering"): the checked tree to calls on the library (lib.ts),
// which builds mid. Each builtin becomes one `RuntimeModule.define`; the lowering does not optimize, mid's optimizer
// runs on the module afterwards.
//
//   a builtin                 a mid function; its parameters are mid parameters in order
//   a macro call              the macro's body lowered in place: its parameters bound to the argument values, its labels
//                             to the caller's labels, every `return` a jump to a label that continues the caller
//   an extern macro call      its binding in externs.ts, given the Rt, the arguments and the labels
//   `X otherwise L`           L's label passed as X's label
//   `X otherwise goto L(…)`   a fresh label passed as X's label, whose block jumps to L (or returns, for `return`)
//   typeswitch                one test per case, from the checker: the low bit for Smi, its negation for heap
//                             objects, a map compare for a class with a fixed map; the last case none
//   try … label L(…)          a label per L, with a parameter per value; the label bodies after the try body
//   let                       an SSA variable (mid's SsaBuilder, given Rt's labels with adopt); const and parameters are
//                             values
//   if, while                 labels and branches; a loop's header is an open label, sealed after the back edge
//   deferred                  the region's labels marked cold (mid's COLD): laid out last, not counted by the inliner
//
// Before each statement the lowering sets `b.loc` to the statement's position and text, so `trace()` on any mid value
// of a builtin names the rtq line it came from, through macros as well.

import { tk } from '@go-go-golems/compiler-toolkit';
import type { AnyValue } from '@go-go-golems/compiler-toolkit';
import { where } from './ast.ts';
import type { CallExpr, CallableDecl, Expr, IndexExpr, NewExpr, Pos, Stmt } from './ast.ts';
import type { Callable, TypeTest } from './check.ts';
import { ABORT } from './globals.ts';
import { check } from './bindings.ts';
import type { CheckedRuntime } from './bindings.ts';
import { tagged, writeBarrier } from './gc.ts';
import { SsaBuilder } from '@go-go-golems/ctk-mid';
import type { Label } from '@go-go-golems/ctk-mid';
import type { Rt } from './lib.ts';
import type { RuntimeModule } from './module.ts';
import { parse } from './syntax.ts';
import { NARROW, layout, midType, objectSize, show } from './types.ts';
import type { ClassType, Type } from './types.ts';

type V = AnyValue;
type Binding = { kind: 'value'; v: V } | { kind: 'var'; x: number };

class Env<T> {
  declare map: Map<string, T>;
  declare parent: Env<T> | null;
  constructor(parent: Env<T> | null) {
    this.map = new Map();
    this.parent = parent;
  }
  get(name: string): T {
    const v = this.map.get(name) ?? this.parent?.get(name);
    if (v === undefined) throw new Error(`rtq lowering: ${name} is not bound (the checker should have said so)`);
    return v;
  }
}

/** one callable being lowered: a builtin, or a macro copied into its caller */
interface Frame {
  callable: Callable;
  env: Env<Binding>;
  labels: Env<Label>;
  loops: { header: Label; exit: Label }[];
  /** what `return` does: a builtin returns, a macro jumps to the label that continues its caller */
  ret: (v: V | null) => void;
  /** the position and text of the statement being lowered */
  loc: [string, string];
  /** where a JavaScript exception thrown by a call goes: a catch clause's label, or the builtin's propagation (made
   * when first needed) */
  handler: () => Label;
}

class Lowering {
  declare rt: Rt;
  declare ssa: SsaBuilder;
  declare c: CheckedRuntime;
  constructor(rt: Rt, c: CheckedRuntime) {
    this.rt = rt;
    this.c = c;
    this.ssa = new SsaBuilder(rt.b, []);
    rt.ssa = this.ssa;
  }
  get b(): Record<string, (...a: unknown[]) => V> {
    return this.rt.b as Record<string, (...a: unknown[]) => V>;
  }
  text(p: Pos): string {
    const src = this.c.files.find(f => f.file === p.file)?.source ?? '';
    const t = src.slice(p.start, p.end);
    const line = t.split('\n')[0].trim();
    return line.length > 100 ? `${line.slice(0, 97)}…` : line;
  }
  mid(t: Type): string | null {
    return midType(t, this.rt.tagging);
  }

  // ---------------------------------------------------------------- callables
  builtin(c: Callable, params: V[]): void {
    const env = new Env<Binding>(null);
    // a tagged parameter is a root for the collector's root pass (gc.ts)
    c.params.forEach((p, k) => env.map.set(p.name!, { kind: 'value', v: p.type.kind === 'tagged' ? tagged(params[k]) : params[k] }));
    // a builtin that may throw propagates by returning: the exception sentinel when its result is tagged, any value
    // otherwise (its caller then tests pending_exception), design-doc/01 §5.7.1
    let propagate: Label | null = null;
    const handler = () => {
      if (!propagate) this.rt.markCold((propagate = this.rt.label('propagate')));
      return propagate;
    };
    const frame: Frame = { callable: c, env, labels: new Env(null), loops: [], ret: v => (v ? this.rt.ret(v) : this.rt.ret()), loc: ['', ''], handler };
    if (this.stmt((c.decl as CallableDecl).body!, frame)) this.rt.ret();
    if (propagate) {
      this.rt.bind(propagate);
      const m = this.mid(c.result);
      if (c.result.kind === 'tagged') this.rt.ret(this.rt.root('exception'));
      else if (m === null) this.rt.ret();
      else this.rt.ret(m === 'f64' ? this.rt.float64(0) : m === 'i64' ? this.b['i64.const'](0n) : this.rt.int32(0));
    }
    this.rt.b.loc(null);
  }

  /** a macro's body in place: the value it returns (null for void), building on in the block after it */
  inline(c: Callable, args: V[], labels: Label[], caller: Frame): V | null {
    const env = new Env<Binding>(null);
    c.params.forEach((p, k) => env.map.set(p.name!, { kind: 'value', v: args[k] }));
    const lenv = new Env<Label>(null);
    c.labels.forEach((l, k) => lenv.map.set(l.name, labels[k]));
    const m = this.mid(c.result);
    const done = this.rt.label(`${c.name}_return`, m ? [m as never] : []);
    const frame: Frame = { callable: c, env, labels: lenv, loops: [], ret: v => this.rt.goto(done, ...(v ? [v] : [])), loc: caller.loc, handler: caller.handler };
    if (this.stmt((c.decl as CallableDecl).body!, frame)) frame.ret(null);
    const [r] = this.rt.bind(done);
    this.rt.b.loc(...caller.loc);
    return r ?? null;
  }

  // ---------------------------------------------------------------- statements
  /** lower a statement: whether building goes on after it (its block is not ended) */
  stmt(s: Stmt, f: Frame): boolean {
    const rt = this.rt;
    if (s.kind !== 'block') {
      f.loc = [where(s.pos), this.text(s.pos)];
      rt.b.loc(...f.loc);
    }
    switch (s.kind) {
      case 'block': {
        const inner = { ...f, env: new Env(f.env) };
        for (const t of s.stmts) if (!this.stmt(t, inner)) return false;
        return true;
      }
      case 'let': {
        const v = this.expr(s.init, f);
        if (s.mutable) {
          const x = this.ssa.addVar(this.mid(this.c.bindings.get(s)!) as never);
          this.ssa.writeVar(x, rt.b.current, v);
          f.env.map.set(s.name, { kind: 'var', x });
        } else f.env.map.set(s.name, { kind: 'value', v });
        return true;
      }
      case 'assign': {
        const t = s.target;
        if (t.kind === 'name') {
          const v = this.expr(s.value, f);
          const binding = f.env.get(t.name);
          if (binding.kind !== 'var') throw new Error(`rtq lowering: ${t.name} is not a variable`);
          this.ssa.writeVar(binding.x, rt.b.current, v);
        } else if (t.kind === 'field') {
          const cls = this.c.fields.get(t)!;
          const o = this.expr(t.object, f);
          const v = this.expr(s.value, f);
          const type = this.type(t, true);
          const at = rt.at(o, layout(cls, rt.tagging).offsets.get(t.name)!);
          rt.store(at, this.memType(type), v);
          // a tagged field of an object that may be in the image: the collector's write barrier (gc.ts)
          if (type.kind === 'tagged') writeBarrier(rt, at);
        } else {
          // the value first: it may allocate, and an element's address is an untagged pointer into the object, which
          // a collection would leave pointing into the old copy (the root pass rejects one live across a call)
          const v = this.expr(s.value, f);
          const where = this.element(t, f);
          rt.store(where.at, where.type, v);
          if (where.tagged) writeBarrier(rt, where.at);
        }
        return true;
      }
      case 'if': {
        const c = this.expr(s.cond, f);
        const then = rt.label('then');
        const els = s.else ? rt.label('else') : null;
        let join: Label | null = s.else ? null : rt.label('endif');
        const toJoin = () => rt.goto((join ??= rt.label('endif')));
        rt.branch(c, then, els ?? join!);
        rt.bind(then);
        if (s.deferred) rt.markCold(then);
        const thenFalls = s.deferred ? rt.cold(() => this.stmt(s.then, { ...f, env: new Env(f.env) })) : this.stmt(s.then, { ...f, env: new Env(f.env) });
        if (thenFalls) toJoin();
        if (els) {
          rt.bind(els);
          if (this.stmt(s.else!, { ...f, env: new Env(f.env) })) toJoin();
        }
        if (!join) return false;
        rt.bind(join);
        return true;
      }
      case 'while': {
        const header = rt.label('while', [], true);
        rt.goto(header);
        rt.bind(header);
        const c = this.expr(s.cond, f);
        const body = rt.label('loop');
        const exit = rt.label('endwhile');
        rt.branch(c, body, exit);
        rt.bind(body);
        if (this.stmt(s.body, { ...f, env: new Env(f.env), loops: [...f.loops, { header, exit }] })) rt.goto(header);
        rt.seal(header);
        rt.bind(exit);
        if (this.c.forever.has(s)) {
          rt.b.unreachable();
          return false;
        }
        return true;
      }
      case 'return':
        f.ret(s.value ? this.expr(s.value, f) : null);
        return false;
      case 'goto':
        rt.goto(f.labels.get(s.label), ...s.args.map(a => this.expr(a, f)));
        return false;
      case 'try': {
        const labels = s.labels.map(l => rt.label(l.name, this.c.labelTypes.get(l)!.map(t => this.mid(t)) as never));
        const lenv = new Env<Label>(f.labels);
        s.labels.forEach((l, k) => lenv.map.set(l.name, labels[k]));
        let join: Label | null = null;
        const caught = s.catch ? rt.label('catch') : null;
        if (caught) rt.markCold(caught);
        if (this.stmt(s.body, { ...f, labels: lenv, handler: caught ? () => caught : f.handler })) rt.goto((join ??= rt.label('endtry')));
        if (s.catch && caught) {
          rt.bind(caught);
          const env = new Env<Binding>(f.env);
          env.map.set(s.catch.name, { kind: 'value', v: tagged(rt.takePending()) });
          if (rt.cold(() => this.stmt(s.catch!.body, { ...f, env }))) rt.goto((join ??= rt.label('endtry')));
        }
        s.labels.forEach((l, k) => {
          const ps = rt.bind(labels[k]);
          const env = new Env<Binding>(f.env);
          l.params.forEach((p, i) => env.map.set(p.name!, { kind: 'value', v: ps[i] }));
          if (l.deferred) rt.markCold(labels[k]);
          const falls = l.deferred ? rt.cold(() => this.stmt(l.body, { ...f, env })) : this.stmt(l.body, { ...f, env });
          if (falls) rt.goto((join ??= rt.label('endtry')));
        });
        if (!join) return false;
        rt.bind(join);
        return true;
      }
      case 'typeswitch': {
        const v = this.expr(s.subject, f);
        const subject = this.text(s.subject.pos);
        let join: Label | null = null;
        for (const c of s.cases) {
          const test = this.c.tests.get(c)!;
          if (test !== null) {
            const type = this.text(c.type.pos).replace(/\W+/g, '_');
            const match = rt.label(`${subject}_${type}`);
            const next = rt.label(`${subject}_not_${type}`);
            if (test === 'smi') rt.branch(rt.isSmi(v), match, next);
            else if (test === 'heap-object') rt.branch(rt.isSmi(v), next, match);
            else {
              // a map test: the tag first when a Smi can get here (a Smi has no map to load)
              if (test.smi) {
                const heap = rt.label(`${subject}_heap`);
                rt.branch(rt.isSmi(v), next, heap);
                rt.bind(heap);
              }
              if ('map' in test) rt.branch(rt.hasMap(v, test.map), match, next);
              else rt.branch(rt.inRange(this.instanceType(v), test.range[0], test.range[1]), match, next);
            }
            rt.bind(match);
            if (this.caseBody(c.name, c.body, v, f)) rt.goto((join ??= rt.label('endtypeswitch')));
            rt.bind(next);
          } else if (this.caseBody(c.name, c.body, v, f)) rt.goto((join ??= rt.label('endtypeswitch')));
        }
        if (!join) return false;
        rt.bind(join);
        return true;
      }
      case 'break':
      case 'continue': {
        const loop = f.loops[f.loops.length - 1];
        rt.goto(s.kind === 'break' ? loop.exit : loop.header);
        return false;
      }
      case 'expr': {
        const callee = s.expr.kind === 'call' ? this.c.callees.get(s.expr) : undefined;
        this.expr(s.expr, f);
        if (callee && callee.result.kind === 'machine' && callee.result.name === 'never') {
          // a call that never returns normally: it threw (the lowering already went to the handler), or it trapped
          // (an inlined macro's return block has no edge into it then: it ends with unreachable too)
          if (!this.c.throws.has(callee.name) || callee.kind === 'macro') rt.b.unreachable();
          return false;
        }
        return true;
      }
    }
  }

  caseBody(name: string | null, body: Stmt, v: V, f: Frame): boolean {
    const env = new Env<Binding>(f.env);
    if (name !== null) env.map.set(name, { kind: 'value', v });
    return this.stmt(body, { ...f, env });
  }

  // ---------------------------------------------------------------- heap objects
  /** the type of an expression; a field of a narrow type as stored (`stored`) or as loaded (an int32) */
  type(e: Expr, stored: boolean): Type;
  type(e: Expr): Type;
  type(e: Expr, stored = false): Type {
    if (stored && e.kind === 'field') {
      const cls = this.c.fields.get(e)!;
      for (let k: ClassType | null = cls; k; k = k.parent) {
        const fld = k.fields.find(x => x.name === e.name);
        if (fld) return fld.type;
      }
    }
    return this.c.typeOf.get(e)!;
  }
  /** how a value of type t is held in memory */
  memType(t: Type): 'i32' | 'i64' | 'f64' | 'u8' | 'u16' {
    if (t.kind === 'machine' && NARROW.has(t.name)) return t.name === 'uint8' ? 'u8' : 'u16';
    return this.mid(t) as 'i32' | 'i64' | 'f64';
  }
  /** an element of an indexed field: where it is and how it is held */
  element(e: IndexExpr, f: Frame): { at: { addr: V; offset: number }; type: 'i32' | 'i64' | 'f64' | 'u8' | 'u16'; tagged: boolean } {
    const cls = this.c.indexes.get(e)!;
    const l = layout(cls, this.rt.tagging);
    const o = this.expr(e.field.object, f);
    const i = this.expr(e.index, f);
    return { at: this.rt.element(o, l.indexed!.offset, i, l.indexed!.elementSize), type: this.memType(l.indexed!.type), tagged: l.indexed!.type.kind === 'tagged' };
  }
  instanceType(v: V): V {
    const map = this.c.classes.get('Map')!;
    return this.rt.instanceType(v, layout(map, this.rt.tagging).offsets.get('instanceType')!);
  }
  /** a new object: allocated, its map and fields stored (an indexed field's elements are not) */
  newObject(e: NewExpr, f: Frame): V {
    const rt = this.rt;
    const b = this.b;
    const cls = this.c.news.get(e)!;
    const l = layout(cls, rt.tagging);
    const values = new Map(e.inits.map(i => [i.name, this.expr(i.value, f)]));
    let size: V;
    if (l.indexed) {
      const n = values.get(l.indexed.length)!;
      const bytes = b['i32.add'](rt.int32(l.size + 7), l.indexed.elementSize === 1 ? n : b['i32.shl'](n, rt.int32(Math.log2(l.indexed.elementSize))));
      size = b['i32.and'](bytes, rt.int32(-8));
    } else size = rt.int32(objectSize(l));
    const at = rt.allocate(size);
    const o = rt.tagPointer(at);
    rt.store(rt.at(o, 0), rt.module.tagged, values.get('map') ?? rt.taggedConst(this.c.catalog.maps.get(cls.name)!));
    for (const k of [cls, ...ancestors(cls)])
      for (const fld of k.fields) if (fld.name !== 'map') rt.store(rt.at(o, l.offsets.get(fld.name)!), this.memType(fld.type), values.get(fld.name)!);
    // Tagged elements start as Smi zero. A collection can visit them before the caller overwrites the reused bytes.
    if (l.indexed && l.indexed.type.kind === 'tagged') {
      const n = values.get(l.indexed.length)!;
      b['memory.fill'](b['i32.add'](at, rt.int32(l.indexed.offset)), rt.int32(0), b['i32.shl'](n, rt.int32(Math.log2(l.indexed.elementSize))));
    }
    return o;
  }
  /** 1 when v (of type `test`'s source) passes a type test */
  typeTest(v: V, test: TypeTest): V {
    const rt = this.rt;
    const heap = (): V => {
      if (test.heap === 'all') return rt.int32(1);
      if (test.heap === 'none') return rt.int32(0);
      if ('map' in test.heap) return rt.hasMap(v, test.heap.map);
      return rt.inRange(this.instanceType(v), test.heap.range[0], test.heap.range[1]);
    };
    if (!test.mayBeSmi) return heap();
    const done = rt.label('is', ['i32']);
    const smi = rt.label('is_smi');
    const obj = rt.label('is_heap');
    rt.branch(rt.isSmi(v), smi, obj);
    rt.bind(smi);
    rt.goto(done, rt.int32(test.acceptSmi ? 1 : 0));
    rt.bind(obj);
    rt.goto(done, heap());
    return rt.bind(done)[0];
  }

  // ---------------------------------------------------------------- expressions
  /** an expression's value; one of a tagged type is marked as a root for the collector's root pass (gc.ts) */
  expr(e: Expr, f: Frame): V {
    const v = this.value(e, f);
    return this.c.typeOf.get(e)?.kind === 'tagged' ? tagged(v) : v;
  }
  value(e: Expr, f: Frame): V {
    const rt = this.rt;
    const lit = this.c.literals.get(e);
    if (lit !== undefined) return this.constant(lit, this.type(e));
    switch (e.kind) {
      case 'number':
        throw new Error(`rtq lowering: a literal the checker gave no value: ${e.text}`);
      case 'bool':
        return rt.int32(e.value ? 1 : 0);
      case 'name': {
        const binding = f.env.get(e.name);
        return binding.kind === 'value' ? this.ssa.resolve(binding.v) : this.ssa.readVar(binding.x, rt.b.current);
      }
      case 'field': {
        const cls = this.c.fields.get(e)!;
        const o = this.expr(e.object, f);
        const offset = layout(cls, rt.tagging).offsets.get(e.name)!;
        return rt.load(rt.at(o, offset), this.memType(this.type(e, true)));
      }
      case 'index': {
        const where = this.element(e, f);
        return rt.load(where.at, where.type);
      }
      case 'new':
        return this.newObject(e, f);
      case 'string': {
        // a module of builtins alone (the probes, CTK-JS-002's mixed mode) has no image: a string constant there aborts,
        // and only the paths of strings, which the number world never takes, reach one
        const image = rt.module.image;
        return image ? rt.taggedConst(image.string(e.value)) : rt.withoutImage();
      }
      case 'unary': {
        const x = this.expr(e.operand, f);
        const b = this.b;
        switch (this.c.ops.get(e)!) {
          case 'i32.eqz':
            return b['i32.eqz'](x);
          case 'i32.neg':
            return b['i32.sub'](rt.int32(0), x);
          case 'i64.neg':
            return b['i64.sub'](b['i64.const'](0n), x);
          case 'f64.neg':
            return b['f64.neg'](x);
          case 'i32.not':
            return b['i32.xor'](x, rt.int32(-1));
          default:
            return b['i64.xor'](x, b['i64.const'](-1n));
        }
      }
      case 'binary': {
        const op = this.c.ops.get(e)!;
        if (op === '&&' || op === '||') return this.shortCircuit(op, e.left, e.right, f);
        const l = this.expr(e.left, f);
        const r = this.expr(e.right, f);
        if (op === 'tagged.eq' || op === 'tagged.ne') return rt.compareTagged(op === 'tagged.eq' ? 'eq' : 'ne', l, r);
        return this.b[op](l, r);
      }
      case 'call':
        return this.call(e, f);
    }
  }

  constant(value: number | bigint, t: Type): V {
    const rt = this.rt;
    if (t.kind === 'tagged') return rt.taggedConst(Number(value) * 2 ** rt.tagging.smiShift);
    if (t.name === 'float64') return rt.float64(Number(value));
    if (t.name === 'int64' || t.name === 'uint64') return this.b['i64.const'](BigInt(value));
    return rt.int32(Number(value));
  }

  /** a && b, a || b: the right operand only when the left does not decide */
  shortCircuit(op: '&&' | '||', left: Expr, right: Expr, f: Frame): V {
    const rt = this.rt;
    const l = this.expr(left, f);
    const rhs = rt.label(op === '&&' ? 'and' : 'or');
    const decided = rt.label(op === '&&' ? 'and_false' : 'or_true');
    const join = rt.label(op === '&&' ? 'endand' : 'endor', ['i32']);
    if (op === '&&') rt.branch(l, rhs, decided);
    else rt.branch(l, decided, rhs);
    rt.bind(decided);
    rt.goto(join, rt.int32(op === '&&' ? 0 : 1));
    rt.bind(rhs);
    rt.goto(join, this.expr(right, f));
    return rt.bind(join)[0];
  }

  /** UnsafeCast (a test under TK_CHECKS that traps), Cast (a test that leaves for its otherwise), Is (the test's bit) */
  intrinsic(e: CallExpr, f: Frame): V {
    const rt = this.rt;
    const x = this.c.intrinsics.get(e)!;
    const v = this.expr(e.args[0], f);
    if (x.kind === 'Is') return this.typeTest(v, x.test);
    if (x.kind === 'UnsafeCast') {
      if (tk.checks() && x.test.heap !== 'all') {
        const bad = rt.label('bad_cast');
        rt.markCold(bad);
        rt.branchOut(this.b['i32.eqz'](this.typeTest(v, x.test)), bad);
        const here = rt.b.current;
        rt.bind(bad);
        rt.abort(ABORT.internal);
        rt.b.at(here);
      }
      return v;
    }
    const o = e.otherwise!;
    const fail = rt.label('cast_failed');
    rt.branchOut(this.b['i32.eqz'](this.typeTest(v, x.test)), fail);
    const here = rt.b.current;
    rt.bind(fail);
    if (o.kind === 'label') rt.goto(f.labels.get(o.label));
    else if (o.kind === 'goto') rt.goto(f.labels.get(o.label), ...o.args.map(a => this.expr(a, f)));
    else f.ret(o.value ? this.expr(o.value, f) : null);
    rt.b.at(here);
    return v;
  }

  /** after a call of a callable that may throw: to the handler when it threw (the sentinel for a tagged result, a
   * pending exception otherwise; always, for a callable that never returns) */
  afterThrowing(c: Callable, v: V | null, f: Frame): void {
    const rt = this.rt;
    if (c.result.kind === 'machine' && c.result.name === 'never') {
      rt.goto(f.handler());
      return;
    }
    const threw = c.result.kind === 'tagged' && v ? rt.compareTagged('eq', v, rt.root('exception')) : rt.hasPending();
    rt.branchOut(threw, f.handler());
  }

  call(e: CallExpr, f: Frame): V {
    const rt = this.rt;
    if (this.c.intrinsics.has(e)) return this.intrinsic(e, f);
    const c = this.c.callees.get(e)!;
    const args = e.args.map(a => this.expr(a, f));
    const labels: Label[] = [];
    let elsewhere: (() => void) | null = null;
    const o = e.otherwise;
    if (o && o.kind === 'label') labels.push(f.labels.get(o.label));
    else if (o) {
      const fresh = rt.label(`${c.name}_${c.labels[0].name}`);
      labels.push(fresh);
      elsewhere = () => {
        const here = rt.b.current;
        rt.bind(fresh);
        rt.b.loc(where(o.pos), this.text(o.pos));
        if (o.kind === 'goto') rt.goto(f.labels.get(o.label), ...o.args.map(a => this.expr(a, f)));
        else f.ret(o.value ? this.expr(o.value, f) : null);
        rt.b.at(here);
        rt.b.loc(...f.loc);
      };
    }
    let v: V | null;
    if (c.kind === 'extern') {
      v = this.c.catalog.externs.get(c.name)!(rt, args, labels) ?? null;
      const want = this.mid(c.result);
      // (a builtin's own parameter has no type until its body is built, RuntimeModule.define: an identity binding of one,
      // such as Signed(x), is not checked)
      const got = v === null ? null : v.kind === 'param' ? want : ((v as { type?: string }).type ?? null);
      if (want !== got) throw new Error(`${where(e.pos)}: the binding of extern macro ${c.name} gave ${got ?? 'no value'}, and ${show(c.result)} is ${want ?? 'no value'} in mid`);
    } else if (c.kind === 'builtin') v = rt.call(c.name, ...args);
    else v = this.inline(c, args, labels, f);
    elsewhere?.();
    if (c.kind !== 'macro' && this.c.throws.has(c.name)) this.afterThrowing(c, v, f);
    return v as V;
  }
}

/** a class's ancestors, nearest first */
function ancestors(c: ClassType): ClassType[] {
  const out: ClassType[] = [];
  for (let k = c.parent; k; k = k.parent) out.push(k);
  return out;
}

/** the mid signature of a callable under a module's tagging */
function signature(c: Callable, m: RuntimeModule): { params: string[]; results: string[] } {
  const r = midType(c.result, m.tagging);
  return { params: c.params.map(p => midType(p.type, m.tagging)!), results: r ? [r] : [] };
}

/** define every builtin of a checked program in a runtime module; their names, in order */
export function lower(c: CheckedRuntime, m: RuntimeModule): string[] {
  m.installClasses(c.classes);
  const builtins = [...c.callables.values()].filter(x => x.kind === 'builtin');
  for (const x of builtins) {
    const s = signature(x, m);
    m.declare(x.name, s.params as never, s.results as never);
  }
  for (const x of builtins) {
    const s = signature(x, m);
    m.builtin(x.name, s.params as never, s.results as never, (rt, ...ps) => new Lowering(rt, c).builtin(x, ps));
  }
  return builtins.map(x => x.name);
}

/** parse, check and lower rtq sources into a runtime module: the builtins' names */
export function compileRtq(sources: readonly { file: string; source: string }[], m: RuntimeModule): string[] {
  return lower(check(sources.map(s => parse(s.file, s.source))), m);
}
