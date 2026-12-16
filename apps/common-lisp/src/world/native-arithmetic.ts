import type { AnyBuilder, AnyValue as V } from '@go-go-golems/compiler-toolkit';
import { comparison } from '../text-forms.ts';
import type { Word } from './heap.ts';
import type { World } from './world.ts';

/** Recognize the standard symbol, irrespective of its current definition.
 * Actual callee identity and the original primitive flag are runtime facts. */
export function inlineOperator(world: World, name: Word, arity: number): string | undefined {
  const operator = world.symbol(name).name;
  switch (operator) {
    case '+': case '*': break;
    case '-': case '<': case '<=': case '>': case '>=': case '=':
      if (arity === 0) return;
      break;
    // Beyond two operands /= requires all-pairs distinctness. Retain the
    // primitive's linear set algorithm instead of emitting quadratic code.
    case '/=': if (arity !== 1 && arity !== 2) return; break;
    case 'EQ': if (arity !== 2) return; break;
    case '1+': case '1-': case 'ZEROP': case 'NOT': case 'NULL':
      if (arity !== 1) return;
      break;
    default: {
      const relation = operator.startsWith('CHAR') && comparison(operator);
      // Case folding and all-pairs distinctness remain language services.
      if (!relation || relation.fold || !arity || (relation.relation === 'ne' && arity > 2)) return;
    }
  }
  if (world.cl(operator) === name) return operator;
}

const relations = new Map([
  ['<', 'i64.lt_s'], ['<=', 'i64.le_s'], ['>', 'i64.gt_s'], ['>=', 'i64.ge_s'],
  ['=', 'i64.eq'], ['/=', 'i64.ne'],
]);

/** All candidate expressions are total machine operations. Only commit a
 * result after proving the entire call, including every partial sum/product. */
export function inline(b: AnyBuilder, operator: string, args: V[], truth: (test: V) => V, nil: V, valid: V) {
  const word = (x: bigint) => b['i64.const'](x);
  const require = (test: V) => { valid = b['i32.and'](valid, test); };
  if (operator === 'EQ') return { valid, value: truth(b['i64.eq'](args[0], args[1])) };
  if (operator === 'NOT' || operator === 'NULL') return { valid, value: truth(b['i64.eq'](args[0], nil)) };

  const characters = operator.startsWith('CHAR') && comparison(operator);
  if (characters) {
    // x = 16 * scalar + 11 preserves scalar order. An OR of all tags
    // cannot prove character membership: a mixture may also end in 1011.
    for (const x of args) require(b['i64.eq'](b['i64.and'](x, word(15n)), word(11n)));
  } else if (args.length) {
    const tags = args.reduce((x, y) => b['i64.or'](x, y));
    require(b['i64.eqz'](b['i64.and'](tags, word(1n))));
  }
  if (operator === 'ZEROP') return { valid, value: truth(b['i64.eqz'](args[0])) };
  const relation = characters ? 'i64.' + characters.relation : relations.get(operator);
  if (relation) {
    let test = b['i32.const'](1);
    for (let i = 1; i < args.length; i++)
      test = b['i32.and'](test, b[relation](args[i - 1], args[i]));
    return { valid, value: truth(test) };
  }

  if (!args.length) return { valid, value: word(operator === '*' ? 2n : 0n) };
  if (operator === '1+' || operator === '1-') {
    operator = operator[1];
    args.push(word(2n));
  } else if (operator === '-' && args.length === 1) args.unshift(word(0n));

  let value = args[0];
  for (let i = 1; i < args.length; i++) {
    const x = value, y = args[i];
    if (operator === '*') {
      // One operand remains tagged. An exact tagged product needs its
      // high 64 bits to replicate the sign of the low 64 bits.
      const raw = b['i64.shr_s'](x, word(1n));
      value = b['i64.mul'](raw, y);
      require(b['i64.eq'](b['i64.mulh_s'](raw, y), b['i64.shr_s'](value, word(63n))));
    } else {
      value = operator === '+' ? b['i64.add'](x, y) : b['i64.sub'](x, y);
      const signs = operator === '+' ? b['i64.xor'](y, value) : b['i64.xor'](x, y);
      require(b['i64.ge_s'](b['i64.and'](signs, b['i64.xor'](x, value)), word(0n)));
    }
  }
  return { valid, value };
}
