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
import { SIGS, SIMD, SsaBuilder, V128_ZERO, WASM2, Mid, funcTypes, globalTypes, importCount, tableTypes, tagTypes } from '@go-go-golems/ctk-mid';
import type { Catch, Features, Func, FuncType, Instr, ModuleMeta, ValType, MidIR, WasmModule } from '@go-go-golems/ctk-mid';
import { blockSig } from './validate.ts';

type Value = AnyValue;
type Block = TkBlock<any>;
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
  /** a try_table: its catch clauses, and its dispatch block (made when a throw or a check can reach it) */
  catches?: Catch[];
  dispatch?: Block | null;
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
  };
  Object.assign(mod.meta, meta);
  // the pending-exception checks exist only in a module compiled with exception handling: without the feature no
  // exception can be pending, and the other backends (RV32) and the Wasm backend see no eh ops at all
  const mu = features.exceptions ? mayUnwindSet(m) : new Array<boolean>(fts.length).fill(false);
  m.codes.forEach((code, i) => translateFunc(mod, meta, meta.imports + i, code, features, mu));
  return mod;
}

/**
 * The functions whose frames an exception may unwind (may-unwind): an imported function (it may throw), a function
 * with a throw, throw_ref or call_indirect, and a function that calls a may-unwind one. A call site checks the
 * pending-exception slot after its call when (and only when) the callee may unwind.
 */
function mayUnwindSet(m: WasmModule): boolean[] {
  const fts = funcTypes(m);
  const mu: boolean[] = new Array(fts.length).fill(false);
  const nImports = importCount(m, 'func');
  for (let i = 0; i < nImports; i++) mu[i] = true;
  // which functions each defined function calls, and whether it throws or calls indirectly
  const sites: (number | 'indirect')[][] = m.codes.map(code => {
    const out: (number | 'indirect')[] = [];
    for (const ins of code.body) {
      if (ins.op === 'throw' || ins.op === 'throw_ref') out.push('indirect'); // may unwind by itself
      else if (ins.op === 'call') out.push(ins.x!);
      else if (ins.op === 'call_indirect') out.push('indirect');
    }
    return out;
  });
  let changed = true;
  while (changed) {
    changed = false;
    m.codes.forEach((_, k) => {
      const i = nImports + k;
      if (mu[i]) return;
      if (sites[k].some(x => x === 'indirect' || mu[x])) {
        mu[i] = true;
        changed = true;
      }
    });
  }
  return mu;
}

/** Translate one function (its index in the function index space) into `mod`. */
export function translateFunc(mod: ModuleOf<MidIR>, meta: ModuleMeta, index: number, code: Func, features: Features = WASM2, mu?: boolean[]) {
  const type = meta.types[code.type];
  const name = meta.fnNames[index];
  const fn = mod.fn(
    name,
    type.params.map(() => null),
    (b, ...params) => new FuncTranslator(b as unknown as AnyBuilder, meta, type, code, params, name, features, mu).run(),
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
  /** the function indices whose frames an exception may unwind (imports first); empty: no EH anywhere */
  declare mu: boolean[];
  /** whether this module uses exception handling: only then are there checks and dispatch blocks */
  declare eh: boolean;
  /** the block an unwinding out of the function returns from: made when first needed */
  declare unwind: Block | null;

  constructor(b: AnyBuilder, meta: ModuleMeta, type: FuncType, code: Func, params: Value[], name: string, features: Features, mu?: boolean[]) {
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
    this.mu = mu ?? [];
    this.eh = features.exceptions;
    this.unwind = null;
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

  // ---------------------------------------------------------------- exception handling
  /** the innermost try_table whose body the current position is in, or null */
  innermostTry(): Frame | null {
    for (let i = this.ctrls.length - 1; i >= 0; i--) if (this.ctrls[i].kind === 'try') return this.ctrls[i];
    return null;
  }
  /** a try frame's dispatch block, made when something can reach it */
  dispatchOf(f: Frame): Block {
    if (!f.dispatch) f.dispatch = this.ssa.newBlock('catch');
    return f.dispatch;
  }
  /** the block an unwinding exception returns from (dummy results); made when first needed */
  unwindBlock(): Block {
    if (!this.unwind) this.unwind = this.ssa.newBlock('unwind');
    return this.unwind;
  }
  /** where a throw or a failed check goes: the innermost dispatch block, or out of the function */
  throwTo(): Block {
    const f = this.innermostTry();
    return f ? this.dispatchOf(f) : this.unwindBlock();
  }
  /** the check after a call that may unwind: pending → the handler, or out of the function */
  unwindCheck(): void {
    const flag = this.b['eh.check']();
    const next = this.ssa.newBlock('next');
    this.b.br(flag, this.throwTo().to(), next.to());
    this.ssa.edgesOut();
    this.ssa.seal(next);
    this.b.at(next);
  }
  /** a throw's payload values as the raw words an exception stores (floats their bits, a v128 its two i64 halves) */
  payloadWords(vs: Value[], ts: readonly ValType[]): { words: Value[]; v128s: Value[] } {
    const b = this.b;
    const words: Value[] = [];
    const v128s: Value[] = [];
    vs.forEach((v, i) => {
      const t = ts[i];
      if (t === 'f32') words.push(b['i32.reinterpret_f32'](v));
      else if (t === 'f64') words.push(b['i64.reinterpret_f64'](v));
      else if (t === 'v128') {
        v128s.push(v);
        words.push(b['v128.extract_lane'](v, { shape: 'i64x2', lane: 0 }));
        words.push(b['v128.extract_lane'](v, { shape: 'i64x2', lane: 1 }));
      } else words.push(v);
    });
    return { words, v128s };
  }
  /** a try_table's dispatch block: the tag tests, the matched clauses' branches, the propagation. `eh.payload`
   * gives the exception's payload as flat words (a v128 parameter is two i64 words), which a v128 parameter
   * reassembles. */
  emitDispatch(f: Frame): void {
    const b = this.b;
    const d = f.dispatch!;
    this.ssa.seal(d);
    b.at(d);
    const e = b['eh.current']();
    const tg = b['eh.tag_of'](e);
    for (const cl of f.catches!) {
      if (cl.kind === 'catch_all' || cl.kind === 'catch_all_ref') {
        // the last clause matches everything that is left
        b['eh.clear']();
        const lf = this.ctrls[this.ctrls.length - 1 - cl.label];
        this.jump(this.target(lf), cl.kind === 'catch_all_ref' ? [e] : []);
        return;
      }
      const t = this.meta.tags![cl.tag!];
      const tid = b['eh.tag']({ tag: cl.tag! });
      const cond = b['i32.eq'](tg, tid);
      const next = this.ssa.newBlock('next');
      const w = this.ssa.newBlock('match');
      b.br(cond, w.to(), next.to());
      this.ssa.edgesOut();
      this.ssa.seal(w);
      this.ssa.seal(next);
      b.at(w);
      // the payload as flat words: one i64 per word, a v128 parameter two
      const wordTypes: ValType[] = t.params.flatMap((ty): ValType[] => (ty === 'v128' ? ['i64', 'i64'] : [ty]));
      const payload = b['eh.payload'](e, { tag: cl.tag!, ty: wordTypes.join(',') });
      const words: Value[] =
        wordTypes.length === 1 ? [payload as Value] : wordTypes.map((ty, k) => b.proj(payload, { index: k, ty }));
      const args: Value[] = [];
      let wi = 0;
      for (let k = 0; k < t.params.length; k++) {
        if (t.params[k] === 'v128') {
          const v = b['v128.replace_lane'](b['v128.splat'](words[wi], { shape: 'i64x2' }), words[wi + 1], {
            shape: 'i64x2',
            lane: 1,
          });
          args.push(v);
          wi += 2;
        } else args.push(words[wi++]);
      }
      b['eh.clear']();
      const out: Value[] = cl.kind === 'catch_ref' ? [...args, e] : args;
      const lf = this.ctrls[this.ctrls.length - 1 - cl.label];
      this.jump(this.target(lf), out);
      b.at(next);
    }
    // no clause matched: propagate to the enclosing try_table, or out of the function
    this.jump(this.throwTo(), []);
  }

  // ---------------------------------------------------------------- instructions
  run(): void {
    const b = this.b;
    this.ctrls.push({ kind: 'func', sig: this.type, height: 0, label: null, elseBlock: null, params: [] });
    const body = this.code.body;
    const hasElse = elsePositions(body);
    for (let i = 0; i < body.length; i++) {
      const ins = body[i];
      if (!this.reachable) {
        // skipped code: only the structure matters
        if (ins.op === 'block' || ins.op === 'loop' || ins.op === 'if' || ins.op === 'try_table') this.dead++;
        else if (ins.op === 'end' && this.dead > 0) this.dead--;
        else if ((ins.op === 'else' || ins.op === 'end') && this.dead === 0) this.control(ins, hasElse.has(i));
        continue;
      }
      b.loc(`${this.name}@0x${(ins.at ?? 0).toString(16)}`, ins.op);
      this.instr(ins, hasElse.has(i));
    }
    // the function's own end
    b.loc(null);
    this.end(this.ctrls.pop()!);
    // the block an unwinding exception returns from: dummy results (the caller checks the pending slot)
    if (this.unwind) {
      this.ssa.seal(this.unwind);
      b.at(this.unwind);
      b.ret(...this.type.results.map(t => this.dummy(t)));
    }
  }

  /** a value of type t for an unreachable result: any value of the type will do */
  dummy(t: ValType): Value {
    const b = this.b;
    switch (t) {
      case 'i32':
        return b['i32.const'](0);
      case 'i64':
        return b['i64.const'](0n);
      case 'f32':
        return b['f32.const'](0);
      case 'f64':
        return b['f64.const'](0n);
      case 'v128':
        return b['v128.const'](V128_ZERO);
      default:
        return b['ref.null'](t);
    }
  }

  /** else and end, whether or not the code before them is reachable */
  control(ins: Instr, _hasElse: boolean): void {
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
    this.end(f);
  }

  end(f: Frame): void {
    const b = this.b;
    const results = f.sig.results.length;
    if (f.kind === 'loop') {
      this.ssa.seal(f.label!);
      return; // the results, if reachable, are on the stack already
    }
    if (f.kind === 'try') {
      const cur = b.current;
      if (f.label) {
        if (this.reachable) this.jump(f.label, this.popN(results));
        this.ssa.seal(f.label);
      }
      if (f.dispatch) this.emitDispatch(f);
      if (f.label) {
        b.at(f.label);
        this.stack.length = f.height;
        for (const p of f.label.params) this.push(p);
        this.reachable = true;
      } else b.at(cur); // the results stay where the body left them
      return;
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

  instr(ins: Instr, hasElse: boolean): void {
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
      case 'try_table': {
        const sig = blockSig(this.meta.types, ins.bt, this.features);
        this.ctrls.push({ kind: 'try', sig, height: this.stack.length - sig.params.length, label: null, elseBlock: null, params: [], catches: ins.catches ?? [], dispatch: null });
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
        if (this.eh && this.mu[ins.x!]) this.unwindCheck();
        return;
      }
      case 'call_indirect': {
        const t = this.meta.types[ins.x!];
        const i = this.pop();
        const args = this.popN(t.params.length);
        this.results(b.call_indirect(...args, i, { sig: ins.x!, table: ins.y!, ty: t.results.join(',') }), t.results);
        if (this.eh) this.unwindCheck(); // the callee is unknown: it may unwind
        return;
      }
      case 'throw': {
        const t = this.meta.tags![ins.x!];
        const vs = this.popN(t.params.length);
        const { words } = this.payloadWords(vs, t.params);
        const e = b['eh.new']({ tag: ins.x! });
        words.forEach((w, i) => b['eh.store'](e, w, { index: i }));
        this.jump(this.throwTo(), []);
        this.setUnreachable();
        return;
      }
      case 'throw_ref': {
        const x = this.pop();
        b['eh.throw_ref'](x);
        this.jump(this.throwTo(), []);
        this.setUnreachable();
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

/** the positions of the `if`s that have an `else` */
function elsePositions(body: Instr[]): Set<number> {
  const out = new Set<number>();
  const open: number[] = [];
  body.forEach((ins, i) => {
    if (ins.op === 'block' || ins.op === 'loop' || ins.op === 'if') open.push(i);
    else if (ins.op === 'else') out.add(open[open.length - 1]);
    else if (ins.op === 'end') open.pop();
  });
  return out;
}
