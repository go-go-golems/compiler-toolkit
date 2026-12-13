// Output of quote.exs. "at" is the line:column of the original form.
export interface Source { file: string; name: string; clauses: Definition[] }
export interface Definition extends Row { name: string; visibility: 'def' | 'defp' }
export interface Row { at: string; patterns: Expr[]; guard?: Expr; body: Expr[] }
export type Expr = { at: string } & (
  | { kind: 'integer'; digits: string }
  | { kind: 'atom' | 'var'; name: string }
  | { kind: 'empty' }
  | { kind: 'tuple'; items: Expr[] }
  | { kind: 'cons'; head: Expr; tail: Expr }
  | { kind: 'call'; name: string; args: Expr[] }
  | { kind: 'fn'; clauses: Row[] }
  | { kind: 'apply'; callee: Expr; args: Expr[] }
  | { kind: 'case'; value: Expr; clauses: Row[] }
);
