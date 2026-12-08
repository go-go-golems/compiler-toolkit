// validate.ts — the validator: the module-level rules of spec chapter 3 and, for code, the algorithm of the spec's
// validation appendix (an operand-type stack and a control stack, with `unknown` for the polymorphic stack of
// unreachable code). An invalid module throws a CompileError ('invalid') with the message the spec tests expect for
// assert_invalid ("type mismatch", "unknown local 2", …).

import {
  SIGS,
  SIMD,
  accessBytes,
  WASM3,
  funcTypes,
  globalTypes,
  importCount,
  invalid,
  isNum,
  isRef,
  memTypes,
  tableTypes,
  tagTypeIndices,
  eraseRefinement,
  refType,
  refParts,
  UnsupportedError,
} from '@go-go-golems/ctk-mid';
import type { BlockType, Features, FuncType, GlobalType, Instr, Limits, TableType, ValType, WasmModule } from '@go-go-golems/ctk-mid';

import { checkTypeIndex, closeFunctionTypes, sequenceFits, valueTypeFits } from './types.ts';

type VT = ValType | 'unknown';
interface Ctrl {
  op: string;
  start: ValType[];
  end: ValType[];
  height: number;
  unreachable: boolean;
}

/** what code is validated against: the module's index spaces (spec: the context C) */
export interface Context {
  types: FuncType[];
  funcs: FuncType[];
  funcTypeIndices: number[];
  tags: FuncType[];
  tables: TableType[];
  mems: number;
  globals: GlobalType[];
  elems: ValType[];
  datas: number | null;
  locals: ValType[];
  results: ValType[];
  /** the functions that ref.func may name: those referenced outside function bodies */
  refs: Set<number>;
  features: Features;
}

/** the parameter and result types of a block type */
export function blockSig(types: FuncType[], bt: BlockType | undefined, features: Features = WASM3): FuncType {
  if (bt === null || bt === undefined) return { params: [], results: [] };
  if (typeof bt === 'string') return { params: [], results: [bt] };
  if (!features.multiValue) throw invalid('invalid result arity');
  if (bt >= types.length) throw invalid(`unknown type ${bt}`);
  return types[bt];
}

class CodeValidator {
  declare c: Context;
  declare vals: VT[];
  declare ctrls: Ctrl[];
  constructor(c: Context) {
    this.c = c;
    this.vals = [];
    this.ctrls = [];
  }
  push(t: VT): void {
    this.vals.push(t);
  }
  pop(): VT {
    const top = this.ctrls[this.ctrls.length - 1];
    if (this.vals.length === top.height) {
      if (top.unreachable) return 'unknown';
      throw invalid('type mismatch');
    }
    return this.vals.pop()!;
  }
  popExpect(expect: VT): VT {
    const actual = this.pop();
    if (actual !== 'unknown' && expect !== 'unknown' && !valueTypeFits(actual, expect, this.c.types)) throw invalid('type mismatch');
    return actual;
  }
  pushVals(ts: readonly VT[]): void {
    for (const t of ts) this.push(t);
  }
  popVals(ts: readonly VT[]): VT[] {
    const out: VT[] = new Array(ts.length);
    for (let i = ts.length - 1; i >= 0; i--) out[i] = this.popExpect(ts[i]);
    return out;
  }
  pushCtrl(op: string, start: ValType[], end: ValType[]): void {
    this.ctrls.push({ op, start, end, height: this.vals.length, unreachable: false });
    this.pushVals(start);
  }
  popCtrl(): Ctrl {
    if (!this.ctrls.length) throw invalid('type mismatch');
    const frame = this.ctrls[this.ctrls.length - 1];
    const legacy = frame.op === 'try' || frame.op === 'catch' || frame.op === 'catch_all';
    const stack = legacy ? this.vals.slice(frame.height) : [];
    try {
      this.popVals(frame.end);
    } catch (error) {
      if (legacy) throw invalid(`type mismatch: instruction requires [${frame.end.join(' ')}] but stack has [${stack.join(' ')}]`);
      throw error;
    }
    if (this.vals.length !== frame.height) {
      if (legacy) throw invalid(`type mismatch: block requires [${frame.end.join(' ')}] but stack has [${stack.join(' ')}]`);
      throw invalid('type mismatch');
    }
    this.ctrls.pop();
    return frame;
  }
  labelTypes(f: Ctrl): ValType[] {
    return f.op === 'loop' ? f.start : f.end;
  }
  label(l: number): Ctrl {
    if (l >= this.ctrls.length) throw invalid(`unknown label ${l}`);
    return this.ctrls[this.ctrls.length - 1 - l];
  }
  unreachable(): void {
    const top = this.ctrls[this.ctrls.length - 1];
    this.vals.length = top.height;
    top.unreachable = true;
  }
  local(x: number): ValType {
    if (x >= this.c.locals.length) throw invalid(`unknown local ${x}`);
    return this.c.locals[x];
  }
  global(x: number): GlobalType {
    if (x >= this.c.globals.length) throw invalid(`unknown global ${x}`);
    return this.c.globals[x];
  }
  table(x: number): TableType {
    if (x >= this.c.tables.length) throw invalid(`unknown table ${x}`);
    return this.c.tables[x];
  }
  memory(): void {
    if (this.c.mems < 1) throw invalid('unknown memory 0');
  }
  func(x: number): FuncType {
    if (x >= this.c.funcs.length) throw invalid(`unknown function ${x}`);
    return this.c.funcs[x];
  }
  type(x: number): FuncType {
    if (x >= this.c.types.length) throw invalid(`unknown type ${x}`);
    return this.c.types[x];
  }
  elem(x: number): ValType {
    if (x >= this.c.elems.length) throw invalid(`unknown elem segment ${x}`);
    return this.c.elems[x];
  }
  data(x: number): void {
    if (this.c.datas === null || x >= this.c.datas) throw invalid(`unknown data segment ${x}`);
  }

  /** validate a body (a function's, or a constant expression's) whose instructions end with the final `end` implicit */
  run(body: Instr[], results: ValType[]): void {
    this.pushCtrl('func', [], results);
    for (const ins of body) this.instr(ins);
    // the function's own `end`
    const f = this.popCtrl();
    this.pushVals(f.end);
  }

  instr(ins: Instr): void {
    const op = ins.op;
    const sig = SIGS.get(op);
    if (sig) {
      if (ins.align !== undefined) {
        this.memory();
        if (2 ** ins.align > accessBytes(op)) throw invalid('alignment must not be larger than natural');
      } else if (op.startsWith('memory.')) {
        this.memory();
        if (op === 'memory.init') this.data(ins.x!);
      } else if (op === 'table.init') {
        const tt = this.table(ins.y!);
        const et = this.elem(ins.x!);
        if (!valueTypeFits(et, tt.elem, this.c.types)) throw invalid('type mismatch');
      } else if (op === 'table.copy') {
        const dst = this.table(ins.x!),
          src = this.table(ins.y!);
        if (!valueTypeFits(src.elem, dst.elem, this.c.types)) throw invalid('type mismatch');
      } else if (op === 'data.drop') this.data(ins.x!);
      else if (op === 'elem.drop') this.elem(ins.x!);
      // SIMD lane indices: below the shape's lane count; a shuffle's below 32 (the lanes of both operands)
      if (ins.lane !== undefined && ins.lane >= SIMD.get(op)!.lanes!) throw invalid('invalid lane index');
      if (ins.lanes && ins.lanes.some(l => l >= 32)) throw invalid('invalid lane index');
      this.popVals(sig.params);
      this.pushVals(sig.results);
      return;
    }
    switch (op) {
      case 'unreachable':
        this.unreachable();
        return;
      case 'throw': {
        const tag = this.c.tags[ins.x!];
        if (!tag) throw invalid(`unknown tag ${ins.x}`);
        const frame = this.ctrls[this.ctrls.length - 1];
        const stack = this.vals.slice(frame.height);
        try {
          this.popVals(tag.params);
        } catch {
          throw invalid(`type mismatch: instruction requires [${tag.params.join(' ')}] but stack has [${stack.join(' ')}]`);
        }
        this.unreachable();
        return;
      }
      case 'throw_ref':
        this.popExpect('exnref');
        this.unreachable();
        return;
      case 'try':
      case 'try_table':
      case 'block':
      case 'loop': {
        for (const clause of ins.catches ?? []) {
          const payload: ValType[] = [];
          if (clause.tag !== undefined) {
            const tag = this.c.tags[clause.tag];
            if (!tag) throw invalid(`unknown tag ${clause.tag}`);
            payload.push(...tag.params);
          }
          if (clause.kind === 'catch_ref' || clause.kind === 'catch_all_ref')
            payload.push(this.c.features.typedFunctionReferences ? refType('exn', false) : 'exnref');
          if (!sequenceFits(payload, this.labelTypes(this.label(clause.label)), this.c.types)) throw invalid('type mismatch');
        }
        // The body has its own label. Catch depths refer to the surrounding labels.
        const t = blockSig(this.c.types, ins.bt, this.c.features);
        if (typeof ins.bt === 'string') checkTypeIndex(ins.bt, this.c.types.length);
        this.popVals(t.params);
        this.pushCtrl(op, t.params, t.results);
        return;
      }
      case 'if': {
        const t = blockSig(this.c.types, ins.bt, this.c.features);
        if (typeof ins.bt === 'string') checkTypeIndex(ins.bt, this.c.types.length);
        this.popExpect('i32');
        this.popVals(t.params);
        this.pushCtrl('if', t.params, t.results);
        return;
      }
      case 'else': {
        const f = this.popCtrl();
        if (f.op !== 'if') throw invalid('else without if');
        this.pushCtrl('else', f.start, f.end);
        return;
      }
      case 'catch':
      case 'catch_all': {
        const f = this.popCtrl();
        if (f.op !== 'try' && f.op !== 'catch') throw invalid('catch without try');
        const tag = op === 'catch' ? this.c.tags[ins.x!] : undefined;
        if (op === 'catch' && !tag) throw invalid(`unknown tag ${ins.x}`);
        this.pushCtrl(op, tag?.params ?? [], f.end);
        return;
      }
      case 'delegate': {
        const f = this.popCtrl();
        if (f.op !== 'try') throw invalid('delegate without try');
        this.label(ins.x!);
        this.pushVals(f.end);
        return;
      }
      case 'rethrow': {
        const label = this.ctrls[this.ctrls.length - 1 - ins.x!];
        if (label?.op !== 'catch' && label?.op !== 'catch_all') throw invalid('invalid rethrow label');
        this.unreachable();
        return;
      }
      case 'end': {
        const f = this.popCtrl();
        if (f.op === 'if' && !sequenceFits(f.start, f.end, this.c.types)) throw invalid('type mismatch');
        this.pushVals(f.end);
        return;
      }
      case 'br':
        this.popVals(this.labelTypes(this.label(ins.x!)));
        this.unreachable();
        return;
      case 'br_if': {
        this.popExpect('i32');
        const ts = this.labelTypes(this.label(ins.x!));
        this.popVals(ts);
        this.pushVals(ts);
        return;
      }
      case 'br_table': {
        this.popExpect('i32');
        const arity = this.labelTypes(this.label(ins.x!)).length;
        const dflt = this.labelTypes(this.label(ins.x!));
        for (const l of ins.labels!) {
          const ts = this.labelTypes(this.label(l));
          if (ts.length !== arity) throw invalid('type mismatch');
          // Wasm 1.0 wanted the same types at every label, even in unreachable code
          if (!this.c.features.referenceTypes && !sameTypes(ts, dflt)) throw invalid('type mismatch');
          this.pushVals(this.popVals(ts));
        }
        this.popVals(this.labelTypes(this.label(ins.x!)));
        this.unreachable();
        return;
      }
      case 'return':
        this.popVals(this.c.results);
        this.unreachable();
        return;
      case 'return_call':
      case 'call': {
        const t = this.func(ins.x!);
        this.popVals(t.params);
        if (op.startsWith('return_')) {
          if (!sequenceFits(t.results, this.c.results, this.c.types)) throw invalid('type mismatch');
          this.unreachable();
        } else {
          this.pushVals(t.results);
        }
        return;
      }
      case 'return_call_indirect':
      case 'call_indirect': {
        const tt = this.table(ins.y!);
        if (eraseRefinement(tt.elem) !== 'funcref') throw invalid('type mismatch');
        const t = this.type(ins.x!);
        this.popExpect('i32');
        this.popVals(t.params);
        if (op.startsWith('return_')) {
          if (!sequenceFits(t.results, this.c.results, this.c.types)) throw invalid('type mismatch');
          this.unreachable();
        } else {
          this.pushVals(t.results);
        }
        return;
      }
      case 'drop':
        this.pop();
        return;
      case 'select': {
        if (ins.types) {
          if (ins.types.length !== 1) throw invalid('invalid result arity');
          const t = ins.types[0];
          checkTypeIndex(t, this.c.types.length);
          this.popExpect('i32');
          this.popExpect(t);
          this.popExpect(t);
          this.push(t);
          return;
        }
        this.popExpect('i32');
        const t1 = this.pop(),
          t2 = this.pop();
        const numOrVec = (t: VT) => t === 'unknown' || isNum(t) || t === 'v128';
        if (!(numOrVec(t1) && numOrVec(t2))) throw invalid('type mismatch');
        if (t1 !== t2 && t1 !== 'unknown' && t2 !== 'unknown') throw invalid('type mismatch');
        this.push(t1 === 'unknown' ? t2 : t1);
        return;
      }
      case 'local.get':
        this.push(this.local(ins.x!));
        return;
      case 'local.set':
        this.popExpect(this.local(ins.x!));
        return;
      case 'local.tee': {
        const t = this.local(ins.x!);
        this.popExpect(t);
        this.push(t);
        return;
      }
      case 'global.get':
        this.push(this.global(ins.x!).type);
        return;
      case 'global.set': {
        const g = this.global(ins.x!);
        if (!g.mutable) throw invalid('global is immutable');
        this.popExpect(g.type);
        return;
      }
      case 'table.get': {
        const t = this.table(ins.x!);
        this.popExpect('i32');
        this.push(t.elem);
        return;
      }
      case 'table.set': {
        const t = this.table(ins.x!);
        this.popExpect(t.elem);
        this.popExpect('i32');
        return;
      }
      case 'table.size':
        this.table(ins.x!);
        this.push('i32');
        return;
      case 'table.grow': {
        const t = this.table(ins.x!);
        this.popExpect('i32');
        this.popExpect(t.elem);
        this.push('i32');
        return;
      }
      case 'table.fill': {
        const t = this.table(ins.x!);
        this.popExpect('i32');
        this.popExpect(t.elem);
        this.popExpect('i32');
        return;
      }
      case 'ref.null':
        checkTypeIndex(ins.ref!, this.c.types.length);
        this.push(ins.ref!);
        return;
      case 'ref.is_null': {
        const t = this.pop();
        if (t !== 'unknown' && !isRef(t)) throw invalid('type mismatch');
        this.push('i32');
        return;
      }
      case 'ref.func':
        this.func(ins.x!);
        if (!this.c.refs.has(ins.x!)) throw invalid('undeclared function reference');
        this.push(this.c.features.typedFunctionReferences ? refType(this.c.funcTypeIndices[ins.x!], false) : 'funcref');
        return;
    }
    throw invalid(`unknown instruction ${op}`);
  }
}

const sameTypes = (a: readonly ValType[], b: readonly ValType[]): boolean =>
  a.length === b.length && a.every((t, i) => t === b[i]);

const CONST_OPS = new Set(['i32.const', 'i64.const', 'f32.const', 'f64.const', 'v128.const', 'ref.null', 'ref.func', 'global.get']);

/** a constant expression of type t; `globals` are the globals it may read (the imported ones) */
function validateConst(c: Context, expr: Instr[], t: ValType, globals: GlobalType[]): void {
  for (const ins of expr) {
    if (!CONST_OPS.has(ins.op)) throw invalid('constant expression required');
    if (ins.op === 'global.get') {
      if (ins.x! >= globals.length) throw invalid(`unknown global ${ins.x}`);
      if (globals[ins.x!].mutable) throw invalid('constant expression required');
    }
  }
  const v = new CodeValidator({ ...c, globals, locals: [], results: [t] });
  v.run(expr, [t]);
}

function validateLimits(l: Limits, bound: number, what: string): void {
  if (l.min > bound || (l.max !== undefined && l.max > bound)) throw invalid(what);
  if (l.max !== undefined && l.min > l.max) throw invalid('size minimum must not be greater than maximum');
}

/** Validate a decoded module; throws a CompileError ('invalid'). */
export function validate(m: WasmModule, features: Features = WASM3): void {
  closeFunctionTypes(m.types);
  const funcs = funcTypes(m);
  const funcTypeIndices = m.imports.flatMap(i => i.desc.kind === 'func' ? [i.desc.type] : []).concat(m.funcs);
  const tags = tagTypeIndices(m).map(i => {
    const t = m.types[i];
    if (!t) throw invalid(`unknown type ${i}`);
    if (t.results.length) throw invalid('non-empty tag result type');
    return t;
  });
  const tables = tableTypes(m);
  const mems = memTypes(m);
  const globals = globalTypes(m);
  for (const type of [...tables.map(t => t.elem), ...globals.map(g => g.type), ...m.elems.map(e => e.type)]) {
    checkTypeIndex(type, m.types.length);
    if (type.startsWith('(ref ')) throw new UnsupportedError('refined reference types in tables, globals and elements are not supported');
  }
  const importedGlobals = globals.slice(0, importCount(m, 'global'));

  for (const t of m.types) if (!features.multiValue && t.results.length > 1) throw invalid('invalid result arity');
  for (const im of m.imports) {
    if (im.desc.kind === 'func' && im.desc.type >= m.types.length) throw invalid(`unknown type ${im.desc.type}`);
    if (im.desc.kind === 'table') validateLimits(im.desc.table.limits, 0xffffffff, 'table size');
    if (im.desc.kind === 'memory')
      validateLimits(im.desc.mem.limits, 65536, 'memory size must be at most 65536 pages (4GiB)');
  }
  for (const t of m.funcs) if (t >= m.types.length) throw invalid(`unknown type ${t}`);
  for (const t of m.tables) validateLimits(t.limits, 0xffffffff, 'table size');
  for (const mt of m.mems) validateLimits(mt.limits, 65536, 'memory size must be at most 65536 pages (4GiB)');
  if (!features.referenceTypes && tables.length > 1) throw invalid('multiple tables');
  if (mems.length > 1) throw invalid('multiple memories');

  // the functions ref.func may name: those referenced in globals, element segments and exports
  const refs = new Set<number>();
  const scan = (expr: Instr[] | undefined) => expr?.forEach(i => i.op === 'ref.func' && refs.add(i.x!));
  m.globals.forEach(g => scan(g.init));
  m.elems.forEach(e => e.init.forEach(scan));
  for (const e of m.exports) if (e.kind === 'func') refs.add(e.index);

  const c: Context = {
    types: m.types,
    funcs,
    funcTypeIndices,
    tags,
    tables,
    mems: mems.length,
    globals,
    elems: m.elems.map(e => e.type),
    datas: m.dataCount ?? (features.bulkMemory ? null : m.datas.length),
    locals: [],
    results: [],
    refs,
    features,
  };

  for (const g of m.globals) validateConst(c, g.init, g.type.type, importedGlobals);
  for (const e of m.elems) {
    for (const init of e.init) {
      validateConst(c, init, e.type, importedGlobals);
    }
    if (e.mode === 'active') {
      if (e.table >= tables.length) throw invalid(`unknown table ${e.table}`);
      if (!valueTypeFits(e.type, tables[e.table].elem, m.types)) throw invalid('type mismatch');
      validateConst(c, e.offset!, 'i32', importedGlobals);
    }
  }
  for (const d of m.datas) {
    if (d.mode === 'active') {
      if (d.memory >= mems.length) throw invalid(`unknown memory ${d.memory}`);
      validateConst(c, d.offset!, 'i32', importedGlobals);
    }
  }
  const nImported = importCount(m, 'func');
  m.codes.forEach((code, i) => {
    const t = m.types[code.type];
    for (const local of code.locals) {
      checkTypeIndex(local, m.types.length);
      if (isRef(local) && !refParts(local).nullable) throw new UnsupportedError('non-defaultable locals are not supported');
    }
    const v = new CodeValidator({ ...c, locals: [...t.params, ...code.locals], results: t.results });
    try {
      v.run(code.body, t.results);
    } catch (e) {
      if (e instanceof Error) e.message += ` (in function ${nImported + i})`;
      throw e;
    }
  });
  if (m.start !== null) {
    const t = funcs[m.start];
    if (!t) throw invalid(`unknown function ${m.start}`);
    if (t.params.length || t.results.length) throw invalid('start function');
  }
  const names = new Set<string>();
  for (const e of m.exports) {
    if (names.has(e.name)) throw invalid('duplicate export name');
    names.add(e.name);
    const n = { func: funcs.length, table: tables.length, memory: mems.length, global: globals.length, tag: tags.length }[e.kind];
    if (e.index >= n) throw invalid(`unknown ${e.kind === 'func' ? 'function' : e.kind} ${e.index}`);
  }
}
