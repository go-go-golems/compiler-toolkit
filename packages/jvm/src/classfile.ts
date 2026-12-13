// Java 21 class files, JVMS 4.1–4.7. All multibyte quantities are big-endian.
// This is a reader for verified classes, not a replacement for JVM verification.
export class Reader {
  readonly bytes: Uint8Array;
  offset = 0;
  constructor(bytes: Uint8Array) { this.bytes = bytes; }
  take(n: number): Uint8Array {
    if (!Number.isInteger(n) || n < 0 || n > this.bytes.length - this.offset)
      throw new Error('truncated JVM data at ' + this.offset);
    const start = this.offset;
    this.offset += n;
    return this.bytes.subarray(start, this.offset);
  }
  u1(): number {
    if (this.offset === this.bytes.length) throw new Error('truncated JVM data at ' + this.offset);
    return this.bytes[this.offset++];
  }
  u2(): number { return this.u1() * 256 + this.u1(); }
  u4(): number { return this.u2() * 65536 + this.u2(); }
  done(): void { if (this.offset !== this.bytes.length) throw new Error('trailing JVM data at ' + this.offset); }
}

export class Writer {
  readonly bytes: number[] = [];
  u1(n: number): this {
    if (!Number.isInteger(n) || n < 0 || n > 255) throw new Error('JVM u1 out of range: ' + n);
    this.bytes.push(n);
    return this;
  }
  u2(n: number): this {
    if (!Number.isInteger(n) || n < 0 || n > 65535) throw new Error('JVM u2 out of range: ' + n);
    this.bytes.push(n >>> 8, n & 255);
    return this;
  }
  u4(n: number): this {
    if (!Number.isInteger(n) || n < 0 || n > 0xffffffff) throw new Error('JVM u4 out of range: ' + n);
    return this.u2(n >>> 16).u2(n & 65535);
  }
  append(bytes: Uint8Array | number[]): this {
    for (const b of bytes) this.bytes.push(b);
    return this;
  }
  attribute(name: number, body: Writer): this {
    return this.u2(name).u4(body.bytes.length).append(body.bytes);
  }
}

// CONSTANT_Utf8 stores UTF-16 code units separately, even surrogate pairs (JVMS 4.4.7).
function utf8(bytes: Uint8Array): string {
  const r = new Reader(bytes);
  let result = '';
  function tail(): number {
    const b = r.u1();
    if ((b & 192) !== 128) throw new Error('invalid modified UTF-8 continuation');
    return b & 63;
  }
  while (r.offset < bytes.length) {
    const a = r.u1();
    let c: number;
    if (a > 0 && a < 128) c = a;
    else if (a >= 192 && a < 224) {
      c = ((a & 31) << 6) | tail();
      if (c > 0 && c < 128) throw new Error('overlong modified UTF-8');
    } else if (a >= 224 && a < 240) {
      c = ((a & 15) << 12) | (tail() << 6) | tail();
      if (c < 2048) throw new Error('overlong modified UTF-8');
    } else throw new Error('invalid modified UTF-8');
    result += String.fromCharCode(c);
  }
  return result;
}

type PoolEntry = { tag: 1; text: string } | { tag: 3; value: number } | { tag: 7; name: number }
  | { tag: 10; owner: number; pair: number } | { tag: 12; name: number; type: number };

export interface SymbolicMethod { owner: string; name: string; descriptor: string }
export class Constants {
  private readonly pool: PoolEntry[] = [];
  constructor(r: Reader) {
    const length = r.u2();
    for (let i = 1; i < length; i++) {
      const tag = r.u1();
      switch (tag) {
        case 1: this.pool[i] = { tag, text: utf8(r.take(r.u2())) }; break;
        case 3: this.pool[i] = { tag, value: r.u4() | 0 }; break;
        case 7: this.pool[i] = { tag, name: r.u2() }; break;
        case 10: this.pool[i] = { tag, owner: r.u2(), pair: r.u2() }; break;
        case 12: this.pool[i] = { tag, name: r.u2(), type: r.u2() }; break;
        default: throw new Error('unsupported JVM constant tag ' + tag);
      }
    }
  }
  private get<T extends PoolEntry['tag']>(index: number, tag: T): Extract<PoolEntry, { tag: T }> {
    const entry = this.pool[index];
    if (entry?.tag !== tag) throw new Error('expected JVM constant tag ' + tag + ' at #' + index);
    return entry as Extract<PoolEntry, { tag: T }>;
  }
  text(index: number): string { return this.get(index, 1).text; }
  integer(index: number): number { return this.get(index, 3).value; }
  className(index: number): string { return this.text(this.get(index, 7).name); }
  method(index: number): SymbolicMethod {
    const m = this.get(index, 10), p = this.get(m.pair, 12);
    return { owner: this.className(m.owner), name: this.text(p.name), descriptor: this.text(p.type) };
  }
}

export interface MethodCode {
  maxStack: number;
  maxLocals: number;
  code: Uint8Array;
}
export interface StaticMethod extends MethodCode {
  name: string;
  descriptor: string;
  isPublic: boolean;
}
export interface ClassFile {
  name: string;
  constants: Constants;
  methods: StaticMethod[];
}

export function arity(descriptor: string): number {
  if (!/^\(I*\)I$/.test(descriptor) || descriptor.length - 3 > 255)
    throw new Error('expected a static integer signature, got ' + descriptor);
  return descriptor.length - 3;
}

function attributes(r: Reader, cp: Constants, visit?: (key: string, bytes: Uint8Array) => void): void {
  const count = r.u2();
  for (let i = 0; i < count; i++) {
    const key = cp.text(r.u2()), bytes = r.take(r.u4());
    visit?.(key, bytes);
  }
}

export function readClass(bytes: Uint8Array): ClassFile {
  const r = new Reader(bytes);
  if (r.u4() !== 0xcafebabe || r.u2() !== 0 || r.u2() !== 65) throw new Error('expected Java 21 class version 65.0');
  const constants = new Constants(r);
  if (r.u2() & 0x6200) throw new Error('expected an ordinary JVM class');
  const name = constants.className(r.u2());
  if (constants.className(r.u2()) !== 'java/lang/Object' || r.u2() || r.u2())
    throw new Error('expected a direct Object subclass without interfaces or fields');
  const methods: StaticMethod[] = [];
  const count = r.u2();
  for (let i = 0; i < count; i++) {
    const flags = r.u2(), name = constants.text(r.u2()), descriptor = constants.text(r.u2());
    if (name === '<init>') { attributes(r, constants); continue; }
    if (name === '<clinit>' || !(flags & 8) || (flags & 0x520))
      throw new Error('expected static, concrete unsynchronized method: ' + name);
    const parameters = arity(descriptor);
    let found = false;
    attributes(r, constants, (key, payload) => {
      if (key !== 'Code') return;
      if (found) throw new Error('duplicate Code for ' + name);
      found = true;
      const body = new Reader(payload);
      const maxStack = body.u2(), maxLocals = body.u2(), size = body.u4();
      if (maxLocals < parameters || !size || size > 65535) throw new Error('invalid Code bounds for ' + name);
      const code = body.take(size);
      if (body.u2()) throw new Error('exception handlers unsupported in ' + name);
      attributes(body, constants);
      body.done();
      methods.push({ name, descriptor, isPublic: !!(flags & 1), maxStack, maxLocals, code });
    });
    if (!found) throw new Error('missing Code for ' + name);
  }
  attributes(r, constants);
  r.done();
  return { name, constants, methods };
}

export class ConstantWriter {
  private readonly indices = new Map<string, number>();
  private readonly data = new Writer();
  private intern(key: string, emit: (out: Writer) => void): number {
    const old = this.indices.get(key);
    if (old !== undefined) return old;
    const index = this.indices.size + 1;
    if (index >= 65535) throw new Error('JVM constant pool full');
    this.indices.set(key, index);
    emit(this.data);
    return index;
  }
  text(s: string): number {
    return this.intern('s' + s, out => {
      const bytes = new Writer();
      for (let i = 0; i < s.length; i++) {
        const c = s.charCodeAt(i);
        if (c > 0 && c < 128) bytes.u1(c);
        else {
          if (c < 2048) bytes.u1(192 | (c >> 6));
          else bytes.u1(224 | (c >> 12)).u1(128 | ((c >> 6) & 63));
          bytes.u1(128 | (c & 63));
        }
      }
      out.u1(1).u2(bytes.bytes.length).append(bytes.bytes);
    });
  }
  integer(n: number): number { return this.intern('i' + n, out => out.u1(3).u4(n >>> 0)); }
  className(s: string): number {
    const name = this.text(s);
    return this.intern('c' + name, out => out.u1(7).u2(name));
  }
  method(owner: string, method: string, descriptor: string): number {
    const klass = this.className(owner), name = this.text(method), type = this.text(descriptor);
    const pair = this.intern('p' + name + '/' + type, out => out.u1(12).u2(name).u2(type));
    return this.intern('m' + klass + '/' + pair, out => out.u1(10).u2(klass).u2(pair));
  }
  write(out: Writer): void { out.u2(this.indices.size + 1).append(this.data.bytes); }
}

export interface EncodedMethod extends StaticMethod {
  stackMaps: Writer;
}

export function writeClass(name: string, cp: ConstantWriter, methods: EncodedMethod[]): Uint8Array {
  if (name.split('/').some(part => !part || /[.;\[]/.test(part))) throw new Error('invalid JVM class name ' + name);
  const owner = cp.className(name), base = cp.className('java/lang/Object');
  const body = new Writer().u2(0x21).u2(owner).u2(base).u2(0).u2(0).u2(methods.length);
  for (const m of methods) {
    if (!m.name || /[.;\[/<>]/.test(m.name)) throw new Error('invalid JVM method name ' + m.name);
    if (!m.code.length || m.code.length > 65535) throw new Error('JVM method too large: ' + m.name);
    const code = new Writer().u2(m.maxStack).u2(m.maxLocals).u4(m.code.length).append(m.code)
      .u2(0).u2(1).attribute(cp.text('StackMapTable'), m.stackMaps);
    body.u2(m.isPublic ? 9 : 10).u2(cp.text(m.name)).u2(cp.text(m.descriptor)).u2(1).attribute(cp.text('Code'), code);
  }
  const out = new Writer().u4(0xcafebabe).u2(0).u2(65);
  cp.write(out);
  return new Uint8Array(out.append(body.bytes).u2(0).bytes); // no class attributes
}

// Instruction names shared by both directions for operations with identical scalar semantics.
export const binaryOps = new Map([
  [0x60, 'i32.add'], [0x64, 'i32.sub'], [0x68, 'i32.mul'], [0x78, 'i32.shl'],
  [0x7a, 'i32.shr_s'], [0x7c, 'i32.shr_u'], [0x7e, 'i32.and'], [0x80, 'i32.or'], [0x82, 'i32.xor'],
]);
export const comparisons = new Map([
  [0x9f, 'i32.eq'], [0xa0, 'i32.ne'], [0xa1, 'i32.lt_s'], [0xa2, 'i32.ge_s'], [0xa3, 'i32.gt_s'], [0xa4, 'i32.le_s'],
]);
