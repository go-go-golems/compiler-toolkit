// Function-level JS operations on top of Mid control and the module's tagging.
import type { AnyBuilder, AnyValue } from '@go-go-golems/compiler-toolkit';
import { MidControl } from '@go-go-golems/ctk-mid';
import type { Label, MidType } from '@go-go-golems/ctk-mid';
import { HEAP_NUMBER_MAP, HEAP_OBJECT_TAG, ODDBALL, SIZE, fieldsOf, root } from './representation.ts';
import { fixedObjects } from './heap.ts';
import type { OddballName, Tagging } from './representation.ts';
import { ALLOCATE_RAW_SLOW } from './gc.ts';
import { GLOBAL, ABORT } from './globals.ts';
import type { RuntimeModule } from './module.ts';

type V = AnyValue;
type B = AnyBuilder & Record<string, any>;

/** one runtime function being built */
export class Rt extends MidControl {
  readonly module: RuntimeModule;
  readonly tagging: Tagging;
  /** the prefix of the mid ops on tagged values: `i32.` or `i64.` */
  private readonly t: string;
  constructor(b: B, module: RuntimeModule) {
    super(b);
    this.module = module;
    this.tagging = module.tagging;
    this.t = `${module.tagging.type}.`;
  }

  // ---------------------------------------------------------------- constants and machine values
  int32(n: number): V {
    return this.b['i32.const'](n | 0);
  }
  float64(x: number): V {
    const dv = new DataView(new ArrayBuffer(8));
    dv.setFloat64(0, x, true);
    return this.b['f64.const']({ bits: dv.getBigUint64(0, true) });
  }

  // ---------------------------------------------------------------- tagged values (the tag helpers)
  /** a constant of the tagged width */
  taggedConst(n: number): V {
    return this.tagging.type === 'i32' ? this.int32(n) : this.b['i64.const'](BigInt(n));
  }
  /** an op on tagged values: `add` is i32.add or i64.add */
  private op(name: string, ...args: V[]): V {
    return this.b[`${this.t}${name}`](...args);
  }
  /** 1 when t is a Smi */
  isSmi(t: V): V {
    return this.op('eqz', this.op('and', t, this.taggedConst(1)));
  }
  /** a Smi's integer value, an i32 */
  smiUntag(t: V): V {
    return this.tagging.type === 'i32' ? this.b['i32.shr_s'](t, this.int32(1)) : this.b['i32.wrap_i64'](this.b['i64.shr_s'](t, this.b['i64.const'](32n)));
  }
  smiToFloat64(t: V): V {
    return this.b['f64.convert_i32_s'](this.smiUntag(t));
  }
  /** the Smi sum of two Smis; leaves for `overflow` when the sum is outside the Smi range. Two tagged Smis add to the
   * tagged sum (their tag bits are zero), and the Smi range overflows exactly when the addition of the tagged width
   * does: a sign change that neither operand has. */
  trySmiAdd(a: V, c: V, overflow: Label): V {
    const r = this.op('add', a, c);
    const failed = this.op('lt_s', this.op('and', this.op('xor', a, r), this.op('xor', c, r)), this.taggedConst(0));
    this.branchOut(failed, overflow);
    return r;
  }
  /** the Smi of an i32 that the caller knows is in the Smi range */
  smiTag(x: V): V {
    return this.tagging.type === 'i32' ? this.b['i32.shl'](x, this.int32(1)) : this.b['i64.shl'](this.b['i64.extend_i32_s'](x), this.b['i64.const'](32n));
  }
  /** an int32 as a Number: a Smi when the Smi range holds it (always, with an i64 tagging), else a new HeapNumber */
  numberFromInt32(x: V): V {
    if (this.tagging.type === 'i64') return this.smiTag(x);
    const b = this.b;
    const smi = this.smiTag(x);
    const done = this.label('Number', [this.module.tagged]);
    const boxed = this.label('boxed');
    // x fits 31 bits when shifting it left and back gives it again
    this.branchOut(b['i32.ne'](b['i32.shr_s'](smi, this.int32(1)), x), boxed);
    this.goto(done, smi);
    this.bind(boxed);
    this.goto(done, this.allocateHeapNumber(b['f64.convert_i32_s'](x)));
    return this.bind(done)[0];
  }
  /** the Smi difference of two Smis; leaves for `overflow` when it is outside the Smi range: the operands' signs differ
   * and the result's differs from the first's */
  trySmiSub(a: V, c: V, overflow: Label): V {
    const r = this.op('sub', a, c);
    const failed = this.op('lt_s', this.op('and', this.op('xor', a, c), this.op('xor', a, r)), this.taggedConst(0));
    this.branchOut(failed, overflow);
    return r;
  }
  /** 1 when an i64 holds a value of the Smi range (it survives a round trip through the Smi's width) */
  private fitsSmi(p: V): V {
    const b = this.b;
    const k = b['i64.const'](BigInt(64 - (this.tagging.smiShift === 1 ? 31 : 32)));
    return b['i64.eq'](b['i64.shr_s'](b['i64.shl'](p, k), k), p);
  }
  /** the Smi product of two Smis; leaves for `overflow` when it is outside the Smi range, or -0 (a zero product with a
   * negative operand), which no Smi holds. The product of two int32s is exact in an i64. */
  trySmiMul(a: V, c: V, overflow: Label): V {
    const b = this.b;
    const x = this.smiUntag(a);
    const y = this.smiUntag(c);
    const p = b['i64.mul'](b['i64.extend_i32_s'](x), b['i64.extend_i32_s'](y));
    this.branchOut(b['i32.eqz'](this.fitsSmi(p)), overflow);
    const r = b['i32.wrap_i64'](p);
    this.branchOut(b['i32.and'](b['i32.eqz'](r), b['i32.lt_s'](b['i32.or'](x, y), this.int32(0))), overflow);
    return this.smiTag(r);
  }
  /** the Smi quotient of two Smis when it is one; leaves for `zero` on a zero divisor, for `minusZero` when the quotient
   * is -0 (a zero dividend, a negative divisor), for `notSmi` when it is not an integer or leaves the Smi range (only
   * the smallest Smi divided by -1 does, on which i32.div_s would trap with an i64 tagging) */
  smiDiv(a: V, c: V, labels: { zero: Label; minusZero: Label; notSmi: Label }): V {
    const b = this.b;
    const x = this.smiUntag(a);
    const y = this.smiUntag(c);
    this.branchOut(b['i32.eqz'](y), labels.zero);
    this.branchOut(b['i32.and'](b['i32.eqz'](x), b['i32.lt_s'](y, this.int32(0))), labels.minusZero);
    this.branchOut(b['i32.and'](b['i32.eq'](x, this.int32(this.tagging.smiMin)), b['i32.eq'](y, this.int32(-1))), labels.notSmi);
    const q = b['i32.div_s'](x, y);
    this.branchOut(b['i32.ne'](b['i32.mul'](q, y), x), labels.notSmi);
    return this.smiTag(q);
  }
  /** the Smi remainder of two Smis; leaves for `zero` on a zero divisor (NaN), for `minusZero` when the remainder is 0
   * and the dividend negative (-0). |remainder| < |divisor|, so it is a Smi. */
  smiMod(a: V, c: V, labels: { zero: Label; minusZero: Label }): V {
    const b = this.b;
    const x = this.smiUntag(a);
    const y = this.smiUntag(c);
    this.branchOut(b['i32.eqz'](y), labels.zero);
    const r = b['i32.rem_s'](x, y);
    this.branchOut(b['i32.and'](b['i32.eqz'](r), b['i32.lt_s'](x, this.int32(0))), labels.minusZero);
    return this.smiTag(r);
  }
  /** the address of the object a tagged pointer points to, as memory takes it (an i32) */
  address(o: V): V {
    return this.tagging.type === 'i32' ? o : this.b['i32.wrap_i64'](o);
  }
  /** the tagged pointer of the object at an (i32) address */
  tagPointer(at: V): V {
    const tagged = this.tagging.type === 'i32' ? at : this.b['i64.extend_i32_u'](at);
    return this.op('add', tagged, this.taggedConst(HEAP_OBJECT_TAG));
  }

  // ---------------------------------------------------------------- heap objects
  /** where field k of the object at tagged pointer o is: the pointer as the address and k - 1 as the constant offset,
   * or, for the field at 0 (the map), the address less one (a memory offset is never negative) */
  private fieldAt(o: V, k: number): { addr: V; offset: number } {
    const offset = k - HEAP_OBJECT_TAG;
    const addr = this.address(o);
    return offset >= 0 ? { addr, offset } : { addr: this.b['i32.add'](addr, this.int32(offset)), offset: 0 };
  }
  /** the i32 field at byte offset k of the object at tagged pointer o */
  loadInt32Field(o: V, k: number): V {
    const { addr, offset } = this.fieldAt(o, k);
    return this.b['i32.load'](addr, { offset, align: 2 });
  }
  loadFloat64Field(o: V, k: number): V {
    const { addr, offset } = this.fieldAt(o, k);
    return this.b['f64.load'](addr, { offset, align: 3 });
  }
  /** the tagged field at byte offset k */
  loadTaggedField(o: V, k: number): V {
    const { addr, offset } = this.fieldAt(o, k);
    return this.b[`${this.t}load`](addr, { offset, align: this.tagging.type === 'i32' ? 2 : 3 });
  }
  /** an Oddball, a constant */
  oddball(name: OddballName): V {
    return this.taggedConst(ODDBALL[name]);
  }
  /** true or false (the Oddballs) from an rtq bool, an i32 0 or 1 */
  booleanFrom(c: V): V {
    return this.b.select(this.oddball('true'), this.oddball('false'), c);
  }
  /** a comparison of two tagged values as signed integers: for two Smis, the comparison of their values (the tag
   * shifts them, which keeps the order) */
  compareTagged(op: 'lt_s' | 'le_s' | 'gt_s' | 'ge_s' | 'eq' | 'ne', a: V, c: V): V {
    return this.op(op, a, c);
  }

  // ---------------------------------------------------------------- numbers from machine values
  /** a double as a Number: a Smi when it is an integer in the Smi range and not -0, else a new HeapNumber */
  float64ToNumber(x: V): V {
    const b = this.b;
    const i = b['i32.trunc_sat_f64_s'](x);
    const done = this.label('Number', [this.module.tagged]);
    const box = this.label('box');
    // an int32 exactly (NaN fails the test, and the infinities, which truncation saturates)
    this.branchOut(b['f64.ne'](b['f64.convert_i32_s'](i), x), box);
    // -0: zero with the sign bit
    this.branchOut(b['i32.and'](b['i32.eqz'](i), b['i64.lt_s'](b['i64.reinterpret_f64'](x), b['i64.const'](0n))), box);
    // the Smi range: all of int32 with an i64 tagging
    if (this.tagging.type === 'i32') this.branchOut(b['i32.ne'](b['i32.shr_s'](b['i32.shl'](i, this.int32(1)), this.int32(1)), i), box);
    this.goto(done, this.smiTag(i));
    this.bind(box);
    this.goto(done, this.allocateHeapNumber(x));
    return this.bind(done)[0];
  }
  /** ToInt32 of a double: 0 for NaN and the infinities; otherwise the value truncated, modulo 2^32, as a signed int32.
   * Every step is exact: t / 2^32 (a power of two), its floor, that times 2^32, and the difference, which is
   * t mod 2^32 in [0, 2^32), an integer a double holds. */
  float64ToInt32(x: V): V {
    const b = this.b;
    const done = this.label('int32', ['i32']);
    const nonfinite = this.label('nonfinite');
    this.branchOut(b['f64.ne'](b['f64.sub'](x, x), this.float64(0)), nonfinite);
    const t = b['f64.trunc'](x);
    const two32 = this.float64(2 ** 32);
    const r = b['f64.sub'](t, b['f64.mul'](b['f64.floor'](b['f64.div'](t, two32)), two32));
    this.goto(done, b['i32.wrap_i64'](b['i64.trunc_sat_f64_s'](r)));
    this.bind(nonfinite);
    this.goto(done, this.int32(0));
    return this.bind(done)[0];
  }
  /** ToInt32 of a Number: a Smi's value, or a HeapNumber's value through float64ToInt32 */
  numberToInt32(t: V): V {
    const done = this.label('int32', ['i32']);
    const smi = this.label('Smi');
    const heapNumber = this.label('HeapNumber');
    this.branch(this.isSmi(t), smi, heapNumber);
    this.bind(smi);
    this.goto(done, this.smiUntag(t));
    this.bind(heapNumber);
    this.goto(done, this.float64ToInt32(this.heapNumberValue(t)));
    return this.bind(done)[0];
  }

  /** write the objects at fixed addresses (heap.ts, fixedObjects): what a module's memory needs before any runtime
   * function reads a map or an Oddball */
  initHeap(): void {
    const b = this.b;
    for (const { at, fields } of fixedObjects(this.tagging))
      for (const [offset, kind, value] of fields) {
        const addr = this.int32(at);
        if (kind === 'tagged') b[`${this.t}store`](addr, this.taggedConst(value), { offset, align: this.tagging.type === 'i32' ? 2 : 3 });
        else if (kind === 'i32') b['i32.store'](addr, this.int32(value), { offset, align: 2 });
        else b['f64.store'](addr, this.float64(value), { offset, align: 3 });
      }
  }
  loadMap(o: V): V {
    return this.loadTaggedField(o, fieldsOf(this.tagging).map);
  }
  /** 1 when the heap object o has the map at the tagged pointer `map` */
  hasMap(o: V, map: number): V {
    return this.compareTagged('eq', this.loadMap(o), this.taggedConst(map));
  }
  heapNumberValue(o: V): V {
    return this.loadFloat64Field(o, fieldsOf(this.tagging).heapNumberValue);
  }

  /** `size` bytes from the allocation space: their address, untagged. The prototype traps when the space is used up;
   * the real allocator calls the collector there (step 6). */
  allocateRaw(size: number): V {
    return this.allocate(this.int32(size));
  }

  /** `size` bytes (an i32, a multiple of 8) from the allocation space: their address, untagged. The fast path bumps
   * `top` below `limit`; otherwise the cold path calls AllocateRawSlow (gc.ts: it collects, grows, or aborts). */
  allocate(size: V): V {
    const b = this.b;
    const top = b['global.get']({ global: GLOBAL.top, ty: 'i32' });
    const next = b['i32.add'](top, size);
    const full = this.label('heap_full');
    const done = this.label('allocated', ['i32']);
    this.markCold(full);
    // past the limit, or wrapped around 2^32
    this.branchOut(b['i32.or'](b['i32.gt_u'](next, b['global.get']({ global: GLOBAL.limit, ty: 'i32' })), b['i32.lt_u'](next, top)), full);
    b['global.set'](next, { global: GLOBAL.top });
    this.goto(done, top);
    this.bind(full);
    this.module.declare(ALLOCATE_RAW_SLOW, ['i32'], ['i32']);
    this.goto(done, this.call(ALLOCATE_RAW_SLOW, size));
    return this.bind(done)[0];
  }

  // ---------------------------------------------------------------- roots, fields of any class, exceptions (CTK-JS-003)
  /** a root (heap.ts ROOT_ADDRESS) as a tagged constant */
  root(name: string): V {
    return this.taggedConst(root(name));
  }
  /** the address of byte offset k of the object at tagged pointer o, for a load or store: its base and constant offset */
  at(o: V, k: number): { addr: V; offset: number } {
    return this.fieldAt(o, k);
  }
  /** load a field of mid type `type` (narrow: 'u8' or 'u16', zero-extended to an i32) at byte offset k of o, or at
   * `addr` + offset when the address is computed */
  load(where: { addr: V; offset: number }, type: MidType | 'u8' | 'u16'): V {
    const b = this.b;
    const { addr, offset } = where;
    if (type === 'u8') return b['i32.load8_u'](addr, { offset, align: 0 });
    if (type === 'u16') return b['i32.load16_u'](addr, { offset, align: 1 });
    if (type === 'f64') return b['f64.load'](addr, { offset, align: 3 });
    if (type === 'i64') return b['i64.load'](addr, { offset, align: 3 });
    return b['i32.load'](addr, { offset, align: 2 });
  }
  store(where: { addr: V; offset: number }, type: MidType | 'u8' | 'u16', v: V): void {
    const b = this.b;
    const { addr, offset } = where;
    if (type === 'u8') b['i32.store8'](addr, v, { offset, align: 0 });
    else if (type === 'u16') b['i32.store16'](addr, v, { offset, align: 1 });
    else if (type === 'f64') b['f64.store'](addr, v, { offset, align: 3 });
    else if (type === 'i64') b['i64.store'](addr, v, { offset, align: 3 });
    else b['i32.store'](addr, v, { offset, align: 2 });
  }
  /** where element i (an i32) of an indexed field is: the field's first element at byte offset k, `size` bytes each */
  element(o: V, k: number, i: V, size: number): { addr: V; offset: number } {
    const b = this.b;
    const scaled = size === 1 ? i : b['i32.shl'](i, this.int32(Math.log2(size)));
    return { addr: b['i32.add'](this.address(o), scaled), offset: k - HEAP_OBJECT_TAG };
  }
  /** a heap object's instance type (its map's) */
  instanceType(o: V, mapInstanceType: number): V {
    return this.loadInt32Field(this.loadMap(o), mapInstanceType);
  }
  /** 1 when the instance type t is in [lo, hi] */
  inRange(t: V, lo: number, hi: number): V {
    const b = this.b;
    return b['i32.le_u'](b['i32.sub'](t, this.int32(lo)), this.int32(hi - lo));
  }
  // ---------------------------------------------------------------- calls of JavaScript functions (CTK-JS-003 §5.6.4)
  /** the uniform signature `(closure, receiver, newTarget, argc: i32, argv: i32) → tagged`: its type index */
  jsCallType(): number {
    const t = this.module.tagged;
    return this.module.typeIndex([t, t, t, 'i32', 'i32'], [t]);
  }
  /** reserve n words of the root stack: their address (the caller restores root_sp to it after the call); an
   * overflow aborts */
  reserveRoots(n: number): V {
    const b = this.b;
    const base = b['global.get']({ global: GLOBAL.root_sp, ty: 'i32' });
    if (n === 0) return base;
    const next = b['i32.add'](base, this.int32(8 * n));
    const over = this.label('root_stack_overflow');
    this.markCold(over);
    this.branchOut(b['i32.gt_u'](next, b['global.get']({ global: GLOBAL.root_limit, ty: 'i32' })), over);
    const here = b.current;
    this.bind(over);
    this.abort(ABORT.rootStackOverflow);
    b.at(here);
    b['global.set'](next, { global: GLOBAL.root_sp });
    return base;
  }
  /** reserve n words of the root stack, n an i32 computed at run time */
  reserveRootsDynamic(n: V): V {
    const b = this.b;
    const base = b['global.get']({ global: GLOBAL.root_sp, ty: 'i32' });
    const next = b['i32.add'](base, b['i32.shl'](n, this.int32(3)));
    const over = this.label('root_stack_overflow');
    this.markCold(over);
    this.branchOut(b['i32.gt_u'](next, b['global.get']({ global: GLOBAL.root_limit, ty: 'i32' })), over);
    const here = b.current;
    this.bind(over);
    this.abort(ABORT.rootStackOverflow);
    b.at(here);
    b['global.set'](next, { global: GLOBAL.root_sp });
    return base;
  }
  /** store the tagged value v in every word from address `from` to `to` (both i32, `to` - `from` a multiple of a
   * tagged field's size) */
  fillWords(from: V, to: V, v: V): void {
    const b = this.b;
    const step = this.tagging.fieldSize;
    const head = this.label('fill', ['i32'], true);
    const each = this.label('fill_each');
    const exit = this.label('filled');
    this.goto(head, from);
    const [at] = this.bind(head);
    this.branch(b['i32.lt_u'](at, to), each, exit);
    this.bind(each);
    this.store({ addr: at, offset: 0 }, this.module.tagged, v);
    this.goto(head, b['i32.add'](at, this.int32(step)));
    this.seal(head);
    this.bind(exit);
  }
  releaseRoots(base: V): void {
    this.b['global.set'](base, { global: GLOBAL.root_sp });
  }
  /** call a JavaScript value with these arguments (they go on the root stack) through the builtin CallFunction: the
   * result, or the exception sentinel */
  callJS(callee: V, receiver: V, args: V[], newTarget: V = this.oddball('undefined')): V {
    return this.callWithArguments('CallFunction', [callee, receiver, newTarget], args);
  }
  /** a builtin `(fixed…, argc, argv)` with these arguments on the root stack */
  callWithArguments(builtin: string, fixed: V[], args: V[]): V {
    const base = this.reserveRoots(args.length);
    args.forEach((a, i) => this.store({ addr: base, offset: 8 * i }, this.module.tagged, a));
    const r = this.call(builtin, ...fixed, this.int32(args.length), base);
    this.releaseRoots(base);
    return r;
  }
  /** argument i of a uniform call: undefined past argc */
  argument(argc: V, argv: V, i: V): V {
    const b = this.b;
    const done = this.label('argument', [this.module.tagged]);
    const have = this.label('have_argument');
    const none = this.label('no_argument');
    this.branch(b['i32.lt_s'](i, argc), have, none);
    this.bind(have);
    this.goto(done, this.load({ addr: b['i32.add'](argv, b['i32.shl'](i, this.int32(3))), offset: 0 }, this.module.tagged));
    this.bind(none);
    this.goto(done, this.oddball('undefined'));
    return this.bind(done)[0];
  }

  /** the value being thrown (the_hole when none) */
  pending(): V {
    return this.b['global.get']({ global: GLOBAL.pending_exception, ty: this.module.tagged });
  }
  setPending(v: V): void {
    this.b['global.set'](v, { global: GLOBAL.pending_exception });
  }
  /** 1 when an exception is pending */
  hasPending(): V {
    return this.compareTagged('ne', this.pending(), this.root('the_hole'));
  }
  /** the value being thrown, which stops being pending (a handler's first act) */
  takePending(): V {
    const v = this.pending();
    this.setPending(this.root('the_hole'));
    return v;
  }

  /** a value only a program's image has (a string constant, an image object), in a module without one: an abort, then
   * a dummy value in an unreachable block, so that building goes on */
  withoutImage(): V {
    // a branch on a constant, so that the code after it stays reachable for the SSA builder and the verifier (mid's
    // optimizer folds it away)
    const stop = this.label('no_image');
    this.markCold(stop);
    this.branchOut(this.int32(1), stop);
    const here = this.b.current;
    this.bind(stop);
    this.abort(ABORT.unsupported);
    this.b.at(here);
    return this.taggedConst(0);
  }
  /** a named image object as a tagged constant (an abort without an image) */
  imageObject(name: string): V {
    return this.module.image ? this.taggedConst(this.module.image.object(name)) : this.withoutImage();
  }

  /** stop: record why in the global `abort`, and trap (the block ends here) */
  abort(reason: number): void {
    this.b['global.set'](this.int32(reason), { global: GLOBAL.abort });
    // a whole program (it has the host's output) says why on standard error first (runtime/js.rtq)
    if (this.module.has('fd_write') && this.module.has('ReportAbort')) this.call('ReportAbort', this.int32(reason));
    this.b.unreachable();
  }

  /** a new HeapNumber holding the f64 x: its tagged pointer */
  allocateHeapNumber(x: V): V {
    const b = this.b;
    const f = fieldsOf(this.tagging);
    const at = this.allocateRaw(SIZE.heapNumber);
    b[`${this.t}store`](at, this.taggedConst(HEAP_NUMBER_MAP), { offset: f.map, align: this.tagging.type === 'i32' ? 2 : 3 });
    b['f64.store'](at, x, { offset: f.heapNumberValue, align: 3 });
    return this.tagPointer(at);
  }

  /** a call to another runtime function: its result */
  call(name: string, ...args: V[]): V {
    const { results } = this.module.sig(name);
    return this.b.call(...args, { func: this.module.index(name), ty: results.join(',') });
  }
}
