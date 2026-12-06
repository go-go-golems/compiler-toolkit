// translate.ts — a validated module to the wasm IR, one IR function per function the module defines.
//
// Control. Wasm's structured control becomes blocks with parameters (tk.frag.edges), as in Cranelift and wazero:
//   - a `loop` starts a header block whose parameters are the loop's parameters; `br` to the loop jumps back to it;
//   - a `block` or `if` gets an end block (made on the first branch to it, or at an `if` without `else`), whose
//     parameters are the construct's results; a block nobody branches to costs nothing: code continues in place;
//   - `br_if` is a conditional branch to the target and a new block that falls through; `br_table` is a `switch`;
//   - a branch to the function's own label is a return (`br_if`/`br_table` go through a shared return block).
// Operand-stack values never need parameters: a value defined before a construct dominates everything in it.
//
// Locals. Locals become SSA values during translation with Braun et al., "Simple and Efficient Construction of SSA
// Form" (CC 2013): each block records the current value of each local it writes; reading a local in a block that
// did not write it asks its predecessors. A block whose predecessors are not all known yet (a loop header before its
// back edges, an end block before its `end`) is not sealed: a read there makes an incomplete parameter, completed when
// the block is sealed. A parameter whose arguments are all the same value (or itself) is trivial and is removed, and
// the parameters that used it are looked at again. With block parameters in the place of phis, a parameter's operands
// are the arguments at its index on every incoming edge, so adding an operand appends an argument to each edge
// (`setEdge`) and removing a parameter removes its argument from each edge.
//
// Unreachable code (after br, br_table, return, unreachable) is validated but not translated: the translator skips to
// the `else` or `end` that closes the construct, counting nested constructs.

import type { AnyBuilder, AnyValue, Block as TkBlock, ModuleOf } from '@go-go-golems/compiler-toolkit';
import { Wasm, typedParams } from './ir.ts';
import type { WasmIR } from './ir.ts';
import { blockSig } from './validate.ts';
import { SIGS, SIMD } from './opcodes.ts';
import { V128_ZERO } from './simd.ts';
import { WASM2, funcTypes, globalTypes, importCount, tableTypes } from './module.ts';
import type { Features, Func, FuncType, GlobalType, Instr, TableType, ValType, WasmModule } from './module.ts';

type Value = AnyValue;
type Block = TkBlock<any>;
/** an incoming edge of a block: edge k of terminator t */
interface InEdge {
  t: Value;
  k: number;
}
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

export interface ModuleMeta {
  /** the IR function name of each function index (imports have names too, but no IR function) */
  fnNames: string[];
  funcTypes: FuncType[];
  types: FuncType[];
  imports: number;
  globals: GlobalType[];
  tables: TableType[];
}

/** Translate a decoded, validated module to the wasm IR. */
export function translate(m: WasmModule, features: Features = WASM2): ModuleOf<WasmIR> {
  const mod = Wasm.module();
  const fts = funcTypes(m);
  const meta: ModuleMeta = {
    fnNames: functionNames(m),
    funcTypes: fts,
    types: m.types,
    imports: importCount(m, 'func'),
    globals: globalTypes(m),
    tables: tableTypes(m),
  };
  Object.assign(mod.meta, meta);
  m.codes.forEach((code, i) => translateFunc(mod, meta, meta.imports + i, code, features));
  return mod;
}

/** Translate one function (its index in the function index space) into `mod`. */
export function translateFunc(mod: ModuleOf<WasmIR>, meta: ModuleMeta, index: number, code: Func, features: Features = WASM2) {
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
  declare locals: ValType[];
  declare entry: Block;
  declare stack: Value[];
  declare ctrls: Frame[];
  /** false after br, br_table, return, unreachable: code is skipped until the construct ends */
  declare reachable: boolean;
  /** how many constructs deep the skipped code is */
  declare dead: number;
  // Braun et al.
  declare defs: Map<Block, Map<number, Value>>;
  declare sealed: Set<Block>;
  declare incomplete: Map<Block, Map<number, Value>>;
  declare incompleteSet: Set<Value>;
  declare incoming: Map<Block, InEdge[]>;
  /** the parameters made for locals: their local */
  declare varParams: Map<Value, number>;
  /** a removed parameter: what replaced it (values on the stack or in defs may still name it) */
  declare fwd: Map<Value, Value>;
  /** the zero each declared local starts with, made in the entry block when first read */
  declare zero: Map<number, Value>;
  declare nblocks: number;

  constructor(b: AnyBuilder, meta: ModuleMeta, type: FuncType, code: Func, params: Value[], name: string, features: Features) {
    this.b = b;
    this.meta = meta;
    this.type = type;
    this.code = code;
    this.name = name;
    this.features = features;
    this.locals = [...type.params, ...code.locals];
    this.entry = b.current;
    this.stack = [];
    this.ctrls = [];
    this.reachable = true;
    this.dead = 0;
    this.defs = new Map();
    this.sealed = new Set([this.entry]);
    this.incomplete = new Map();
    this.incompleteSet = new Set();
    this.incoming = new Map([[this.entry, []]]);
    this.varParams = new Map();
    this.fwd = new Map();
    this.zero = new Map();
    this.nblocks = 0;
    params.forEach((p, i) => this.writeVar(i, this.entry, p));
  }

  // ---------------------------------------------------------------- the operand stack
  resolve(v: Value): Value {
    let r = v;
    while (this.fwd.has(r)) r = this.fwd.get(r)!;
    return r;
  }
  push(v: Value): void {
    this.stack.push(v);
  }
  pop(): Value {
    return this.resolve(this.stack.pop()!);
  }
  popN(n: number): Value[] {
    const out = this.stack.splice(this.stack.length - n, n);
    return out.map(v => this.resolve(v));
  }
  peekN(n: number): Value[] {
    return this.stack.slice(this.stack.length - n).map(v => this.resolve(v));
  }

  // ---------------------------------------------------------------- blocks and edges
  newBlock(name: string, params: ValType[] = []): Block {
    const blk = this.b.block(`${name}${++this.nblocks}`) as Block;
    this.incoming.set(blk, []);
    if (params.length) typedParams(this.b, blk, params);
    return blk;
  }
  /** record the edges of the terminator that ends the current block */
  edgesOut(): void {
    const t = this.b.current.terminator as Value;
    t.edges.forEach((e: { block: Block }, k: number) => this.incoming.get(e.block)!.push({ t, k }));
  }
  jump(target: Block, args: Value[]): void {
    this.b.jump(target.to(...args));
    this.edgesOut();
  }
  /** a frame's branch target: its loop header, its end block (made now if needed), or the return block */
  target(f: Frame): Block {
    if (!f.label) f.label = this.newBlock(f.kind === 'func' ? 'return' : 'end', f.sig.results);
    return f.label;
  }
  labelArity(f: Frame): number {
    return f.kind === 'loop' ? f.sig.params.length : f.sig.results.length;
  }
  setUnreachable(): void {
    this.reachable = false;
    this.stack.length = this.ctrls[this.ctrls.length - 1].height;
  }

  // ---------------------------------------------------------------- locals: Braun et al.
  writeVar(x: number, blk: Block, v: Value): void {
    let m = this.defs.get(blk);
    if (!m) this.defs.set(blk, (m = new Map()));
    m.set(x, v);
  }
  readVar(x: number, blk: Block): Value {
    const v = this.defs.get(blk)?.get(x);
    if (v) return this.resolve(v);
    // resolved: removing a trivial parameter can remove the value it was replaced with too, further up the recursion
    return this.resolve(this.readVarRec(x, blk));
  }
  readVarRec(x: number, blk: Block): Value {
    let v: Value;
    if (!this.sealed.has(blk)) {
      v = this.newVarParam(blk, x);
      let m = this.incomplete.get(blk);
      if (!m) this.incomplete.set(blk, (m = new Map()));
      m.set(x, v);
      this.incompleteSet.add(v);
    } else if (blk === this.entry) {
      v = this.zeroOf(x);
    } else {
      const preds = new Set(this.incoming.get(blk)!.map(e => e.t.block as Block));
      if (preds.size === 1) v = this.readVar(x, [...preds][0]);
      else {
        v = this.newVarParam(blk, x);
        this.writeVar(x, blk, v);
        v = this.addOperands(x, v);
      }
    }
    this.writeVar(x, blk, v);
    return v;
  }
  newVarParam(blk: Block, x: number): Value {
    const [p] = typedParams(this.b, blk, [this.locals[x]]);
    this.varParams.set(p, x);
    return p;
  }
  /** the initial value of a declared local: zero, made in the entry block when first read */
  zeroOf(x: number): Value {
    const t = this.locals[x];
    let z = this.zero.get(x);
    if (z) return z;
    const b = this.b;
    const here = b.current as Block;
    const term = this.entry.terminator;
    if (term) b.before(term);
    else b.at(this.entry);
    z = constOf(b, t);
    b.at(here);
    this.zero.set(x, z);
    return z;
  }
  addOperands(x: number, p: Value): Value {
    const blk = p.block as Block;
    // while its operands are added one edge at a time, p is not looked at as a user of a removed parameter
    this.incompleteSet.add(p);
    for (const e of this.incoming.get(blk)!) {
      const v = this.readVar(x, e.t.block as Block);
      const edge = e.t.edges[e.k];
      e.t.setEdge(e.k, blk.to(...edge.args, v));
    }
    this.incompleteSet.delete(p);
    return this.tryRemoveTrivial(p);
  }
  tryRemoveTrivial(p: Value): Value {
    const blk = p.block as Block;
    const j = blk.params.indexOf(p);
    const edges = this.incoming.get(blk)!;
    let same: Value | null = null;
    for (const e of edges) {
      const op = e.t.edges[e.k].args[j];
      if (op === same || op === p) continue;
      if (same !== null) return p; // two different operands: not trivial
      same = op;
    }
    if (same === null) same = this.zeroOf(this.varParams.get(p)!); // no operands: the block is unreachable
    // the parameters this one is an operand of, to look at again once it is gone
    const users: Value[] = [];
    for (const u of p.uses)
      if (u.op.terminator)
        u.edges.forEach((e: { block: Block; args: Value[] }) =>
          e.args.forEach((a, i) => {
            const q = e.block.params[i];
            if (a === p && q !== p && this.varParams.has(q) && !this.incompleteSet.has(q)) users.push(q);
          }),
        );
    for (const e of edges) {
      const args = e.t.edges[e.k].args.slice();
      args.splice(j, 1);
      e.t.setEdge(e.k, blk.to(...args));
    }
    p.replaceUses(same);
    p.erase();
    this.varParams.delete(p);
    this.fwd.set(p, same!);
    for (const q of users) if (!q.erased) this.tryRemoveTrivial(q);
    return same!;
  }
  seal(blk: Block): void {
    const m = this.incomplete.get(blk);
    if (m)
      for (const [x, p] of m) this.addOperands(x, p);
    this.incomplete.delete(blk);
    this.sealed.add(blk);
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
        if (ins.op === 'block' || ins.op === 'loop' || ins.op === 'if') this.dead++;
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
  }

  /** else and end, whether or not the code before them is reachable */
  control(ins: Instr, _hasElse: boolean): void {
    const f = this.ctrls[this.ctrls.length - 1];
    if (ins.op === 'else') {
      if (this.reachable) this.jump(this.target(f), this.popN(f.sig.results.length));
      this.b.at(f.elseBlock!);
      this.stack.length = f.height;
      for (const p of f.params) this.push(this.resolve(p));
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
      this.seal(f.label!);
      return; // the results, if reachable, are on the stack already
    }
    if (f.kind === 'func') {
      if (f.label) {
        if (this.reachable) this.jump(f.label, this.popN(results));
        this.seal(f.label);
        b.at(f.label);
        b.ret(...f.label.params);
      } else if (this.reachable) b.ret(...this.popN(results));
      return;
    }
    // block, if: continue at the end block, or in place if nothing branched there
    if (!f.label) return;
    if (this.reachable) this.jump(f.label, this.popN(results));
    this.seal(f.label);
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
      case 'loop': {
        const sig = blockSig(this.meta.types, ins.bt, this.features);
        const head = this.newBlock('loop', sig.params);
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
        const then = this.newBlock('then');
        if (hasElse) {
          f.elseBlock = this.newBlock('else');
          b.br(cond, then.to(), f.elseBlock.to());
        } else b.br(cond, then.to(), this.target(f).to(...params));
        this.edgesOut();
        this.seal(then);
        if (f.elseBlock) this.seal(f.elseBlock);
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
        const next = this.newBlock('next');
        b.br(cond, this.target(f).to(...args), next.to());
        this.edgesOut();
        this.seal(next);
        b.at(next);
        return;
      }
      case 'br_table': {
        const idx = this.pop();
        const dflt = this.ctrls[this.ctrls.length - 1 - ins.x!];
        const args = this.popN(this.labelArity(dflt));
        const cases = ins.labels!.map((l, k) => [k, this.target(this.ctrls[this.ctrls.length - 1 - l]).to(...args)]);
        b.switch(idx, cases, this.target(dflt).to(...args));
        this.edgesOut();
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
        return;
      }
      case 'call_indirect': {
        const t = this.meta.types[ins.x!];
        const i = this.pop();
        const args = this.popN(t.params.length);
        this.results(b.call_indirect(...args, i, { sig: ins.x!, table: ins.y!, ty: t.results.join(',') }), t.results);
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
        this.push(this.readVar(ins.x!, b.current));
        return;
      case 'local.set':
        this.writeVar(ins.x!, b.current, this.pop());
        return;
      case 'local.tee': {
        const v = this.pop();
        this.writeVar(ins.x!, b.current, v);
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

/** a zero of a type, as a constant (a null reference for reference types) */
export function constOf(b: AnyBuilder, t: ValType): Value {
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
    case 'funcref':
    case 'externref':
      return b['ref.null'](t);
  }
  throw new Error(`no zero of type ${t}`);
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
