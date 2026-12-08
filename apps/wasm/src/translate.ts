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
import { SIGS, SIMD, SsaBuilder, UnsupportedError, WASM2, Mid, funcTypes, globalTypes, importCount, tableTypes, tagTypes, usesEh } from '@go-go-golems/ctk-mid';
import type { CatchClause, Features, Func, FuncType, Instr, ModuleMeta, ValType, MidIR, WasmModule } from '@go-go-golems/ctk-mid';
import { blockSig } from './validate.ts';

type Value = AnyValue;
type Block = TkBlock<any>;
/** a try_table's catch clause, with the control frame its label names resolved at the try_table */
interface Clause extends CatchClause {
  frame: Frame;
}
interface Frame {
  kind: 'block' | 'loop' | 'if' | 'func' | 'try';
  sig: FuncType;
  /** the operand stack's height below the construct's parameters */
  height: number;
  /** where a branch to this frame's label goes: the loop header, or the end block (made when first needed) */
  label: Block | null;
  /** an `if`: the block of its else arm (null without an else: the false edge goes to the end block) */
  elseBlock: Block | null;
  /** an `if`: its parameters, which the else arm starts with again */
  params: Value[];
  /** a `try_table`: its catch clauses */
  clauses?: Clause[];
  /** a `try_table`, or a legacy `try`: the block that dispatches an exception to the clauses (made on a throw) */
  dispatch?: Block | null;
  /** a legacy `try` with `delegate`: where its body's exceptions go instead of a dispatch of its own */
  delegate?: Frame | null;
  /** a legacy `try`: its catch clause bodies (the block and the tag, null for catch_all) */
  catchBlocks?: { block: Block; tag: number | null }[];
  /** a legacy `try`: made by the `try` instruction, not by `try_table` */
  legacy?: boolean;
}

/** a legacy `catch` body: the exception it caught (for rethrow) and the try it belongs to */
interface Catching {
  exn: Value;
  tryFrame: Frame;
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

/** Translate a decoded, validated module to mid. */
export function translate(m: WasmModule, features: Features = WASM2): ModuleOf<MidIR> {
  const mod = Mid.module();
  const fts = funcTypes(m);
  const meta: ModuleMeta = {
    fnNames: functionNames(m),
    funcTypes: fts,
    types: m.types,
    imports: importCount(m, 'func'),
    globals: globalTypes(m),
    tables: tableTypes(m),
    tags: tagTypes(m),
    usesEh: usesEh(m),
  };
  Object.assign(mod.meta, meta);
  m.codes.forEach((code, i) => translateFunc(mod, meta, meta.imports + i, code, features));
  return mod;
}

/** Translate one function (its index in the function index space) into `mod`. */
export function translateFunc(mod: ModuleOf<MidIR>, meta: ModuleMeta, index: number, code: Func, features: Features = WASM2) {
  const type = meta.types[code.type];
  const name = meta.fnNames[index];
  const fn = mod.fn(
    name,
    type.params.map(() => null),
    (b, ...params) => new FuncTranslator(b as unknown as AnyBuilder, meta, type, code, params, name, features).run(),
  );
  fn.meta.index = index;
  fn.meta.params = type.params;
  fn.meta.results = type.results;
  fn.meta.locals = code.locals;
  return fn;
}

class FuncTranslator {
  declare b: AnyBuilder;
  declare meta: ModuleMeta;
  declare type: FuncType;
  declare code: Func;
  declare name: string;
  declare features: Features;
  declare stack: Value[];
  declare ctrls: Frame[];
  /** false after br, br_table, return, unreachable: code is skipped until the construct ends */
  declare reachable: boolean;
  /** how many constructs deep the skipped code is */
  declare dead: number;
  /** the locals as SSA variables, numbered as Wasm numbers them */
  declare ssa: SsaBuilder;
  /** whether the module uses exception handling: every call then checks for a pending exception */
  declare eh: boolean;
  /** the function's block that returns dummy results when an exception leaves it (made when one does) */
  declare unwind: Block | null;
  /** the legacy `catch` bodies being translated, innermost last (what `rethrow n` counts) */
  declare catching: Catching[];
  /** the legacy `try` instruction (by its index in the body) to its `delegate` label */
  declare delegates: Map<number, number>;

  constructor(b: AnyBuilder, meta: ModuleMeta, type: FuncType, code: Func, params: Value[], name: string, features: Features) {
    this.b = b;
    this.meta = meta;
    this.type = type;
    this.code = code;
    this.name = name;
    this.features = features;
    this.stack = [];
    this.ctrls = [];
    this.reachable = true;
    this.dead = 0;
    this.eh = !!meta.usesEh;
    this.unwind = null;
    this.catching = [];
    this.ssa = new SsaBuilder(b, [...type.params, ...code.locals]);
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
    const hasElse = elsePositions(body);
    this.delegates = delegateLabels(body);
    for (let i = 0; i < body.length; i++) {
      const ins = body[i];
      if (!this.reachable) {
        // skipped code: only the structure matters
        if (ins.op === 'block' || ins.op === 'loop' || ins.op === 'if' || ins.op === 'try_table' || ins.op === 'try') this.dead++;
        else if ((ins.op === 'end' || ins.op === 'delegate') && this.dead > 0) this.dead--;
        else if ((ins.op === 'else' || ins.op === 'end' || ins.op === 'catch' || ins.op === 'catch_all' || ins.op === 'delegate') && this.dead === 0)
          this.control(ins, hasElse.has(i));
        continue;
      }
      b.loc(`${this.name}@0x${(ins.at ?? 0).toString(16)}`, ins.op);
      this.instr(ins, hasElse.has(i), i);
    }
    // the function's own end
    b.loc(null);
    this.end(this.ctrls.pop()!);
    // an exception that leaves the function: the pending exception stays, and the caller finds it after the call
    if (this.unwind) {
      this.ssa.seal(this.unwind);
      b.at(this.unwind);
      b.ret(...this.type.results.map(t => this.zero(t)));
    }
  }

  /** a value of type t whose bits are zero, for the dummy results of a function an exception leaves */
  zero(t: ValType): Value {
    const b = this.b;
    switch (t) {
      case 'i32':
      case 'f32':
        return b[t === 'i32' ? 'i32.const' : 'f32.const'](0);
      case 'i64':
      case 'f64':
        return b[t === 'i64' ? 'i64.const' : 'f64.const'](t === 'i64' ? 0n : 0n);
      case 'v128':
        return b['v128.const']({ value: Object.freeze(new Uint8Array(16)) });
      default:
        return b['ref.null'](t);
    }
  }

  /** else, catch, catch_all, delegate and end, whether or not the code before them is reachable */
  control(ins: Instr, _hasElse: boolean): void {
    const f = this.ctrls[this.ctrls.length - 1];
    if (ins.op === 'catch' || ins.op === 'catch_all') {
      this.openCatch(f, ins);
      return;
    }
    if (ins.op === 'else') {
      if (this.reachable) this.jump(this.target(f), this.popN(f.sig.results.length));
      this.b.at(f.elseBlock!);
      this.stack.length = f.height;
      for (const p of f.params) this.push(this.ssa.resolve(p));
      this.reachable = true;
      return;
    }
    this.ctrls.pop();
    this.end(f);
  }

  end(f: Frame): void {
    const b = this.b;
    const results = f.sig.results.length;
    // a legacy try's catch bodies are over: rethrow cannot see them any more
    if (f.kind === 'try') while (this.catching.length && this.catching[this.catching.length - 1].tryFrame === f) this.catching.pop();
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
    // block, if, try: continue at the end block, or in place if nothing branched there
    if (!f.label) {
      if (f.kind === 'try') this.endTry(f);
      return;
    }
    if (this.reachable) this.jump(f.label, this.popN(results));
    this.ssa.seal(f.label);
    b.at(f.label);
    this.stack.length = f.height;
    for (const p of f.label.params) this.push(p);
    this.reachable = true;
    if (f.kind === 'try') this.endTry(f);
  }

  // ---------------------------------------------------------------- exception handling
  /** the block an exception goes to here: the innermost enclosing handler, or the function's unwind */
  throwTarget(): Block {
    return this.handlerFrom(this.ctrls.length - 1);
  }
  /** the handler an exception from frame i outward goes to: a try's dispatch, a delegated try's delegate, or the
   * function's unwind (which returns, the exception still pending) */
  handlerFrom(i: number): Block {
    for (; i >= 0; i--) {
      const f = this.ctrls[i];
      if (f.kind === 'try') {
        // a delegated try has no dispatch of its own: the exception goes to the delegate's handler
        if (f.delegate) return this.handlerFrom(this.ctrls.indexOf(f.delegate));
        return (f.dispatch ??= this.ssa.newBlock('dispatch'));
      }
      if (f.kind === 'func') break;
    }
    return (this.unwind ??= this.ssa.newBlock('unwind'));
  }
  /** the handler an exception goes to when it leaves frame f (rethrow, and a try nothing catches) */
  outerHandler(f: Frame): Block {
    return this.handlerFrom(this.ctrls.indexOf(f) - 1);
  }
  /** a legacy `catch` or `catch_all`: the body before it ends, and the clause's body starts with the tag's parameters
   * and the exception itself */
  openCatch(f: Frame, ins: Instr): void {
    if (f.kind !== 'try' || !f.legacy) throw new Error(`translate: ${ins.op} in a ${f.kind}`);
    const b = this.b;
    if (this.reachable) this.jump(this.target(f), this.popN(f.sig.results.length));
    const tag = ins.op === 'catch' ? this.meta.tags![ins.x!] : null;
    const params: ValType[] = [...(tag ? tag.params : []), 'exnref'];
    const block = this.ssa.newBlock(ins.op === 'catch' ? 'catch' : 'catchall', params);
    (f.catchBlocks ??= []).push({ block, tag: ins.x ?? null });
    b.at(block);
    this.stack.length = f.height;
    // the clause body's stack is the tag's parameters; the exception itself is the block's last parameter, which only
    // `rethrow` reads
    for (const p of block.params.slice(0, -1)) this.push(p);
    // the exception this body caught: the last parameter, which `rethrow` names
    this.catching.push({ exn: block.params[block.params.length - 1], tryFrame: f });
    this.reachable = true;
  }
  /** the clause's arguments: the tag's parameters, read from the exception, then the exception itself */
  legacyArgs(c: { block: Block; tag: number | null }, exn: Value): Value[] {
    const params = c.tag === null ? [] : this.meta.tags![c.tag].params;
    return [...params.map((t, i) => this.payload(t, exn, i)), exn];
  }
  /** the dispatch of a legacy try, at its end: take the exception, find the clause whose tag it is, and enter that
   * clause's body; nothing matching, it goes to the handler outside the try */
  emitLegacyDispatch(f: Frame): void {
    const d = f.dispatch;
    const clauses = f.catchBlocks;
    if (!d || !clauses?.length) return;
    const b = this.b;
    const cur = this.reachable ? b.current : null;
    this.ssa.seal(d);
    for (const c of clauses) this.ssa.seal(c.block);
    b.at(d);
    const exn = b['eh.take']();
    const tag = b['eh.tag_of'](exn);
    let all = false;
    for (const c of clauses) {
      if (c.tag === null) {
        all = true;
        this.jump(c.block, this.legacyArgs(c, exn));
        break;
      }
      const next = this.ssa.newBlock('clause');
      const cond = b['i32.eq'](tag, b['eh.tag_id']({ tag: c.tag }));
      b.br(cond, c.block.to(...this.legacyArgs(c, exn)), next.to());
      this.ssa.edgesOut();
      this.ssa.seal(next);
      b.at(next);
    }
    if (!all) {
      b['eh.throw_ref'](exn);
      this.jump(this.outerHandler(f), []);
    }
    if (cur) b.at(cur);
  }
  /** a call may leave an exception pending: if one is, go to the handler — or, after a tail call, out of the
   * function: the callee replaced this frame, and with it this frame's handlers */
  checkThrow(tail = false): void {
    const b = this.b;
    const cond = b['eh.pending']();
    const next = this.ssa.newBlock('nothrow');
    const target = tail ? (this.unwind ??= this.ssa.newBlock('unwind')) : this.throwTarget();
    b.br(cond, target.to(), next.to());
    this.ssa.edgesOut();
    this.ssa.seal(next);
    b.at(next);
  }
  /** the payload slot i of an exception being built, from a value of the tag's parameter type t */
  setPayload(t: ValType, v: Value, i: number): void {
    const b = this.b;
    switch (t) {
      case 'i32':
        b['eh.arg_i32'](v, { slot: i, ty: t });
        return;
      case 'i64':
        b['eh.arg_i64'](v, { slot: i, ty: t });
        return;
      case 'f32':
        b['eh.arg_i32'](b['i32.reinterpret_f32'](v), { slot: i, ty: t });
        return;
      case 'f64':
        b['eh.arg_i64'](b['i64.reinterpret_f64'](v), { slot: i, ty: t });
        return;
      case 'v128':
        throw new UnsupportedError("a v128 in a tag's parameters");
      default:
        b['eh.arg_ref'](v, { slot: i, ty: t });
    }
  }
  /** the payload slot i of a caught exception, as a value of the tag's parameter type t */
  payload(t: ValType, exn: Value, i: number): Value {
    const b = this.b;
    switch (t) {
      case 'i32':
        return b['eh.get_i32'](exn, { slot: i, ty: t });
      case 'i64':
        return b['eh.get_i64'](exn, { slot: i, ty: t });
      case 'f32':
        return b['f32.reinterpret_i32'](b['eh.get_i32'](exn, { slot: i, ty: t }));
      case 'f64':
        return b['f64.reinterpret_i64'](b['eh.get_i64'](exn, { slot: i, ty: t }));
      case 'v128':
        throw new UnsupportedError("a v128 in a tag's parameters");
      default:
        return b['eh.get_ref'](exn, { slot: i, ty: t });
    }
  }
  /** a clause's arguments: the tag's parameters (read from the exception) and, for a _ref clause, the exception */
  clauseArgs(c: Clause, exn: Value): Value[] {
    const params = c.tag === undefined ? [] : this.meta.tags![c.tag].params;
    const out = params.map((t, i) => this.payload(t, exn, i));
    if (c.kind === 'catch_ref' || c.kind === 'catch_all_ref') out.push(exn);
    return out;
  }
  /** the dispatch of a try_table, at its end: take the pending exception, compare its tag with each clause's in order,
   * and branch to the clause's label; no clause matching, it is pending again and goes to the enclosing handler */
  endTry(f: Frame): void {
    if (f.legacy) {
      this.emitLegacyDispatch(f);
      return;
    }
    const d = f.dispatch;
    if (!d) return;
    const b = this.b;
    // where the code after the try_table continues (nothing, when that code is unreachable)
    const cur = this.reachable ? b.current : null;
    this.ssa.seal(d);
    b.at(d);
    const exn = b['eh.take']();
    const tag = b['eh.tag_of'](exn);
    for (const c of f.clauses!) {
      if (c.kind === 'catch_all' || c.kind === 'catch_all_ref') {
        this.jump(this.target(c.frame), this.clauseArgs(c, exn));
        return void (cur && b.at(cur));
      }
      const next = this.ssa.newBlock('clause');
      const cond = b['i32.eq'](tag, b['eh.tag_id']({ tag: c.tag! }));
      b.br(cond, this.target(c.frame).to(...this.clauseArgs(c, exn)), next.to());
      this.ssa.edgesOut();
      this.ssa.seal(next);
      b.at(next);
    }
    b['eh.throw_ref'](exn);
    this.jump(this.throwTarget(), []);
    if (cur) b.at(cur);
  }

  instr(ins: Instr, hasElse: boolean, at = -1): void {
    const b = this.b;
    const op = ins.op;
    switch (op) {
      case 'nop':
        return;
      case 'unreachable':
        b.unreachable();
        this.setUnreachable();
        return;
      case 'block': {
        const sig = blockSig(this.meta.types, ins.bt, this.features);
        this.ctrls.push({ kind: 'block', sig, height: this.stack.length - sig.params.length, label: null, elseBlock: null, params: [] });
        return;
      }
      case 'loop': {
        const sig = blockSig(this.meta.types, ins.bt, this.features);
        const head = this.ssa.newBlock('loop', sig.params);
        this.jump(head, this.popN(sig.params.length));
        b.at(head);
        const height = this.stack.length;
        for (const p of head.params) this.push(p);
        this.ctrls.push({ kind: 'loop', sig, height, label: head, elseBlock: null, params: [] });
        return;
      }
      case 'if': {
        const sig = blockSig(this.meta.types, ins.bt, this.features);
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
        this.control(ins, hasElse);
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
      case 'call': {
        const t = this.meta.funcTypes[ins.x!];
        const args = this.popN(t.params.length);
        this.results(b.call(...args, { func: ins.x!, ty: t.results.join(',') }), t.results);
        if (this.eh) this.checkThrow();
        return;
      }
      case 'call_indirect': {
        const t = this.meta.types[ins.x!];
        const i = this.pop();
        const args = this.popN(t.params.length);
        this.results(b.call_indirect(...args, i, { sig: ins.x!, table: ins.y!, ty: t.results.join(',') }), t.results);
        if (this.eh) this.checkThrow();
        return;
      }
      // tail calls: the callee's results are the caller's (validator), so a call then a return is exactly it (the
      // stack does not grow, which is why the two scripts of the pinned exception-handling tests can use it)
      case 'return_call':
      case 'return_call_indirect': {
        const t = op === 'return_call' ? this.meta.funcTypes[ins.x!] : this.meta.types[ins.x!];
        const i = op === 'return_call_indirect' ? this.pop() : null;
        const args = this.popN(t.params.length);
        const call =
          i === null
            ? b.call(...args, { func: ins.x!, ty: t.results.join(',') })
            : b.call_indirect(...args, i, { sig: ins.x!, table: ins.y!, ty: t.results.join(',') });
        this.results(call, t.results);
        if (this.eh) this.checkThrow(true);
        b.ret(...this.popN(this.type.results.length));
        this.setUnreachable();
        return;
      }
      case 'try': {
        const sig = blockSig(this.meta.types, ins.bt, this.features);
        const f: Frame = { kind: 'try', sig, height: this.stack.length - sig.params.length, label: null, elseBlock: null, params: [], dispatch: null, legacy: true };
        // `delegate l`: the body's exceptions go to the handler at label l, resolved outside the try; no dispatch
        const dl = this.delegates.get(at);
        if (dl !== undefined) f.delegate = this.ctrls[this.ctrls.length - 1 - dl] ?? null;
        this.ctrls.push(f);
        return;
      }
      case 'catch':
      case 'catch_all':
      case 'delegate':
        this.control(ins, false);
        return;
      case 'rethrow': {
        const c = this.catching[this.catching.length - 1 - ins.x!];
        b['eh.throw_ref'](c.exn);
        this.jump(this.outerHandler(c.tryFrame), []);
        this.setUnreachable();
        return;
      }
      case 'throw': {
        const t = this.meta.tags![ins.x!];
        const args = this.popN(t.params.length);
        b['eh.begin']({ tag: ins.x! });
        args.forEach((a, i) => this.setPayload(t.params[i], a, i));
        b['eh.go']();
        this.jump(this.throwTarget(), []);
        this.setUnreachable();
        return;
      }
      case 'throw_ref': {
        b['eh.throw_ref'](this.pop());
        this.jump(this.throwTarget(), []);
        this.setUnreachable();
        return;
      }
      case 'try_table': {
        const sig = blockSig(this.meta.types, ins.bt, this.features);
        const f: Frame = { kind: 'try', sig, height: this.stack.length - sig.params.length, label: null, elseBlock: null, params: [], dispatch: null };
        // a clause's label is resolved outside the try_table (the try_table's own label is not counted)
        f.clauses = ins.catches!.map(c => ({ ...c, frame: this.ctrls[this.ctrls.length - 1 - c.label] }));
        this.ctrls.push(f);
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
        this.push(b['ref.null'](ins.ref!));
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

/** the legacy `try` instructions (by index) that have a `delegate` clause, and the label it names */
function delegateLabels(body: Instr[]): Map<number, number> {
  const out = new Map<number, number>();
  const open: number[] = [];
  body.forEach((ins, i) => {
    if (ins.op === 'block' || ins.op === 'loop' || ins.op === 'if' || ins.op === 'try_table' || ins.op === 'try') open.push(i);
    else if (ins.op === 'delegate') {
      const t = open[open.length - 1];
      if (t !== undefined && body[t].op === 'try') out.set(t, ins.x!);
    } else if (ins.op === 'end') open.pop();
  });
  return out;
}

/** the positions of the `if`s that have an `else` */
function elsePositions(body: Instr[]): Set<number> {
  const out = new Set<number>();
  const open: number[] = [];
  body.forEach((ins, i) => {
    if (ins.op === 'block' || ins.op === 'loop' || ins.op === 'if' || ins.op === 'try_table') open.push(i);
    else if (ins.op === 'else') out.add(open[open.length - 1]);
    else if (ins.op === 'end') open.pop();
  });
  return out;
}
