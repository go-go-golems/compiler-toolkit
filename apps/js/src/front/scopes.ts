// front/scopes.ts — the scopes of a program, after V8's Scope and DeclarationScope (src/ast/scopes.cc): which bindings
// each scope declares, what every identifier refers to, and where each binding lives (CTK-JS-019 design-doc/01, D4).
//
//   - Scopes: a function's (the program is one: the capture compiles it as a function body), a block's, a catch
//     clause's, the head of a `for (let …;;)` ('for': a binding per iteration), of a `for (let … in/of …)` ('each'), a
//     switch's.
//   - Declarations: `var` and function declarations hoist to the function's scope; `let`, `const` and functions in a
//     block to the block. In sloppy code a function in a block also gets a `var` of the function's scope, assigned when
//     its declaration is evaluated (Annex B.3.3), unless a lexical binding of the name or a parameter is in the way.
//     `this` and `arguments` are bindings of a function scope, made when something refers to them; an arrow function
//     has neither and refers outward. A named function expression's own name is a binding of its own scope ('callee')
//     unless the function declares the name itself.
//   - References: an identifier resolves to the nearest binding; none is a global (null).
//   - Allocation: a binding referred to from an inner function lives in a slot of its scope's context (from 2 up, V8's
//     Context::MIN_CONTEXT_SLOTS); the others in registers (parameters and the receiver in their own). A scope with a
//     context slot has a context.
//   - The TDZ: a reference to a lexical binding checks for the hole unless it is in the binding's own function, after
//     the end of its declaration, and not in a switch (V8's hole-check elision, simplified: an extra check costs time,
//     a missing one correctness).
//   - Immutable: a binding never assigned after its initialization (V8's maybe_assigned): its context loads are
//     LdaImmutable…ContextSlot, which speculation relies on to know the target of a call (speculate.ts, knownCallee).

type Node = { type: string; start: number; end: number; [k: string]: any };

export type VarKind = 'var' | 'let' | 'const' | 'class' | 'function' | 'param' | 'catch' | 'this' | 'arguments' | 'callee';
export type ScopeKind = 'function' | 'block' | 'catch' | 'for' | 'each' | 'switch';

export type Location = { kind: 'register'; operand: number } | { kind: 'context'; slot: number };

export interface Variable {
  name: string;
  kind: VarKind;
  scope: Scope;
  /** a lexical binding: the end of its declaration, after which a reference in its own function needs no hole check */
  initEnd: number;
  /** a parameter: its index among the declared parameters (-1: a binding of a parameter's pattern) */
  param: number;
  captured: boolean;
  /** assigned after its initialization */
  assigned: boolean;
  location: Location | null;
}

export interface Scope {
  kind: ScopeKind;
  node: Node;
  parent: Scope | null;
  fn: FunctionInfo;
  vars: Map<string, Variable>;
  hasContext: boolean;
  /** the context's slots, the two of its header included */
  slots: number;
}

export interface FunctionInfo {
  node: Node;
  parent: FunctionInfo | null;
  scope: Scope;
  /** its scopes, the function's own first, in source order */
  scopes: Scope[];
  arrow: boolean;
  strict: boolean;
  /** the name its function object gets (ECMAScript's SetFunctionName; '' for an anonymous one) */
  name: string;
  /** its parameters are identifiers only (no defaults, patterns or rest) */
  simple: boolean;
  thisVar: Variable | null;
  argumentsVar: Variable | null;
  calleeVar: Variable | null;
  /** registers its bindings take (r0 … ) */
  registers: number;
  children: FunctionInfo[];
  /** a parameter is assigned somewhere (for mapped arguments) */
  assignsParam: boolean;
}

export interface Analysis {
  root: FunctionInfo;
  /** the scope a node opens: Program and functions (their own), blocks, for statements, catch clauses, switches */
  scopeOf: Map<Node, Scope>;
  fnOf: Map<Node, FunctionInfo>;
  /** what each Identifier and ThisExpression refers to: a binding, or null for a global */
  refs: Map<Node, Variable | null>;
  /** the references that check for the hole */
  holeChecks: Set<Node>;
  /** a function declaration in a block of sloppy code: the var binding Annex B.3.3 assigns it to */
  annexB: Map<Node, Variable>;
}

const FUNCTIONS = new Set(['FunctionDeclaration', 'FunctionExpression', 'ArrowFunctionExpression']);
const LEXICAL = new Set<VarKind>(['let', 'const', 'class']);
export const isLexical = (v: Variable): boolean => LEXICAL.has(v.kind);
const anonymousFunction = (n: Node | null | undefined): boolean => !!n && ((n.type === 'FunctionExpression' && !n.id) || n.type === 'ArrowFunctionExpression' || (n.type === 'ClassExpression' && !n.id));

/** a property key's name when it is static: an identifier, a string, a number as its canonical string */
export function staticKey(p: Node): string | null {
  if (p.computed) return null;
  const k = p.key as Node;
  if (k.type === 'Identifier') return k.name;
  if (k.type === 'PrivateIdentifier') return null;
  if (k.type === 'Literal') {
    if (typeof k.value === 'string') return k.value;
    if (typeof k.value === 'number') return String(k.value);
    if (k.bigint !== undefined) return String(BigInt(k.bigint));
  }
  return null;
}

/** the names a binding pattern binds, with their identifiers */
export function boundIdentifiers(p: Node | null, out: Node[] = []): Node[] {
  if (!p) return out;
  switch (p.type) {
    case 'Identifier':
      out.push(p);
      break;
    case 'ObjectPattern':
      for (const q of p.properties) boundIdentifiers(q.type === 'RestElement' ? q.argument : q.value, out);
      break;
    case 'ArrayPattern':
      for (const e of p.elements) boundIdentifiers(e, out);
      break;
    case 'RestElement':
      boundIdentifiers(p.argument, out);
      break;
    case 'AssignmentPattern':
      boundIdentifiers(p.left, out);
      break;
  }
  return out;
}

const hasUseStrict = (body: Node[]): boolean => {
  for (const s of body) {
    if (s.type !== 'ExpressionStatement' || typeof s.directive !== 'string') return false;
    if (s.directive === 'use strict') return true;
  }
  return false;
};

export function analyze(program: Node): Analysis {
  const a: Analysis = { root: null as unknown as FunctionInfo, scopeOf: new Map(), fnOf: new Map(), refs: new Map(), holeChecks: new Set(), annexB: new Map() };

  const newScope = (kind: ScopeKind, node: Node, parent: Scope | null, fn: FunctionInfo): Scope => {
    const s: Scope = { kind, node, parent, fn, vars: new Map(), hasContext: false, slots: 2 };
    a.scopeOf.set(node, s);
    fn.scopes.push(s);
    return s;
  };
  const declare = (s: Scope, name: string, kind: VarKind, initEnd = -1, param = -1): Variable => {
    const old = s.vars.get(name);
    if (old) {
      // a var or a function redeclared: one binding (a later function declaration wins at run time)
      if (kind === 'function' && (old.kind === 'var' || old.kind === 'param')) {
        if (old.kind === 'var') old.kind = 'function';
      }
      if (kind === 'param' && old.kind === 'param') old.param = param;
      return old;
    }
    const v: Variable = { name, kind, scope: s, initEnd, param, captured: false, assigned: false, location: null };
    s.vars.set(name, v);
    return v;
  };

  // ---- declarations: the lexical ones of a statement list, the vars of a function body
  const lexicalNames = (body: Node[]): Set<string> => {
    const out = new Set<string>();
    for (const st of body) {
      const d = st.type === 'ExportNamedDeclaration' ? st.declaration : st;
      if (d?.type === 'VariableDeclaration' && d.kind !== 'var') for (const x of d.declarations) for (const id of boundIdentifiers(x.id)) out.add(id.name);
      if (d?.type === 'ClassDeclaration' && d.id) out.add(d.id.name);
    }
    return out;
  };
  const declareLexical = (s: Scope, body: Node[]): void => {
    for (const st of body) {
      if (st.type === 'VariableDeclaration' && st.kind !== 'var') {
        for (const x of st.declarations) for (const id of boundIdentifiers(x.id)) declare(s, id.name, st.kind, x.end);
      } else if (st.type === 'ClassDeclaration' && st.id) declare(s, st.id.name, 'class', st.end);
      else if (st.type === 'FunctionDeclaration' && s.kind !== 'function') declare(s, st.id.name, 'function');
    }
  };
  /** the vars of a function body, and Annex B's vars for its functions in blocks (sloppy code) */
  const declareVars = (fn: FunctionInfo, body: Node[]): void => {
    const s = fn.scope;
    const top = lexicalNames(body);
    const params = new Set([...s.vars.values()].filter(v => v.kind === 'param').map(v => v.name));
    const walk = (n: Node | null, blocks: Set<string>[]): void => {
      if (!n) return;
      switch (n.type) {
        case 'VariableDeclaration':
          if (n.kind === 'var') for (const x of n.declarations) for (const id of boundIdentifiers(x.id)) declare(s, id.name, 'var');
          return;
        case 'BlockStatement': {
          const inner = [...blocks, lexicalNames(n.body)];
          for (const st of n.body) {
            if (st.type === 'FunctionDeclaration') annex(st, inner);
            else walk(st, inner);
          }
          return;
        }
        case 'SwitchStatement': {
          const stmts = n.cases.flatMap((c: Node) => c.consequent);
          const inner = [...blocks, lexicalNames(stmts)];
          for (const st of stmts) {
            if (st.type === 'FunctionDeclaration') annex(st, inner);
            else walk(st, inner);
          }
          return;
        }
        case 'IfStatement':
          walk(n.consequent, blocks);
          walk(n.alternate, blocks);
          return;
        case 'ForStatement':
          walk(n.init, blocks);
          walk(n.body, blocks);
          return;
        case 'ForInStatement':
        case 'ForOfStatement':
          walk(n.left, blocks);
          walk(n.body, blocks);
          return;
        case 'WhileStatement':
        case 'DoWhileStatement':
        case 'LabeledStatement':
        case 'WithStatement':
          walk(n.body, blocks);
          return;
        case 'TryStatement':
          walk(n.block, blocks);
          if (n.handler) walk(n.handler.body, blocks);
          walk(n.finalizer, blocks);
          return;
      }
    };
    const annex = (decl: Node, blocks: Set<string>[]): void => {
      if (fn.strict) return;
      const name = decl.id.name;
      if (top.has(name) || params.has(name) || blocks.some(b => b.has(name))) return;
      a.annexB.set(decl, declare(s, name, s.vars.get(name)?.kind === 'function' ? 'function' : 'var'));
    };
    for (const st of body) {
      if (st.type === 'FunctionDeclaration') declare(s, st.id.name, 'function');
      else walk(st, []);
    }
    declareLexical(s, body);
  };

  // ---- functions
  const newFunction = (node: Node, parent: FunctionInfo | null, outer: Scope | null): FunctionInfo => {
    const body: Node[] = node.type === 'Program' ? node.body : node.body.type === 'BlockStatement' ? node.body.body : [];
    const arrow = node.type === 'ArrowFunctionExpression';
    const params: Node[] = node.params ?? [];
    const fn: FunctionInfo = {
      node,
      parent,
      scope: null as unknown as Scope,
      scopes: [],
      arrow,
      strict: !!node.classScope || node.sourceType === 'module' || (parent?.strict ?? false) || hasUseStrict(body),
      name: node.id?.name ?? '',
      simple: params.every(p => p.type === 'Identifier'),
      thisVar: null,
      argumentsVar: null,
      calleeVar: null,
      registers: 0,
      children: [],
      assignsParam: false,
    };
    a.fnOf.set(node, fn);
    parent?.children.push(fn);
    fn.scope = newScope('function', node, outer, fn);
    params.forEach((p, k) => {
      if (p.type === 'Identifier') declare(fn.scope, p.name, 'param', -1, k);
      else for (const id of boundIdentifiers(p)) declare(fn.scope, id.name, 'param', -1, -1);
    });
    declareVars(fn, body);
    if (node.type === 'FunctionExpression' && node.id && !fn.scope.vars.has(node.id.name)) fn.calleeVar = declare(fn.scope, node.id.name, 'callee');
    return fn;
  };

  // ---- references
  const fnOfScope = (s: Scope): FunctionInfo => s.fn;
  const resolve = (id: Node, name: string, s: Scope, write: boolean): void => {
    const here = fnOfScope(s);
    for (let t: Scope | null = s; t; t = t.parent) {
      let v = t.vars.get(name);
      if (!v && name === 'arguments' && t.kind === 'function' && !t.fn.arrow && t.fn.node.sourceType !== 'module') v = t.fn.argumentsVar ??= declare(t, 'arguments', 'arguments');
      if (!v) continue;
      if (v.scope.fn !== here) v.captured = true;
      a.refs.set(id, v);
      if (LEXICAL.has(v.kind) && !(v.scope.fn === here && id.start >= v.initEnd && v.scope.kind !== 'switch')) a.holeChecks.add(id);
      if (write) {
        v.assigned = true;
        if (v.kind === 'param') v.scope.fn.assignsParam = true;
      }
      return;
    }
    a.refs.set(id, null);
  };
  const resolveThis = (n: Node, s: Scope): void => {
    let f = s.fn;
    while (f.arrow && f.parent) f = f.parent;
    const v = (f.thisVar ??= declare(f.scope, '.this', 'this'));
    if (f !== s.fn) v.captured = true;
    a.refs.set(n, v);
  };

  /** a binding pattern's identifiers as targets (declarations, assignments), and its defaults and keys as expressions */
  const pattern = (p: Node | null, s: Scope, write: boolean): void => {
    if (!p) return;
    switch (p.type) {
      case 'Identifier':
        resolve(p, p.name, s, write);
        return;
      case 'MemberExpression':
        expr(p, s);
        return;
      case 'ObjectPattern':
        for (const q of p.properties) {
          if (q.type === 'RestElement') pattern(q.argument, s, write);
          else {
            if (q.computed) expr(q.key, s);
            pattern(q.value, s, write);
          }
        }
        return;
      case 'ArrayPattern':
        for (const e of p.elements) pattern(e, s, write);
        return;
      case 'RestElement':
        pattern(p.argument, s, write);
        return;
      case 'AssignmentPattern':
        pattern(p.left, s, write);
        name(p.right, p.left.type === 'Identifier' ? p.left.name : null);
        expr(p.right, s);
        return;
      default:
        expr(p, s);
    }
  };
  /** an anonymous function given a name by where it is */
  const name = (value: Node | null | undefined, n: string | null): void => {
    if (n === null) return;
    if (value?.classNameLiteral) {
      value.classNameLiteral.value = n;
      return;
    }
    if (!anonymousFunction(value)) return;
    (value as Node).inferredName ??= n;
  };

  const fnNode = (n: Node, s: Scope): void => {
    const fn = newFunction(n, s.fn, s);
    if (!n.id && typeof n.inferredName === 'string') fn.name = n.inferredName;
    for (const p of n.params) pattern(p, fn.scope, false);
    if (n.body.type === 'BlockStatement') statements(n.body.body, fn.scope);
    else expr(n.body, fn.scope);
  };

  const expr = (n: Node | null, s: Scope): void => {
    if (!n) return;
    switch (n.type) {
      case 'Identifier':
        resolve(n, n.name, s, false);
        return;
      case 'ThisExpression':
        resolveThis(n, s);
        return;
      case 'Literal':
      case 'Super':
      case 'MetaProperty':
      case 'PrivateIdentifier':
        return;
      case 'FunctionExpression':
      case 'ArrowFunctionExpression':
        fnNode(n, s);
        return;
      case 'MemberExpression':
        expr(n.object, s);
        if (n.computed) expr(n.property, s);
        return;
      case 'ObjectExpression':
        for (const p of n.properties) {
          if (p.type === 'SpreadElement') expr(p.argument, s);
          else {
            if (p.computed) expr(p.key, s);
            else if (p.kind === 'init' && !p.method) name(p.value, staticKey(p));
            if (p.kind === 'get' || p.kind === 'set') {
              const k = staticKey(p);
              if (k !== null && !p.value.id) p.value.inferredName = `${p.kind} ${k}`;
            } else if (p.method) name(p.value, staticKey(p));
            if (p.shorthand && p.value.type === 'Identifier') resolve(p.value, p.value.name, s, false);
            else expr(p.value, s);
          }
        }
        return;
      case 'AssignmentExpression':
        if (n.left.type === 'Identifier' && (n.operator === '=' || n.operator === '&&=' || n.operator === '||=' || n.operator === '??=')) name(n.right, n.left.name);
        if (n.left.type === 'Identifier') resolve(n.left, n.left.name, s, true);
        else pattern(n.left, s, true);
        expr(n.right, s);
        return;
      case 'UpdateExpression':
        if (n.argument.type === 'Identifier') resolve(n.argument, n.argument.name, s, true);
        else expr(n.argument, s);
        return;
      case 'ClassExpression':
      case 'ClassDeclaration':
        // refused by the generator; its parts are resolved so that nothing is left unknown
        if (n.superClass) expr(n.superClass, s);
        return;
      default:
        for (const c of children(n)) expr(c, s);
    }
  };

  const declarators = (d: Node, s: Scope): void => {
    for (const x of d.declarations) {
      if (x.id.type === 'Identifier') name(x.init, x.id.name);
      // the initializer first: a reference in it to the binding is before the binding's end
      expr(x.init, s);
      pattern(x.id, s, d.kind === 'var' && !!x.init);
    }
  };

  const block = (n: Node, body: Node[], s: Scope, kind: ScopeKind = 'block'): void => {
    const b = newScope(kind, n, s, s.fn);
    declareLexical(b, body);
    statements(body, b);
  };

  const statement = (n: Node | null, s: Scope): void => {
    if (!n) return;
    switch (n.type) {
      case 'BlockStatement':
        block(n, n.body, s);
        return;
      case 'VariableDeclaration':
        declarators(n, s);
        return;
      case 'FunctionDeclaration': {
        fnNode(n, s);
        // its binding in the block (or the function), and Annex B's var
        resolve(n.id, n.id.name, s, false);
        const v = a.annexB.get(n);
        if (v) v.assigned = true;
        return;
      }
      case 'ClassDeclaration':
        expr(n, s);
        return;
      case 'ExpressionStatement':
        expr(n.expression, s);
        return;
      case 'IfStatement':
        expr(n.test, s);
        statement(n.consequent, s);
        statement(n.alternate, s);
        return;
      case 'ForStatement': {
        let inner = s;
        if (n.init?.type === 'VariableDeclaration' && n.init.kind !== 'var') {
          inner = newScope('for', n, s, s.fn);
          declareLexical(inner, [n.init]);
        }
        if (n.init?.type === 'VariableDeclaration') declarators(n.init, inner);
        else expr(n.init, inner);
        expr(n.test, inner);
        expr(n.update, inner);
        statement(n.body, inner);
        return;
      }
      case 'ForInStatement':
      case 'ForOfStatement': {
        expr(n.right, s);
        let inner = s;
        if (n.left.type === 'VariableDeclaration' && n.left.kind !== 'var') {
          inner = newScope('each', n, s, s.fn);
          for (const id of boundIdentifiers(n.left.declarations[0].id)) declare(inner, id.name, n.left.kind, n.left.end);
        }
        if (n.left.type === 'VariableDeclaration') pattern(n.left.declarations[0].id, inner, n.left.kind === 'var');
        else pattern(n.left, inner, true);
        statement(n.body, inner);
        return;
      }
      case 'WhileStatement':
        expr(n.test, s);
        statement(n.body, s);
        return;
      case 'DoWhileStatement':
        statement(n.body, s);
        expr(n.test, s);
        return;
      case 'ReturnStatement':
      case 'ThrowStatement':
        expr(n.argument, s);
        return;
      case 'TryStatement':
        statement(n.block, s);
        if (n.handler) {
          const c = newScope('catch', n.handler, s, s.fn);
          for (const id of boundIdentifiers(n.handler.param)) declare(c, id.name, 'catch');
          if (n.handler.param) pattern(n.handler.param, c, false);
          statement(n.handler.body, c);
        }
        statement(n.finalizer, s);
        return;
      case 'SwitchStatement': {
        expr(n.discriminant, s);
        const sw = newScope('switch', n, s, s.fn);
        const stmts = n.cases.flatMap((c: Node) => c.consequent);
        declareLexical(sw, stmts);
        for (const c of n.cases) {
          expr(c.test, sw);
          statements(c.consequent, sw);
        }
        return;
      }
      case 'LabeledStatement':
        statement(n.body, s);
        return;
      case 'WithStatement':
        expr(n.object, s);
        statement(n.body, s);
        return;
      case 'BreakStatement':
      case 'ContinueStatement':
      case 'EmptyStatement':
      case 'DebuggerStatement':
        return;
      default:
        for (const c of children(n)) expr(c, s);
    }
  };
  const statements = (body: Node[], s: Scope): void => {
    for (const st of body) statement(st, s);
  };

  a.root = newFunction(program, null, null);
  statements(program.body, a.root.scope);
  for (const fn of a.fnOf.values()) allocate(fn);
  return a;
}

/** the child nodes of a node, in source order */
export function children(n: Node): Node[] {
  const out: Node[] = [];
  for (const k in n) {
    if (k === 'type' || k === 'start' || k === 'end' || k === 'loc' || k === 'range' || k === 'inferredName') continue;
    const v = n[k];
    if (Array.isArray(v)) {
      for (const x of v) if (x && typeof x.type === 'string') out.push(x);
    } else if (v && typeof v === 'object' && typeof v.type === 'string') out.push(v);
  }
  return out.sort((a, b) => a.start - b.start);
}

/** where each binding of a function lives: a captured one in a context slot, the others in registers */
function allocate(fn: FunctionInfo): void {
  let regs = 0;
  for (const s of fn.scopes) {
    for (const v of s.vars.values()) {
      if (v.captured) {
        v.location = { kind: 'context', slot: s.slots++ };
        s.hasContext = true;
      } else if (v.kind === 'param' && v.param >= 0) v.location = { kind: 'register', operand: 3 + v.param };
      else if (v.kind === 'this') v.location = { kind: 'register', operand: 2 };
      else v.location = { kind: 'register', operand: -7 - regs++ };
    }
  }
  fn.registers = regs;
}

export { FUNCTIONS };
