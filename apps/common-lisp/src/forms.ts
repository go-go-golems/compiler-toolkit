import type { TextOperation } from './text-forms.ts';

/** Already read, resolved forms. All scalar expressions are single-valued and free of effects. */
export type Integer = number | bigint;
export type Scalar = Integer | string | readonly ['+' | '-', Scalar, Scalar];
export type Tag = `:${string}`;
export type Form =
  | readonly ['values', ...Scalar[]]
  | readonly ['cons', Scalar, Scalar]
  | readonly ['text', TextOperation, ...Scalar[]]
  | readonly ['multiple-value-list', Form]
  | readonly ['car' | 'cdr' | 'consp' | 'integerp' | 'symbolp', Scalar]
  | readonly ['call', string, ...Scalar[]]
  | readonly ['if', readonly ['=', Scalar, Scalar], Form, Form]
  | readonly ['let', readonly [string, Scalar], Form]
  | readonly ['setq', string, Scalar]
  /** Consume a producer's values, substituting the last operand for missing words. */
  | readonly ['bind', readonly string[], Form, Form, Integer]
  | readonly ['catch' | 'throw', Tag, Form]
  | readonly ['unwind-protect' | 'progn' | 'multiple-value-prog1', Form, Form];

export interface Definition {
  readonly name: string;
  readonly params: readonly string[];
  readonly body: Form;
}
export interface Source {
  readonly specials: Readonly<Record<string, Integer>>;
  readonly functions: readonly Definition[];
  readonly entry: string;
}

export function integer(n: Integer): bigint {
  if (typeof n === 'number' && !Number.isSafeInteger(n)) throw Error('integer literal needs a safe number or bigint');
  const value = BigInt(n);
  if (BigInt.asIntN(64, value) !== value) throw Error('integer literal is outside the signed i64 range');
  return value;
}

/** All producers are visible in this closed program. Calls merely forward their result area. */
export function layout(source: Source) {
  const specials = new Map(Object.keys(source.specials).map((name, i) => [name, i * 8]));
  const depth = specials.size * 8;
  const tags = new Map<Tag, number>();
  let capacity = 0, allocates = false, symbolNames = false;
  function visit(form: Form) {
    switch (form[0]) {
      case 'values': capacity = Math.max(capacity, form.length - 1); break;
      case 'text':
        if (form[1] === 'STRING' || form[1] === 'SYMBOL-NAME') symbolNames = true;
        if (['STRING', 'MAKE-STRING', 'STRING-UPCASE', 'STRING-DOWNCASE', 'STRING-CAPITALIZE',
             'SUBSEQ', 'REVERSE-TEXT'].includes(form[1])) allocates = true;
        capacity = Math.max(capacity, 1);
        break;
      case 'multiple-value-list': visit(form[1]); allocates = true; capacity = Math.max(capacity, 1); break;
      case 'cons': allocates = true; capacity = Math.max(capacity, 1); break;
      case 'car': case 'cdr': case 'consp': case 'integerp': case 'symbolp':
      case 'setq': capacity = Math.max(capacity, 1); break;
      case 'catch':
      case 'throw':
        if (!tags.has(form[1])) tags.set(form[1], depth + 4 + tags.size * 4);
        visit(form[2]);
        break;
      case 'let': visit(form[2]); break;
      case 'bind':
      case 'if': visit(form[2]); visit(form[3]); break;
      case 'progn':
      case 'multiple-value-prog1':
      case 'unwind-protect': visit(form[1]); visit(form[2]); break;
      case 'call': break;
    }
  }
  for (const fn of source.functions) visit(fn.body);
  return {
    specials, depth, tags, capacity, symbolNames,
    heap: allocates ? depth + 4 * (1 + tags.size) : undefined,
    contextBytes: depth + 4 * ((allocates ? 2 : 1) + tags.size),
    resultBytes: 8 * (1 + capacity), // count, padding, aligned words
  };
}
export type Layout = ReturnType<typeof layout>;
