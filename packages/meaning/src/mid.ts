// mid.ts — the meanings of Mid's own ops, so that Mid functions can be checked and bounded like any other's.
//
// Mid's number ops are the vocabulary itself, so each means the word of its name. The rest here are the ops of Mid that
// compute from their arguments alone. Loads, stores, calls and the SIMD ops have no meaning: they are black boxes.
//
// A fact on an op (`nsw`, `nuw`, `exact`: Mid's facts.ts) is a promise of whoever built it. `brokenFact` says, in the
// same words, when the promise is broken; the checker then treats the result as Mid does, as poison.

import { FACT_ATTRS } from '@go-go-golems/ctk-mid';
import type { Op } from '@go-go-golems/compiler-toolkit';
import { SCALARS } from './words.ts';
import type { ValType, Words } from './words.ts';
import type { Meaning, Meant } from './means.ts';

const TABLE = new Map<string, Meant>();
/** an op that takes nothing, or values of any type (`takes: []`), has its type from Mid: `v.type` */
const say = (name: string, takes: ValType[], gives: ValType, means: Meaning): void =>
  void TABLE.set(name, { means, takes, gives, valid: () => true });

for (const [name, { params, result }] of SCALARS) {
  const type = name.slice(0, 3), op = name.slice(4);
  say(name, params, result, (m, args) => (m as any)[type][op](...args));
}
say('i32.const', [], 'i32', (m, _, { value }) => m.i32.const(value));
say('i64.const', [], 'i64', (m, _, { value }) => m.i64.const(value));
say('f32.const', [], 'f32', (m, _, { bits }) => m.f32.reinterpret_i32(m.i32.const(bits)));
say('f64.const', [], 'f64', (m, _, { bits }) => m.f64.reinterpret_i64(m.i64.const(bits)));
say('select', [], 'i32', (m, [a, b, c]) => m.select(c, a, b));
say('refine', [], 'i32', (_, [x]) => x);
say('ptr.fromint', ['i32'], 'i32', (_, [x]) => x);
say('ptr.toint', ['i32'], 'i32', (_, [p]) => p);
say('ptr.add', ['i32'], 'i32', ({ i32 }, [p, off]) => i32.add(p, off));
say('global.addr', [], 'i32', ({ i32 }, _, { addr }) => i32.const(addr));
say('func.addr', [], 'i32', ({ i32 }, _, { index }) => i32.const(index));
// the exact result of two i32s fits an i64: an overflow is a wrapped result that is not that one
for (const op of ['add', 'sub', 'mul'] as const)
  say(`i32.${op}_overflow`, ['i32'], 'i32', (m, [x, y]) => overflows(m, op, x, y, m.i32[op](x, y)));
say('i64.mulh_u', ['i64'], 'i64', (m, [x, y]) => highProduct(m, x, y));
say('i64.mulh_s', ['i64'], 'i64', (m, [x, y]) => signedHighProduct(m, x, y));

function overflows<V>({ i64 }: Words<V>, op: 'add' | 'sub' | 'mul', x: V, y: V, r: V): V {
  return i64.ne(i64[op](i64.extend_i32_s(x), i64.extend_i32_s(y)), i64.extend_i32_s(r));
}
/** the high 64 bits of the product of two unsigned 64-bit integers, from products of their halves */
function highProduct<V>({ i64 }: Words<V>, x: V, y: V): V {
  const low = (v: V) => i64.and(v, 0xffffffffn), high = (v: V) => i64.shr_u(v, 32);
  const a = i64.add(i64.mul(high(x), low(y)), high(i64.mul(low(x), low(y))));
  const b = i64.add(i64.mul(low(x), high(y)), low(a));
  return i64.add(i64.mul(high(x), high(y)), i64.add(high(a), high(b)));
}
function signedHighProduct<V>(m: Words<V>, x: V, y: V): V {
  const { i64 } = m;
  const less = (v: V, w: V) => m.select(i64.lt_s(v, 0), w, 0);
  return i64.sub(i64.sub(highProduct(m, x, y), less(x, y)), less(y, x));
}

/** the meaning of an op of Mid (or of an IR made with `createMid`); undefined for a black box and for other IRs' ops */
export const midMeaning = (op: Op): Meant | undefined => (op.ir.name === 'mid' ? TABLE.get(op.name) : undefined);

/** whether an attribute of an op of Mid is a fact about it, not a part of what it computes */
export const isFact = (op: Op, attr: string): boolean => op.ir.name === 'mid' && FACT_ATTRS.has(attr);
/** a fact on a value that needs more than its operands to check: `inbounds` asks which object a pointer is in */
export const uncheckedFact = (attrs: Record<string, unknown>): string | undefined => (attrs.inbounds ? 'inbounds' : undefined);

/** for a Mid op with facts: a value that is not zero when one of them is broken; undefined without facts */
export function brokenFact<V>(m: Words<V>, kind: string, attrs: Record<string, unknown>, args: V[], r: V): V | undefined {
  const { nsw, nuw, exact } = attrs;
  if (!nsw && !nuw && !exact) return undefined;
  const { i32, i64 } = m, [a, b] = args, wide = kind.startsWith('i64'), t: any = wide ? i64 : i32;
  const broken: V[] = [];
  switch (kind.slice(4)) {
    case 'add':
      if (nsw) broken.push(wide ? i64.lt_s(i64.and(i64.xor(a, r), i64.xor(b, r)), 0) : overflows(m, 'add', a, b, r));
      if (nuw) broken.push(t.lt_u(r, a));
      break;
    case 'sub':
      if (nsw) broken.push(wide ? i64.lt_s(i64.and(i64.xor(a, b), i64.xor(a, r)), 0) : overflows(m, 'sub', a, b, r));
      if (nuw) broken.push(t.lt_u(a, b));
      break;
    case 'mul':
      if (nsw) broken.push(wide ? i64.ne(signedHighProduct(m, a, b), i64.shr_s(r, 63)) : overflows(m, 'mul', a, b, r));
      if (nuw)
        broken.push(
          wide
            ? i64.ne(highProduct(m, a, b), 0)
            : i64.ne(i64.mul(i64.extend_i32_u(a), i64.extend_i32_u(b)), i64.extend_i32_u(r)),
        );
      break;
    case 'shl':
      if (nsw) broken.push(t.ne(t.shr_s(r, b), a));
      if (nuw) broken.push(t.ne(t.shr_u(r, b), a));
      break;
    case 'div_s':
      broken.push(t.ne(t.rem_s(a, b), 0));
      break;
    case 'div_u':
      broken.push(t.ne(t.rem_u(a, b), 0));
      break;
    case 'shr_s':
    case 'shr_u':
      broken.push(t.ne(t.shl(r, b), a));
      break;
    default: // ptr.add {nuw}
      broken.push(i32.lt_u(r, a));
  }
  return broken.reduce((x, y) => i32.or(x, y));
}
