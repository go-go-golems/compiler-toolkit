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
import type { BytecodeFunction, Constant, LiteralValue, Program } from '../program.ts';
import { boilerplateOf, isProto, shapeOf, v8Literal } from '../source.ts';
import { Assembler, CLOSURE_REG, CONTEXT_REG, Label, RUNTIME_IDS, THIS_REG, arg, reg } from './assembler.ts';
import { analyze, boundIdentifiers, isLexical, staticKey } from './scopes.ts';
import type { Analysis, FunctionInfo, Scope, Variable } from './scopes.ts';

type Node = { type: string; start: number; end: number; [k: string]: any };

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

/** V8's natives syntax (`%HaveSameMap(a, b)`, which the capture allows: --allow-natives-syntax) is no JavaScript: when
 * the text does not parse, each `%Name(` becomes a call of `ᐅName`, one character for one, which the generator makes a
 * CallRuntime of the runtime function Name (assembler.ts, RUNTIME_IDS) */
export const NATIVE_PREFIX = 'ᐅ';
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

/** `.1`, `.2`… on keys that repeat, in source order (program.ts does the same for a listing) */
function rankKeys(fns: Iterable<BytecodeFunction>): void {
  const by = new Map<string, BytecodeFunction[]>();
  for (const f of fns) by.set(f.key, [...(by.get(f.key) ?? []), f]);
  for (const same of by.values()) {
    if (same.length < 2) continue;
    same.forEach((f, i) => (f.key = `${f.key}.${i + 1}`));
  }
}

// ---------------------------------------------------------------- tables
const BINARY: Record<string, string> = { '+': 'Add', '-': 'Sub', '*': 'Mul', '/': 'Div', '%': 'Mod', '**': 'Exp', '|': 'BitwiseOr', '^': 'BitwiseXor', '&': 'BitwiseAnd', '<<': 'ShiftLeft', '>>': 'ShiftRight', '>>>': 'ShiftRightLogical' };
const COMPARE: Record<string, [string, boolean]> = { '<': ['TestLessThan', false], '>': ['TestGreaterThan', false], '<=': ['TestLessThanOrEqual', false], '>=': ['TestGreaterThanOrEqual', false], '==': ['TestEqual', false], '!=': ['TestEqual', true], '===': ['TestEqualStrict', false], '!==': ['TestEqualStrict', true], instanceof: ['TestInstanceOf', false], in: ['TestIn', false] };
/** the bytecodes after which the accumulator holds a boolean */
const BOOLEAN = new Set(['TestEqual', 'TestEqualStrict', 'TestLessThan', 'TestGreaterThan', 'TestLessThanOrEqual', 'TestGreaterThanOrEqual', 'TestInstanceOf', 'TestIn', 'TestReferenceEqual', 'TestNull', 'TestUndefined', 'TestUndetectable', 'TestTypeOf', 'LogicalNot', 'ToBooleanLogicalNot', 'LdaTrue', 'LdaFalse', 'ForInContinue', 'DeletePropertyStrict', 'DeletePropertySloppy']);
/** V8's JSRegExp::Flags bits (ir.ts reads them back) */
const REGEXP_BITS: Record<string, number> = { g: 0, i: 1, m: 2, y: 3, u: 4, s: 5, l: 6, d: 7, v: 8 };

const isSmi = (x: number): boolean => Number.isInteger(x) && x >= -0x80000000 && x <= 0x7fffffff && !Object.is(x, -0);
const isArrayIndex = (s: string): boolean => /^(0|[1-9]\d*)$/.test(s) && Number(s) < 4294967295;
const anonymousFunction = (n: Node | null | undefined): boolean => !!n && ((n.type === 'FunctionExpression' && !n.id) || n.type === 'ArrowFunctionExpression');

type Control =
  | { kind: 'breakable'; labels: string[]; loop: boolean; breakL: Label; continueL: Label | null; ctxDepth: number; continueDepth: number; plain: boolean }
  | { kind: 'finally'; token: number; result: number; entry: Label; commands: Command[]; ctxDepth: number };
type Command = { kind: 'return' } | { kind: 'break' | 'continue'; target: Control };

// ---------------------------------------------------------------- one function
class FunctionGenerator {
  declare fn: FunctionInfo;
  declare a: Analysis;
  declare id: string;
  asm = new Assembler();
  /** the next temporary register, and the most used */
  private next: number;
  private max: number;
  /** the scope the code being generated is in */
  private scope: Scope;
  /** the contexts this function pushed, innermost last, each with the register that holds the one before it */
  private ctx: { scope: Scope; saved: number }[] = [];
  private control: Control[] = [];
  private loopDepth = 0;
  /** whether the accumulator holds a boolean (JumpIfTrue/JumpIfFalse need one: verify-ign.ts's booleanBranchProblems) */
  private accBoolean = false;
  /** the label an optional chain's `?.` jumps to when its object is undefined or null */
  private nullish: Label | null = null;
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
    this.doReturn();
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
        this.storeVar(v);
      }
    }
    if (fn.thisVar?.location?.kind === 'context') {
      this.emit('Ldar', THIS_REG);
      this.storeVar(fn.thisVar);
    }
    if (fn.argumentsVar) {
      this.emit('CreateUnmappedArguments');
      this.storeVar(fn.argumentsVar);
    }
    if (fn.calleeVar) {
      this.emit('Ldar', CLOSURE_REG);
      this.storeVar(fn.calleeVar);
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
    this.initLexical(s);
    this.hoistFunctions(body);
    if (node.type === 'ArrowFunctionExpression' && node.body.type !== 'BlockStatement') {
      this.expr(node.body);
      this.doReturn();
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

  /** a scope's lexical bindings start as the hole (a new context's slots are undefined) */
  initLexical(s: Scope): void {
    for (const v of s.vars.values()) {
      if (!isLexical(v)) continue;
      this.emit('LdaTheHole');
      this.storeVar(v);
    }
  }
  /** the function declarations of a statement list, made at its start */
  hoistFunctions(body: Node[]): void {
    for (const st of body) {
      if (st.type !== 'FunctionDeclaration') continue;
      this.closure(st);
      const v = this.a.refs.get(st.id);
      if (v) this.storeVar(v);
    }
  }

  // ---- scopes and contexts
  enterScope(s: Scope | undefined, body: Node[] = []): Scope {
    const outer = this.scope;
    if (!s) return outer;
    if (s.hasContext) {
      const saved = this.temp();
      this.emit('CreateBlockContext', this.scopeConstant(s, s.kind === 'catch' ? 'CATCH_SCOPE' : 'BLOCK_SCOPE'));
      this.emit('PushContext', saved);
      this.ctx.push({ scope: s, saved });
    }
    this.scope = s;
    this.initLexical(s);
    this.hoistFunctions(body);
    return outer;
  }
  exitScope(s: Scope | undefined, outer: Scope): void {
    if (s?.hasContext) {
      const c = this.ctx.pop()!;
      this.emit('PopContext', c.saved);
    }
    this.scope = outer;
  }
  /** contexts down to `depth` entries of this.ctx */
  popContextsTo(depth: number): void {
    if (this.ctx.length > depth) this.emit('PopContext', this.ctx[depth].saved);
  }
  /** how many contexts are between the current scope's and `target`'s */
  depthTo(target: Scope): number {
    let d = 0;
    for (let s: Scope | null = this.scope; s; s = s.parent) {
      if (s === target) return d;
      if (s.hasContext) d++;
    }
    throw new Error(`${this.id}: a binding's scope is not around its reference`);
  }
  /** a new context for the next iteration, with the values of the current one (CreatePerIterationEnvironment) */
  copyIteration(s: Scope): void {
    if (!s.hasContext) return;
    const m = this.mark();
    const vars = [...s.vars.values()].filter(v => v.location?.kind === 'context');
    const held = vars.map(v => {
      const r = this.temp();
      this.loadVar(v);
      this.emit('Star', r);
      return r;
    });
    const c = this.ctx[this.ctx.length - 1];
    this.emit('PopContext', c.saved);
    this.emit('CreateBlockContext', this.scopeConstant(s, 'BLOCK_SCOPE'));
    this.emit('PushContext', c.saved);
    vars.forEach((v, i) => {
      this.emit('Ldar', held[i]);
      this.storeVar(v);
    });
    this.reset(m);
  }

  // ---- bindings
  immutable(v: Variable): boolean {
    return !v.assigned && v.kind !== 'var' && v.kind !== 'arguments';
  }
  loadVar(v: Variable): void {
    const loc = v.location!;
    if (loc.kind === 'register') return this.emit('Ldar', loc.operand);
    const depth = this.depthTo(v.scope);
    const imm = this.immutable(v);
    if (depth === 0) this.emit(imm ? 'LdaImmutableCurrentContextSlot' : 'LdaCurrentContextSlot', loc.slot);
    else this.emit(imm ? 'LdaImmutableContextSlot' : 'LdaContextSlot', CONTEXT_REG, loc.slot, depth);
  }
  /** the accumulator into a binding, kept in the accumulator */
  storeVar(v: Variable): void {
    const loc = v.location!;
    if (loc.kind === 'register') return this.emit('Star', loc.operand);
    const depth = this.depthTo(v.scope);
    if (depth === 0) this.emit('StaCurrentContextSlot', loc.slot);
    else this.emit('StaContextSlot', CONTEXT_REG, loc.slot, depth);
  }
  holeCheck(id: Node): void {
    if (this.a.holeChecks.has(id)) this.emit('ThrowReferenceErrorIfHole', this.str(id.name));
  }
  loadIdentifier(id: Node, insideTypeof = false): void {
    const v = this.a.refs.get(id);
    if (v === undefined) throw new Error(`${this.id}: identifier ${id.name} at ${id.start} was not resolved`);
    if (v === null) {
      const slot = this.a.root.node.importSlots?.get(id.name);
      if (slot !== undefined) return this.emit('LdaModuleVariable', slot, 0);
      if (id.name === 'undefined') return this.emit('LdaUndefined');
      this.asm.position(id.start);
      return this.emit(insideTypeof ? 'LdaGlobalInsideTypeof' : 'LdaGlobal', this.str(id.name), this.slot());
    }
    this.loadVar(v);
    this.holeCheck(id);
  }
  /** the accumulator into the binding `id` names, kept in the accumulator: its initialization, or an assignment */
  storeIdentifier(id: Node, init: boolean): void {
    const v = this.a.refs.get(id);
    if (v === undefined) throw new Error(`${this.id}: identifier ${id.name} at ${id.start} was not resolved`);
    if (v === null) {
      if (this.a.root.node.importSlots?.has(id.name)) return this.throwError('TypeError', 'Assignment to import.');
      const m = this.mark();
      const t = this.temp();
      this.emit('Star', t);
      this.asm.position(id.start);
      this.emit('StaGlobal', this.str(id.name), this.slot());
      this.emit('Ldar', t);
      this.reset(m);
      return;
    }
    if (!init) {
      if (isLexical(v) && this.a.holeChecks.has(id)) {
        const m = this.mark();
        const t = this.temp();
        this.emit('Star', t);
        this.loadVar(v);
        this.holeCheck(id);
        this.emit('Ldar', t);
        this.reset(m);
      }
      if (v.kind === 'const' || (v.kind === 'callee' && this.fn.strict)) return this.throwError('TypeError', 'Assignment to constant variable.');
      if (v.kind === 'callee') return;
    }
    this.storeVar(v);
  }
  /** `throw new <ctor>(message)` with the global constructor */
  throwError(ctor: string, message: string): void {
    const m = this.mark();
    const [c, msg] = this.temps(2);
    this.emit('LdaGlobal', this.str(ctor), this.slot());
    this.emit('Star', c);
    this.emit('LdaConstant', this.str(message));
    this.emit('Star', msg);
    this.emit('Ldar', c);
    this.emit('Construct', c, msg, 1, this.slot());
    this.emit('Throw');
    this.reset(m);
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
          this.loadIdentifier(n.id);
          this.storeVar(v);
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
        return this.whileLoop(n, labels);
      case 'DoWhileStatement':
        return this.doWhileLoop(n, labels);
      case 'ForStatement':
        return this.forLoop(n, labels);
      case 'ForInStatement':
        return this.forIn(n, labels);
      case 'ForOfStatement':
        if (n.await && !this.fn.node.async) return this.refuse('top-level for await', n);
        return this.forOf(n, labels);
      case 'SwitchStatement':
        return this.switchStatement(n, labels);
      case 'BreakStatement':
        return this.jumpOut('break', n.label?.name ?? null, n);
      case 'ContinueStatement':
        return this.jumpOut('continue', n.label?.name ?? null, n);
      case 'ReturnStatement':
        if (n.argument) this.expr(n.argument);
        else this.emit('LdaUndefined');
        if (n.argument && this.fn.node.async && this.fn.node.generator) this.suspend(n, 'await');
        return this.doReturn();
      case 'ThrowStatement':
        this.expr(n.argument);
        this.asm.position(n.start);
        return this.emit('Throw');
      case 'TryStatement':
        if (labels.length) return this.labeled(n, labels);
        return this.tryStatement(n);
      case 'WithStatement':
        return this.refuse('a with statement', n);
      default:
        return this.refuse(`a statement ${n.type}`, n);
    }
  }
  block(n: Node): void {
    const s = this.a.scopeOf.get(n);
    const m = this.mark();
    const outer = this.enterScope(s, n.body);
    this.statements(n.body);
    this.exitScope(s, outer);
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

  // ---- loops
  loop(labels: string[], body: (c: Control & { kind: 'breakable' }) => void): void {
    const c: Control & { kind: 'breakable' } = { kind: 'breakable', labels, loop: true, breakL: new Label(), continueL: new Label(), ctxDepth: this.ctx.length, continueDepth: this.ctx.length, plain: true };
    this.control.push(c);
    this.loopDepth++;
    body(c);
    this.loopDepth--;
    this.control.pop();
    this.bind(c.breakL);
  }
  jumpLoop(header: Label): void {
    this.emit('JumpLoop', header, Math.min(this.loopDepth, 127), this.slot());
  }
  whileLoop(n: Node, labels: string[]): void {
    this.loop(labels, c => {
      const header = new Label();
      this.bind(header);
      this.jumpIfFalse(n.test, c.breakL);
      this.statement(n.body);
      this.bind(c.continueL!);
      this.jumpLoop(header);
    });
  }
  doWhileLoop(n: Node, labels: string[]): void {
    this.loop(labels, c => {
      const header = new Label();
      this.bind(header);
      this.statement(n.body);
      this.bind(c.continueL!);
      this.jumpIfFalse(n.test, c.breakL);
      this.jumpLoop(header);
    });
  }
  forLoop(n: Node, labels: string[]): void {
    const s = this.a.scopeOf.get(n);
    const m = this.mark();
    const breakDepth = this.ctx.length;
    const outer = this.enterScope(s);
    if (n.init?.type === 'VariableDeclaration') this.declaration(n.init);
    else if (n.init) this.effect(n.init);
    if (s) this.copyIteration(s);
    const exit = new Label();
    // a break leaves the loop's context (it pops it itself, then lands after the normal exit's pop); a continue stays in it
    const c: Control & { kind: 'breakable' } = { kind: 'breakable', labels, loop: true, breakL: new Label(), continueL: new Label(), ctxDepth: breakDepth, continueDepth: this.ctx.length, plain: true };
    this.control.push(c);
    this.loopDepth++;
    const header = new Label();
    this.bind(header);
    if (n.test) this.jumpIfFalse(n.test, exit);
    this.statement(n.body);
    this.bind(c.continueL!);
    if (s) this.copyIteration(s);
    if (n.update) this.effect(n.update);
    this.jumpLoop(header);
    this.loopDepth--;
    this.control.pop();
    this.bind(exit);
    this.exitScope(s, outer);
    this.bind(c.breakL);
    this.reset(m);
  }
  /** the start of a for-in or for-of iteration: the value in the accumulator into the left side, in a context of its
   * own when a closure captures the binding (`saved`: the register for the context around); returns what ends it */
  eachStart(n: Node, s: Scope | undefined, saved: number): () => void {
    const outer = this.scope;
    const left = n.left;
    if (s?.hasContext) {
      const m = this.mark();
      const v = this.temp();
      this.emit('Star', v);
      this.emit('CreateBlockContext', this.scopeConstant(s, 'BLOCK_SCOPE'));
      this.emit('PushContext', saved);
      this.ctx.push({ scope: s, saved });
      this.scope = s;
      this.initLexical(s);
      this.emit('Ldar', v);
      this.reset(m);
    } else if (s) this.scope = s;
    if (left.type === 'VariableDeclaration') this.assign(left.declarations[0].id, left.kind === 'var' ? 'var' : 'init');
    else this.assign(left, 'assign');
    return () => {
      if (s?.hasContext) {
        this.ctx.pop();
        this.emit('PopContext', saved);
      }
      this.scope = outer;
    };
  }
  forIn(n: Node, labels: string[]): void {
    const s = this.a.scopeOf.get(n);
    const m = this.mark();
    const [obj, cacheType, cacheArray, cacheLength, index] = this.temps(5);
    const saved = s?.hasContext ? this.temp() : 0;
    const exit = new Label();
    this.expr(n.right);
    this.emit('JumpIfUndefinedOrNull', exit);
    this.emit('ToObject', obj);
    this.emit('ForInEnumerate', obj);
    const slot = this.slot();
    this.emit('ForInPrepare', cacheType, slot);
    void cacheArray;
    this.emit('LdaZero');
    this.emit('Star', index);
    this.loop(labels, c => {
      const header = new Label();
      this.bind(header);
      this.emit('ForInContinue', index, cacheLength);
      this.emit('JumpIfFalse', c.breakL);
      this.emit('ForInNext', obj, index, cacheType, slot);
      this.emit('JumpIfUndefined', c.continueL!);
      const end = this.eachStart(n, s, saved);
      this.statement(n.body);
      end();
      this.bind(c.continueL!);
      this.emit('ForInStep', index);
      this.emit('Star', index);
      this.jumpLoop(header);
    });
    this.bind(exit);
    this.reset(m);
  }
  /** the iterator of the value in register `obj`: [iterator, next] */
  getIterator(obj: number, async = false): [number, number] {
    const [iter, next] = this.temps(2);
    this.emit('GetIterator', obj, this.slot(), this.slot());
    if (async) this.asm.code[this.asm.code.length - 1].symbols[0] = 'async';
    this.emit('Star', iter);
    this.emit('GetNamedProperty', iter, this.str('next'), this.slot());
    this.emit('Star', next);
    return [iter, next];
  }
  /** one step: `next()`'s result into `result`, checked to be an object; then its `done` in the accumulator */
  iteratorStep(iter: number, next: number, result: number, awaitAt?: Node): void {
    const ok = new Label();
    this.emit('CallProperty0', next, iter, this.slot());
    if (awaitAt) this.suspend(awaitAt, 'await');
    this.emit('Star', result);
    this.emit('JumpIfJSReceiver', ok);
    this.asm.emitRuntime('CallRuntime', 'ThrowIteratorResultNotAnObject', result, 1);
    this.bind(ok);
    this.emit('GetNamedProperty', result, this.str('done'), this.slot());
  }
  forOf(n: Node, labels: string[]): void {
    const s = this.a.scopeOf.get(n);
    const m = this.mark();
    const obj = this.temp();
    this.expr(n.right);
    this.emit('Star', obj);
    const [iter, next] = this.getIterator(obj, n.await);
    const [done, result] = this.temps(2);
    const saved = s?.hasContext ? this.temp() : 0;
    this.emit('LdaFalse');
    this.emit('Star', done);
    this.tryFinally(
      () => {
        this.loop(labels, c => {
          const header = new Label();
          this.bind(header);
          this.emit('LdaTrue');
          this.emit('Star', done);
          this.iteratorStep(iter, next, result, n.await ? n : undefined);
          this.emit('JumpIfToBooleanTrue', c.breakL);
          this.emit('GetNamedProperty', result, this.str('value'), this.slot());
          this.emit('Star', result);
          this.emit('LdaFalse');
          this.emit('Star', done);
          this.emit('Ldar', result);
          const end = this.eachStart(n, s, saved);
          this.statement(n.body);
          end();
          this.bind(c.continueL!);
          this.jumpLoop(header);
        });
      },
      token => this.closeIterator(iter, done, token, n.await ? n : undefined),
    );
    this.reset(m);
  }
  /** V8's BuildFinalizeIteration: unless the iteration is done, call the iterator's `return`; after a throw, whatever
   * it does is ignored */
  closeIterator(iter: number, done: number, token: number, awaitAt?: Node): void {
    const m = this.mark();
    const end = new Label();
    const [ctx, method, res] = this.temps(3);
    this.emit('Ldar', done);
    this.emit('JumpIfToBooleanTrue', end);
    this.emit('Mov', CONTEXT_REG, ctx);
    const from = new Label();
    const to = new Label();
    const handler = new Label();
    this.bind(from);
    this.emit('GetNamedProperty', iter, this.str('return'), this.slot());
    this.emit('JumpIfUndefinedOrNull', end);
    this.emit('Star', method);
    this.emit('CallProperty0', method, iter, this.slot());
    if (awaitAt) this.suspend(awaitAt, 'await');
    this.emit('JumpIfJSReceiver', end);
    this.emit('Star', res);
    this.asm.emitRuntime('CallRuntime', 'ThrowIteratorResultNotAnObject', res, 1);
    this.bind(to);
    this.emit('Jump', end);
    this.bind(handler);
    this.emit('Star', res);
    this.emit('LdaZero');
    this.emit('TestReferenceEqual', token);
    this.emit('JumpIfTrue', end);
    this.emit('Ldar', res);
    this.emit('ReThrow');
    this.bind(end);
    this.asm.handler(from, to, handler, ctx);
    this.reset(m);
  }

  switchStatement(n: Node, labels: string[]): void {
    const m = this.mark();
    const tag = this.temp();
    this.expr(n.discriminant);
    this.emit('Star', tag);
    const s = this.a.scopeOf.get(n);
    const stmts = n.cases.flatMap((k: Node) => k.consequent);
    const c: Control = { kind: 'breakable', labels, loop: false, breakL: new Label(), continueL: null, ctxDepth: this.ctx.length, continueDepth: this.ctx.length, plain: true };
    const outer = this.enterScope(s, stmts);
    const bodies = n.cases.map(() => new Label());
    let dflt: Label | null = null;
    n.cases.forEach((k: Node, i: number) => {
      if (!k.test) return void (dflt = bodies[i]);
      this.expr(k.test);
      this.emit('TestEqualStrict', tag, this.slot());
      this.emit('JumpIfTrue', bodies[i]);
    });
    const end = new Label();
    this.emit('Jump', dflt ?? end);
    this.control.push(c);
    n.cases.forEach((k: Node, i: number) => {
      this.bind(bodies[i]);
      this.statements(k.consequent);
    });
    this.control.pop();
    this.bind(end);
    this.exitScope(s, outer);
    this.bind(c.breakL);
    this.reset(m);
  }

  // ---- break, continue, return through finally blocks and contexts
  jumpOut(kind: 'break' | 'continue', label: string | null, n: Node): void {
    for (let i = this.control.length - 1; i >= 0; i--) {
      const c = this.control[i];
      if (c.kind === 'finally') {
        const target = this.findTarget(kind, label, i - 1, n);
        return this.defer(c, { kind, target });
      }
      if (this.matches(c, kind, label)) {
        this.popContextsTo(kind === 'break' ? c.ctxDepth : (c as { continueDepth: number }).continueDepth);
        return this.emit('Jump', kind === 'break' ? c.breakL : c.continueL!);
      }
    }
    this.refuse(`a ${kind} without a target`, n);
  }
  matches(c: Control, kind: 'break' | 'continue', label: string | null): boolean {
    if (c.kind !== 'breakable') return false;
    if (label !== null) return c.labels.includes(label) && (kind === 'break' || c.loop);
    return kind === 'break' ? c.plain : c.loop;
  }
  findTarget(kind: 'break' | 'continue', label: string | null, from: number, n: Node): Control {
    for (let i = from; i >= 0; i--) if (this.matches(this.control[i], kind, label)) return this.control[i];
    this.refuse(`a ${kind} without a target`, n);
  }
  /** a command through a finally block: the token says which, then on to the block */
  defer(c: Control & { kind: 'finally' }, cmd: Command): void {
    let k = c.commands.findIndex(x => x.kind === cmd.kind && (x.kind === 'return' || (cmd.kind !== 'return' && (x as { target: Control }).target === cmd.target)));
    if (k < 0) k = c.commands.push(cmd) - 1;
    this.popContextsTo(c.ctxDepth);
    this.emit('LdaSmi', k + 1);
    this.emit('Star', c.token);
    this.emit('Jump', c.entry);
  }
  /** return the accumulator: through the finally blocks around */
  doReturn(): void {
    for (let i = this.control.length - 1; i >= 0; i--) {
      const c = this.control[i];
      if (c.kind !== 'finally') continue;
      this.emit('Star', c.result);
      return this.defer(c, { kind: 'return' });
    }
    this.emit('Return');
  }

  // ---- exceptions
  tryStatement(n: Node): void {
    if (n.finalizer) {
      this.tryFinally(
        () => (n.handler ? this.tryCatch(n) : this.block(n.block)),
        () => this.block(n.finalizer),
      );
    } else this.tryCatch(n);
  }
  tryCatch(n: Node): void {
    const m = this.mark();
    const ctxReg = this.temp();
    this.emit('Mov', CONTEXT_REG, ctxReg);
    const from = new Label();
    const to = new Label();
    const handler = new Label();
    const end = new Label();
    this.bind(from);
    this.block(n.block);
    this.bind(to);
    this.emit('Jump', end);
    this.bind(handler);
    const exc = this.temp();
    this.emit('Star', exc);
    this.emit('LdaTheHole');
    this.emit('SetPendingMessage');
    const h = n.handler;
    const s = this.a.scopeOf.get(h)!;
    const outer = this.scope;
    if (s.hasContext && h.param?.type === 'Identifier') {
      const saved = this.temp();
      this.emit('CreateCatchContext', exc, this.scopeConstant(s, 'CATCH_SCOPE'));
      this.emit('PushContext', saved);
      this.ctx.push({ scope: s, saved });
      this.scope = s;
    } else {
      this.enterScope(s);
      if (h.param) {
        this.emit('Ldar', exc);
        this.assign(h.param, 'init');
      }
    }
    this.block(h.body);
    this.exitScope(s, outer);
    this.bind(end);
    this.asm.handler(from, to, handler, ctxReg);
    this.reset(m);
  }
  /** V8's BuildTryFinally: the body, then the finally block, then what brought control there */
  tryFinally(body: () => void, fin: (token: number) => void): void {
    const m = this.mark();
    const [token, result, ctxReg, message] = this.temps(4);
    this.emit('Mov', CONTEXT_REG, ctxReg);
    const c: Control & { kind: 'finally' } = { kind: 'finally', token, result, entry: new Label(), commands: [], ctxDepth: this.ctx.length };
    const from = new Label();
    const to = new Label();
    const handler = new Label();
    this.control.push(c);
    this.bind(from);
    body();
    this.bind(to);
    this.control.pop();
    // fallthrough: token -1
    this.emit('LdaSmi', -1);
    this.emit('Star', result);
    this.emit('Star', token);
    this.emit('Jump', c.entry);
    this.bind(handler);
    this.emit('Star', result);
    this.emit('LdaZero');
    this.emit('Star', token);
    this.bind(c.entry);
    this.emit('LdaTheHole');
    this.emit('SetPendingMessage');
    this.emit('Star', message);
    fin(token);
    this.emit('Ldar', message);
    this.emit('SetPendingMessage');
    const after = new Label();
    if (c.commands.length === 0) {
      this.emit('LdaZero');
      this.emit('TestReferenceEqual', token);
      this.emit('JumpIfFalse', after);
      this.emit('Ldar', result);
      this.emit('ReThrow');
    } else {
      const cases = [new Label(), ...c.commands.map(() => new Label())];
      this.emit('Ldar', token);
      this.asm.switchOnSmi(cases, 0);
      this.emit('Jump', after);
      this.bind(cases[0]);
      this.emit('Ldar', result);
      this.emit('ReThrow');
      c.commands.forEach((cmd, k) => {
        this.bind(cases[k + 1]);
        if (cmd.kind === 'return') {
          this.emit('Ldar', result);
          this.doReturn();
        } else {
          const target = cmd.target as Control & { kind: 'breakable' };
          // on outward from here: through outer finally blocks, or to the target
          const i = this.control.indexOf(target);
          let deferred = false;
          for (let j = this.control.length - 1; j > i; j--) {
            const o = this.control[j];
            if (o.kind === 'finally') {
              this.defer(o, cmd);
              deferred = true;
              break;
            }
          }
          if (!deferred) {
            this.popContextsTo(cmd.kind === 'break' ? target.ctxDepth : target.continueDepth);
            this.emit('Jump', cmd.kind === 'break' ? target.breakL : target.continueL!);
          }
        }
      });
    }
    this.bind(after);
    this.asm.handler(from, to, handler, ctxReg);
    this.reset(m);
  }

  // ---- expressions
  /** an expression for effect only */
  effect(n: Node): void {
    if (n.type === 'AssignmentExpression') return this.assignment(n, false);
    if (n.type === 'UpdateExpression') return this.update(n, false);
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
        return this.loadIdentifier(n);
      case 'ThisExpression':
        return this.loadVar(this.a.refs.get(n)!);
      case 'TemplateLiteral':
        return this.template(n);
      case 'ArrayExpression':
        return this.arrayLiteral(n);
      case 'ObjectExpression':
        return this.objectLiteral(n);
      case 'FunctionExpression':
      case 'ArrowFunctionExpression':
        return this.closure(n);
      case 'UnaryExpression':
        return this.unary(n);
      case 'UpdateExpression':
        return this.update(n, true);
      case 'BinaryExpression':
        return this.binary(n);
      case 'LogicalExpression':
        return this.logical(n);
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
        return this.assignment(n, true);
      case 'SequenceExpression':
        n.expressions.slice(0, -1).forEach((e: Node) => this.effect(e));
        return this.expr(n.expressions[n.expressions.length - 1]);
      case 'CallExpression':
        return this.call(n);
      case 'NewExpression':
        return this.construct(n);
      case 'MemberExpression':
        return this.member(n);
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
        return this.call({ ...n, callee: n.tag, arguments: [first, ...n.quasi.expressions] });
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

  template(n: Node): void {
    const m = this.mark();
    const acc = this.temp();
    let have = false;
    const add = (): void => {
      if (have) this.emit('Add', acc, this.slot());
      have = true;
    };
    n.quasis.forEach((q: Node, i: number) => {
      const text = q.value.cooked as string | null;
      if (text === null) this.refuse('a template with an invalid escape', q);
      if (text !== '' || (i === 0 && n.expressions.length === 0)) {
        if (have) this.emit('Star', acc);
        this.emit('LdaConstant', this.str(text));
        add();
      }
      const e = n.expressions[i];
      if (!e) return;
      if (have) this.emit('Star', acc);
      this.expr(e);
      this.emit('ToString');
      add();
    });
    this.reset(m);
  }

  unary(n: Node): void {
    const op = n.operator;
    if (op === 'typeof') {
      if (n.argument.type === 'Identifier') this.loadIdentifier(n.argument, true);
      else this.expr(n.argument);
      return this.emit('TypeOf');
    }
    if (op === 'delete') return this.deleteExpr(n);
    if (op === 'void') {
      this.effect(n.argument);
      return this.emit('LdaUndefined');
    }
    if (op === '!') {
      this.expr(n.argument);
      return this.emit(this.accBoolean ? 'LogicalNot' : 'ToBooleanLogicalNot');
    }
    this.expr(n.argument);
    if (op === '-') return this.emit('Negate', this.slot());
    if (op === '+') return this.emit('ToNumber', this.slot());
    if (op === '~') return this.emit('BitwiseNot', this.slot());
    this.refuse(`the operator ${op}`, n);
  }
  deleteExpr(n: Node): void {
    const t = n.argument;
    if (t.type === 'ChainExpression') return this.refuse('delete of an optional chain', n);
    if (t.type === 'MemberExpression') {
      if (t.object.type === 'Super') return this.refuse('super', t);
      const m = this.mark();
      const o = this.toRegister(t.object);
      if (t.computed) this.expr(t.property);
      else this.emit('LdaConstant', this.str(t.property.name));
      this.emit(this.fn.strict ? 'DeletePropertyStrict' : 'DeletePropertySloppy', o);
      this.reset(m);
      return;
    }
    if (t.type === 'Identifier') {
      if (this.a.refs.get(t) === null) return this.refuse('delete of an unqualified global name', n);
      return this.emit('LdaFalse');
    }
    this.effect(t);
    this.emit('LdaTrue');
  }

  binary(n: Node): void {
    if (n.left.type === 'PrivateIdentifier') return this.refuse('#x in', n);
    const cmp = COMPARE[n.operator];
    const m = this.mark();
    if (cmp) {
      const l = this.toRegister(n.left);
      this.expr(n.right);
      this.asm.position(n.start);
      this.emit(cmp[0], l, this.slot());
      if (cmp[1]) this.emit('LogicalNot');
      this.reset(m);
      return;
    }
    const op = BINARY[n.operator];
    if (!op) return this.refuse(`the operator ${n.operator}`, n);
    const right = v8Literal(n.right);
    if (right && typeof right.value === 'number' && isSmi(right.value)) {
      this.expr(n.left);
      this.emit(`${op}Smi`, right.value, this.slot());
      return;
    }
    const l = this.toRegister(n.left);
    this.expr(n.right);
    this.emit(op, l, this.slot());
    this.reset(m);
  }
  logical(n: Node): void {
    const end = new Label();
    if (n.operator === '??') {
      const rhs = new Label();
      this.expr(n.left);
      this.emit('JumpIfUndefinedOrNull', rhs);
      this.emit('Jump', end);
      this.bind(rhs);
      this.expr(n.right);
      return this.bind(end);
    }
    this.expr(n.left);
    if (n.operator === '&&') this.emit(this.accBoolean ? 'JumpIfFalse' : 'JumpIfToBooleanFalse', end);
    else this.emit(this.accBoolean ? 'JumpIfTrue' : 'JumpIfToBooleanTrue', end);
    this.expr(n.right);
    this.bind(end);
  }

  // ---- property access
  /** a member expression's object into a register; `?.` jumps to the chain's end when it is undefined or null */
  object(n: Node): number {
    if (n.object.type === 'Super') this.refuse('super', n);
    const o = this.toRegister(n.object);
    if (n.optional) this.emit('JumpIfUndefinedOrNull', this.nullish!);
    return o;
  }
  /** a property key that is a name: a non-computed one, or a string literal that is not an array index */
  namedKey(n: Node): string | null {
    if (n.property.type === 'PrivateIdentifier') this.refuse('a private name', n);
    if (!n.computed) return n.property.name;
    const p = n.property;
    if (p.type === 'Literal' && typeof p.value === 'string' && !isArrayIndex(p.value)) return p.value;
    return null;
  }
  /** a property of the object in register `o`, by the member expression's key */
  loadProperty(n: Node, o: number): void {
    const name = this.namedKey(n);
    this.asm.position(n.property.start);
    if (name !== null) return this.emit('GetNamedProperty', o, this.str(name), this.slot());
    this.expr(n.property);
    this.emit('GetKeyedProperty', o, this.slot());
  }
  member(n: Node): void {
    const m = this.mark();
    const o = this.object(n);
    this.loadProperty(n, o);
    this.reset(m);
  }

  // ---- calls
  /** the arguments into consecutive registers (after `first` ones already allocated); a spread argument anywhere but
   * last is gathered with the others into one array: [registers, whether the last is spread] */
  args(list: Node[], into: number[]): boolean {
    const spreadAt = list.findIndex(x => x.type === 'SpreadElement');
    if (spreadAt >= 0 && spreadAt < list.length - 1) {
      const r = this.temp();
      into.push(r);
      this.arrayFrom(list);
      this.emit('Star', r);
      return true;
    }
    const regs = this.temps(list.length);
    into.push(...regs);
    list.forEach((x, i) => {
      this.expr(x.type === 'SpreadElement' ? x.argument : x);
      this.emit('Star', regs[i]);
    });
    return spreadAt >= 0 && spreadAt === list.length - 1;
  }
  call(n: Node): void {
    const callee = n.callee;
    if (callee.type === 'Super') return this.refuse('super()', n);
    if (callee.type === 'Identifier' && callee.name === 'eval' && this.a.refs.get(callee) === null) return this.refuse('a direct eval', n);
    if (callee.type === 'Identifier' && callee.name.startsWith(NATIVE_PREFIX) && this.a.refs.get(callee) === null) return this.runtimeCall(callee.name.slice(NATIVE_PREFIX.length), n);
    const m = this.mark();
    const fnReg = this.temp();
    const list: number[] = [];
    let spread: boolean;
    if (callee.type === 'MemberExpression') {
      const recv = this.temp();
      list.push(recv);
      if (callee.object.type === 'Super') return this.refuse('super', callee);
      this.expr(callee.object);
      this.emit('Star', recv);
      if (callee.optional) this.emit('JumpIfUndefinedOrNull', this.nullish!);
      this.loadProperty(callee, recv);
      this.emit('Star', fnReg);
      if (n.optional) this.emit('JumpIfUndefinedOrNull', this.nullish!);
      spread = this.args(n.arguments, list);
    } else {
      this.expr(callee);
      this.emit('Star', fnReg);
      if (n.optional) this.emit('JumpIfUndefinedOrNull', this.nullish!);
      if (n.arguments.some((x: Node) => x.type === 'SpreadElement')) {
        const recv = this.temp();
        list.push(recv);
        this.emit('LdaUndefined');
        this.emit('Star', recv);
      }
      spread = this.args(n.arguments, list);
    }
    this.asm.position(n.start);
    const slot = this.slot();
    const receiverInList = callee.type === 'MemberExpression' || spread;
    if (spread) this.emit('CallWithSpread', fnReg, list[0], list.length, slot);
    else if (receiverInList) {
      const k = list.length - 1;
      if (k <= 2) this.emit(`CallProperty${k}`, fnReg, ...list, slot);
      else this.emit('CallProperty', fnReg, list[0], list.length, slot);
    } else {
      const k = list.length;
      if (k <= 2) this.emit(`CallUndefinedReceiver${k}`, fnReg, ...list, slot);
      else this.emit('CallUndefinedReceiver', fnReg, list[0], list.length, slot);
    }
    this.reset(m);
  }
  /** `%Name(args)`: V8's CallRuntime */
  runtimeCall(name: string, n: Node): void {
    if (!(name in RUNTIME_IDS)) return this.refuse(`the runtime function %${name}`, n);
    const m = this.mark();
    const list: number[] = [];
    if (this.args(n.arguments, list)) return this.refuse('a spread argument of a runtime function', n);
    this.asm.emitRuntime('CallRuntime', name, list[0] ?? reg(this.next), list.length);
    this.reset(m);
  }
  construct(n: Node): void {
    const m = this.mark();
    const ctor = this.toRegister(n.callee);
    const list: number[] = [];
    const spread = this.args(n.arguments, list);
    this.emit('Ldar', ctor);
    this.asm.position(n.start);
    this.emit(spread ? 'ConstructWithSpread' : 'Construct', ctor, list[0] ?? reg(this.next), list.length, this.slot());
    this.reset(m);
  }

  // ---- literals
  objectLiteral(n: Node): void {
    const props: Node[] = n.properties;
    const m = this.mark();
    const obj = this.temp();
    if (props.length === 0) {
      this.emit('CreateEmptyObjectLiteral');
      this.emit('Star', obj);
      this.reset(m + 1);
    } else {
      for (const p of props) if (isProto(p) && v8Literal(p.value)?.value !== null) this.refuse('__proto__ in an object literal', p);
      const shape = shapeOf(n);
      const bp = boilerplateOf(n) as LiteralValue & { kind: 'object' };
      this.checkBigInt(bp, n);
      const c: Constant = bp.properties.length ? { kind: 'object-literal', properties: bp.properties } : { kind: 'empty-object' };
      this.emit('CreateObjectLiteral', this.asm.constant(c), this.slot(), (shape.nullProto ? 16 : 0) | (shape.shallow ? 1 : 0));
      this.emit('Star', obj);
    }
    // the properties in the boilerplate whose values are stored after it, and its accessors (merged by key)
    let i = 0;
    const accessors = new Map<string, { get: Node | null; set: Node | null }>();
    for (; i < props.length; i++) {
      const p = props[i];
      if (p.type === 'SpreadElement' || p.computed) break;
      if (isProto(p)) continue;
      const key = staticKey(p)!;
      if (p.kind === 'get' || p.kind === 'set') {
        const e = accessors.get(key) ?? { get: null, set: null };
        e[p.kind as 'get' | 'set'] = p.value;
        accessors.set(key, e);
        continue;
      }
      if (p.kind === 'init' && !p.method && (v8Literal(p.value) || ((p.value.type === 'ObjectExpression' || p.value.type === 'ArrayExpression') && shapeOf(p.value).simple))) continue;
      const mm = this.mark();
      if (isArrayIndex(key)) {
        const k = this.temp();
        this.constant(Number(key), p);
        this.emit('Star', k);
        this.expr(p.value);
        this.emit('DefineKeyedOwnProperty', obj, k, 0, this.slot());
      } else {
        this.expr(p.value);
        this.emit('DefineNamedOwnProperty', obj, this.str(key), this.slot());
      }
      this.reset(mm);
    }
    for (const [key, e] of accessors) this.defineAccessor(obj, () => this.keyConstant(key, n), e.get, e.set);
    // after the first computed key or spread: each property defined in order
    for (; i < props.length; i++) {
      const p = props[i];
      const mm = this.mark();
      if (p.type === 'SpreadElement') {
        const [t, src] = this.temps(2);
        this.emit('Mov', obj, t);
        this.expr(p.argument);
        this.emit('Star', src);
        this.asm.emitRuntime('InvokeIntrinsic', '_CopyDataProperties', t, 2);
      } else if (isProto(p)) {
        this.refuse('__proto__ in an object literal', p);
      } else {
        const loadKey = (): void => {
          if (p.computed) {
            this.expr(p.key);
            this.emit('ToName');
          } else this.keyConstant(staticKey(p)!, p);
        };
        if (p.kind === 'get' || p.kind === 'set') this.defineAccessor(obj, loadKey, p.kind === 'get' ? p.value : null, p.kind === 'set' ? p.value : null);
        else {
          const k = this.temp();
          loadKey();
          this.emit('Star', k);
          this.expr(p.value);
          this.emit('DefineKeyedOwnPropertyInLiteral', obj, k, p.computed && anonymousFunction(p.value) ? 1 : 0, this.slot());
        }
      }
      this.reset(mm);
    }
    this.emit('Ldar', obj);
    this.reset(m);
  }
  keyConstant(key: string, n: Node): void {
    if (isArrayIndex(key) && isSmi(Number(key))) this.constant(Number(key), n);
    else this.emit('LdaConstant', this.str(key));
  }
  defineAccessor(obj: number, loadKey: () => void, get: Node | null, set: Node | null): void {
    const m = this.mark();
    const [o, k, g, s, attrs] = this.temps(5);
    this.emit('Mov', obj, o);
    loadKey();
    this.emit('Star', k);
    if (get) this.closure(get);
    else this.emit('LdaNull');
    this.emit('Star', g);
    if (set) this.closure(set);
    else this.emit('LdaNull');
    this.emit('Star', s);
    this.emit('LdaZero');
    this.emit('Star', attrs);
    this.asm.emitRuntime('CallRuntime', 'DefineAccessorPropertyUnchecked', o, 5);
    this.reset(m);
  }
  checkBigInt(v: LiteralValue, n: Node): void {
    if (v.kind === 'value' && typeof v.value === 'bigint') this.refuse('a BigInt literal', n);
    if (v.kind === 'object') v.properties.forEach(([, x]) => this.checkBigInt(x, n));
    if (v.kind === 'array') v.elements.forEach(x => this.checkBigInt(x, n));
  }

  arrayLiteral(n: Node): void {
    const els: (Node | null)[] = n.elements;
    if (els.length === 0) return this.emit('CreateEmptyArrayLiteral', this.slot());
    this.arrayFrom(els);
  }
  /** an array of the elements (holes and spreads included) into the accumulator */
  arrayFrom(els: (Node | null)[]): void {
    // `[...x]`: V8's CreateArrayFromIterable
    if (els.length === 1 && els[0]?.type === 'SpreadElement') {
      this.expr(els[0].argument);
      return this.emit('CreateArrayFromIterable');
    }
    const m = this.mark();
    const [arr, index] = this.temps(2);
    const fake = { type: 'ArrayExpression', start: 0, end: 0, elements: els } as Node;
    const shape = shapeOf(fake);
    if (shape.count === 0) this.emit('CreateEmptyArrayLiteral', this.slot());
    else {
      const bp = boilerplateOf(fake) as LiteralValue & { kind: 'array' };
      this.checkBigInt(bp, els.find(e => e) ?? fake);
      this.emit('CreateArrayLiteral', this.asm.constant({ kind: 'array-literal', elements: bp.elements }), this.slot(), shape.shallow ? 1 : 0);
    }
    this.emit('Star', arr);
    for (let i = 0; i < shape.count; i++) {
      const e = els[i];
      if (!e || v8Literal(e) || ((e.type === 'ObjectExpression' || e.type === 'ArrayExpression') && shapeOf(e).simple)) continue;
      this.constant(i, e);
      this.emit('Star', index);
      this.expr(e);
      this.emit('StaInArrayLiteral', arr, index, this.slot());
    }
    if (shape.count < els.length) {
      this.constant(shape.count, fake);
      this.emit('Star', index);
      for (let i = shape.count; i < els.length; i++) {
        const e = els[i];
        if (e?.type === 'SpreadElement') {
          const mm = this.mark();
          const src = this.toRegister(e.argument);
          const [iter, next] = this.getIterator(src);
          const result = this.temp();
          const header = new Label();
          const done = new Label();
          this.loopDepth++;
          this.bind(header);
          this.iteratorStep(iter, next, result);
          this.emit('JumpIfToBooleanTrue', done);
          this.emit('GetNamedProperty', result, this.str('value'), this.slot());
          this.emit('StaInArrayLiteral', arr, index, this.slot());
          this.emit('Ldar', index);
          this.emit('Inc', this.slot());
          this.emit('Star', index);
          this.jumpLoop(header);
          this.loopDepth--;
          this.bind(done);
          this.reset(mm);
          continue;
        }
        if (e) {
          this.expr(e);
          this.emit('StaInArrayLiteral', arr, index, this.slot());
        }
        this.emit('Ldar', index);
        this.emit('Inc', this.slot());
        this.emit('Star', index);
      }
      if (els[els.length - 1] === null) {
        this.emit('Ldar', index);
        this.emit('SetNamedProperty', arr, this.str('length'), this.slot());
      }
    }
    this.emit('Ldar', arr);
    this.reset(m);
  }

  // ---- assignment
  /** a reference to a member expression: its object (and key) in registers */
  /** `toName`: the key converted once (a compound assignment or update reads and writes with it) */
  memberRef(t: Node, toName = false): { obj: number; key: number | null; name: string | null } {
    if (t.object.type === 'Super') this.refuse('super', t);
    const obj = this.toRegister(t.object);
    const name = this.namedKey(t);
    if (name !== null) return { obj, key: null, name };
    const key = this.temp();
    this.expr(t.property);
    if (toName) {
      // the base is checked first (a TypeError for undefined or null, before the key is converted), then the key is
      // converted once for the read and the write
      const m = this.mark();
      const check = this.temp();
      this.emit('Star', key);
      this.emit('Ldar', obj);
      this.emit('ToObject', check);
      this.emit('Ldar', key);
      this.emit('ToName');
      this.reset(m);
    }
    this.emit('Star', key);
    return { obj, key, name: null };
  }
  loadRef(r: { obj: number; key: number | null; name: string | null }): void {
    if (r.name !== null) return this.emit('GetNamedProperty', r.obj, this.str(r.name), this.slot());
    this.emit('Ldar', r.key!);
    this.emit('GetKeyedProperty', r.obj, this.slot());
  }
  /** the accumulator into the reference; kept in the accumulator when `keep` */
  storeRef(r: { obj: number; key: number | null; name: string | null }, keep: boolean): void {
    const m = this.mark();
    const t = keep ? this.temp() : 0;
    if (keep) this.emit('Star', t);
    if (r.name !== null) this.emit('SetNamedProperty', r.obj, this.str(r.name), this.slot());
    else this.emit('SetKeyedProperty', r.obj, r.key!, this.slot());
    if (keep) this.emit('Ldar', t);
    this.reset(m);
  }
  assignment(n: Node, keep: boolean): void {
    const t = n.left;
    const op = n.operator as string;
    const m = this.mark();
    if (op === '=') {
      if (t.type === 'Identifier') {
        this.expr(n.right);
        this.storeIdentifier(t, false);
      } else if (t.type === 'MemberExpression') {
        const r = this.memberRef(t);
        this.expr(n.right);
        this.asm.position(n.start);
        this.storeRef(r, keep);
      } else {
        const v = this.temp();
        this.expr(n.right);
        this.emit('Star', v);
        this.assign(t, 'assign');
        this.emit('Ldar', v);
      }
      this.reset(m);
      return;
    }
    const r = t.type === 'MemberExpression' ? this.memberRef(t, true) : null;
    const load = (): void => (r ? this.loadRef(r) : this.loadIdentifier(t));
    const store = (): void => (r ? this.storeRef(r, keep) : this.storeIdentifier(t, false));
    if (op === '&&=' || op === '||=' || op === '??=') {
      const end = new Label();
      load();
      if (op === '??=') {
        const rhs = new Label();
        this.emit('JumpIfUndefinedOrNull', rhs);
        this.emit('Jump', end);
        this.bind(rhs);
      } else this.emit(op === '&&=' ? 'JumpIfToBooleanFalse' : 'JumpIfToBooleanTrue', end);
      this.expr(n.right);
      store();
      this.bind(end);
      this.reset(m);
      return;
    }
    const bin = BINARY[op.slice(0, -1)];
    if (!bin) return this.refuse(`the operator ${op}`, n);
    load();
    const right = v8Literal(n.right);
    if (right && typeof right.value === 'number' && isSmi(right.value)) this.emit(`${bin}Smi`, right.value, this.slot());
    else {
      const old = this.temp();
      this.emit('Star', old);
      this.expr(n.right);
      this.emit(bin, old, this.slot());
    }
    store();
    this.reset(m);
  }
  update(n: Node, keep: boolean): void {
    const t = n.argument;
    const m = this.mark();
    const r = t.type === 'MemberExpression' ? this.memberRef(t, true) : null;
    if (r) this.loadRef(r);
    else this.loadIdentifier(t);
    const post = !n.prefix && keep;
    const old = post ? this.temp() : 0;
    if (post) {
      this.emit('ToNumeric', this.slot());
      this.emit('Star', old);
    }
    this.emit(n.operator === '++' ? 'Inc' : 'Dec', this.slot());
    if (r) this.storeRef(r, keep && !post);
    else this.storeIdentifier(t, false);
    if (post) this.emit('Ldar', old);
    this.reset(m);
  }

  /** A target's reference evaluated now, before the value it gets (ECMAScript evaluates a destructuring assignment's
   * target, `[o.p] = …`, before it steps the iterator or reads the property): what stores the accumulator into it */
  prepare(t: Node, mode: 'init' | 'var' | 'assign'): () => void {
    if (t.type === 'MemberExpression') {
      const r = this.memberRef(t);
      return () => this.storeRef(r, true);
    }
    if (t.type === 'AssignmentPattern' && t.left.type === 'MemberExpression') {
      const r = this.memberRef(t.left);
      return () => {
        const have = new Label();
        this.emit('JumpIfNotUndefined', have);
        this.expr(t.right);
        this.bind(have);
        this.storeRef(r, true);
      };
    }
    return () => this.assign(t, mode);
  }
  /** the accumulator into a target: an identifier, a member (assignments), a pattern. `init` initializes a lexical
   * binding (no hole check), `var` a var declaration's, `assign` assigns; the value stays in the accumulator */
  assign(t: Node, mode: 'init' | 'var' | 'assign'): void {
    switch (t.type) {
      case 'Identifier':
        return this.storeIdentifier(t, mode === 'init');
      case 'MemberExpression': {
        const m = this.mark();
        const v = this.temp();
        this.emit('Star', v);
        const r = this.memberRef(t);
        this.emit('Ldar', v);
        this.storeRef(r, true);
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
        return this.objectPattern(t, mode);
      case 'ArrayPattern':
        return this.arrayPattern(t, mode);
      default:
        return this.refuse(`an assignment target ${t.type}`, t);
    }
  }
  objectPattern(t: Node, mode: 'init' | 'var' | 'assign'): void {
    const m = this.mark();
    const value = this.temp();
    this.emit('Star', value);
    const bad = new Label();
    const ok = new Label();
    this.emit('JumpIfUndefinedOrNull', bad);
    this.emit('Jump', ok);
    this.bind(bad);
    this.asm.emitRuntime('CallRuntime', 'ThrowPatternAssignmentNonCoercible', value, 1);
    this.bind(ok);
    const rest = t.properties.some((p: Node) => p.type === 'RestElement');
    const keys: number[] = [];
    for (const p of t.properties) {
      const mm = this.mark();
      if (p.type === 'RestElement') {
        const list = this.temps(1 + keys.length);
        this.emit('Mov', value, list[0]);
        keys.forEach((k, i) => this.emit('Mov', k, list[i + 1]));
        this.asm.emitRuntime('InvokeIntrinsic', '_CopyDataPropertiesWithExcludedPropertiesOnStack', list[0], list.length);
        this.assign(p.argument, mode);
        this.reset(mm);
        continue;
      }
      const name = staticKey(p);
      let store: (() => void) | null = null;
      if (name !== null && !isArrayIndex(name)) {
        store = this.prepare(p.value, mode);
        if (rest) {
          const k = this.temp();
          keys.push(k);
          this.emit('LdaConstant', this.str(name));
          this.emit('Star', k);
        }
        this.emit('GetNamedProperty', value, this.str(name), this.slot());
      } else {
        const k = this.temp();
        if (name !== null) this.constant(Number(name), p);
        else {
          this.expr(p.key);
          this.emit('ToName');
        }
        this.emit('Star', k);
        if (rest) keys.push(k);
        store = this.prepare(p.value, mode);
        this.emit('Ldar', k);
        this.emit('GetKeyedProperty', value, this.slot());
      }
      store();
      // the excluded keys stay allocated for the rest
      if (!rest) this.reset(mm);
    }
    this.emit('Ldar', value);
    this.reset(m);
  }
  arrayPattern(t: Node, mode: 'init' | 'var' | 'assign'): void {
    const m = this.mark();
    const value = this.temp();
    this.emit('Star', value);
    const [iter, next] = this.getIterator(value);
    const [done, result] = this.temps(2);
    this.emit('LdaFalse');
    this.emit('Star', done);
    this.tryFinally(
      () => {
        for (const e of t.elements as (Node | null)[]) {
          if (e?.type === 'RestElement') {
            const mm = this.mark();
            const store = this.prepare(e.argument, mode);
            const [arr, index] = this.temps(2);
            this.emit('CreateEmptyArrayLiteral', this.slot());
            this.emit('Star', arr);
            this.emit('LdaZero');
            this.emit('Star', index);
            const header = new Label();
            const end = new Label();
            this.loopDepth++;
            this.bind(header);
            this.emit('Ldar', done);
            this.emit('JumpIfToBooleanTrue', end);
            this.emit('LdaTrue');
            this.emit('Star', done);
            this.iteratorStep(iter, next, result);
            this.emit('JumpIfToBooleanTrue', end);
            this.emit('GetNamedProperty', result, this.str('value'), this.slot());
            this.emit('StaInArrayLiteral', arr, index, this.slot());
            this.emit('Ldar', index);
            this.emit('Inc', this.slot());
            this.emit('Star', index);
            this.emit('LdaFalse');
            this.emit('Star', done);
            this.jumpLoop(header);
            this.loopDepth--;
            this.bind(end);
            this.emit('LdaTrue');
            this.emit('Star', done);
            this.emit('Ldar', arr);
            store();
            this.reset(mm);
            continue;
          }
          const undef = new Label();
          const have = new Label();
          const mm = this.mark();
          const store = e === null ? null : this.prepare(e, mode);
          this.emit('Ldar', done);
          this.emit('JumpIfToBooleanTrue', undef);
          this.emit('LdaTrue');
          this.emit('Star', done);
          this.iteratorStep(iter, next, result);
          this.emit('JumpIfToBooleanTrue', undef);
          if (e === null) {
            this.emit('LdaFalse');
            this.emit('Star', done);
            this.bind(undef);
            continue;
          }
          this.emit('GetNamedProperty', result, this.str('value'), this.slot());
          this.emit('Star', result);
          this.emit('LdaFalse');
          this.emit('Star', done);
          this.emit('Ldar', result);
          this.emit('Jump', have);
          this.bind(undef);
          this.emit('LdaUndefined');
          this.bind(have);
          store!();
          this.reset(mm);
        }
      },
      token => this.closeIterator(iter, done, token),
    );
    this.emit('Ldar', value);
    this.reset(m);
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
