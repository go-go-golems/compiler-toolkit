// Building blocks for the generated code of mid.ts.
import type { AnyValue as V } from '@go-go-golems/compiler-toolkit';
import { MidControl } from '@go-go-golems/ctk-mid';

const access = { offset: 0, align: 2 }, access64 = { offset: 0, align: 3 };
interface Rows { readonly arity: number; readonly rows: number }

/** Shorthands for code over arrays of 32-bit words. */
export class Emit extends MidControl {
  i(n: number): V { return this.b['i32.const'](n | 0); }
  get(global: number): V { return this.b['global.get']({ global, ty: 'i32' }); }
  set(global: number, v: V) { this.b['global.set'](v, { global }); }
  load(p: V): V { return this.b['i32.load'](p, access); }
  store(p: V, v: V) { this.b['i32.store'](p, v, access); }
  /** element k of an array of 64-bit words */
  get64(base: number, k: V): V { return this.b['i64.load'](this.#at64(base, k), access64); }
  set64(base: number, k: V, v: V) { this.b['i64.store'](this.#at64(base, k), v, access64); }
  #at64(base: number, k: V): V { return this.add(this.b['i32.shl'](k, this.i(3)), base); }
  add64(x: V, y: V): V { return this.b['i64.add'](x, y); }
  add(x: V, y: V | number): V { return this.b['i32.add'](x, typeof y === 'number' ? this.i(y) : y); }
  less(x: V, y: V): V { return this.b['i32.lt_u'](x, y); }
  or(xs: readonly V[]): V { return xs.length ? xs.reduce((x, y) => this.b['i32.or'](x, y)) : this.i(0); }
  run(func: number, ...args: V[]) { this.b.call(...args, { func, ty: '' }); }
  call(func: number, ...args: V[]): V { return this.b.call(...args, { func, ty: 'i32' }); }
  /** the address of word k of an array */
  word(base: number, k: V): V { return this.add(this.b['i32.shl'](k, this.i(2)), base); }
  row(t: Rows, r: V): V { return this.add(this.b['i32.mul'](r, this.i(4 * t.arity)), t.rows); }
  column(row: V, k: number): V { return this.add(row, 4 * k); }
  hash(xs: V[], size: number): V {
    const { b } = this;
    let h: V = this.i(0x9e3779b9);
    for (const x of xs) h = b['i32.mul'](b['i32.xor'](b['i32.xor'](h, b['i32.shr_u'](h, this.i(15))), x), this.i(0x85ebca6b));
    return b['i32.and'](b['i32.xor'](h, b['i32.shr_u'](h, this.i(13))), this.i(size - 1));
  }
  /** A way out that is hardly ever taken. The body has to leave the function. */
  rarely(when: V, body: () => void) {
    const out = this.cold(() => this.label('rare')), on = this.label('on');
    this.branch(when, out, on);
    this.bind(out);
    body();
    this.bind(on);
  }
  each(from: V, to: V, body: (r: V, next: V) => void) {
    const loop = this.label('row', ['i32'], true), out = this.label('done');
    this.goto(loop, from);
    const [r] = this.bind(loop);
    this.branchOut(this.b['i32.ge_u'](r, to), out);
    const next = this.add(r, 1);
    body(r, next);
    this.goto(loop, next);
    this.seal(loop);
    this.bind(out);
  }
}
