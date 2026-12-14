import type { Form, Scalar } from './forms.ts';
import { NIL } from './atoms.ts';
import { fail, symbol } from './read.ts';
import type { Datum } from './read.ts';

const relations = new Map([
  ['=', 'eq'], ['/=', 'ne'], ['<', 'lt_u'], ['<=', 'le_u'], ['>', 'gt_u'], ['>=', 'ge_u'],
  ['-EQUAL', 'eq'], ['-NOT-EQUAL', 'ne'], ['-LESSP', 'lt_u'], ['-NOT-GREATERP', 'le_u'],
  ['-GREATERP', 'gt_u'], ['-NOT-LESSP', 'ge_u'],
] as const);
type Suffix = typeof relations extends Map<infer K, unknown> ? K : never;
type Comparison = `${'CHAR' | 'STRING'}${Suffix}`;
export function comparison(op: string) {
  const suffix = op.replace(/^(?:CHAR|STRING)/, '');
  const relation = relations.get(suffix as Suffix);
  if (relation && suffix !== op) return { op: op as Comparison, relation, fold: suffix.startsWith('-') };
}

const unary = [
  'CHARACTERP', 'STRINGP', 'SIMPLE-STRING-P', 'CHAR-CODE', 'CHAR-INT', 'CODE-CHAR', 'CHAR-UPCASE',
  'CHAR-DOWNCASE', 'UPPER-CASE-P', 'LOWER-CASE-P', 'BOTH-CASE-P', 'ALPHA-CHAR-P', 'ALPHANUMERICP',
  'GRAPHIC-CHAR-P', 'STANDARD-CHAR-P', 'STRING', 'SYMBOL-NAME',
] as const;
export type TextOperation = typeof unary[number] | Comparison | 'CHAR' | 'SET-CHAR' | 'MAKE-STRING'
  | 'STRING-UPCASE' | 'STRING-DOWNCASE' | 'STRING-CAPITALIZE' | 'DIGIT-CHAR' | 'DIGIT-CHAR-P'
  | 'EQUAL' | 'EQUALP' | 'TEXT-LENGTH' | 'REVERSE-TEXT' | 'SUBSEQ';
const text = (op: TextOperation, ...xs: Scalar[]): Form => ['text', op, ...xs];
type Operands = (args: Datum[], use: (xs: Scalar[]) => Form) => Form;
type Primary = (input: Form, use: (x: Scalar) => Form) => Form;

export function textForm(op: string, d: Datum, args: Datum[], arity: (min: number, max?: number) => void,
                         operands: Operands, primary: Primary): Form | undefined {
  // Save arguments in source order. Only then put keyword values in signature order.
  function keywords(required: number, defaults: Record<string, Scalar>, use: (xs: Scalar[]) => Form) {
    arity(required, Infinity);
    if ((args.length - required) % 2) fail(d, 'expected keyword and value pairs');
    const keys: string[] = [], values = args.slice(0, required);
    for (let i = required; i < args.length; i += 2) {
      const key = symbol(args[i]);
      if (!(key in defaults)) fail(args[i], 'expected a supported keyword for ' + op);
      keys.push(key);
      values.push(args[i + 1]);
    }
    return operands(values, xs => {
      const options = Object.entries(defaults).map(([key, fallback]) => {
        const i = keys.indexOf(key);
        return i < 0 ? fallback : xs[required + i];
      });
      return use([...xs.slice(0, required), ...options]);
    });
  }

  const compare = comparison(op);
  if (compare) {
    if (op.startsWith('CHAR')) {
      arity(1, Infinity);
      return operands(args, xs => text(compare.op, ...xs));
    }
    return keywords(2, { ':START1': 0n, ':END1': NIL, ':START2': 0n, ':END2': NIL },
      ([x, y, ...ranges]) => primary(text('STRING', x), a => primary(text('STRING', y),
        b => text(compare.op, a, b, ...ranges))));
  }
  const single = unary.find(name => name === op);
  if (single) {
    arity(1);
    return operands(args, ([x]) => text(single, x));
  }
  if (op === 'CHARACTER') {
    arity(1);
    return operands(args, ([x]) => primary(text('STRING', x), s => text('CHAR', s, 0n)));
  }
  if (op === 'DIGIT-CHAR-P' || op === 'DIGIT-CHAR') {
    arity(1, 2);
    return operands(args, ([x, radix = 20n]) => text(op, x, radix));
  }
  if (op === 'CHAR' || op === 'SCHAR') {
    arity(2);
    return operands(args, xs => text('CHAR', ...xs));
  }
  if (op === 'MAKE-STRING')
    return keywords(1, { ':INITIAL-ELEMENT': NIL, ':ELEMENT-TYPE': NIL }, xs => text(op, ...xs));
  if (op === 'STRING-UPCASE' || op === 'STRING-DOWNCASE' || op === 'STRING-CAPITALIZE')
    return keywords(1, { ':START': 0n, ':END': NIL }, ([x, ...bounds]) =>
      primary(text('STRING', x), s => text(op, s, ...bounds)));
}
