import { simplifyBits } from './bits.ts';
// One return value per invocation. The enclosing map owns the two memory effects.
import { tk } from '@go-go-golems/compiler-toolkit';
import type { BuilderOfIR, ModuleOf, ValueOf } from '@go-go-golems/compiler-toolkit';

export const scalar = tk
  .ir('shader.u32')
  .use(tk.frag.cfg, tk.frag.ssa)
  .op('const', { attrs: { value: 'i32' }, eval: (_, a) => a.value >>> 0 })
  .op('add', { args: 2, commutative: true, eval: ([a, b]) => (a + b) >>> 0 })
  .op('mul', { args: 2, commutative: true, eval: ([a, b]) => Math.imul(a, b) >>> 0 })
  .op('and', { args: 2, commutative: true, eval: ([a, b]) => (a & b) >>> 0 })
  .op('or', { args: 2, commutative: true, eval: ([a, b]) => (a | b) >>> 0 })
  .op('xor', { args: 2, commutative: true, eval: ([a, b]) => (a ^ b) >>> 0 })
  .op('shl', { args: 2, eval: ([a, b]) => (a << b) >>> 0 })
  .op('shr', { args: 2, eval: ([a, b]) => a >>> b })
  .doc({ summary: 'A pure u32 expression over the global X coordinate and input[X].' });

export type Shader = ModuleOf<typeof scalar>;
export type Word = ValueOf<typeof scalar>;
export type Builder = BuilderOfIR<typeof scalar>;
export type Body = (b: Builder, i: Word, x: Word) => Word;

export function kernel(body: Body): Shader {
  const m = scalar.module();
  m.fn('main', ['i', 'x'], (b, i, x) => b.ret(body(b, i, x)));
  return check(m);
}

/** The expression language is deliberately smaller than the toolkit CFG fragment. */
export function check(m: Shader): Shader {
  const f = m.fn('main');
  if (f.blocks.length !== 1 || f.params.length !== 2 || f.values('ret').length !== 1)
    throw Error('expected a straight-line map(i, x)');
  for (const v of f.values()) {
    if (v.is('const') && (!Number.isInteger(v.value) || v.value < 0 || v.value > 0xffffffff))
      throw Error('constant outside u32');
    if (v.is('shl') || v.is('shr')) {
      const k = v.arg(1);
      if (!k.is('const') || k.value >= 32) throw Error('shift count must be a constant in 0..31');
    }
    if (!['const', 'add', 'mul', 'and', 'or', 'xor', 'shl', 'shr', 'ret'].includes(v.kind))
      throw Error('unsupported operation ' + v.kind);
  }
  m.apply(tk.std.verifySSA);
  return m;
}

// Unsigned modular arithmetic only. In particular, these rules have no floating-point analogue.
const identities = tk
  .rules('u32-algebraic', scalar)
  .rule('add-zero')
  .match('add(x, const 0)')
  .to(({ x }) => x)
  .rule('mul-one')
  .match('mul(x, const 1)')
  .to(({ x }) => x)
  .rule('mul-zero')
  .match('mul(x, const 0)')
  .to((_, b) => b.const(0))
  .rule('and-idempotent')
  .match('and(x, x)')
  .to(({ x }) => x)
  .rule('or-idempotent')
  .match('or(x, x)')
  .to(({ x }) => x)
  .rule('xor-self')
  .match('xor(x, x)')
  .to((_, b) => b.const(0))
  .rule('xor-zero')
  .match('xor(x, const 0)')
  .to(({ x }) => x)
  .rule('and-ones')
  .match('and(x, const 4294967295)')
  .to(({ x }) => x)
  .rule('or-zero')
  .match('or(x, const 0)')
  .to(({ x }) => x)
  .rule('shift-zero')
  .match('shl(x, const 0)')
  .to(({ x }) => x)
  .rule('right-zero')
  .match('shr(x, const 0)')
  .to(({ x }) => x)
  .rule('pow2')
  .match('mul(x, const k)')
  .when(({ k }) => k > 1 && (k & (k - 1)) === 0)
  .to(({ x, k }, b) => b.shl(x, b.const(31 - Math.clz32(k))));

export const optimize = tk
  .pipeline('shader-cleanup', scalar)
  .use(
    tk.fixpoint(tk.seq(tk.std.fold, tk.pass('identities').rules(identities), tk.std.cse, simplifyBits, tk.std.dce)),
  )
  .doc({ summary: 'Iterate constant evaluation, unsigned identities, dominating CSE and dead expression removal.' });

export const demo: Body = (b, i, x) => {
  const scale = b.add(b.const(1), b.const(2));
  return b.xor(b.add(b.mul(x, scale), b.add(i, b.const(0))), b.const(0xa5a5a5a5));
};
