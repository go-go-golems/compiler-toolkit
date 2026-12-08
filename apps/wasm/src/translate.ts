// translate.ts — a validated module to mid, one IR function per function the module defines.
//
// Control. Wasm's structured control becomes blocks with parameters (tk.frag.edges), as in Cranelift and wazero:
//   - a `loop` starts a header block whose parameters are the loop's parameters; `br` to the loop jumps back to it;
//   - a `block` or `if` gets an end block (made on the first branch to it, or at an `if` without `else`), whose
//     parameters are the construct's results; a block nobody branches to costs nothing: code continues in place;
//   - `br_if` is a conditional branch to the target and a new block that falls through; `br_table` is a `switch`;
//   - a branch to the function's own label is a return (`br_if`/`br_table` go through a shared return block).
// Operand-stack values never need parameters: a value defined before a construct dominates everything in it.
//
// Locals. Locals become SSA values during translation through mid's SSA builder (`SsaBuilder`, Braun et al.): each
// local is a variable of the builder, numbered as Wasm numbers it; `local.get` reads it in the current block,
// `local.set` writes it, every block is made by the builder, and each block is sealed once its predecessors are known
// (a loop header at the loop's `end`, an end block when the construct ends).
//
// Unreachable code (after br, br_table, return, unreachable) is validated but not translated: the translator skips to
// the `else` or `end` that closes the construct, counting nested constructs.

import type { AnyBuilder, AnyValue, Block as TkBlock, ModuleOf } from '@go-go-golems/compiler-toolkit';
import { SIGS, SIMD, SsaBuilder, WASM3, Mid, funcTypes, globalTypes, importCount, isRef, tableTypes, tagTypeIndices, constOf, eraseRefinement, UnsupportedError, usesExceptionHandling } from '@go-go-golems/ctk-mid';
import type { CatchClause, Features, Func, FuncType, Instr, ModuleMeta, ValType, MidIR, WasmModule } from '@go-go-golems/ctk-mid';
import { blockSig } from './validate.ts';

type Value = AnyValue;
/** the functions a call to which can end with an exception pending, and whether an indirect call can */
type Throwers = { functions: Set<number>; indirect: boolean };
type Block = TkBlock<any>;
interface Frame {
  kind: 'block' | 'loop' | 'if' | 'func';
  sig: FuncType;
  /** the operand stack's height below the construct's parameters */
  height: number;
  /** where a branch to this frame's label goes: the loop header, or the end block (made when first needed) */
  label: Block | null;
  /** an `if`: the block of its else arm (null without an else: the false edge goes to the end block) */
  elseBlock: Block | null;
  /** an `if`: its parameters, which the else arm starts with again */
  params: Value[];
  handlers?: { clause: CatchClause; target: Frame }[];
  dispatch?: Block;
  legacyTry?: boolean;
  retainCaught?: boolean;
  caught?: Value;
}

/** the IR functions' names: from the name section when unique, else f<index> */
function functionNames(m: WasmModule): string[] {
  const n = funcTypes(m).length;
  const names: string[] = [];
  const count = new Map<string, number>();
  for (const name of m.names.values()) count.set(name, (count.get(name) ?? 0) + 1);
  for (let i = 0; i < n; i++) {
    const name = m.names.get(i);
    names.push(name && count.get(name) === 1 && !/^f\d+$/.test(name) ? name : `f${i}`);
  }
  return names;
}

/** what the translation assumes about the world around the module */
export interface TranslateOptions {
  /** false: the target has no exception handling or tail calls (RV32, the structurizer); a module using them is refused */
  unwind?: boolean;
  /**
   * false: no import of the module can throw, which its embedder states. Calls are then tested for a pending exception
   * only where the module's own throws can reach; a module that throws nothing gets no test at all. Natively the
   * runtime checks the statement when it links (only host functions, which cannot throw: ModuleMeta.importsThrow); the
   * interpreter, whose host functions are JavaScript and can throw, takes the embedder's word. Default true.
   */
  importsThrow?: boolean;
}

const throwing = (op: string) => op === 'throw' || op === 'throw_ref' || op === 'rethrow';
const indirectCall = (op: string) => op === 'call_indirect' || op === 'return_call_indirect';

/**
 * Whether a function reference can enter the module from outside, so that a function of another module may sit in one
 * of its tables: a table or a reference-typed global imported or exported, an imported function's reference result, an
 * exported function's reference parameter.
 */
function referencesEnter(m: WasmModule): boolean {
  const fts = funcTypes(m);
  const gts = globalTypes(m);
  for (const { desc: d } of m.imports)
    if (d.kind === 'table' || (d.kind === 'global' && isRef(d.global.type)) || (d.kind === 'func' && m.types[d.type].results.some(isRef))) return true;
  return m.exports.some(e => e.kind === 'table' || (e.kind === 'global' && isRef(gts[e.index].type)) || (e.kind === 'func' && fts[e.index].params.some(isRef)));
}

/**
 * The functions a call to which can end with an exception pending, and whether an indirect call can: follow direct
 * calls backwards from the functions that may start one. Those are the functions that throw; the imports, unless
 * `importsThrow` is false; and the functions that call indirectly, when an indirect call can reach a function that
 * throws (imports that may throw, a function reference that may come from outside, or a throw of the module's own).
 */
function throwingFunctions(m: WasmModule, imports: number, importsThrow: boolean): Throwers {
  const indirect = importsThrow || referencesEnter(m) || m.codes.some(c => c.body.some(i => throwing(i.op)));
  const callers: number[][] = Array.from({ length: imports + m.codes.length }, () => []);
  const work = importsThrow ? Array.from({ length: imports }, (_, i) => i) : [];
  m.codes.forEach((code, i) => {
    const func = i + imports;
    for (const ins of code.body) {
      if (ins.op === 'call' || ins.op === 'return_call') callers[ins.x!].push(func);
      else if (throwing(ins.op) || (indirect && indirectCall(ins.op))) work.push(func);
    }
  });
  const functions = new Set<number>();
  for (let i = 0; i < work.length; i++) {
    const func = work[i];
    if (functions.has(func)) continue;
    functions.add(func);
    for (const caller of callers[func]) work.push(caller);
  }
  return { functions, indirect };
}

/** Translate a decoded, validated module to mid. */
export function translate(m: WasmModule, features: Features = WASM3, opts: TranslateOptions = {}): ModuleOf<MidIR> {
  const unwind = opts.unwind ?? true;
  const importsThrow = opts.importsThrow ?? true;
  if (!unwind && usesExceptionHandling(m)) throw new UnsupportedError('this backend does not support Wasm exception handling');
  if (!unwind && m.codes.some(f => f.body.some(i => i.op === 'return_call' || i.op === 'return_call_indirect')))
    throw new UnsupportedError('this backend does not support Wasm tail calls');
  if (!unwind && m.types.some(t => t.canonical !== undefined))
    throw new UnsupportedError('this backend does not support refined WebAssembly function types');
  const mod = Mid.module();
  const eraseSignature = (type: FuncType): FuncType => ({
    params: type.params.map(eraseRefinement),
    results: type.results.map(eraseRefinement),
  });
  const fts = funcTypes(m).map(eraseSignature);
  const meta: ModuleMeta = {
    fnNames: functionNames(m),
    funcTypes: fts,
    types: m.types.map(eraseSignature),
    imports: importCount(m, 'func'),
    globals: globalTypes(m),
    tables: tableTypes(m),
  };
  const throwers = unwind ? throwingFunctions(m, meta.imports, importsThrow) : undefined;
  if (unwind) meta.tags = tagTypeIndices(m).map(i => meta.types[i]);
  if (!importsThrow) meta.importsThrow = false;
  Object.assign(mod.meta, meta);
  m.codes.forEach((code, i) => translateFunc(mod, meta, meta.imports + i, code, features, throwers));
  return mod;
}

/** Translate one function (its index in the function index space) into `mod`. */
function translateFunc(mod: ModuleOf<MidIR>, meta: ModuleMeta, index: number, code: Func, features: Features, throwers: Throwers | undefined) {
  const type = meta.types[code.type];
  const name = meta.fnNames[index];
  const fn = mod.fn(
    name,
    type.params.map(() => null),
    (b, ...params) => new FuncTranslator(b as unknown as AnyBuilder, meta, type, code, params, name, features, throwers).run(),
  );
  fn.meta.index = index;
  fn.meta.params = type.params;
  fn.meta.results = type.results;
  fn.meta.locals = code.locals.map(eraseRefinement);
  if (code.body.some(i => i.op === 'return_call' || i.op === 'return_call_indirect')) fn.meta.noinline = true;
  return fn;
}

class FuncTranslator {
  declare b: AnyBuilder;
  declare meta: ModuleMeta;
  declare type: FuncType;
  declare code: Func;
  declare name: string;
  declare features: Features;
  /** the functions a call to which can end with an exception pending, and whether an indirect call can (none: no unwinding) */
  declare throwers: Throwers | undefined;
  declare stack: Value[];
  declare ctrls: Frame[];
  /** false after br, br_table, return, unreachable: code is skipped until the construct ends */
  declare reachable: boolean;
  /** how many constructs deep the skipped code is */
  declare dead: number;
  declare uncaught: Block | null;
  /** the locals as SSA variables, numbered as Wasm numbers them */
  declare ssa: SsaBuilder;

  constructor(b: AnyBuilder, meta: ModuleMeta, type: FuncType, code: Func, params: Value[], name: string, features: Features, throwers: Throwers | undefined) {
    this.b = b;
    this.meta = meta;
    this.type = type;
    this.code = code;
    this.name = name;
    this.features = features;
    this.throwers = throwers;
    this.stack = [];
    this.ctrls = [];
    this.reachable = true;
    this.dead = 0;
    this.uncaught = null;
    this.ssa = new SsaBuilder(b, [...type.params, ...code.locals.map(eraseRefinement)]);
    params.forEach((p, i) => this.ssa.writeVar(i, this.ssa.entry, p));
  }

  // ---------------------------------------------------------------- the operand stack
  push(v: Value): void {
    this.stack.push(v);
  }
  pop(): Value {
    return this.ssa.resolve(this.stack.pop()!);
  }
  popN(n: number): Value[] {
    const out = this.stack.splice(this.stack.length - n, n);
    return out.map(v => this.ssa.resolve(v));
  }
  peekN(n: number): Value[] {
    return this.stack.slice(this.stack.length - n).map(v => this.ssa.resolve(v));
  }

  // ---------------------------------------------------------------- blocks and edges
  jump(target: Block, args: Value[]): void {
    this.b.jump(target.to(...args));
    this.ssa.edgesOut();
  }
  /** a frame's branch target: its loop header, its end block (made now if needed), or the return block */
  target(f: Frame): Block {
    if (!f.label) f.label = this.ssa.newBlock(f.kind === 'func' ? 'return' : 'end', f.sig.results);
    return f.label;
  }
  labelArity(f: Frame): number {
    return f.kind === 'loop' ? f.sig.params.length : f.sig.results.length;
  }
  setUnreachable(): void {
    this.reachable = false;
    this.stack.length = this.ctrls[this.ctrls.length - 1].height;
  }

  // ---------------------------------------------------------------- instructions
  run(): void {
    const b = this.b;
    this.ctrls.push({ kind: 'func', sig: this.type, height: 0, label: null, elseBlock: null, params: [] });
    const body = this.code.body;
    const { hasElse, rethrows } = controlPositions(body);
    for (let i = 0; i < body.length; i++) {
      const ins = body[i];
      if (!this.reachable) {
        // skipped code: only the structure matters
        if (ins.op === 'block' || ins.op === 'loop' || ins.op === 'if' || ins.op === 'try_table' || ins.op === 'try') this.dead++;
        else if ((ins.op === 'end' || ins.op === 'delegate') && this.dead > 0) this.dead--;
        else if (this.dead === 0) {
          if (ins.op === 'catch' || ins.op === 'catch_all') this.legacyCatch(ins);
          else if (ins.op === 'else' || ins.op === 'end' || ins.op === 'delegate') this.control(ins);
        }
        continue;
      }
      b.loc(`${this.name}@0x${(ins.at ?? 0).toString(16)}`, ins.op);
      this.instr(ins, hasElse.has(i), rethrows.has(i));
    }
    // the function's own end
    b.loc(null);
    this.end(this.ctrls.pop()!);
    if (this.uncaught) {
      this.ssa.seal(this.uncaught);
      b.at(this.uncaught);
      b['exn.propagate']();
      b.ret(...this.type.results.map(t => constOf(b, t)));
    }
  }

  /** else and end, whether or not the code before them is reachable */
  control(ins: Instr): void {
    const f = this.ctrls[this.ctrls.length - 1];
    if (ins.op === 'else') {
      if (this.reachable) this.jump(this.target(f), this.popN(f.sig.results.length));
      this.b.at(f.elseBlock!);
      this.stack.length = f.height;
      for (const p of f.params) this.push(this.ssa.resolve(p));
      this.reachable = true;
      return;
    }
    this.ctrls.pop();
    if (f.handlers) this.finishHandlers(f);
    else if (f.dispatch) {
      const body = this.b.current;
      this.ssa.seal(f.dispatch);
      this.b.at(f.dispatch);
      this.jump(this.exceptionTarget(this.ctrls.length - 1 - (ins.x ?? 0)), []);
      this.b.at(body);
    }
    this.end(f);
  }

  end(f: Frame): void {
    const b = this.b;
    const results = f.sig.results.length;
    if (f.kind === 'loop') {
      this.ssa.seal(f.label!);
      return; // the results, if reachable, are on the stack already
    }
    if (f.kind === 'func') {
      if (f.label) {
        if (this.reachable) this.jump(f.label, this.popN(results));
        this.ssa.seal(f.label);
        b.at(f.label);
        b.ret(...f.label.params);
      } else if (this.reachable) b.ret(...this.popN(results));
      return;
    }
    // block, if: continue at the end block, or in place if nothing branched there
    if (!f.label) return;
    if (this.reachable) this.jump(f.label, this.popN(results));
    this.ssa.seal(f.label);
    b.at(f.label);
    this.stack.length = f.height;
    for (const p of f.label.params) this.push(p);
    this.reachable = true;
  }

  exceptionTarget(from = this.ctrls.length - 1): Block {
    for (let i = from; i >= 0; i--) {
      const f = this.ctrls[i];
      if (f.legacyTry || f.handlers?.length) return f.dispatch ??= this.ssa.newBlock('dispatch');
    }
    return this.uncaught ??= this.ssa.newBlock('uncaught');
  }

  checkCall(): void {
    const b = this.b;
    const noException = b['ref.is_null'](b['exn.pending']());
    const next = this.ssa.newBlock('call_ok');
    b.br(noException, next.to(), this.exceptionTarget().to());
    this.ssa.edgesOut();
    this.ssa.seal(next);
    b.at(next);
  }

  finishHandlers(f: Frame): void {
    if (!f.dispatch) return;
    const b = this.b;
    const body = b.current;
    this.ssa.seal(f.dispatch);
    b.at(f.dispatch);
    const exn = b['exn.pending']();
    for (const { clause, target } of f.handlers!) {
      let miss: Block | undefined;
      if (clause.tag !== undefined) {
        const hit = this.ssa.newBlock('catch');
        miss = this.ssa.newBlock('next_catch');
        b.br(b['exn.match'](exn, clause.tag), hit.to(), miss.to());
        this.ssa.edgesOut();
        this.ssa.seal(hit);
        this.ssa.seal(miss);
        b.at(hit);
      }
      const types = clause.tag === undefined ? [] : this.meta.tags![clause.tag].params;
      const args = types.map((ty, index) => b['exn.payload'](exn, { ty, index }));
      const retain = clause.kind === 'catch_ref' || clause.kind === 'catch_all_ref';
      if (retain) args.push(exn);
      b['exn.clear'](retain);
      this.jump(this.target(target), args);
      if (!miss) {
        b.at(body);
        return;
      }
      b.at(miss);
    }
    this.jump(this.exceptionTarget(), []);
    b.at(body);
  }

  legacyCatch(ins: Instr): void {
    const b = this.b;
    const f = this.ctrls[this.ctrls.length - 1];
    if (this.reachable) this.jump(this.target(f), this.popN(f.sig.results.length));
    f.legacyTry = false;
    this.stack.length = f.height;
    const dispatch = f.dispatch;
    if (!dispatch) {
      this.reachable = false;
      return;
    }
    this.ssa.seal(dispatch);
    b.at(dispatch);
    const exn = b['exn.pending']();
    const tag = ins.x;
    f.dispatch = undefined;
    if (tag !== undefined) {
      const hit = this.ssa.newBlock('catch');
      const miss = this.ssa.newBlock('next_catch');
      b.br(b['exn.match'](exn, tag), hit.to(), miss.to());
      this.ssa.edgesOut();
      this.ssa.seal(hit);
      f.dispatch = miss;
      b.at(hit);
      this.meta.tags![tag].params.forEach((ty, index) => this.push(b['exn.payload'](exn, { ty, index })));
    }
    b['exn.clear'](!!f.retainCaught);
    f.caught = exn;
    this.reachable = true;
  }

  instr(ins: Instr, hasElse: boolean, retainCaught: boolean): void {
    const b = this.b;
    const op = ins.op;
    switch (op) {
      case 'nop':
        return;
      case 'unreachable':
        b.unreachable();
        this.setUnreachable();
        return;
      case 'throw': {
        const args = this.popN(this.meta.tags![ins.x!].params.length);
        b['exn.raise'](b['exn.new'](...args, { tag: ins.x! }));
        this.jump(this.exceptionTarget(), []);
        this.setUnreachable();
        return;
      }
      case 'throw_ref':
        b['exn.raise'](this.pop());
        this.jump(this.exceptionTarget(), []);
        this.setUnreachable();
        return;
      case 'rethrow': {
        const frame = this.ctrls[this.ctrls.length - 1 - ins.x!];
        b['exn.raise'](frame.caught!);
        this.jump(this.exceptionTarget(), []);
        this.setUnreachable();
        return;
      }
      case 'catch':
      case 'catch_all':
        this.legacyCatch(ins);
        return;
      case 'try':
      case 'try_table':
      case 'block': {
        const sig = blockSig(this.meta.types, typeof ins.bt === 'string' ? eraseRefinement(ins.bt) : ins.bt, this.features);
        const handlers = ins.catches?.map(clause => ({ clause, target: this.ctrls[this.ctrls.length - 1 - clause.label] }));
        this.ctrls.push({ kind: 'block', sig, height: this.stack.length - sig.params.length, label: null, elseBlock: null, params: [], handlers, legacyTry: op === 'try', retainCaught });
        return;
      }
      case 'loop': {
        const sig = blockSig(this.meta.types, typeof ins.bt === 'string' ? eraseRefinement(ins.bt) : ins.bt, this.features);
        const head = this.ssa.newBlock('loop', sig.params);
        this.jump(head, this.popN(sig.params.length));
        b.at(head);
        const height = this.stack.length;
        for (const p of head.params) this.push(p);
        this.ctrls.push({ kind: 'loop', sig, height, label: head, elseBlock: null, params: [] });
        return;
      }
      case 'if': {
        const sig = blockSig(this.meta.types, typeof ins.bt === 'string' ? eraseRefinement(ins.bt) : ins.bt, this.features);
        const cond = this.pop();
        const params = this.popN(sig.params.length);
        const f: Frame = { kind: 'if', sig, height: this.stack.length, label: null, elseBlock: null, params };
        const then = this.ssa.newBlock('then');
        if (hasElse) {
          f.elseBlock = this.ssa.newBlock('else');
          b.br(cond, then.to(), f.elseBlock.to());
        } else b.br(cond, then.to(), this.target(f).to(...params));
        this.ssa.edgesOut();
        this.ssa.seal(then);
        if (f.elseBlock) this.ssa.seal(f.elseBlock);
        b.at(then);
        for (const p of params) this.push(p);
        this.ctrls.push(f);
        return;
      }
      case 'else':
      case 'end':
      case 'delegate':
        this.control(ins);
        return;
      case 'br': {
        const f = this.ctrls[this.ctrls.length - 1 - ins.x!];
        const args = this.popN(this.labelArity(f));
        if (f.kind === 'func') b.ret(...args);
        else this.jump(this.target(f), args);
        this.setUnreachable();
        return;
      }
      case 'br_if': {
        const f = this.ctrls[this.ctrls.length - 1 - ins.x!];
        const cond = this.pop();
        const args = this.peekN(this.labelArity(f));
        const next = this.ssa.newBlock('next');
        b.br(cond, this.target(f).to(...args), next.to());
        this.ssa.edgesOut();
        this.ssa.seal(next);
        b.at(next);
        return;
      }
      case 'br_table': {
        const idx = this.pop();
        const dflt = this.ctrls[this.ctrls.length - 1 - ins.x!];
        const args = this.popN(this.labelArity(dflt));
        const cases = ins.labels!.map((l, k) => [k, this.target(this.ctrls[this.ctrls.length - 1 - l]).to(...args)]);
        b.switch(idx, cases, this.target(dflt).to(...args));
        this.ssa.edgesOut();
        this.setUnreachable();
        return;
      }
      case 'return':
        b.ret(...this.popN(this.type.results.length));
        this.setUnreachable();
        return;
      case 'return_call': {
        const t = this.meta.funcTypes[ins.x!];
        b['tail.call'](...this.popN(t.params.length), { func: ins.x! });
        b.ret(...this.type.results.map(ty => constOf(b, ty)));
        this.setUnreachable();
        return;
      }
      case 'return_call_indirect': {
        const t = this.meta.types[ins.x!];
        const index = this.pop();
        b['tail.call_indirect'](...this.popN(t.params.length), index, { sig: ins.x!, table: ins.y! });
        b.ret(...this.type.results.map(ty => constOf(b, ty)));
        this.setUnreachable();
        return;
      }
      case 'call': {
        const t = this.meta.funcTypes[ins.x!];
        const args = this.popN(t.params.length);
        const eh = this.throwers?.functions.has(ins.x!);
        const call = b.call(...args, { func: ins.x!, ty: t.results.join(','), ...(eh ? { eh } : {}) });
        if (eh) this.checkCall();
        this.results(call, t.results);
        return;
      }
      case 'call_indirect': {
        const t = this.meta.types[ins.x!];
        const i = this.pop();
        const args = this.popN(t.params.length);
        const eh = !!this.throwers?.indirect;
        const call = b.call_indirect(...args, i, { sig: ins.x!, table: ins.y!, ty: t.results.join(','), ...(eh ? { eh } : {}) });
        if (eh) this.checkCall();
        this.results(call, t.results);
        return;
      }
      case 'drop':
        this.pop();
        return;
      case 'select': {
        const c = this.pop(),
          y = this.pop(),
          x = this.pop();
        this.push(b.select(x, y, c));
        return;
      }
      case 'local.get':
        this.push(this.ssa.readVar(ins.x!, b.current));
        return;
      case 'local.set':
        this.ssa.writeVar(ins.x!, b.current, this.pop());
        return;
      case 'local.tee': {
        const v = this.pop();
        this.ssa.writeVar(ins.x!, b.current, v);
        this.push(v);
        return;
      }
      case 'global.get':
        this.push(b['global.get']({ global: ins.x!, ty: this.meta.globals[ins.x!].type }));
        return;
      case 'global.set':
        b['global.set'](this.pop(), ins.x!);
        return;
      case 'i32.const':
      case 'i64.const':
        this.push(b[op](ins.value));
        return;
      case 'f32.const':
      case 'f64.const':
        this.push(b[op](ins.value));
        return;
      case 'table.get':
        this.push(b['table.get'](this.pop(), { table: ins.x!, ty: this.meta.tables[ins.x!].elem }));
        return;
      case 'table.set': {
        const r = this.pop(),
          i = this.pop();
        b['table.set'](i, r, ins.x!);
        return;
      }
      case 'table.size':
        this.push(b['table.size'](ins.x!));
        return;
      case 'table.grow': {
        const n = this.pop(),
          r = this.pop();
        this.push(b['table.grow'](r, n, ins.x!));
        return;
      }
      case 'table.fill': {
        const [i, r, n] = this.popN(3);
        b['table.fill'](i, r, n, ins.x!);
        return;
      }
      case 'table.copy':
        b['table.copy'](...this.popN(3), { dst: ins.x!, src: ins.y! });
        return;
      case 'table.init':
        b['table.init'](...this.popN(3), { table: ins.y!, elem: ins.x! });
        return;
      case 'elem.drop':
        b['elem.drop'](ins.x!);
        return;
      case 'memory.init':
        b['memory.init'](...this.popN(3), ins.x!);
        return;
      case 'data.drop':
        b['data.drop'](ins.x!);
        return;
      case 'ref.null':
        this.push(b['ref.null'](eraseRefinement(ins.ref!)));
        return;
      case 'ref.func':
        this.push(b['ref.func'](ins.x!));
        return;
      case 'ref.is_null':
        this.push(b['ref.is_null'](this.pop()));
        return;
    }
    // loads, stores and everything else whose signature is fixed: one op of the same name; a SIMD instruction is an
    // op of its family (opcodes.ts SIMD) with the instruction's attributes and immediates
    const sig = SIGS.get(op);
    if (!sig) throw new Error(`translate: no translation for ${op}`);
    const args = this.popN(sig.params.length);
    const simd = SIMD.get(op);
    if (simd) {
      const attrs: Record<string, unknown> = { ...simd.attrs };
      if (ins.align !== undefined) Object.assign(attrs, { offset: ins.offset!, align: ins.align });
      if (ins.lane !== undefined) attrs.lane = ins.lane;
      if (ins.lanes) attrs.lanes = Object.freeze(ins.lanes.slice());
      if (op === 'v128.const') attrs.value = ins.value;
      const v = Object.keys(attrs).length ? b[simd.kind](...args, attrs) : b[simd.kind](...args);
      if (sig.results.length) this.push(v);
      return;
    }
    const v = ins.align !== undefined ? b[op](...args, { offset: ins.offset!, align: ins.align }) : b[op](...args);
    if (sig.results.length) this.push(v);
  }

  /** push a call's results: the call itself, or one projection per result */
  results(v: Value, results: ValType[]): void {
    if (results.length === 1) this.push(v);
    else results.forEach((t, i) => this.push(this.b.proj(v, { index: i, ty: t })));
  }
}

/** the positions of the `if`s that have an `else` */
function controlPositions(body: Instr[]): { hasElse: Set<number>; rethrows: Set<number> } {
  const hasElse = new Set<number>();
  const rethrows = new Set<number>();
  const open: number[] = [];
  body.forEach((ins, i) => {
    switch (ins.op) {
      case 'if':
      case 'block':
      case 'loop':
      case 'try':
      case 'try_table':
        open.push(i);
        break;
      case 'end':
      case 'delegate':
        open.pop();
        break;
      case 'else':
        hasElse.add(open[open.length - 1]);
        break;
      case 'rethrow':
        rethrows.add(open[open.length - 1 - ins.x!]);
        break;
    }
  });
  return { hasElse, rethrows };
}
