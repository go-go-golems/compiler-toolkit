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

import { declarations } from './declarations.ts';
import { effects, recursion } from './effects.ts';
import { expr, hint } from './expressions.ts';
import { goto, ret, stmt } from './statements.ts';
import { RtqError } from './ast.ts';
import type { AssignStmt, BinaryExpr, Case, CallExpr, CallableDecl, CatchClause, Expr, ExternDecl, FieldExpr, IndexExpr, LetStmt, NewExpr, Pos, SourceFile, TryLabel, TypeDecl, UnaryExpr, WhileStmt } from './ast.ts';
import { isMachine, show } from './types.ts';
import type { ClassType, MachineName, TaggedType, Type } from './types.ts';
import { Scope, Labels } from './scope.ts';
import type { Ctx } from './scope.ts';

export interface Catalog {
  externs: ReadonlyMap<string, { readonly throws?: boolean }>;
  maps: ReadonlyMap<string, number>;
  assignmentError(cls: ClassType, field: string): string | undefined;
}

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
/** a typeswitch case's test: the tag bit ('smi', 'heap-object'), the map of a class with a fixed map (catalog; `smi` when a Smi can reach the test, so the tag is tested first), or none for the last case */
export type CaseTest = 'smi' | 'heap-object' | { map: number; smi: boolean } | { range: [number, number]; smi: boolean } | null;

/** the test of a value of one tagged type for another (UnsafeCast under TK_CHECKS, Cast, Is): whether a Smi passes, whether
 * a Smi can come, and what a heap object must be ('all': any, 'none': none, else its map or its instance type range) */
export interface TypeTest {
  acceptSmi: boolean;
  mayBeSmi: boolean;
  heap: 'all' | 'none' | { map: number } | { range: [number, number] };
}
/** the intrinsic calls with a type argument: UnsafeCast<T>(x), Cast<T>(x) otherwise L, Is<T>(x) */
export interface Intrinsic {
  kind: 'UnsafeCast' | 'Cast' | 'Is';
  type: TaggedType;
  test: TypeTest;
}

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
  /** each element access (`s.chars[i]`, read or assigned): the class of the object */
  indexes: Map<IndexExpr, ClassType>;
  /** each `new`: its class */
  news: Map<NewExpr, ClassType>;
  /** each assignment to a field or element */
  stores: Set<AssignStmt>;
  intrinsics: Map<CallExpr, Intrinsic>;
  /** each catch clause's binding type */
  catches: Map<CatchClause, Type>;
  /** the callables that may throw a JavaScript exception (the effect `throws`, design-doc/01 §5.7.2): inferred from
   * calls of the throwing externs (including every transitioning extern) and of callables that may throw */
  throws: Set<string>;
}

export class Checker {
  readonly expr = expr;
  readonly goto = goto;
  readonly hint = hint;
  readonly ret = ret;
  readonly stmt = stmt;

  /** the range of an integer literal of each type */
  readonly ranges: Partial<Record<MachineName, [bigint, bigint]>> = {
    int32: [-0x80000000n, 0x7fffffffn],
    intptr: [-0x80000000n, 0x7fffffffn],
    uint32: [0n, 0xffffffffn],
    int64: [-0x8000000000000000n, 0x7fffffffffffffffn],
    uint64: [0n, 0xffffffffffffffffn],
  };
  /** a Smi literal must fit the narrower tagging, so that a source means the same under both: 31 bits */
  readonly smiRange: [bigint, bigint] = [-0x40000000n, 0x3fffffffn];

  declare files: SourceFile[];
  declare out: Checked;
  declare aliases: Map<string, TypeDecl>;
  declare resolved: Map<string, Type>;
  declare resolving: Set<string>;
  /** the macros each macro calls, with the first call's position */
  declare macroCalls: Map<string, Map<string, Pos>>;
  /** every callable each callable calls (for the throws effect) */
  declare calls: Map<string, Set<string>>;

  declare catalog: Catalog;
  constructor(files: SourceFile[], catalog: Catalog) {
    this.catalog = catalog;
    this.files = files;
    this.aliases = new Map();
    this.resolved = new Map();
    this.resolving = new Set();
    this.macroCalls = new Map();
    this.calls = new Map();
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
      indexes: new Map(),
      news: new Map(),
      stores: new Set(),
      intrinsics: new Map(),
      catches: new Map(),
      throws: new Set(),
    };
  }

  text(p: Pos): string {
    const src = this.files.find(f => f.file === p.file)?.source ?? '';
    return src.slice(p.start, p.end).replace(/\s+/g, ' ');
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
    recursion(this);
    effects(this);
  }
}

/** check rtq sources (every file's declarations are visible in every file) */
export function checkWithCatalog<C extends Catalog>(files: SourceFile[], catalog: C): Checked & { catalog: C } {
  const c = new Checker(files, catalog);
  declarations(c);
  c.bodies();
  return { ...c.out, catalog };
}
