import { MidControl, GC_ROOT } from '@go-go-golems/ctk-mid';
import type { ProgramBuilder } from '@go-go-golems/ctk-mid';
import type { AnyBuilder, AnyValue as V } from '@go-go-golems/compiler-toolkit';
import { MASK, SHIFT, WORD, header } from './layout.ts';

export function term(v: V): V {
  GC_ROOT.set(v, true);
  return v;
}

// Address arithmetic and field indices belong to the Elixir term layout.
// MidControl owns labels, block arguments, branches and returns.
export class Emit extends MidControl {
  readonly p: ProgramBuilder;
  constructor(b: AnyBuilder, p: ProgramBuilder) {
    super(b);
    this.p = p;
  }
  i(n: number): V { return this.b['i32.const'](n | 0); }
  get(global: number): V { return this.b['global.get']({ global, ty: 'i32' }); }
  set(global: number, v: V) { this.b['global.set'](v, { global }); }
  call(name: string, ...args: V[]): V { return this.b.call(...args, { func: this.p.index(name), ty: 'i32' }); }
  add(x: V, offset: number): V { return this.b['i32.add'](x, this.i(offset)); }
  tag(v: V): V { return this.b['i32.and'](v, this.i(3)); }
  ptr(v: V): V { return this.add(v, -1); }
  load(base: V, n = 0): V { return this.b['i32.load'](base, { align: 2, offset: n * WORD }); }
  store(base: V, value: V, n = 0) { this.b['i32.store'](base, value, { align: 2, offset: n * WORD }); }
  kind(h: V): V { return this.b['i32.and'](h, this.i(MASK)); }
  length(h: V): V { return this.b['i32.shr_u'](h, this.i(SHIFT)); }
  bytes(n: V): V { return this.b['i32.shl'](n, this.i(2)); }
  field(x: V, n: number): V { return term(this.load(this.ptr(x), n + 1)); }
  alloc(kind: number, fields: V[]): V {
    const addr = this.call('$alloc', this.i((fields.length + 1) * WORD));
    this.store(addr, this.i(header(kind, fields.length)));
    fields.forEach((value, i) => this.store(addr, value, i + 1));
    return term(this.add(addr, 1));
  }
  // Emit the early return in its own block. The caller continues on the other edge.
  returnIf(condition: V, value: V) {
    const ret = this.label('return'), next = this.label('more');
    this.branch(condition, ret, next);
    this.bind(ret);
    this.ret(value);
    this.bind(next);
  }
}

export function define(p: ProgramBuilder, name: string, arity: number, body: (c: Emit, ...xs: V[]) => void) {
  const id = p.declare(name, Array(arity).fill('i32'), ['i32']);
  p.define(id, (b, ...args) => body(new Emit(b, p), ...args));
  return id;
}
