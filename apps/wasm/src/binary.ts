// binary.ts — the decoder: the binary format (spec chapter 5) to a WasmModule. It reads every section, decodes every
// function body into a flat instruction list, and refuses a malformed binary with the message the spec tests expect
// for assert_malformed ("unexpected end", "integer too large", "section size mismatch", …). Validity (types,
// indices) is the validator's job, except where the binary format itself decides it.

import { FC_OPS, FD_OPS, OPS, UnsupportedError, v128, WASM2, malformed } from '@go-go-golems/ctk-mid';
import type {
  BlockType,
  CatchClause,
  Data,
  Elem,
  Export,
  ExternKind,
  Features,
  Func,
  FuncType,
  Global,
  GlobalType,
  Import,
  Instr,
  Limits,
  MemType,
  RefType,
  TableType,
  ValType,
  WasmModule,
} from '@go-go-golems/ctk-mid';

const utf8 = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });

/**
 * A cursor over the module's bytes. As in the spec's reference interpreter, reads are not limited to the section being
 * read: a section (or function body) that reads past its declared end is caught afterwards ("section size mismatch"),
 * and a LEB128 number that runs on is "integer representation too long" even across the end of its section.
 */
class Reader {
  declare bytes: Uint8Array;
  declare pos: number;
  declare end: number;
  constructor(bytes: Uint8Array) {
    this.bytes = bytes;
    this.pos = 0;
    this.end = bytes.length;
  }
  get eof(): boolean {
    return this.pos >= this.end;
  }
  unexpectedEnd(): never {
    throw malformed('unexpected end of section or function');
  }
  u8(): number {
    if (this.pos >= this.end) this.unexpectedEnd();
    return this.bytes[this.pos++];
  }
  peek(): number {
    if (this.pos >= this.end) this.unexpectedEnd();
    return this.bytes[this.pos];
  }
  take(n: number): Uint8Array {
    if (this.pos + n > this.end) this.unexpectedEnd();
    const b = this.bytes.subarray(this.pos, this.pos + n);
    this.pos += n;
    return b;
  }
  /** an unsigned LEB128 integer of at most `bits` bits (the reference interpreter's checks and messages) */
  uN(bits: number): bigint {
    let result = 0n,
      shift = 0n;
    for (let n = bits; ; n -= 7) {
      if (n <= 0) throw malformed('integer representation too long');
      const b = this.u8();
      if (n < 7 && (b & 0x7f) >= 1 << n) throw malformed('integer too large');
      result |= BigInt(b & 0x7f) << shift;
      shift += 7n;
      if (!(b & 0x80)) return result;
    }
  }
  /** a signed LEB128 integer of at most `bits` bits */
  sN(bits: number): bigint {
    let result = 0n,
      shift = 0n;
    for (let n = bits; ; n -= 7) {
      if (n <= 0) throw malformed('integer representation too long');
      const b = this.u8();
      if (n < 7) {
        const mask = (-1 << (n - 1)) & 0x7f;
        if ((b & mask) !== 0 && (b & mask) !== mask) throw malformed('integer too large');
      }
      result |= BigInt(b & 0x7f) << shift;
      shift += 7n;
      if (!(b & 0x80)) return b & 0x40 ? result - (1n << shift) : result;
    }
  }
  u32(): number {
    // the common case, one byte, without BigInt
    if (this.pos < this.end && this.bytes[this.pos] < 0x80) return this.bytes[this.pos++];
    return Number(this.uN(32));
  }
  s32(): number {
    return Number(this.sN(32));
  }
  s64(): bigint {
    return this.sN(64);
  }
  /** a length or count: it cannot be larger than what is left of the input */
  len(): number {
    const n = this.u32();
    if (n > this.end - this.pos) throw malformed('length out of bounds');
    return n;
  }
  name(): string {
    const b = this.take(this.len());
    try {
      return utf8.decode(b);
    } catch {
      throw malformed('malformed UTF-8 encoding');
    }
  }
}

export interface DecodeOptions {
  features?: Features;
}

/** Decode a module; throws a CompileError ('malformed') with the spec's message. */
export function decode(bytes: Uint8Array, opts: DecodeOptions = {}): WasmModule {
  const features = opts.features ?? WASM2;
  const r = new Reader(bytes);
  if (bytes.length < 4) throw malformed('unexpected end');
  const magic = bytes.subarray(0, 4);
  if (magic[0] !== 0x00 || magic[1] !== 0x61 || magic[2] !== 0x73 || magic[3] !== 0x6d)
    throw malformed('magic header not detected');
  r.pos = 4;
  if (bytes.length < 8) throw malformed('unexpected end');
  const version = r.take(4);
  if (version[0] !== 1 || version[1] !== 0 || version[2] !== 0 || version[3] !== 0)
    throw malformed('unknown binary version');

  const m: WasmModule = {
    types: [],
    imports: [],
    funcs: [],
    tables: [],
    mems: [],
    globals: [],
    tags: [],
    exports: [],
    start: null,
    elems: [],
    dataCount: null,
    codes: [],
    datas: [],
    names: new Map(),
    customs: [],
  };
  const d = new Decoder(r, m, features);
  // the order of the sections that are not custom (the tag section, 13, comes between the memory and global sections;
  // the data count section, 12, between 9 and 10)
  const ORDER = [0, 1, 2, 3, 4, 5, 13, 6, 7, 8, 9, 12, 10, 11];
  let last = 0;
  let sawCode = false;
  while (r.pos < bytes.length) {
    const id = r.u8();
    if (id > 13 || (id === 12 && !features.bulkMemory) || (id === 13 && !features.exceptionHandling))
      throw malformed('malformed section id');
    const size = r.len();
    const start = r.pos;
    const end = start + size;
    if (id === 0) {
      d.custom(end);
    } else {
      const rank = ORDER.indexOf(id);
      if (rank <= last) throw malformed('unexpected content after last section');
      last = rank;
      d.section(id);
      if (id === 10) sawCode = true;
    }
    if (r.pos !== end) throw malformed('section size mismatch');
  }
  if (m.funcs.length !== m.codes.length || (!sawCode && m.funcs.length > 0))
    throw malformed('function and code section have inconsistent lengths');
  if (m.dataCount !== null && m.dataCount !== m.datas.length)
    throw malformed('data count and data section have inconsistent lengths');
  return m;
}

class Decoder {
  declare r: Reader;
  declare m: WasmModule;
  declare f: Features;
  /** a data index is used in code (memory.init, data.drop): the data count section is required */
  declare usesDataIndex: boolean;
  constructor(r: Reader, m: WasmModule, f: Features) {
    this.r = r;
    this.m = m;
    this.f = f;
    this.usesDataIndex = false;
  }
  vec<T>(item: () => T): T[] {
    const n = this.r.u32();
    const out: T[] = [];
    for (let i = 0; i < n; i++) out.push(item());
    return out;
  }
  custom(end: number): void {
    const r = this.r;
    const name = r.name();
    if (r.pos > end) throw malformed('unexpected end of section or function');
    const bytes = r.take(end - r.pos);
    this.m.customs.push({ name, bytes });
    if (name === 'name') {
      try {
        readNames(bytes, this.m.names);
      } catch {
        // a malformed name section is ignored (spec appendix 7.4)
      }
    }
  }
  section(id: number): void {
    const r = this.r,
      m = this.m;
    switch (id) {
      case 1:
        m.types = this.typeSection();
        return;
      case 2:
        m.imports = this.vec(() => this.import());
        return;
      case 3:
        m.funcs = this.vec(() => r.u32());
        return;
      case 4:
        m.tables = this.vec(() => this.tableType());
        return;
      case 5:
        m.mems = this.vec(() => this.memType());
        return;
      case 13:
        m.tags = this.vec(() => this.tag());
        return;
      case 6:
        m.globals = this.vec(() => this.global());
        return;
      case 7:
        m.exports = this.vec(() => this.export());
        return;
      case 8:
        m.start = r.u32();
        return;
      case 9:
        m.elems = this.vec(() => this.elem());
        return;
      case 12:
        m.dataCount = r.u32();
        return;
      case 10: {
        const n = r.u32();
        if (n !== m.funcs.length) throw malformed('function and code section have inconsistent lengths');
        for (let i = 0; i < n; i++) m.codes.push(this.code(m.funcs[i]));
        return;
      }
      case 11:
        m.datas = this.vec(() => this.data());
        // code that names data segments needs the data count section before it (single-pass validation); without
        // a data section, a data index in code is merely unknown (the validator's "unknown data segment")
        if (this.usesDataIndex && m.dataCount === null) throw malformed('data count section required');
        return;
    }
  }
  /** a one-byte type code: the reference interpreter reads it as a signed LEB128 of 7 bits */
  typeCode(): number {
    const b = this.r.u8();
    if (b & 0x80) throw malformed('integer representation too long');
    return b;
  }
  valType(): ValType {
    const b = this.typeCode();
    switch (b) {
      case 0x7f:
        return 'i32';
      case 0x7e:
        return 'i64';
      case 0x7d:
        return 'f32';
      case 0x7c:
        return 'f64';
      case 0x7b:
        if (this.f.simd) return 'v128';
        break;
      case 0x70:
        if (this.f.referenceTypes) return 'funcref';
        break;
      case 0x6f:
        if (this.f.referenceTypes) return 'externref';
        break;
      case 0x69:
        if (this.f.exceptionHandling) return 'exnref';
        break;
      // a typed function reference, (ref null $t): a valid type only with the typed function references (GC) proposal,
      // which this engine does not have. It is not malformed in the modules of the exception-handling scripts (one of
      // try_table.wast's uses it), it is unsupported: the script runner counts such a module as unsupported.
      case 0x63:
      case 0x64:
        if (this.f.exceptionHandling) throw new UnsupportedError('a typed function reference ((ref $t) value type)');
        break;
    }
    throw malformed('malformed value type');
  }
  refType(): RefType {
    const b = this.typeCode();
    if (b === 0x70) return 'funcref';
    if (b === 0x6f && this.f.referenceTypes) return 'externref';
    if (b === 0x69 && this.f.exceptionHandling) return 'exnref';
    throw malformed('malformed reference type');
  }
  /** the type section: function types, in rec groups (0x4E) or on their own (a group is flattened: the module's type
   * index space has one entry per type either way) */
  typeSection(): FuncType[] {
    const out: FuncType[] = [];
    this.vec(() => {
      if (this.r.peek() === 0x4e) {
        this.r.pos++;
        const group = this.vec(() => this.funcType());
        // a member of a rec group is a type of its own (module.ts FuncType.rec): its key says which member of which group
        const shape = JSON.stringify(group.map(t => [t.params, t.results]));
        group.forEach((t, i) => (t.rec = `${i}#${shape}`));
        out.push(...group);
      } else out.push(this.funcType());
    });
    return out;
  }
  /** a tag: an attribute byte (0) and a type index (exception handling) */
  tag(): number {
    if (this.r.u32() !== 0) throw malformed('malformed tag attribute');
    return this.r.u32();
  }
  funcType(): FuncType {
    if (this.typeCode() !== 0x60) throw malformed('malformed function type');
    const params = this.vec(() => this.valType());
    const results = this.vec(() => this.valType());
    return { params, results };
  }
  limits(): Limits {
    const flag = Number(this.r.uN(1));
    const min = this.r.u32();
    return flag ? { min, max: this.r.u32() } : { min };
  }
  tableType(): TableType {
    const elem = this.refType();
    return { elem, limits: this.limits() };
  }
  memType(): MemType {
    return { limits: this.limits() };
  }
  globalType(): GlobalType {
    const type = this.valType();
    const mut = this.r.u8();
    if (mut > 1) throw malformed('malformed mutability');
    return { type, mutable: mut === 1 };
  }
  import(): Import {
    const module = this.r.name();
    const name = this.r.name();
    const kind = this.r.u8();
    switch (kind) {
      case 0:
        return { module, name, desc: { kind: 'func', type: this.r.u32() } };
      case 1:
        return { module, name, desc: { kind: 'table', table: this.tableType() } };
      case 2:
        return { module, name, desc: { kind: 'memory', mem: this.memType() } };
      case 3:
        return { module, name, desc: { kind: 'global', global: this.globalType() } };
      case 4:
        // a tag's type in an import is a tag type too: its attribute byte, then the type index
        if (!this.f.exceptionHandling) break;
        return { module, name, desc: { kind: 'tag', type: this.tag() } };
    }
    throw malformed('malformed import kind');
  }
  export(): Export {
    const name = this.r.name();
    const k = this.r.u8();
    const kinds: ExternKind[] = ['func', 'table', 'memory', 'global', 'tag'];
    if (k > 4 || (k === 4 && !this.f.exceptionHandling)) throw malformed('malformed export kind');
    return { name, kind: kinds[k], index: this.r.u32() };
  }
  global(): Global {
    const type = this.globalType();
    return { type, init: this.constExpr() };
  }
  /** a constant expression: decoded as code up to its `end`; the validator checks that it is constant */
  constExpr(): Instr[] {
    const out: Instr[] = [];
    this.instrs(out, 0);
    this.expectEnd();
    return out;
  }
  expectEnd(): void {
    const b = this.r.u8();
    if (b !== 0x0b) throw malformed('END opcode expected');
  }
  elem(): Elem {
    const r = this.r;
    const flags = this.f.bulkMemory || this.f.referenceTypes ? r.u32() : 0;
    if (!this.f.bulkMemory && !this.f.referenceTypes) {
      // Wasm 1.0: a table index, an offset, function indices
      const table = r.u32();
      const offset = this.constExpr();
      const init = this.vec(() => [{ op: 'ref.func', x: r.u32() }]);
      return { type: 'funcref', mode: 'active', table, offset, init };
    }
    if (flags > 7) throw malformed('malformed elements segment kind');
    const passiveOrDecl = flags & 1,
      explicitTable = flags & 2,
      exprs = flags & 4;
    const mode = passiveOrDecl ? (explicitTable ? 'declarative' : 'passive') : 'active';
    let table = 0;
    let offset: Instr[] | undefined;
    if (mode === 'active') {
      if (explicitTable) table = r.u32();
      offset = this.constExpr();
    }
    let type: RefType = 'funcref';
    if (passiveOrDecl || explicitTable) {
      if (exprs) type = this.refType();
      else if (r.u8() !== 0x00) throw malformed('malformed element kind');
    }
    const init = exprs ? this.vec(() => this.constExpr()) : this.vec(() => [{ op: 'ref.func', x: r.u32() }]);
    return { type, mode, table, offset, init };
  }
  data(): Data {
    const r = this.r;
    const flags = r.u32();
    if (!this.f.bulkMemory) {
      // Wasm 1.0: a memory index, an offset, the bytes
      const offset = this.constExpr();
      return { mode: 'active', memory: flags, offset, bytes: r.take(r.len()) };
    }
    if (flags > 2) throw malformed('malformed data segment kind');
    if (flags === 1) return { mode: 'passive', memory: 0, bytes: r.take(r.len()) };
    const memory = flags === 2 ? r.u32() : 0;
    const offset = this.constExpr();
    return { mode: 'active', memory, offset, bytes: r.take(r.len()) };
  }
  code(type: number): Func {
    const r = this.r;
    const size = r.len();
    const end = r.pos + size;
    const locals: ValType[] = [];
    const groups = r.u32();
    let total = 0;
    const decl: [number, ValType][] = [];
    for (let i = 0; i < groups; i++) {
      const n = r.u32();
      total += n;
      if (total > 0xffffffff) throw malformed('too many locals');
      decl.push([n, this.valType()]);
    }
    if (total > 50000) throw malformed('too many locals');
    for (const [n, t] of decl) for (let i = 0; i < n; i++) locals.push(t);
    const body: Instr[] = [];
    this.instrs(body, 0);
    this.expectEnd();
    if (r.pos !== end) throw malformed('section size mismatch');
    return { type, locals, body };
  }
  blockType(): BlockType {
    const r = this.r;
    const b = r.peek();
    if (b === 0x40) {
      r.pos++;
      return null;
    }
    // a one-byte negative number is a value type; a non-negative s33 is a type index (multi-value)
    if ((b >= 0x40 && b < 0x80) || !this.f.multiValue) return this.valType();
    const x = r.sN(33);
    if (x < 0n) throw malformed('malformed value type');
    return Number(x);
  }
  memarg(): { align: number; offset: number } {
    const align = this.r.u32();
    const offset = this.r.u32();
    return { align, offset };
  }
  zero(): void {
    if (this.r.u8() !== 0x00) throw malformed('zero byte expected');
  }
  /** instructions until the `end` or `else` that closes the current block (not consumed) */
  instrs(out: Instr[], depth: number): void {
    const r = this.r;
    for (;;) {
      const b = r.peek();
      // end, else, and the legacy try's clause markers (catch, catch_all, delegate) end the instruction list they are in
      if (b === 0x0b || b === 0x05 || b === 0x07 || b === 0x18 || b === 0x19) return;
      const at = r.pos;
      r.pos++;
      let info = OPS[b];
      if (b === 0xfc) {
        const sub = r.u32();
        info = FC_OPS[sub];
      } else if (b === 0xfd) {
        const sub = r.u32();
        info = FD_OPS[sub];
      }
      if (!info || (info.proposal && !this.f[info.proposal])) throw malformed('illegal opcode');
      const ins: Instr = { op: info.name, at };
      switch (info.imm) {
        case 'none':
          break;
        case 'blocktype': {
          ins.bt = this.blockType();
          out.push(ins);
          this.instrs(out, depth + 1);
          if (info.name === 'if' && r.peek() === 0x05) {
            out.push({ op: 'else', at: r.pos });
            r.pos++;
            this.instrs(out, depth + 1);
          }
          // the legacy try: catch (tag), catch_all and delegate clauses, each with its body (delegate has none)
          let delegateClosed = false;
          while (info.name === 'try' && (r.peek() === 0x07 || r.peek() === 0x19 || r.peek() === 0x18)) {
            const at2 = r.pos;
            const kind = r.u8();
            if (kind === 0x07) {
              out.push({ op: 'catch', x: r.u32(), at: at2 });
              this.instrs(out, depth + 1);
            } else if (kind === 0x19) {
              out.push({ op: 'catch_all', at: at2 });
              this.instrs(out, depth + 1);
            } else {
              // `delegate l` closes the try itself: the `end` that follows is consumed here (as a function's own `end` is)
              out.push({ op: 'delegate', x: r.u32(), at: at2 });
              this.expectEnd();
              delegateClosed = true;
              break;
            }
          }
          if (!delegateClosed) {
            const endAt = r.pos;
            this.expectEnd();
            out.push({ op: 'end', at: endAt });
          }
          continue;
        }
        case 'label':
        case 'func':
        case 'local':
        case 'global':
        case 'table':
        case 'tag':
          ins.x = r.u32();
          break;
        case 'try_table': {
          ins.bt = this.blockType();
          ins.catches = this.vec((): CatchClause => {
            const k = r.u8();
            if (k > 3) throw malformed('malformed catch clause kind');
            const kind = (['catch', 'catch_ref', 'catch_all', 'catch_all_ref'] as const)[k];
            const c: CatchClause = { kind, label: 0 };
            if (k < 2) c.tag = r.u32();
            c.label = r.u32();
            return c;
          });
          out.push(ins);
          this.instrs(out, depth + 1);
          const endAt = r.pos;
          this.expectEnd();
          out.push({ op: 'end', at: endAt });
          continue;
        }
        case 'data':
          ins.x = r.u32();
          this.usesDataIndex = true;
          break;
        case 'elem':
          ins.x = r.u32();
          break;
        case 'br_table': {
          const labels = this.vec(() => r.u32());
          ins.labels = labels;
          ins.x = r.u32();
          break;
        }
        case 'call_indirect':
          ins.x = r.u32();
          if (this.f.referenceTypes) ins.y = r.u32();
          else {
            this.zero();
            ins.y = 0;
          }
          break;
        case 'memarg': {
          const { align, offset } = this.memarg();
          ins.align = align;
          ins.offset = offset;
          break;
        }
        case 'zero':
          this.zero();
          break;
        case 'i32':
          ins.value = r.s32();
          break;
        case 'i64':
          ins.value = r.s64();
          break;
        case 'f32': {
          const b4 = r.take(4);
          ins.value = (b4[0] | (b4[1] << 8) | (b4[2] << 16) | (b4[3] << 24)) >>> 0;
          break;
        }
        case 'f64': {
          const b8 = r.take(8);
          let v = 0n;
          for (let i = 7; i >= 0; i--) v = (v << 8n) | BigInt(b8[i]);
          ins.value = v;
          break;
        }
        case 'select_t':
          ins.types = this.vec(() => this.valType());
          break;
        case 'reftype':
          ins.ref = this.refType();
          break;
        case 'memory.init':
          ins.x = r.u32();
          this.usesDataIndex = true;
          this.zero();
          break;
        case 'memory.copy':
          this.zero();
          this.zero();
          break;
        case 'table.init':
          ins.x = r.u32();
          ins.y = r.u32();
          break;
        case 'table.copy':
          ins.x = r.u32();
          ins.y = r.u32();
          break;
        case 'v128':
          ins.value = v128(r.take(16));
          break;
        case 'shuffle':
          ins.lanes = [...r.take(16)];
          break;
        case 'lane':
          ins.lane = r.u8();
          break;
        case 'memarg_lane': {
          const { align, offset } = this.memarg();
          ins.align = align;
          ins.offset = offset;
          ins.lane = r.u8();
          break;
        }
      }
      out.push(ins);
    }
  }
}

/** the custom "name" section: function names (subsection 1) */
function readNames(bytes: Uint8Array, names: Map<number, string>): void {
  const r = new Reader(bytes);
  while (!r.eof) {
    const id = r.u8();
    const size = r.u32();
    const end = r.pos + size;
    if (id === 1) {
      const n = r.u32();
      for (let i = 0; i < n; i++) {
        const idx = r.u32();
        names.set(idx, r.name());
      }
    }
    r.pos = end;
  }
}
