import { wide } from './integers.ts';
import { services } from './host.ts';
import { math } from './math.ts';
import { wrappers } from './values.ts';
import type { Atom } from './reader.ts';

export interface Binding {
  id: number;
  name: string;
  owner: number;
  cell: boolean;
  at: string;
}

export interface Procedure {
  id: number;
  name: string;
  at: string;
  params: Binding[];
  rest?: Binding;
  free: Set<Binding>;
  body: Expr;
}

export interface Initializer { binding: Binding; value: Expr }

export const primitives = new Map([
  ['+', 2], ['-', 2], ['*', 2], ['=', 2], ['<', 2], ['>', 2], ['<=', 2], ['>=', 2],
  ['zero?', 1], ['not', 1], ['/', 2], ['quotient', 2], ['remainder', 2], ['modulo', 2],
  ['min', 2], ['max', 2], ['sqrt', 1], ['floor', 1], ['ceiling', 1], ['round', 1], ['truncate', 1],
  ['char?', 1], ['char->integer', 1], ['integer->char', 1], ['digit-value', 1],
  ['char-alphabetic?', 1], ['char-lower-case?', 1], ['char-upper-case?', 1], ['char-whitespace?', 1],
  ['char-foldcase', 1], ['char-downcase', 1], ['char-upcase', 1],
  ['%vector', 1], ['vector?', 1], ['vector-length', 1], ['vector-ref', 2], ['vector-set!', 3],
  ['%bytevector', 1], ['bytevector?', 1], ['bytevector-length', 1], ['bytevector-u8-ref', 2], ['bytevector-u8-set!', 3],
  ['apply', 2], ['cons', 2], ['car', 1], ['cdr', 1], ['set-car!', 2], ['set-cdr!', 2], ['list', 2],
  ['%string-bytes', 1], ['%string-from-bytes', 1], ['%string-assign!', 2],
  ['%full-upcase', 2], ['%full-downcase', 2], ['%full-foldcase', 2],
  ['symbol->string', 1], ['string->symbol', 1], ['string-append', 2],
  ['eq?', 2], ['eqv?', 2], ['%string=?', 2], ['null?', 1], ['pair?', 1], ['symbol?', 1],
  ['%capture', 1], ['%digit-int', 1], ['exact?', 1], ['inexact?', 1], ['inexact', 1], ['number?', 1], ['integer?', 1], ['boolean?', 1], ['string?', 1], ['procedure?', 1], ['%unhandled', 1],
]);

for (const name of wide.keys()) primitives.set('%small-' + name, primitives.get(name)!);
for (const [name, op] of services) primitives.set(name, op.length - 1);
for (const [name, op] of math) primitives.set('%' + name, op.length);
for (const name of wrappers.keys()) {
  primitives.set('%' + name, 1);
  primitives.set('%' + name + '?', 1);
  primitives.set('%' + name + '-data', 1);
}

export type Expr = { at: Atom['at'] } & (
  | { kind: 'literal'; value: number | boolean }
  | { kind: 'constant'; tag: 'character' | 'empty' | 'symbol' | 'string' | 'real'; value: number }
  | { kind: 'get'; binding: Binding }
  | { kind: 'set'; binding: Binding; value: Expr }
  | { kind: 'let'; recursive: boolean; inits: Initializer[]; body: Expr }
  | { kind: 'begin'; items: Expr[] }
  | { kind: 'if'; test: Expr; yes: Expr; no: Expr }
  | { kind: 'lambda'; code: number }
  | { kind: 'call'; operator: Expr; args: Expr[]; spread?: boolean; small?: string }
  | { kind: 'primitive'; name: string; args: Expr[] }
);

export interface Core {
  usedPrimitives: Set<string>;
  texts: string[];
  main: Expr;
  procedures: Procedure[];
  bindings: Binding[];
}
