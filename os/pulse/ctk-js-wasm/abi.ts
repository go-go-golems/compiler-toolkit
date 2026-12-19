import type { AnyValue } from '@go-go-golems/compiler-toolkit'
import { declaredParams } from '../../../apps/js/src/ir.ts'
import type {
  HostCode,
  HostRuntime,
} from '@go-go-golems/ctk-js/browser'

export type IgnModule = HostRuntime['module']
export type IgnFn = IgnModule['fns'][number]
export type Image = {
  host: ReturnType<typeof layout>['host']
  bytes: Uint8Array
  integers: string[]
  refusals: Record<string, string>
  functions: number
  imports: number
  sites: number
}
export type ListingRow = {
  ignLine?: number
  ignLines?: number[]
  text: string
  offset?: number
  refs?: string[]
}
export type CompilerTrace = {
  bytes: Uint8Array
  imports: number
  functions: number
  reason?: string
  variants: {
    name: string
    locals: number
    stages: { dialect: string; name: string; rows?: ListingRow[] }[]
    instructions: ListingRow[]
  }[]
  timings: { name: string; ms: number; runs: number }[]
}
export const bodyName = (name: string) => 'js:' + name
export const checkedName = (name: string) => 'i32:' + name

// A single typed import for each operation signature. Each call has a
// constant index into the original, verified program's site attributes.
export function signature(v: AnyValue) {
  return v.kind + '.' + v.args.length
}
export function layout(module: IgnModule) {
  // Wasm operands index attrs. Profile indices are relative to each function.
  const attrs: (Record<string, unknown> | null)[] = []
  const functions: (NonNullable<ReturnType<HostCode['lookup']>> & {
    name: string
    size: number
    start: number
    count: number
  })[] = []
  const ids = new Map<AnyValue, number>()
  const operations = new Map<string, AnyValue>()
  for (const f of module.fns) {
    const start = attrs.length
    for (const block of f.blocks)
      for (const v of block.values()) {
        if (v.kind === 'arg') continue
        ids.set(v, attrs.length)
        attrs.push(Object.keys(v.attrs).length ? v.attrs : null)
        if (!v.op.terminator) {
          if (!v.op.spec.eval) throw Error('No host operation for ' + v.kind)
          operations.set(signature(v), v)
        }
      }
    const { name, strict, argv, resumeKind } = f.meta
    functions.push({
      name: f.name,
      declared: declaredParams(f).length,
      meta: { name, strict, argv, resumeKind },
      size: f.size,
      start,
      count: attrs.length - start,
    })
  }
  const host = {
    strict: !!module.meta.strict,
    functions,
    attrs,
    signatures: Array.from(operations, ([name, v]): [string, string] => [
      name,
      v.kind,
    ]),
  }
  return { host, ids, operations }
}
