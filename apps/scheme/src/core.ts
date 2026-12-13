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
  free: Set<Binding>;
  body: Expr;
}

export interface Initializer { binding: Binding; value: Expr }

export const primitives = new Map([
  ['+', 2], ['-', 2], ['*', 2], ['=', 2], ['<', 2], ['>', 2], ['<=', 2], ['>=', 2],
  ['zero?', 1], ['not', 1],
]);

export type Expr = { at: Atom['at'] } & (
  | { kind: 'literal'; value: number | boolean }
  | { kind: 'get'; binding: Binding }
  | { kind: 'set'; binding: Binding; value: Expr }
  | { kind: 'let'; recursive: boolean; inits: Initializer[]; body: Expr }
  | { kind: 'begin'; items: Expr[] }
  | { kind: 'if'; test: Expr; yes: Expr; no: Expr }
  | { kind: 'lambda'; code: number }
  | { kind: 'call'; operator: Expr; args: Expr[] }
  | { kind: 'primitive'; name: string; args: Expr[] }
);

export interface Core {
  main: Expr;
  procedures: Procedure[];
  bindings: Binding[];
}
