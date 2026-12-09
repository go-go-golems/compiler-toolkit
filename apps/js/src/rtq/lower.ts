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

import type { AnyValue } from '@go-go-golems/compiler-toolkit';
import { where } from './ast.ts';
import type { CallExpr, CallableDecl, Expr, Pos, Stmt } from './ast.ts';
import type { Callable, Checked } from './check.ts';
import { check } from './check.ts';
import { EXTERN_MACROS } from './externs.ts';
import { SsaBuilder } from '@go-go-golems/ctk-mid';
import type { Label, Rt, RuntimeModule } from './lib.ts';
import { parse } from './syntax.ts';
import { layout, midType, show } from './types.ts';
import type { Type } from './types.ts';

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
}

class Lowering {
  declare rt: Rt;
  declare ssa: SsaBuilder;
  declare c: Checked;
  constructor(rt: Rt, c: Checked) {
    this.rt = rt;
    this.c = c;
    this.ssa = new SsaBuilder(rt.b, []);
    rt.ssa = this.ssa;
  }
  get b(): Record<string, (...a: unknown[]) => V> {
    return this.rt.b as Record<string, (...a: unknown[]) => V>;
  }
  type(e: Expr): Type {
    return this.c.typeOf.get(e)!;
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
    c.params.forEach((p, k) => env.map.set(p.name!, { kind: 'value', v: params[k] }));
    const frame: Frame = { callable: c, env, labels: new Env(null), loops: [], ret: v => (v ? this.rt.ret(v) : this.rt.ret()), loc: ['', ''] };
    if (this.stmt((c.decl as CallableDecl).body!, frame)) this.rt.ret();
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
    const frame: Frame = { callable: c, env, labels: lenv, loops: [], ret: v => this.rt.goto(done, ...(v ? [v] : [])), loc: caller.loc };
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
        const v = this.expr(s.value, f);
        const binding = f.env.get(s.name);
        if (binding.kind !== 'var') throw new Error(`rtq lowering: ${s.name} is not a variable`);
        this.ssa.writeVar(binding.x, rt.b.current, v);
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
        if (this.stmt(s.body, { ...f, labels: lenv })) rt.goto((join ??= rt.label('endtry')));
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
              rt.branch(rt.hasMap(v, test.map), match, next);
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
          rt.b.unreachable();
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

  // ---------------------------------------------------------------- expressions
  expr(e: Expr, f: Frame): V {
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
        const t = this.type(e);
        const m = this.mid(t);
        if (t.kind === 'tagged') return rt.loadTaggedField(o, offset);
        if (m === 'f64') return rt.loadFloat64Field(o, offset);
        if (m === 'i32') return rt.loadInt32Field(o, offset);
        throw new Error(`${where(e.pos)}: a field of type ${show(t)} is loaded with classes (phase 3)`);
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

  call(e: CallExpr, f: Frame): V {
    const rt = this.rt;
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
      v = EXTERN_MACROS[c.name](rt, args, labels) ?? null;
      const want = this.mid(c.result);
      const got = v === null ? null : ((v as { type?: string }).type ?? null);
      if (want !== got) throw new Error(`${where(e.pos)}: the binding of extern macro ${c.name} gave ${got ?? 'no value'}, and ${show(c.result)} is ${want ?? 'no value'} in mid`);
    } else if (c.kind === 'builtin') v = rt.call(c.name, ...args);
    else v = this.inline(c, args, labels, f);
    elsewhere?.();
    return v as V;
  }
}

/** the mid signature of a callable under a module's tagging */
function signature(c: Callable, m: RuntimeModule): { params: string[]; results: string[] } {
  const r = midType(c.result, m.tagging);
  return { params: c.params.map(p => midType(p.type, m.tagging)!), results: r ? [r] : [] };
}

/** define every builtin of a checked program in a runtime module; their names, in order */
export function lower(c: Checked, m: RuntimeModule): string[] {
  const builtins = [...c.callables.values()].filter(x => x.kind === 'builtin');
  for (const x of builtins) {
    const s = signature(x, m);
    m.declare(x.name, s.params as never, s.results as never);
  }
  for (const x of builtins) {
    const s = signature(x, m);
    m.define(x.name, s.params as never, s.results as never, (rt, ...ps) => new Lowering(rt, c).builtin(x, ps));
  }
  return builtins.map(x => x.name);
}

/** parse, check and lower rtq sources into a runtime module: the builtins' names */
export function compileRtq(sources: readonly { file: string; source: string }[], m: RuntimeModule): string[] {
  return lower(check(sources.map(s => parse(s.file, s.source))), m);
}
