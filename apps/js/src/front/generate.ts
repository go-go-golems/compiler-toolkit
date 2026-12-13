// front/generate.ts — JavaScript source to the bytecode ign reads: every function of the program, eagerly, every constant
// exact (CTK-JS-019 design-doc/01, D2, D3, D5). The structure is V8's BytecodeGenerator
// (src/interpreter/bytecode-generator.cc, V8 12.4): an accumulator machine; an expression is visited for its value in
// the accumulator, into a register, for effect, or for a jump on its truth; registers are the bindings' first
// (scopes.ts allocates them), then temporaries in stack order.
//
// Control: loops, labels and switches are breakable control scopes that know the context depth to restore; a
// try/finally is a control scope that defers break, continue and return through its finally block (a token register
// says which, a result register holds the value or the exception) and dispatches on the token after it, with
// SwitchOnSmiNoFeedback; a try/catch saves the context in a register the handler table names. for-of and array
// destructuring follow V8's iteration protocol and close the iterator on an abrupt exit (BuildFinalizeIteration).
//
// What ign cannot run is refused per function (D6): the function is left out of the program, as a function node never
// called is left out of a capture, and calling it is the interpreter's error.

import { parse } from 'acorn';
import { lowerClasses } from './classes.ts';
import { rankKeys } from '../program.ts';
import type { BytecodeFunction, Program } from '../program.ts';
import { isSmi, v8Literal } from '../literals.ts';
import { Assembler, CLOSURE_REG, Label, THIS_REG, arg, reg } from './assembler.ts';
import { analyze, boundIdentifiers } from './scopes.ts';
import type { Analysis, FunctionInfo, Scope } from './scopes.ts';
import type { Node } from './syntax.ts';
import { NATIVE_PREFIX, isArrayIndex } from './syntax.ts';
import { arrayLiteral, objectLiteral } from './aggregates.ts';
import { arrayPattern, assignment, memberRef, objectPattern, storeRef, update } from './assignment.ts';
import { enterScope, exitScope, hoistFunctions, initLexical, loadIdentifier, loadVar, storeIdentifier, storeVar } from './bindings.ts';
import { doReturn, jumpOut, switchStatement, tryStatement } from './control.ts';
import { doWhileLoop, forIn, forLoop, forOf, whileLoop } from './iteration.ts';
import { binary, call, construct, logical, member, template, unary } from './operators.ts';

export class FrontEndError extends Error {
  declare pos: number;
  declare what: string;
  constructor(what: string, pos: number) {
    super(`${what} (at ${pos})`);
    this.name = 'FrontEndError';
    this.what = what;
    this.pos = pos;
  }
}

export interface SourceProgram {
  program: Program;
  /** the functions left out, and why (D6) */
  refused: { fn: string; error: FrontEndError }[];
}

/** acorn's options: the program is a function body, as the capture compiles it (driver.cjs: vm.compileFunction) */
export const PARSE_OPTIONS = { ecmaVersion: 'latest', sourceType: 'script', allowReturnOutsideFunction: true, allowHashBang: true } as const;

/** Compile a program's text: every function it contains. A syntax error is acorn's SyntaxError. */
export function compileSource(text: string, opts: { script?: boolean } = {}): SourceProgram {
  return compileTree(parseProgram(text, opts.script));
}

export function compileTree(ast: Node): SourceProgram {
  const a = analyze(lowerClasses(ast));
  const functions = new Map<string, BytecodeFunction>();
  const refused: SourceProgram['refused'] = [];
  const why = new Map<string, string>();
  const ids = new Map<FunctionInfo, string>();
  const used = new Set<string>();
  let anonymous = 0;
  for (const fn of a.fnOf.values()) {
    let id = fn.parent === null ? 'main' : fn.name || `f${anonymous++}`;
    for (let n = 2; used.has(id); n++) id = `${fn.name || 'f'}#${n}`;
    used.add(id);
    ids.set(fn, id);
  }
  let root: BytecodeFunction | null = null;
  for (const fn of a.fnOf.values()) {
    try {
      const f = new FunctionGenerator(fn, a, ids.get(fn)!).generate();
      if (fn.strict) f.strict = true;
      if (ast.file) {
        f.file = ast.file;
        f.moduleSlots = ast.importSlots.size;
      }
      functions.set(f.address, f);
      if (fn.parent === null) root = f;
    } catch (e) {
      if (!(e instanceof FrontEndError)) throw e;
      if (fn.parent === null) throw e;
      refused.push({ fn: ids.get(fn)!, error: e });
      why.set(addressOf(fn.node), e.what);
    }
  }
  rankKeys(functions.values());
  return { program: { strict: a.root.strict, root: root!, functions, refused: why }, refused };
}

export function parseProgram(text: string, script = false): Node {
  // `script`: the text is a script, where `return` outside a function is a syntax error (test262)
  const options = script ? { ...PARSE_OPTIONS, allowReturnOutsideFunction: false } : PARSE_OPTIONS;
  try {
    return parse(text, options) as unknown as Node;
  } catch (e) {
    const natives = text.replace(/(^|[^\w$])%([A-Z_]\w*)\(/g, `$1${NATIVE_PREFIX}$2(`);
    if (natives === text) throw e;
    return parse(natives, options) as unknown as Node;
  }
}

/** a function's address: its place in the source (the program's own is `src@root`) */
export const addressOf = (n: Node): string => n.address ?? (n.type === 'Program' ? 'src@root' : `src@${n.start}`);

/** the bytecodes after which the accumulator holds a boolean */
const BOOLEAN = new Set(['TestEqual', 'TestEqualStrict', 'TestLessThan', 'TestGreaterThan', 'TestLessThanOrEqual', 'TestGreaterThanOrEqual', 'TestInstanceOf', 'TestIn', 'TestReferenceEqual', 'TestNull', 'TestUndefined', 'TestUndetectable', 'TestTypeOf', 'LogicalNot', 'ToBooleanLogicalNot', 'LdaTrue', 'LdaFalse', 'ForInContinue', 'DeletePropertyStrict', 'DeletePropertySloppy']);
/** V8's JSRegExp::Flags bits (ir.ts reads them back) */
const REGEXP_BITS: Record<string, number> = { g: 0, i: 1, m: 2, y: 3, u: 4, s: 5, l: 6, d: 7, v: 8 };


export type Control =
  | { kind: 'breakable'; labels: string[]; loop: boolean; breakL: Label; continueL: Label | null; ctxDepth: number; continueDepth: number; plain: boolean }
  | { kind: 'finally'; token: number; result: number; entry: Label; commands: Command[]; ctxDepth: number };
export type Command = { kind: 'return' } | { kind: 'break' | 'continue'; target: Control };

// ---------------------------------------------------------------- one function
export class FunctionGenerator {
  declare fn: FunctionInfo;
  declare a: Analysis;
  declare id: string;
  asm = new Assembler();
  /** the next temporary register, and the most used */
  private next: number;
  private max: number;
  /** the scope the code being generated is in */
  scope: Scope;
  /** the contexts this function pushed, innermost last, each with the register that holds the one before it */
  ctx: { scope: Scope; saved: number }[] = [];
  control: Control[] = [];
  loopDepth = 0;
  /** whether the accumulator holds a boolean (JumpIfTrue/JumpIfFalse need one: verify-ign.ts's booleanBranchProblems) */
  accBoolean = false;
  /** the label an optional chain's `?.` jumps to when its object is undefined or null */
  nullish: Label | null = null;
  private scopeConstants = new Map<Scope, number>();

  constructor(fn: FunctionInfo, a: Analysis, id: string) {
    this.fn = fn;
    this.a = a;
    this.id = id;
    this.next = fn.registers;
    this.max = fn.registers;
    this.scope = fn.scope;
  }

  refuse(what: string, n: Node): never {
    throw new FrontEndError(what, n.start);
  }

  // ---- emission
  emit(name: string, ...ops: (number | Label)[]): void {
    this.asm.emit(name, ...ops);
    if (BOOLEAN.has(name)) this.accBoolean = true;
    else if (!/^(Star\d*|Mov|PushContext|PopContext|Jump.*|StaCurrentContextSlot|StaContextSlot|StaInArrayLiteral|Define.*|Debugger)$/.test(name)) this.accBoolean = false;
  }
  bind(l: Label): void {
    this.asm.bind(l);
    this.accBoolean = false;
  }
  temp(): number {
    const r = reg(this.next++);
    if (this.next > this.max) this.max = this.next;
    return r;
  }
  temps(n: number): number[] {
    return Array.from({ length: n }, () => this.temp());
  }
  mark(): number {
    return this.next;
  }
  reset(m: number): void {
    this.next = m;
  }
  slot(): number {
    return this.asm.slot();
  }
  str(s: string): number {
    return this.asm.name(s);
  }
  scopeConstant(s: Scope, kind: string): number {
    let k = this.scopeConstants.get(s);
    if (k === undefined) this.scopeConstants.set(s, (k = this.asm.constant({ kind: 'scope', scope: kind, slots: s.slots - 2 })));
    return k;
  }

  private site = 0;

  // A resume block has only one predecessor, the entry dispatcher. The payload
  // becomes the result of the expression, or a throw in the original try range.
  suspend(n: Node, purpose: 'await' | 'start' | 'yield' | 'yield*'): void {
    this.asm.position(n.start);
    this.emit('SuspendGenerator', CLOSURE_REG, reg(0), this.next, this.site++);
    this.asm.code[this.asm.code.length - 1].symbols[0] = purpose;
    this.asm.position(n.start);
    this.emit('ResumeGenerator', CLOSURE_REG, reg(0), this.next);
    if (purpose === 'await') return;
    // Return from the suspension point through the enclosing finally blocks.
    const m = this.mark();
    const completion = this.temp();
    const normal = new Label();
    this.emit('Star', completion);
    this.emit('GetNamedProperty', completion, this.str('returning'), this.slot());
    this.emit('JumpIfToBooleanFalse', normal);
    this.emit('GetNamedProperty', completion, this.str('value'), this.slot());
    doReturn(this);
    this.bind(normal);
    this.emit('GetNamedProperty', completion, this.str('value'), this.slot());
    this.reset(m);
  }

  // ---- the function
  generate(): BytecodeFunction {
    const fn = this.fn;
    const node = fn.node;
    const resumeKind = node.generator ? (node.async ? 'async-generator' : 'generator') : node.async ? 'async' : undefined;
    if (fn.argumentsVar && !fn.strict && fn.simple && fn.assignsParam) this.refuse('mapped arguments (a sloppy function that assigns a parameter and reads arguments)', node);
    const s = fn.scope;
    if (s.hasContext) {
      const saved = this.temp();
      this.emit('CreateFunctionContext', this.scopeConstant(s, 'FUNCTION_SCOPE'), s.slots - 2);
      this.emit('PushContext', saved);
      this.ctx.push({ scope: s, saved });
    }
    const params: Node[] = node.params ?? [];
    // captured parameters and the receiver into their slots; arguments; the function's own name
    for (const v of s.vars.values()) {
      if (v.kind === 'param' && v.param >= 0 && v.location?.kind === 'context') {
        this.emit('Ldar', arg(v.param));
        storeVar(this, v);
      }
    }
    if (fn.thisVar?.location?.kind === 'context') {
      this.emit('Ldar', THIS_REG);
      storeVar(this, fn.thisVar);
    }
    if (fn.argumentsVar) {
      this.emit('CreateUnmappedArguments');
      storeVar(this, fn.argumentsVar);
    }
    if (fn.calleeVar) {
      this.emit('Ldar', CLOSURE_REG);
      storeVar(this, fn.calleeVar);
    }
    // parameters with defaults, patterns and the rest
    params.forEach((p, k) => {
      if (p.type === 'Identifier') return;
      const m = this.mark();
      if (p.type === 'RestElement') {
        this.emit('CreateRestParameter');
        this.assign(p.argument, 'init');
      } else if (p.type === 'AssignmentPattern') {
        const have = new Label();
        this.emit('Ldar', arg(k));
        this.emit('JumpIfNotUndefined', have);
        this.expr(p.right);
        this.bind(have);
        this.assign(p.left, 'init');
      } else {
        this.emit('Ldar', arg(k));
        this.assign(p, 'init');
      }
      this.reset(m);
    });
    const body: Node[] = node.type === 'Program' ? node.body : node.body.type === 'BlockStatement' ? node.body.body : [];
    if (node.generator) {
      this.emit('LdaUndefined');
      this.suspend(node, 'start');
    }
    initLexical(this, s);
    hoistFunctions(this, body);
    if (node.type === 'ArrowFunctionExpression' && node.body.type !== 'BlockStatement') {
      this.expr(node.body);
      doReturn(this);
    } else {
      this.statements(body);
      this.emit('LdaUndefined');
      this.emit('Return');
    }
    const parameterCount = 1 + params.filter(p => p.type !== 'RestElement').length;
    const result = this.asm.finish({ resumeKind, id: this.id, name: fn.name, address: addressOf(node), parameterCount, registerCount: this.max });
    if (resumeKind === 'generator' && mapsIterable(node)) result.mapsIterable = true;
    return result;
  }

  // ---- statements
  statements(body: Node[]): void {
    for (const st of body) this.statement(st);
  }
  statement(n: Node, labels: string[] = []): void {
    this.asm.position(n.start);
    switch (n.type) {
      case 'EmptyStatement':
        return;
      case 'DebuggerStatement':
        return this.emit('Debugger');
      case 'ExpressionStatement':
        return this.effect(n.expression);
      case 'VariableDeclaration':
        return this.declaration(n);
      case 'FunctionDeclaration': {
        // made at its scope's start; Annex B.3.3's var gets it here
        const v = this.a.annexB.get(n);
        if (v) {
          loadIdentifier(this, n.id);
          storeVar(this, v);
        }
        return;
      }
      case 'ClassDeclaration':
        return this.refuse('a class', n);
      case 'BlockStatement':
        if (labels.length) return this.labeled(n, labels);
        return this.block(n);
      case 'IfStatement': {
        if (labels.length) return this.labeled(n, labels);
        const els = new Label();
        const end = new Label();
        this.jumpIfFalse(n.test, els);
        this.statement(n.consequent);
        if (n.alternate) {
          this.emit('Jump', end);
          this.bind(els);
          this.statement(n.alternate);
          this.bind(end);
        } else this.bind(els);
        return;
      }
      case 'LabeledStatement':
        return this.statement(n.body, [...labels, n.label.name]);
      case 'WhileStatement':
        return whileLoop(this, n, labels);
      case 'DoWhileStatement':
        return doWhileLoop(this, n, labels);
      case 'ForStatement':
        return forLoop(this, n, labels);
      case 'ForInStatement':
        return forIn(this, n, labels);
      case 'ForOfStatement':
        if (n.await && !this.fn.node.async) return this.refuse('top-level for await', n);
        return forOf(this, n, labels);
      case 'SwitchStatement':
        return switchStatement(this, n, labels);
      case 'BreakStatement':
        return jumpOut(this, 'break', n.label?.name ?? null, n);
      case 'ContinueStatement':
        return jumpOut(this, 'continue', n.label?.name ?? null, n);
      case 'ReturnStatement':
        if (n.argument) this.expr(n.argument);
        else this.emit('LdaUndefined');
        if (n.argument && this.fn.node.async && this.fn.node.generator) this.suspend(n, 'await');
        return doReturn(this);
      case 'ThrowStatement':
        this.expr(n.argument);
        this.asm.position(n.start);
        return this.emit('Throw');
      case 'TryStatement':
        if (labels.length) return this.labeled(n, labels);
        return tryStatement(this, n);
      case 'WithStatement':
        return this.refuse('a with statement', n);
      default:
        return this.refuse(`a statement ${n.type}`, n);
    }
  }
  block(n: Node): void {
    const s = this.a.scopeOf.get(n);
    const m = this.mark();
    const outer = enterScope(this, s, n.body);
    this.statements(n.body);
    exitScope(this, s, outer);
    this.reset(m);
  }
  /** a statement with labels that is not a loop: a break target */
  labeled(n: Node, labels: string[]): void {
    const c: Control = { kind: 'breakable', labels, loop: false, breakL: new Label(), continueL: null, ctxDepth: this.ctx.length, continueDepth: this.ctx.length, plain: false };
    this.control.push(c);
    this.statement(n);
    this.control.pop();
    this.bind(c.breakL);
  }
  declaration(n: Node): void {
    if (n.kind !== 'var' && n.kind !== 'let' && n.kind !== 'const') return this.refuse(`a ${n.kind} declaration`, n);
    for (const d of n.declarations) {
      const m = this.mark();
      if (d.init) {
        this.expr(d.init);
        this.assign(d.id, n.kind === 'var' ? 'var' : 'init');
      } else if (n.kind !== 'var') {
        this.emit('LdaUndefined');
        this.assign(d.id, 'init');
      }
      this.reset(m);
    }
  }

  // ---- expressions
  /** an expression for effect only */
  effect(n: Node): void {
    if (n.type === 'AssignmentExpression') return assignment(this, n, false);
    if (n.type === 'UpdateExpression') return update(this, n, false);
    if (n.type === 'SequenceExpression') return n.expressions.forEach((e: Node) => this.effect(e));
    this.expr(n);
  }
  /** an expression's value into a new register */
  toRegister(n: Node): number {
    const r = this.temp();
    this.expr(n);
    this.emit('Star', r);
    return r;
  }
  jumpIfFalse(n: Node, l: Label): void {
    if (n.type === 'UnaryExpression' && n.operator === '!') return this.jumpIfTrue(n.argument, l);
    if (n.type === 'LogicalExpression' && n.operator === '&&') {
      this.jumpIfFalse(n.left, l);
      return this.jumpIfFalse(n.right, l);
    }
    if (n.type === 'LogicalExpression' && n.operator === '||') {
      const t = new Label();
      this.jumpIfTrue(n.left, t);
      this.jumpIfFalse(n.right, l);
      return this.bind(t);
    }
    this.expr(n);
    this.emit(this.accBoolean ? 'JumpIfFalse' : 'JumpIfToBooleanFalse', l);
  }
  jumpIfTrue(n: Node, l: Label): void {
    if (n.type === 'UnaryExpression' && n.operator === '!') return this.jumpIfFalse(n.argument, l);
    if (n.type === 'LogicalExpression' && n.operator === '||') {
      this.jumpIfTrue(n.left, l);
      return this.jumpIfTrue(n.right, l);
    }
    if (n.type === 'LogicalExpression' && n.operator === '&&') {
      const f = new Label();
      this.jumpIfFalse(n.left, f);
      this.jumpIfTrue(n.right, l);
      return this.bind(f);
    }
    this.expr(n);
    this.emit(this.accBoolean ? 'JumpIfTrue' : 'JumpIfToBooleanTrue', l);
  }

  /** a primitive constant into the accumulator */
  constant(value: unknown, n: Node): void {
    if (value === null) return this.emit('LdaNull');
    if (value === true) return this.emit('LdaTrue');
    if (value === false) return this.emit('LdaFalse');
    if (value === undefined) return this.emit('LdaUndefined');
    if (typeof value === 'number') {
      if (value === 0 && !Object.is(value, -0)) return this.emit('LdaZero');
      if (isSmi(value)) return this.emit('LdaSmi', value);
      return this.emit('LdaConstant', this.asm.constant({ kind: 'number', value }));
    }
    if (typeof value === 'string') return this.emit('LdaConstant', this.str(value));
    this.refuse(typeof value === 'bigint' ? 'a BigInt literal' : `a constant ${typeof value}`, n);
  }

  expr(n: Node): void {
    const lit = n.type === 'Literal' || n.type === 'UnaryExpression' || n.type === 'BinaryExpression' || n.type === 'TemplateLiteral' ? v8Literal(n) : undefined;
    if (lit) return this.constant(lit.value, n);
    switch (n.type) {
      case 'ClassBuilder':
        return this.emit('LdaConstant', this.asm.constant({ kind: 'class-builder', publicMethods: n.publicMethods }));
      case 'Literal':
        if (n.regex) {
          let bits = 0;
          for (const ch of n.regex.flags as string) bits |= 1 << REGEXP_BITS[ch];
          return this.emit('CreateRegExpLiteral', this.str(n.regex.pattern), this.slot(), bits);
        }
        return this.constant(n.value, n);
      case 'Identifier':
        return loadIdentifier(this, n);
      case 'ThisExpression':
        return loadVar(this, this.a.refs.get(n)!);
      case 'TemplateLiteral':
        return template(this, n);
      case 'ArrayExpression':
        return arrayLiteral(this, n);
      case 'ObjectExpression':
        return objectLiteral(this, n);
      case 'FunctionExpression':
      case 'ArrowFunctionExpression':
        return this.closure(n);
      case 'UnaryExpression':
        return unary(this, n);
      case 'UpdateExpression':
        return update(this, n, true);
      case 'BinaryExpression':
        return binary(this, n);
      case 'LogicalExpression':
        return logical(this, n);
      case 'ConditionalExpression': {
        const els = new Label();
        const end = new Label();
        this.jumpIfFalse(n.test, els);
        this.expr(n.consequent);
        this.emit('Jump', end);
        this.bind(els);
        this.expr(n.alternate);
        return this.bind(end);
      }
      case 'AssignmentExpression':
        return assignment(this, n, true);
      case 'SequenceExpression':
        n.expressions.slice(0, -1).forEach((e: Node) => this.effect(e));
        return this.expr(n.expressions[n.expressions.length - 1]);
      case 'CallExpression':
        return call(this, n);
      case 'NewExpression':
        return construct(this, n);
      case 'MemberExpression':
        return member(this, n);
      case 'ChainExpression': {
        const outer = this.nullish;
        const nullish = (this.nullish = new Label());
        const end = new Label();
        this.expr(n.expression);
        this.emit('Jump', end);
        this.bind(nullish);
        this.emit('LdaUndefined');
        this.bind(end);
        this.nullish = outer;
        return;
      }
      case 'ClassExpression':
        return this.refuse('a class', n);
      case 'TaggedTemplateExpression': {
        const first = { type: 'TemplateObject', start: n.quasi.start, end: n.quasi.end, parts: n.quasi.quasis };
        return call(this, { ...n, callee: n.tag, arguments: [first, ...n.quasi.expressions] });
      }
      case 'TemplateObject': {
        const raw = n.parts.map((part: Node) => part.value.raw);
        const cooked = n.parts.map((part: Node) => part.value.cooked);
        this.asm.position(n.start);
        return this.emit('GetTemplateObject', this.asm.constant({ kind: 'template', raw, cooked }), this.slot());
      }
      case 'YieldExpression':
        if (n.argument) this.expr(n.argument);
        else this.emit('LdaUndefined');
        if (!n.delegate && this.fn.node.async) this.suspend(n, 'await');
        return this.suspend(n, n.delegate ? 'yield*' : 'yield');
      case 'AwaitExpression':
        if (!this.fn.node.async) return this.refuse('top-level await', n);
        this.expr(n.argument);
        return this.suspend(n, 'await');
      case 'MetaProperty':
        return this.refuse(`${n.meta.name}.${n.property.name}`, n);
      case 'Super':
        return this.refuse('super', n);
      case 'ImportExpression':
        if (!this.a.root.node.importSlots) return this.refuse('import() outside a module package', n);
        {
          const m = this.mark();
          const callee = this.temp(), arg = this.temp();
          this.emit('LdaModuleVariable', 0, 0);
          this.emit('Star', callee);
          this.expr(n.source);
          this.emit('Star', arg);
          this.asm.position(n.start);
          this.emit('CallUndefinedReceiver1', callee, arg, this.slot());
          this.reset(m);
          return;
        }
      default:
        return this.refuse(`an expression ${n.type}`, n);
    }
  }

  closure(n: Node): void {
    const fn = this.a.fnOf.get(n)!;
    const k = this.asm.constant({ kind: 'function', address: addressOf(n), name: fn.name });
    this.emit('CreateClosure', k, this.asm.cell(), 2);
  }

  /** a property key that is a name: a non-computed one, or a string literal that is not an array index */
  namedKey(n: Node): string | null {
    if (n.property.type === 'PrivateIdentifier') this.refuse('a private name', n);
    if (!n.computed) return n.property.name;
    const p = n.property;
    if (p.type === 'Literal' && typeof p.value === 'string' && !isArrayIndex(p.value)) return p.value;
    return null;
  }
  /** the accumulator into a target: an identifier, a member (assignments), a pattern. `init` initializes a lexical
   * binding (no hole check), `var` a var declaration's, `assign` assigns; the value stays in the accumulator */
  assign(t: Node, mode: 'init' | 'var' | 'assign'): void {
    switch (t.type) {
      case 'Identifier':
        return storeIdentifier(this, t, mode === 'init');
      case 'MemberExpression': {
        const m = this.mark();
        const v = this.temp();
        this.emit('Star', v);
        const r = memberRef(this, t);
        this.emit('Ldar', v);
        storeRef(this, r, true);
        this.reset(m);
        return;
      }
      case 'AssignmentPattern': {
        const have = new Label();
        this.emit('JumpIfNotUndefined', have);
        this.expr(t.right);
        this.bind(have);
        return this.assign(t.left, mode);
      }
      case 'ObjectPattern':
        return objectPattern(this, t, mode);
      case 'ArrayPattern':
        return arrayPattern(this, t, mode);
      default:
        return this.refuse(`an assignment target ${t.type}`, t);
    }
  }
}

export { boundIdentifiers };

// A single suspension in a straight for-of can use a cursor instead of
// materializing a resumable register frame. No source names are prescribed.
function mapsIterable(fn: Node): boolean {
  if (!fn.params) return false; // a module's top level, which modules.ts makes a generator
  const [items, mapper] = fn.params;
  if (fn.params.length !== 2 || items.type !== 'Identifier' || mapper.type !== 'Identifier' || items.name === mapper.name) return false;
  const [loop] = fn.body.body;
  if (fn.body.body.length !== 1 || loop.type !== 'ForOfStatement' || loop.await ||
      loop.right.type !== 'Identifier' || loop.right.name !== items.name || loop.left.type !== 'VariableDeclaration' ||
      loop.left.kind !== 'const' || loop.left.declarations.length !== 1) return false;
  const variable = loop.left.declarations[0].id;
  if (variable.type !== 'Identifier' || [items.name, mapper.name].includes(variable.name)) return false;
  const body = loop.body.type === 'BlockStatement' ? loop.body.body : [loop.body];
  const expr = body[0]?.expression;
  const call = expr?.argument;
  return body.length === 1 && body[0].type === 'ExpressionStatement' && expr?.type === 'YieldExpression' && !expr.delegate &&
    call?.type === 'CallExpression' && !call.optional && call.callee.type === 'Identifier' && call.callee.name === mapper.name &&
    call.arguments.length === 1 && call.arguments[0].type === 'Identifier' && call.arguments[0].name === variable.name;
}
