import { tk } from '@go-go-golems/compiler-toolkit';
import type { Word } from './ir.ts';

// A bit in zero or one holds for every invocation. Absent from both means unknown.
interface Bits {
  zero: number;
  one: number;
}
const unknown = { zero: 0, one: 0 };

export const knownBits = tk
  .analysis('u32-known-bits', (f) => {
    const info = new Map<object, Bits>();
    for (const v of f.values()) {
      const a = info.get(v.args[0]) ?? unknown,
        b = info.get(v.args[1]) ?? unknown;
      let zero = 0,
        one = 0;
      switch (v.kind) {
        case 'const':
          one = v.attrs.value;
          zero = ~one;
          break;
        case 'and':
          zero = a.zero | b.zero;
          one = a.one & b.one;
          break;
        case 'or':
          zero = a.zero & b.zero;
          one = a.one | b.one;
          break;
        case 'xor':
          zero = (a.one & b.one) | (a.zero & b.zero);
          one = (a.one & b.zero) | (a.zero & b.one);
          break;
        case 'shl':
          if (v.arg(1).is('const')) {
            one = a.one << b.one;
            zero = ~(~a.zero << b.one);
          }
          break;
        case 'shr':
          if (v.arg(1).is('const')) {
            one = a.one >>> b.one;
            zero = ~(~a.zero >>> b.one);
          }
          break;
        case 'add': {
          // Upper bound ignores correlations. Only narrow when even that bound cannot wrap.
          const max = (~a.zero >>> 0) + (~b.zero >>> 0);
          if (max <= 0xffffffff) zero = ~(0xffffffff >>> Math.clz32(max));
          if (!max) zero = -1;
          break;
        }
      }
      info.set(v, { zero: zero >>> 0, one: one >>> 0 });
    }
    return info;
  })
  .doc({ summary: 'Forward must-facts on the 32 result bits. Addition loses precision if carry could wrap.' });

export const simplifyBits = tk
  .pass<Word>('simplify-bits')
  .needs({ facts: knownBits })
  .each((v, { facts }) => {
    if (v.is('const') || v.is('ret')) return;
    const result = facts.get(v)!;
    if ((result.one | result.zero) === -1) {
      v.replaceWith((b) => b.const(result.one));
    } else if (v.is('and') || v.is('or')) {
      for (const k of [0, 1]) {
        const a = v.arg(k),
          mask = v.arg(1 - k);
        if (!mask.is('const')) continue;
        const x = facts.get(a) ?? unknown;
        if (v.is('and') ? (~mask.value & ~x.zero) === 0 : (mask.value & ~x.one) === 0) {
          v.replaceWith(a);
          return;
        }
      }
    }
  })
  .doc({ summary: 'Fold fully determined words and remove masks proven redundant by u32 known bits.' });
