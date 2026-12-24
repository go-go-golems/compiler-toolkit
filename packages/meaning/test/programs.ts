// Random functions of integers, of Mid and of the test IR: straight lines, diamonds inside diamonds, and counted loops.

import { mid, typedParams } from '@go-go-golems/ctk-mid';
import type { MidIR } from '@go-go-golems/ctk-mid';
import type { AnyBuilder, AnyValue, Module, ModuleOf } from '@go-go-golems/compiler-toolkit';
import { Dsp } from './dsp.ts';

const TWO = ['add', 'sub', 'mul', 'and', 'or', 'xor', 'shl', 'shr_s', 'shr_u', 'rotl', 'eq', 'ne', 'lt_s', 'lt_u', 'gt_s', 'le_u', 'ge_s', 'div_u', 'rem_s', 'div_s', 'rem_u'];
const ONE = ['eqz', 'clz', 'ctz', 'popcnt', 'extend8_s', 'extend16_s'];
const WIDE = ['add', 'sub', 'mul', 'and', 'shl', 'shr_u', 'shr_s'];
const NUMBERS = [0, 1, -1, 2, 3, 4, 5, 7, 8, 10, 16, 31, 32, 255, 256, -8, 65535, 0x7fffffff, -0x80000000];
const DIVISORS = [1, 2, 3, 5, 7, 8, 10, 16, -1, -2, 100];

export interface Kind {
  loops?: boolean;
  /** with i64 values too */
  wide?: boolean;
}
/** a module with one function, `f`, of two i32s (and an i64), returning an i32 */
export function randomMid(pick: (below: number) => number, { loops, wide }: Kind = {}): ModuleOf<MidIR> {
  const p = mid.program(), f = p.declare('f', wide ? ['i32', 'i32', 'i64'] : ['i32', 'i32'], ['i32']);
  p.define(f, (b: AnyBuilder, ...params) => {
    let i32: AnyValue[] = params.slice(0, 2), i64: AnyValue[] = params.slice(2);
    const of = <T>(xs: readonly T[]): T => xs[pick(xs.length)];
    const a = (): AnyValue => (pick(4) ? of(i32) : b['i32.const'](of(NUMBERS))), w = (): AnyValue => (pick(4) ? of(i64) : b['i64.const'](BigInt(of(NUMBERS))));
    const some = (n: number): void => {
      while (n-- > 0) {
        const c = pick(wide ? 14 : 10), op = of(TWO);
        if (c < 7) i32.push(b[`i32.${op}`](a(), /div|rem/.test(op) ? (pick(4) ? b['i32.const'](of(DIVISORS)) : b['i32.or'](a(), b['i32.const'](1))) : a()));
        else if (c === 7) i32.push(b[`i32.${of(ONE)}`](a()));
        else if (c < 10) i32.push(b.select(a(), a(), a()));
        else if (c === 10) i64.push(b[of(['i64.extend_i32_s', 'i64.extend_i32_u'])](a()));
        else if (c === 11) i32.push(b['i32.wrap_i64'](w()));
        else if (c === 12) i32.push(b[of(['i64.lt_s', 'i64.eq', 'i64.lt_u'])](w(), w()));
        else i64.push(b[`i64.${of(WIDE)}`](w(), w()));
      }
    };
    /** build something in a block with the values known now, and forget what it added */
    const inside = (block: any, more: AnyValue[], build: () => void): void => {
      const known: [AnyValue[], AnyValue[]] = [i32, i64];
      [i32, i64] = [[...i32, ...more], [...i64]];
      b.at(block);
      build();
      [i32, i64] = known;
    };
    const region = (depth: number): void => {
      some(1 + pick(4));
      const shape = depth ? pick(loops ? 4 : 3) : 0;
      if (shape === 1 || shape === 2) {
        const [then, other, join] = ['then', 'other', 'join'].map(n => b.block(n)), [q] = typedParams(b, join, ['i32']);
        b.br(a(), then.to(), other.to());
        for (const side of [then, other]) inside(side, [], () => (region(depth - 1), b.jump(join.to(a()))));
        b.at(join);
        i32 = [...i32, q];
        some(1 + pick(2));
      } else if (shape === 3) {
        const [head, body, exit] = ['head', 'body', 'exit'].map(n => b.block(n)), [i, x] = typedParams(b, head, ['i32', 'i32']);
        const bound = pick(3) ? b['i32.const'](1 + pick(5)) : a();
        b.jump(head.to(b['i32.const'](0), a()));
        b.at(head).br(b['i32.lt_s'](i, bound), body.to(), exit.to());
        inside(body, [i, x], () => (region(depth - 1), b.jump(head.to(b['i32.add'](i, b['i32.const'](1)), a()))));
        b.at(exit);
        i32 = [...i32, x];
      }
    };
    region(2);
    b.ret(b['i32.xor'](i32[i32.length - 1], of(i32)));
  });
  return p.finish().ir;
}

/** a module of the test IR with one function, `f`, of two numbers; some of its divisions and indexes trap */
export function randomDsp(pick: (below: number) => number): Module<any> {
  const mod = Dsp.module() as Module<any>, of = <T>(xs: readonly T[]): T => xs[pick(xs.length)];
  mod.fn('f', ['x', 'y'], (b: AnyBuilder, x: AnyValue, y: AnyValue) => {
    let known = [x, y];
    const a = (): AnyValue => (pick(4) ? of(known) : b.const(of(NUMBERS)));
    const one = (): AnyValue => {
      const op = of(['add', 'sub', 'mul', 'shl', 'shr', 'and', 'lt', 'sat16', 'q31', 'abs', 'clamp', 'div', 'index']), [p, q] = [of(NUMBERS), of(NUMBERS)];
      if (op === 'abs') return b.abs(a());
      if (op === 'clamp') return b.clamp(a(), { lo: Math.min(p, q), hi: Math.max(p, q) });
      if (op === 'div') return b.div(a(), pick(3) ? b.const(of(DIVISORS)) : a());
      if (op === 'index') return pick(3) ? b.index(b.and(a(), b.const(7)), { length: 8 }) : b.index(a(), { length: 100 });
      return b[op](a(), a());
    };
    const some = (n: number): void => {
      while (n-- > 0) known.push(one());
    };
    const region = (depth: number): void => {
      some(1 + pick(4));
      const shape = depth ? pick(4) : 0, before = known;
      if (shape === 1 || shape === 2) {
        const [then, other, join] = ['then', 'other', 'join'].map(n => b.block(n)), [q] = b.params(join, 1);
        b.br(a(), then.to(), other.to());
        for (const side of [then, other]) {
          known = [...before];
          b.at(side);
          region(depth - 1);
          b.jump(join.to(a()));
        }
        b.at(join);
        known = [...before, q];
      } else if (shape === 3) {
        const [head, body, exit] = ['head', 'body', 'exit'].map(n => b.block(n)), [i, s] = b.params(head, 2), n = b.const(1 + pick(6));
        b.jump(head.to(b.const(0), a()));
        b.at(head).br(b.lt(i, n), body.to(), exit.to());
        known = [...before, i, s];
        b.at(body);
        region(depth - 1);
        b.jump(head.to(b.add(i, b.const(1)), a()));
        b.at(exit);
        known = [...before, s];
      }
    };
    region(2);
    b.ret(b.sub(of(known), known[known.length - 1]));
  });
  return mod;
}
