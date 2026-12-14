// Source variables carry lexical names. Resolved variables carry compilation-local IDs.
// An answer uses fresh display IDs, starting at zero for each tuple.
export type Term<Id = string> = bigint | string | null
  | { readonly variable: Id }
  | { readonly head: Term<Id>; readonly tail: Term<Id> };
export type Value = Term<number>;

export const v = (variable: string): Term => ({ variable });
export const pair = (head: Term, tail: Term): Term => ({ head, tail });
export const list = (...items: Term[]): Term => items.reduceRight<Term>((tail, head) => pair(head, tail), null);

export function mapVars<I, O>(t: Term<I>, resolve: (id: I) => Term<O>): Term<O> {
  if (t === null || typeof t !== 'object') return t;
  if ('variable' in t) return resolve(t.variable);
  return { head: mapVars(t.head, resolve), tail: mapVars(t.tail, resolve) };
}

// Racket notation for the example and fixture alphabet (simple symbols).
export function show(value: Value): string {
  if (value === null) return '()';
  if (typeof value !== 'object') return String(value);
  if ('variable' in value) return '_.' + value.variable;
  const items: string[] = [];
  let rest: Value = value;
  while (rest && typeof rest === 'object' && 'head' in rest) {
    items.push(show(rest.head));
    rest = rest.tail;
  }
  return '(' + items.join(' ') + (rest === null ? '' : ' . ' + show(rest)) + ')';
}
