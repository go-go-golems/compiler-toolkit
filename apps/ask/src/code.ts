// code.ts — a way to write Mid that reads like a small language: variables, IF, loops and memory. MidControl has the
// labels and SsaBuilder the variables. What is added here is structure, and constants written as numbers.
import type { AnyBuilder, AnyValue as V } from '@go-go-golems/compiler-toolkit';
import { MidControl, SsaBuilder } from '@go-go-golems/ctk-mid';
import type { Label, MidType, ProgramBuilder } from '@go-go-golems/ctk-mid';
import { isNumber } from './layout.ts';
import type { RowType } from './rows.ts';

/** An operand: a value, or a number that becomes a constant. */
export type X = V | number;
/** The Mid type of a value: numbers are doubles. Texts, rows, lines and booleans are words. */
export const midType = (t: RowType): MidType => (isNumber(t) ? 'f64' : 'i32');

const bits = new DataView(new ArrayBuffer(8));
export function f64bits(x: number): bigint {
  bits.setFloat64(0, x);
  return bits.getBigUint64(0);
}

/** A variable. Reading and writing `.v` gives plain SSA values: SsaBuilder adds block parameters where paths meet. */
export class Variable {
  private readonly c: Code;
  private readonly n: number;
  constructor(c: Code, n: number) {
    this.c = c;
    this.n = n;
  }
  get v(): V { return this.c.vars.readVar(this.n, this.c.b.current); }
  set v(x: X) { this.c.vars.writeVar(this.n, this.c.b.current, this.c.value(x, this.c.vars.types[this.n])); }
}

export class Code extends MidControl {
  readonly p: ProgramBuilder;
  readonly vars: SsaBuilder;
  constructor(b: AnyBuilder, p: ProgramBuilder) {
    super(b);
    this.p = p;
    this.ssa = this.vars = new SsaBuilder(b, []);
  }

  // ---------------------------------------------------------------- values
  value(x: X, type: MidType): V {
    if (typeof x !== 'number') return this.vars.resolve(x);
    return type === 'f64' ? this.b['f64.const']({ bits: f64bits(x) }) : this.b['i32.const'](x | 0);
  }
  let(type: MidType, first: X): Variable {
    const x = new Variable(this, this.vars.addVar(type));
    x.v = first;
    return x;
  }
  /** an operation of Mid by its name: its first three letters are the type of its operands */
  op(name: string, ...args: X[]): V {
    const type = name.slice(0, 3) as MidType;
    return this.b[name](...args.map(x => this.value(x, type)));
  }
  add = (x: X, y: X) => (y === 0 ? this.value(x, 'i32') : this.op('i32.add', x, y));
  sub = (x: X, y: X) => this.op('i32.sub', x, y);
  mul = (x: X, y: X) => this.op('i32.mul', x, y);
  and = (x: X, y: X) => this.op('i32.and', x, y);
  or = (x: X, y: X) => this.op('i32.or', x, y);
  xor = (x: X, y: X) => this.op('i32.xor', x, y);
  shl = (x: X, y: X) => this.op('i32.shl', x, y);
  shr = (x: X, y: X) => this.op('i32.shr_u', x, y);
  eq = (x: X, y: X) => this.op('i32.eq', x, y);
  ne = (x: X, y: X) => this.op('i32.ne', x, y);
  /** unsigned */
  lt = (x: X, y: X) => this.op('i32.lt_u', x, y);
  ge = (x: X, y: X) => this.op('i32.ge_u', x, y);
  not = (x: X) => this.op('i32.eqz', x);
  /** x if c is not 0, else y. Both are computed. */
  select(c: X, x: X, y: X, type: MidType = 'i32'): V { return this.b.select(this.value(x, type), this.value(y, type), this.value(c, 'i32')); }
  call(name: string, ...args: X[]): V {
    const { params, results } = this.p.sig(name);
    return this.b.call(...args.map((x, i) => this.value(x, params[i])), { func: this.p.index(name), ty: results.join() });
  }

  // ---------------------------------------------------------------- memory
  load(p: X, offset = 0, type: MidType = 'i32'): V { return this.b[`${type}.load`](this.value(p, 'i32'), { offset, align: type === 'f64' ? 3 : 2 }); }
  store(p: X, x: X, offset = 0, type: MidType = 'i32'): void { this.b[`${type}.store`](this.value(p, 'i32'), this.value(x, type), { offset, align: type === 'f64' ? 3 : 2 }); }
  byte(p: X, offset = 0): V { return this.b['i32.load8_u'](this.value(p, 'i32'), { offset, align: 0 }); }
  /** a word whose place is known */
  get = (at: number, type: MidType = 'i32') => this.load(0, at, type);
  set = (at: number, x: X, type: MidType = 'i32') => this.store(0, x, at, type);
  /** adds to a word in memory */
  bump(p: X, by: X, offset = 0): void { this.store(p, this.add(this.load(p, offset), by), offset); }

  // ---------------------------------------------------------------- control
  private get ended(): boolean { return !!this.b.current.terminator; }
  private reach(l: Label): void { if (!this.ended) this.goto(l); }
  private arm(l: Label, body: () => void, end: Label): void {
    this.bind(l);
    body();
    this.reach(end);
  }
  if(c: X, then: () => void, otherwise?: () => void): void {
    const yes = this.label('then'), end = this.label('end'), no = otherwise ? this.label('else') : end;
    this.branch(this.value(c, 'i32'), yes, no);
    this.arm(yes, then, end);
    if (otherwise) this.arm(no, otherwise, end);
    this.bind(end);
  }
  /** Again and again, until `leave` is called with something that is not 0, or without anything. */
  loop(body: (leave: (c?: X) => void) => void): void {
    const head = this.label('loop', [], true), out = this.label('done', [], true);
    this.goto(head);
    this.bind(head);
    body(c => {
      if (c === undefined) this.goto(out);
      else this.branchOut(this.value(c, 'i32'), out);
    });
    this.reach(head);
    this.seal(head);
    this.bind(out);
    this.seal(out);
  }
  while(test: () => X, body: () => void): void {
    this.loop(leave => {
      leave(this.not(test()));
      body();
    });
  }
}

/** A function of the program. It returns by itself at the end if it has no result. */
export function define(p: ProgramBuilder, name: string, params: readonly MidType[], results: readonly MidType[], body: (c: Code, ...args: V[]) => void): void {
  p.define(p.declare(name, [...params], [...results]), (b, ...args) => {
    const c = new Code(b, p);
    body(c, ...args);
    if (!c.b.current.terminator) {
      if (results.length) b.unreachable();
      else c.ret();
    }
  });
}
