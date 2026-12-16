/** World-local Core. The entry lambda has index zero and no arguments. */
import type { Word } from './heap.ts'

export type Context = 'one' | 'all' | 'discard'
export type Span = { file: string; start: number; end: number }
export type Binding = {
  name: Word
  kind: 'lexical' | 'function' | 'special' | 'exit'
  owner: number
  assigned: boolean
  captured: boolean
}
export type Init = { id: number; init: Expr }
export type Optional = Init & { supplied?: number }
export type Params = {
  required: number[]
  optional: Optional[]
  rest?: number
  keys?: (Optional & { keyword: Word })[]
  allowOtherKeys: boolean
  aux: Init[]
}
export type Lambda = {
  params: Params
  body: Expr
  captures: number[]
  doc?: string
  name?: Word
}
export type Expr = { context: Context; span: Span } & (
  | { tag: 'literal'; value: Word }
  | { tag: 'read'; id: number }
  | { tag: 'global' | 'function'; name: Word }
  | { tag: 'set'; target: number | Word; value: Expr }
  | { tag: 'if'; test: Expr; then: Expr; else: Expr }
  | { tag: 'seq'; forms: Expr[] }
  | { tag: 'let'; bindings: Init[]; body: Expr; sequential: boolean; recursive: boolean }
  | { tag: 'lambda'; id: number }
  | { tag: 'call' | 'mvCall'; fn: Expr; args: Expr[] }
  | { tag: 'defun'; name: Word; id: number }
  | { tag: 'specialDef'; name: Word; init?: Expr; always: boolean }
  | { tag: 'values'; args: Expr[] }
  | { tag: 'progv'; names: Expr; values: Expr; body: Expr }
  | { tag: 'mvBind'; ids: number[]; value: Expr; body: Expr }
  | { tag: 'mvProg1'; value: Expr; body: Expr }
  | { tag: 'block'; id: number; body: Expr }
  | { tag: 'return'; id: number; value: Expr }
  | { tag: 'catch'; key: Expr; body: Expr }
  | { tag: 'throw'; key: Expr; value: Expr }
  | { tag: 'protect'; value: Expr; cleanup: Expr }
  | { tag: 'tagbody'; id: number; forms: Expr[] }
  | { tag: 'go'; id: number; index: number }
)
export type CoreProgram = {
  bindings: Binding[]
  lambdas: Lambda[] // index 0 is the entry point, call with no arguments
}
