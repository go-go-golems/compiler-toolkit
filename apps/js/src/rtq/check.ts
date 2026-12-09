// check.ts — rtq's checker (the rtq document §8, "The checker"). Two passes: the first collects every declaration
// (types, classes, the signatures of macros, builtins and externs), the second checks each body. It gives every
// expression a type, resolves every operator to a mid operation, every call to its callee and every typeswitch case to
// its test, and records them in side tables (`Checked`) for the lowering, which walks the same tree.
//
// What it rejects, each with the position and the reason: a type, name, label or callee that does not exist; a field
// on a type that does not have it; arithmetic on tagged values; operands of different types (rtq converts nothing
// implicitly); an argument, return value or label argument of the wrong type; a call that can leave through a label
// without saying where (`otherwise`); a typeswitch case that can never match, or a typeswitch that leaves a type
// unmatched; a path that reaches the end of a body that returns a value; a statement after one that always leaves; an
// assignment to a const; a macro that calls itself; a call to a `transitioning` callable from one that is not; an
// extern macro without a binding. The first error ends the check.
//
// Constructs of later phases parse, and the checker names the phase that gives them meaning: generics and implicit
// parameters (phase 4), indexed fields, transient classes and map tests (phase 3), extern runtime functions (phase 4).

import { RtqError } from './ast.ts';
import type { BinaryExpr, Case, CallExpr, CallableDecl, ClassDecl, Expr, ExternDecl, FieldExpr, LetStmt, NumberLit, Otherwise, Pos, SourceFile, Stmt, TryLabel, TypeDecl, TypeExpr, UnaryExpr, WhileStmt } from './ast.ts';
import { EXTERN_MACROS } from './externs.ts';
import { CLASS_MAPS } from './heap.ts';
import { MACHINE_NAMES, SMI, findField, isMachine, isSubtype, isTagged, machine, minus, narrow, show, tagged } from './types.ts';
import type { ClassType, MachineName, TaggedType, Type } from './types.ts';

export interface LabelSig {
  name: string;
  types: Type[];
}
export interface Callable {
  kind: 'macro' | 'builtin' | 'extern';
  name: string;
  params: { name: string | null; type: Type }[];
  result: Type;
  labels: LabelSig[];
  transitioning: boolean;
  decl: CallableDecl | ExternDecl;
}
/** a typeswitch case's test: the tag bit ('smi', 'heap-object'), the map of a class with a fixed map (heap.ts
 * CLASS_MAPS; `smi` when a Smi can reach the test, so the tag is tested first), or none for the last case */
export type CaseTest = 'smi' | 'heap-object' | { map: number; smi: boolean } | null;

/** the checked program: the tree, and what the lowering needs beyond it */
export interface Checked {
  files: SourceFile[];
  classes: Map<string, ClassType>;
  callables: Map<string, Callable>;
  /** the type of every expression */
  typeOf: Map<Expr, Type>;
  /** each literal's value: a number for 32-bit and float types, a BigInt for 64-bit ones (a negated literal is one, on
   * its unary node) */
  literals: Map<Expr, number | bigint>;
  /** each operator's operation: a mid op ('i32.add', 'f64.lt', …), 'tagged.eq' or 'tagged.ne', '&&', '||', or for
   * unary operators 'i32.neg', 'i64.neg', 'i32.not', 'i64.not' */
  ops: Map<BinaryExpr | UnaryExpr, string>;
  callees: Map<CallExpr, Callable>;
  /** each field access: the class of the object */
  fields: Map<FieldExpr, ClassType>;
  /** each typeswitch case's test; null for the last, which needs none */
  tests: Map<Case, CaseTest>;
  /** the type of each let, const and case binding */
  bindings: Map<LetStmt | Case, Type>;
  labelTypes: Map<TryLabel, Type[]>;
  /** loops that only a break leaves: `while (true)` without one */
  forever: Set<WhileStmt>;
}

interface Var {
  type: Type;
  mutable: boolean;
  what: 'parameter' | 'const' | 'let';
}
class Scope {
  declare vars: Map<string, Var>;
  declare parent: Scope | null;
  constructor(parent: Scope | null) {
    this.vars = new Map();
    this.parent = parent;
  }
  get(name: string): Var | undefined {
    return this.vars.get(name) ?? this.parent?.get(name);
  }
}
interface LabelInfo {
  types: Type[];
  used: boolean;
}
class Labels {
  declare labels: Map<string, LabelInfo>;
  declare parent: Labels | null;
  constructor(parent: Labels | null) {
    this.labels = new Map();
    this.parent = parent;
  }
  get(name: string): LabelInfo | undefined {
    return this.labels.get(name) ?? this.parent?.get(name);
  }
  names(): string[] {
    return [...this.labels.keys(), ...(this.parent?.names() ?? [])];
  }
}
interface Ctx {
  callable: Callable;
  scope: Scope;
  labels: Labels;
  loops: { node: WhileStmt; broke: boolean }[];
}

const COMPARE = new Set(['==', '!=', '<', '<=', '>', '>=']);
function integerOps(p: 'i32' | 'i64', signed: boolean): Record<string, string> {
  const s = signed ? 's' : 'u';
  return {
    '+': `${p}.add`, '-': `${p}.sub`, '*': `${p}.mul`, '/': `${p}.div_${s}`, '%': `${p}.rem_${s}`,
    '&': `${p}.and`, '|': `${p}.or`, '^': `${p}.xor`, '<<': `${p}.shl`, '>>': `${p}.shr_${s}`, '>>>': `${p}.shr_u`,
    '==': `${p}.eq`, '!=': `${p}.ne`, '<': `${p}.lt_${s}`, '<=': `${p}.le_${s}`, '>': `${p}.gt_${s}`, '>=': `${p}.ge_${s}`,
  };
}
/** the binary operators of each machine type */
const OPS: Partial<Record<MachineName, Record<string, string>>> = {
  int32: integerOps('i32', true),
  intptr: integerOps('i32', true),
  uint32: integerOps('i32', false),
  int64: integerOps('i64', true),
  uint64: integerOps('i64', false),
  float64: { '+': 'f64.add', '-': 'f64.sub', '*': 'f64.mul', '/': 'f64.div', '==': 'f64.eq', '!=': 'f64.ne', '<': 'f64.lt', '<=': 'f64.le', '>': 'f64.gt', '>=': 'f64.ge' },
  bool: { '==': 'i32.eq', '!=': 'i32.ne', '&': 'i32.and', '|': 'i32.or', '^': 'i32.xor' },
  RawPtr: { '==': 'i32.eq', '!=': 'i32.ne' },
};
/** the range of an integer literal of each type */
const RANGES: Partial<Record<MachineName, [bigint, bigint]>> = {
  int32: [-(2n ** 31n), 2n ** 31n - 1n],
  intptr: [-(2n ** 31n), 2n ** 31n - 1n],
  uint32: [0n, 2n ** 32n - 1n],
  int64: [-(2n ** 63n), 2n ** 63n - 1n],
  uint64: [0n, 2n ** 64n - 1n],
};
/** a Smi literal must fit the narrower tagging, so that a source means the same under both: 31 bits */
const SMI_RANGE: [bigint, bigint] = [-(2n ** 30n), 2n ** 30n - 1n];
const MIX_HINT = 'machine values and tagged values do not mix: SmiTag, SmiUntag, SmiToFloat64 and AllocateHeapNumber convert';

class Checker {
  declare files: SourceFile[];
  declare out: Checked;
  declare aliases: Map<string, TypeDecl>;
  declare resolved: Map<string, Type>;
  declare resolving: Set<string>;
  /** the macros each macro calls, with the first call's position */
  declare macroCalls: Map<string, Map<string, Pos>>;

  constructor(files: SourceFile[]) {
    this.files = files;
    this.aliases = new Map();
    this.resolved = new Map();
    this.resolving = new Set();
    this.macroCalls = new Map();
    this.out = {
      files,
      classes: new Map(),
      callables: new Map(),
      typeOf: new Map(),
      literals: new Map(),
      ops: new Map(),
      callees: new Map(),
      fields: new Map(),
      tests: new Map(),
      bindings: new Map(),
      labelTypes: new Map(),
      forever: new Set(),
    };
  }

  text(p: Pos): string {
    const src = this.files.find(f => f.file === p.file)?.source ?? '';
    return src.slice(p.start, p.end).replace(/\s+/g, ' ');
  }

  // ---------------------------------------------------------------- declarations
  declarations(): void {
    const typeNames = new Set<string>([...MACHINE_NAMES, 'Smi']);
    const claim = (pos: Pos, name: string) => {
      if (typeNames.has(name)) throw new RtqError(pos, `${name} is declared twice (types and classes share one namespace)`);
      typeNames.add(name);
    };
    const classDecls: ClassDecl[] = [];
    const callableDecls: (CallableDecl | ExternDecl)[] = [];
    for (const f of this.files)
      for (const d of f.decls) {
        if (d.kind === 'class') {
          claim(d.pos, d.name);
          if (d.transient) throw new RtqError(d.pos, `transient class ${d.name}: transient types come in phase 4`);
          classDecls.push(d);
          this.out.classes.set(d.name, { kind: 'class', name: d.name, parent: null, decl: d, fields: [] });
        } else if (d.kind === 'type') {
          claim(d.pos, d.name);
          this.aliases.set(d.name, d);
        } else {
          if (callableDecls.some(c => c.name === d.name)) throw new RtqError(d.pos, `${d.name} is declared twice`);
          callableDecls.push(d);
        }
      }
    for (const d of classDecls) {
      const c = this.out.classes.get(d.name)!;
      if (d.extends !== null) {
        const p = this.out.classes.get(d.extends);
        if (!p) throw new RtqError(d.pos, `class ${d.name} extends ${d.extends}, which is not a class`);
        for (let k: ClassType | null = p; k; k = k.parent) if (k === c) throw new RtqError(d.pos, `class ${d.name} extends itself through ${d.extends}`);
        c.parent = p;
      }
    }
    for (const d of classDecls) {
      const c = this.out.classes.get(d.name)!;
      for (const f of d.fields) {
        if (f.index !== null) throw new RtqError(f.pos, `${d.name}.${f.name}[${f.index}]: indexed fields come with classes (phase 3)`);
        if (findField(c, f.name)) throw new RtqError(f.pos, `${d.name}.${f.name} is declared twice (in ${d.name} or a class it extends)`);
        const type = this.type(f.type);
        if (isMachine(type, 'void') || isMachine(type, 'never')) throw new RtqError(f.pos, `${d.name}.${f.name}: a field holds a value, not ${show(type)}`);
        c.fields.push({ name: f.name, type });
      }
    }
    for (const d of this.aliases.values()) this.alias(d.name, d.pos);
    for (const d of callableDecls) this.out.callables.set(d.name, this.signature(d));
  }

  alias(name: string, pos: Pos): Type {
    const done = this.resolved.get(name);
    if (done) return done;
    if (this.resolving.has(name)) throw new RtqError(pos, `type ${name} is defined through itself`);
    this.resolving.add(name);
    const t = this.type(this.aliases.get(name)!.type);
    this.resolving.delete(name);
    const named: Type = t.kind === 'tagged' ? { ...t, alias: name } : t;
    this.resolved.set(name, named);
    return named;
  }

  type(e: TypeExpr): Type {
    if (e.kind === 'union') {
      const members = e.members.map(m => this.type(m));
      const bad = members.find(m => !isTagged(m));
      if (bad) throw new RtqError(e.pos, `${this.text(e.pos)}: a union of tagged types only, and ${show(bad)} is a machine type`);
      return tagged((members as TaggedType[]).flatMap(m => m.atoms));
    }
    if (e.args.length) throw new RtqError(e.pos, `${this.text(e.pos)}: generic types come in phase 4`);
    if ((MACHINE_NAMES as readonly string[]).includes(e.name)) return machine(e.name as MachineName);
    if (e.name === 'Smi') return tagged([SMI], 'Smi');
    const c = this.out.classes.get(e.name);
    if (c) return tagged([c], c.name);
    if (this.aliases.has(e.name)) return this.alias(e.name, e.pos);
    throw new RtqError(e.pos, `unknown type ${e.name}`);
  }

  signature(d: CallableDecl | ExternDecl): Callable {
    const what = d.kind === 'extern' ? `extern ${d.what} ${d.name}` : `${d.kind} ${d.name}`;
    if (d.kind === 'extern' && d.what === 'runtime') throw new RtqError(d.pos, `${what}: extern runtime functions are module imports, which come in phase 4`);
    if (d.sig.implicit.length) throw new RtqError(d.sig.implicit[0].pos, `${what}: implicit parameters come with the context (phase 4)`);
    if (d.kind !== 'extern' && d.typeParams.length) throw new RtqError(d.typeParams[0].pos, `${what}: generic macros come in phase 4`);
    if (d.kind !== 'extern' && !d.body) throw new RtqError(d.pos, `${what} has no body`);
    if (d.kind === 'extern' && !EXTERN_MACROS[d.name]) throw new RtqError(d.pos, `${what} has no binding in externs.ts (EXTERN_MACROS)`);
    if (d.kind === 'builtin' && d.sig.labels.length)
      throw new RtqError(d.sig.labels[0].pos, `${what}: a builtin is a function of its own and cannot jump into its caller's blocks, so it has no labels (make it a macro)`);
    const params = d.sig.params.map(p => {
      const type = this.type(p.type);
      if (isMachine(type, 'void') || isMachine(type, 'never')) throw new RtqError(p.pos, `${what}: a parameter of type ${show(type)}`);
      return { name: p.name, type };
    });
    if (d.kind !== 'extern') {
      const names = new Set<string>();
      for (const p of d.sig.params) {
        if (names.has(p.name!)) throw new RtqError(p.pos, `${what}: two parameters named ${p.name}`);
        names.add(p.name!);
      }
    }
    return {
      kind: d.kind === 'extern' ? 'extern' : d.kind,
      name: d.name,
      params,
      result: this.type(d.sig.result),
      labels: d.sig.labels.map(l => ({ name: l.name, types: l.types.map(t => this.type(t)) })),
      transitioning: d.transitioning,
      decl: d,
    };
  }

  // ---------------------------------------------------------------- bodies
  bodies(): void {
    for (const c of this.out.callables.values()) {
      if (c.decl.kind === 'extern') continue;
      const d = c.decl;
      const scope = new Scope(null);
      c.params.forEach(p => scope.vars.set(p.name!, { type: p.type, mutable: false, what: 'parameter' }));
      const labels = new Labels(null);
      for (const l of c.labels) labels.labels.set(l.name, { types: l.types, used: true });
      const ctx: Ctx = { callable: c, scope, labels, loops: [] };
      const falls = this.stmt(d.body!, ctx);
      if (falls && !isMachine(c.result, 'void'))
        throw new RtqError(d.pos, `${c.name}: the end of its body is reachable, and ${c.name} returns ${show(c.result)} (end every path with return or goto)`);
    }
    this.recursion();
  }

  /** a macro is copied into its callers: a cycle of macro calls would never end */
  recursion(): void {
    const state = new Map<string, 'open' | 'done'>();
    const visit = (name: string, path: string[]): void => {
      if (state.get(name) === 'done') return;
      state.set(name, 'open');
      for (const [callee, pos] of this.macroCalls.get(name) ?? []) {
        if (state.get(callee) === 'open') {
          const cycle = [...path.slice(path.indexOf(callee)), name, callee];
          throw new RtqError(pos, `${callee} calls itself (${cycle.join(' → ')}): a macro is copied into each caller, so it cannot recurse (make one of them a builtin)`);
        }
        visit(callee, [...path, name]);
      }
      state.set(name, 'done');
    };
    for (const name of this.macroCalls.keys()) visit(name, []);
  }

  /** check a statement: whether control may reach its end */
  stmt(s: Stmt, ctx: Ctx): boolean {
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
        const declared = s.type ? this.type(s.type) : undefined;
        const t = this.expr(s.init, ctx, declared);
        if (declared && !isSubtype(t, declared)) throw new RtqError(s.init.pos, `${this.text(s.init.pos)}: ${show(t)} is not ${show(declared)}${this.hint(t, declared)}`);
        const type = declared ?? t;
        if (isMachine(type, 'void') || isMachine(type, 'never')) throw new RtqError(s.pos, `${s.name} would hold no value: ${this.text(s.init.pos)} is ${show(type)}`);
        this.out.bindings.set(s, type);
        ctx.scope.vars.set(s.name, { type, mutable: s.mutable, what: s.mutable ? 'let' : 'const' });
        return true;
      }
      case 'assign': {
        const v = ctx.scope.get(s.name);
        if (!v) throw new RtqError(s.pos, `unknown name ${s.name}`);
        if (!v.mutable) throw new RtqError(s.pos, `${s.name} = …: ${s.name} is a ${v.what} (declare a variable with let to assign it)`);
        const t = this.expr(s.value, ctx, v.type);
        if (!isSubtype(t, v.type)) throw new RtqError(s.value.pos, `${s.name} = ${this.text(s.value.pos)}: ${show(t)} is not ${show(v.type)}${this.hint(t, v.type)}`);
        return true;
      }
      case 'if': {
        this.condition(s.cond, ctx, 'if');
        const a = this.stmt(s.then, { ...ctx, scope: new Scope(ctx.scope) });
        const b = s.else ? this.stmt(s.else, { ...ctx, scope: new Scope(ctx.scope) }) : true;
        return a || b;
      }
      case 'while': {
        this.condition(s.cond, ctx, 'while');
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
          const types = l.params.map(p => this.type(p.type));
          this.out.labelTypes.set(l, types);
          labels.labels.set(l.name, { types, used: false });
        }
        let falls = this.stmt(s.body, { ...ctx, labels });
        for (const l of s.labels) {
          if (!labels.labels.get(l.name)!.used) throw new RtqError(l.pos, `label ${l.name} is never used`);
          const scope = new Scope(ctx.scope);
          l.params.forEach((p, k) => scope.vars.set(p.name!, { type: this.out.labelTypes.get(l)![k], mutable: false, what: 'parameter' }));
          falls = this.stmt(l.body, { ...ctx, scope }) || falls;
        }
        return falls;
      }
      case 'typeswitch':
        return this.typeswitch(s.subject, s.cases, ctx);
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

  condition(e: Expr, ctx: Ctx, what: string): void {
    const t = this.expr(e, ctx, machine('bool'));
    if (!isMachine(t, 'bool')) throw new RtqError(e.pos, `${what} (${this.text(e.pos)}): the condition is ${show(t)}, not bool`);
  }

  ret(value: Expr | null, pos: Pos, ctx: Ctx): void {
    const want = ctx.callable.result;
    if (isMachine(want, 'void')) {
      if (value) throw new RtqError(pos, `${ctx.callable.name} returns nothing (void), and this returns ${this.text(value.pos)}`);
      return;
    }
    if (!value) throw new RtqError(pos, `${ctx.callable.name} returns ${show(want)}: return a value`);
    const t = this.expr(value, ctx, want);
    if (!isSubtype(t, want)) throw new RtqError(value.pos, `return ${this.text(value.pos)}: ${show(t)} is not ${show(want)}, which ${ctx.callable.name} returns${this.hint(t, want)}`);
  }

  goto(name: string, args: Expr[], pos: Pos, ctx: Ctx): void {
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

  typeswitch(subject: Expr, cases: Case[], ctx: Ctx): boolean {
    const st = this.expr(subject, ctx);
    const what = this.text(subject.pos);
    if (!isTagged(st)) throw new RtqError(subject.pos, `typeswitch (${what}): ${what} is ${show(st)}; a typeswitch tells tagged types apart`);
    let left: TaggedType = st;
    let falls = false;
    cases.forEach((c, i) => {
      const ct = this.type(c.type);
      if (!isTagged(ct)) throw new RtqError(c.type.pos, `case (${this.text(c.type.pos)}): ${show(ct)} is a machine type`);
      const m = narrow(left, ct);
      if (!m.atoms.length)
        throw new RtqError(c.pos, `case (${this.text(c.type.pos)}) can never match: ${left.atoms.length ? `what is left of ${what} is ${show(left)}` : `the cases before match all of ${what}`}`);
      const rest = minus(left, ct);
      let test: CaseTest;
      if (i === cases.length - 1) {
        if (rest.atoms.length) throw new RtqError(c.pos, `typeswitch (${what}): ${show(rest)} is not matched (${what} has type ${show(st)}, and the last case matches ${show(ct)})`);
        test = null;
      } else if (m.atoms.every(a => a.kind === 'smi')) test = 'smi';
      else if (m.atoms.every(a => a.kind !== 'smi') && rest.atoms.every(a => a.kind === 'smi')) test = 'heap-object';
      else if (m.atoms.length === 1 && m.atoms[0].kind === 'class' && this.fixedMap(m.atoms[0]) !== null) test = { map: this.fixedMap(m.atoms[0])!, smi: left.atoms.some(a => a.kind === 'smi') };
      else throw new RtqError(c.pos, `case (${this.text(c.type.pos)}): telling ${show(m)} from ${show(rest)} takes a map test, which comes with classes (phase 3) for classes without a fixed map`);
      this.out.tests.set(c, test);
      this.out.bindings.set(c, m);
      const scope = new Scope(ctx.scope);
      if (c.name !== null) scope.vars.set(c.name, { type: m, mutable: false, what: 'const' });
      falls = this.stmt(c.body, { ...ctx, scope }) || falls;
      left = rest;
    });
    return falls;
  }

  /** the map every object of class c has (heap.ts CLASS_MAPS), when no class extends c; else null */
  fixedMap(c: ClassType): number | null {
    if (!(c.name in CLASS_MAPS)) return null;
    for (const k of this.out.classes.values()) if (k.parent === c) return null;
    return CLASS_MAPS[c.name];
  }

  /** why a value of type t is not of type want, when a conversion would help */
  hint(t: Type, want: Type): string {
    return t.kind !== want.kind && !isMachine(t, 'void') && !isMachine(want, 'void') ? ` (${MIX_HINT})` : '';
  }

  // ---------------------------------------------------------------- expressions
  expr(e: Expr, ctx: Ctx, expected?: Type): Type {
    const t = this.expr_(e, ctx, expected);
    this.out.typeOf.set(e, t);
    return t;
  }
  expr_(e: Expr, ctx: Ctx, expected?: Type): Type {
    switch (e.kind) {
      case 'number':
        return this.literal(e, e, false, expected);
      case 'bool':
        return machine('bool');
      case 'name': {
        const v = ctx.scope.get(e.name);
        if (!v) throw new RtqError(e.pos, this.out.callables.has(e.name) ? `${e.name} is a callable: call it with (…)` : `unknown name ${e.name}`);
        return v.type;
      }
      case 'field':
        return this.field(e, ctx);
      case 'unary': {
        if (e.op === '-' && e.operand.kind === 'number') {
          const t = this.literal(e.operand, e, true, expected);
          this.out.typeOf.set(e.operand, t);
          return t;
        }
        const t = this.expr(e.operand, ctx, e.op === '!' ? machine('bool') : expected);
        const name = t.kind === 'machine' ? t.name : null;
        const p = name === 'int64' || name === 'uint64' ? 'i64' : 'i32';
        let op: string | null = null;
        if (e.op === '!' && name === 'bool') op = 'i32.eqz';
        else if (e.op === '-' && (name === 'int32' || name === 'intptr' || name === 'int64')) op = `${p}.neg`;
        else if (e.op === '-' && name === 'float64') op = 'f64.neg';
        else if (e.op === '~' && (name === 'int32' || name === 'uint32' || name === 'intptr' || name === 'int64' || name === 'uint64')) op = `${p}.not`;
        if (!op) throw new RtqError(e.pos, `${this.text(e.pos)}: no operator ${e.op} on ${show(t)}${isTagged(t) ? ' (no arithmetic on tagged values)' : ''}`);
        this.out.ops.set(e, op);
        return t;
      }
      case 'binary':
        return this.binary(e, ctx, expected);
      case 'call':
        return this.call(e, ctx, expected);
    }
  }

  /** a literal (negated when `negate`), typed by what is expected: int32 by default */
  literal(lit: NumberLit, node: Expr, negate: boolean, expected?: Type): Type {
    const text = `${negate ? '-' : ''}${lit.text}`;
    if (lit.float) {
      if (expected && !isMachine(expected, 'float64') && expected.kind === 'machine' && RANGES[expected.name])
        throw new RtqError(lit.pos, `${text} is not an integer, and ${show(expected)} is expected`);
      this.out.literals.set(node, (negate ? -1 : 1) * Number(lit.text));
      return machine('float64');
    }
    const value = (negate ? -1n : 1n) * BigInt(lit.text);
    if (expected && isMachine(expected, 'float64')) {
      this.out.literals.set(node, Number(value));
      return expected;
    }
    if (expected && isTagged(expected) && expected.atoms.includes(SMI)) {
      if (value < SMI_RANGE[0] || value > SMI_RANGE[1]) throw new RtqError(lit.pos, `${text} does not fit in a Smi (31 bits, -2^30 to 2^30 - 1)`);
      this.out.literals.set(node, Number(value));
      return tagged([SMI], 'Smi');
    }
    const type = expected && expected.kind === 'machine' && RANGES[expected.name] ? expected : machine('int32');
    const [lo, hi] = RANGES[type.name]!;
    if (value < lo || value > hi) throw new RtqError(lit.pos, `${text} does not fit in ${type.name}`);
    this.out.literals.set(node, type.name === 'int64' || type.name === 'uint64' ? value : Number(BigInt.asIntN(32, value)));
    return type;
  }

  binary(e: BinaryExpr, ctx: Ctx, expected?: Type): Type {
    const text = this.text(e.pos);
    if (e.op === '&&' || e.op === '||') {
      for (const side of [e.left, e.right]) {
        const t = this.expr(side, ctx, machine('bool'));
        if (!isMachine(t, 'bool')) throw new RtqError(side.pos, `${text}: ${this.text(side.pos)} is ${show(t)}, and ${e.op} takes bools`);
      }
      this.out.ops.set(e, e.op);
      return machine('bool');
    }
    const isLit = (x: Expr) => x.kind === 'number' || (x.kind === 'unary' && x.op === '-' && x.operand.kind === 'number');
    const hint = COMPARE.has(e.op) ? undefined : expected && expected.kind === 'machine' ? expected : undefined;
    let l: Type;
    let r: Type;
    if (isLit(e.left) && !isLit(e.right)) {
      r = this.expr(e.right, ctx);
      l = this.expr(e.left, ctx, r);
    } else {
      l = this.expr(e.left, ctx, isLit(e.left) ? hint : undefined);
      r = this.expr(e.right, ctx, l);
    }
    if (isTagged(l) && isTagged(r)) {
      if (e.op !== '==' && e.op !== '!=') throw new RtqError(e.pos, `${text}: no arithmetic on tagged values (${show(l)}); TrySmiAdd and the other Smi macros say what happens on overflow`);
      this.out.ops.set(e, e.op === '==' ? 'tagged.eq' : 'tagged.ne');
      return machine('bool');
    }
    if (l.kind !== r.kind) throw new RtqError(e.pos, `${text}: ${show(l)} ${e.op} ${show(r)} (${MIX_HINT})`);
    const ln = (l as { name: MachineName }).name;
    const rn = (r as { name: MachineName }).name;
    if (ln !== rn) throw new RtqError(e.pos, `${text}: the operands are ${ln} and ${rn}, and rtq converts nothing implicitly`);
    const op = OPS[ln]?.[e.op];
    if (!op) throw new RtqError(e.pos, `${text}: no operator ${e.op} on ${ln}`);
    this.out.ops.set(e, op);
    return COMPARE.has(e.op) ? machine('bool') : l;
  }

  field(e: FieldExpr, ctx: Ctx): Type {
    const t = this.expr(e.object, ctx);
    const what = this.text(e.object.pos);
    const text = `${what}.${e.name}`;
    if (!isTagged(t)) throw new RtqError(e.pos, `${text}: ${what} is ${show(t)}, which has no fields`);
    const only = t.atoms.length === 1 ? t.atoms[0] : null;
    if (only && only.kind === 'class') {
      const f = findField(only, e.name);
      if (!f) throw new RtqError(e.pos, `${text}: ${only.name} has no field ${e.name}`);
      this.out.fields.set(e, only);
      return f.type;
    }
    const have = t.atoms.filter(a => a.kind === 'class' && findField(a, e.name)).map(a => (a as ClassType).name);
    throw new RtqError(
      e.pos,
      `${text}: ${what} has type ${show(t)}, and ${show(t)} has no field ${e.name}${have.length ? ` (${have.join(' and ')} ${have.length === 1 ? 'has' : 'have'}; use a typeswitch or Cast<${have[0]}>)` : ''}`,
    );
  }

  call(e: CallExpr, ctx: Ctx, _expected?: Type): Type {
    const c = this.out.callables.get(e.callee);
    if (!c) throw new RtqError(e.pos, `unknown macro or builtin ${e.callee}`);
    if (e.typeArgs.length) throw new RtqError(e.pos, `${e.callee}<…>: generic calls come in phase 4`);
    const call = `${e.callee}(${e.args.map(a => this.text(a.pos)).join(', ')})`;
    if (e.args.length !== c.params.length)
      throw new RtqError(e.pos, `${call}: ${c.name} takes ${c.params.length} argument${c.params.length === 1 ? '' : 's'} (${c.params.map(p => show(p.type)).join(', ')}), not ${e.args.length}`);
    e.args.forEach((a, k) => {
      const want = c.params[k].type;
      const t = this.expr(a, ctx, want);
      if (!isSubtype(t, want)) throw new RtqError(a.pos, `argument ${k + 1} of ${c.name}, ${this.text(a.pos)}: ${show(t)} is not ${show(want)}${this.hint(t, want)}`);
    });
    if (c.transitioning && !ctx.callable.transitioning)
      throw new RtqError(e.pos, `${call}: ${c.name} is transitioning (it may run JavaScript), so ${ctx.callable.name} must be declared transitioning too`);
    if (c.kind === 'macro' && ctx.callable.kind === 'macro') {
      let m = this.macroCalls.get(ctx.callable.name);
      if (!m) this.macroCalls.set(ctx.callable.name, (m = new Map()));
      if (!m.has(c.name)) m.set(c.name, e.pos);
    }
    if (c.kind === 'macro' && ctx.callable.name === c.name) throw new RtqError(e.pos, `${c.name} calls itself: a macro is copied into each caller, so it cannot recurse (make it a builtin)`);
    this.otherwise(e, c, call, ctx);
    this.out.callees.set(e, c);
    return c.result;
  }

  otherwise(e: CallExpr, c: Callable, call: string, ctx: Ctx): void {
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
    if (o.kind === 'goto') this.goto(o.label, o.args, o.pos, ctx);
    else this.ret(o.value, o.pos, ctx);
  }
}

/** check rtq sources (every file's declarations are visible in every file) */
export function check(files: SourceFile[]): Checked {
  const c = new Checker(files);
  c.declarations();
  c.bodies();
  return c.out;
}
