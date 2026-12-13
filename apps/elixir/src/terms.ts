// Atoms use JS's value-comparable strings. Only the atom 'nil' is Elixir nil.
// null represents [], so a list and a tuple never share a representation.
export type Term = bigint | string | Tuple | List | Closure;
export interface Closure {
  readonly call: (id: string, args: Term[]) => Term;
  readonly callee: string;
  readonly arity: number;
  readonly captures: readonly Term[];
}
export interface Tuple { readonly items: readonly Term[] }
export type List = null | { readonly head: Term; readonly tail: Term };

export function tuple(...items: Term[]): Tuple {
  return Object.freeze({ items: Object.freeze(items) });
}
export function cons(head: Term, tail: Term) {
  return Object.freeze({ head, tail });
}
export function list(...items: Term[]): List {
  return items.reduceRight<List>((tail, head) => cons(head, tail), null);
}

export function equal(a: Term, b: Term): boolean {
  const pairs: Term[] = [a, b];
  while (pairs.length) {
    const y = pairs.pop()!, x = pairs.pop()!;
    if (x === y) continue;
    if (!x || !y || typeof x !== 'object' || typeof y !== 'object') return false;
    if ('captures' in x && 'captures' in y) {
      if (x.call !== y.call || x.callee !== y.callee || x.captures.length !== y.captures.length) return false;
      x.captures.forEach((item, i) => pairs.push(item, y.captures[i]));
    } else if ('items' in x && 'items' in y) {
      if (x.items.length !== y.items.length) return false;
      x.items.forEach((item, i) => pairs.push(item, y.items[i]));
    } else if ('head' in x && 'head' in y) {
      pairs.push(x.tail, y.tail, x.head, y.head);
    } else return false;
  }
  return true;
}

// Portable JSON used for the CLI and differential fixtures.
export type Data = ['atom' | 'integer', string] | ['tuple' | 'list', Data[]];
export function encode(x: Term): Data {
  if (typeof x === 'bigint') return ['integer', String(x)];
  if (typeof x === 'string') return ['atom', x];
  if (x && 'captures' in x) throw Error('a function has no portable term encoding');
  if (x && 'items' in x) return ['tuple', x.items.map(encode)];
  const items: Data[] = [];
  for (let cell: Term = x; cell !== null; cell = cell.tail) {
    if (typeof cell !== 'object' || !('head' in cell)) throw Error('expected a proper list');
    items.push(encode(cell.head));
  }
  return ['list', items];
}
export function decode([kind, value]: Data): Term {
  switch (kind) {
    case 'integer': return BigInt(value);
    case 'atom': return value;
    case 'tuple': return tuple(...value.map(decode));
    case 'list': return list(...value.map(decode));
    default: throw Error('expected a tagged Elixir term');
  }
}
