import { tk } from '@go-go-golems/compiler-toolkit'
import {
  Tracer,
  identify,
  printFunction,
} from '@go-go-golems/ctk-workbench/trace'
import { instrText } from '@go-go-golems/ctk-backend/wasm'
import {
  bodyName,
  checkedName,
  type CompilerTrace,
  type IgnModule,
} from './abi'
import { emitHosted } from './compile'

// Keep the compiler and module whole. Filter only what we retain and display.
export function inspectHosted(module: IgnModule, fn: string): CompilerTrace {
  const general = bodyName(fn),
    checked = checkedName(fn)
  const tracer = new Tracer(
    [fn, general, checked],
    () => 'compiler',
    (f) => f.ir.name,
  )
  const { image, output } = tk.instrument(tracer.instruments(), () =>
    emitHosted(module, true),
  )
  const trace = tracer.result()
  // A single bytecode offset often emits several ign values. CTK tracks
  // the exact identities through both TJS and Mid, including clones.
  const ign = new Map<number, number>()
  printFunction(module.fn(fn), 'ign').lines.forEach((row, index) => {
    if (row.id !== undefined) ign.set(row.id, index)
  })
  function origin(from?: number[]) {
    const lines = new Set(
      from?.map((id) => ign.get(id)).filter((l) => l !== undefined),
    )
    return lines.size === 1
      ? { ignLine: [...lines][0] }
      : lines.size
        ? { ignLines: [...lines] }
        : {}
  }
  function offset(loc?: string) {
    if (!loc?.startsWith(fn + '@')) return
    const pos = Number(loc.slice(fn.length + 1))
    return Number.isInteger(pos) ? pos : undefined
  }
  const steps = (name: string, dialect: string) =>
    (trace.functions[name] ?? []).map((s) => ({
      dialect,
      name: s.stage,
      rows: s.ir?.lines.map((l) => ({
        text: l.text,
        offset: offset(l.loc),
        ...origin(l.from),
      })),
    }))
  const imports = output.module.imports.filter((i) => i.desc.kind === 'func')
  const names = new Map(output.funcs.map((f) => [f.name, f]))
  const variants = [general, checked]
    .filter((name) => names.has(name))
    .map((name) => {
      const body = names.get(name)!
      let indent = 0
      const instructions = body.body.map((i, k) => {
        if (i.op === 'end' || i.op === 'else') indent--
        const host = i.op === 'call' ? imports[Number(i.x)] : undefined
        const text =
          '  '.repeat(Math.max(0, indent)) +
          instrText(i) +
          (host ? '  ;; ' + host.module + '.' + host.name : '')
        if (['loop', 'if', 'block', 'else'].includes(i.op)) indent++
        const vs = body.contributors?.[k] ?? []
        const locations = new Set(
          vs.map((v) => offset(v.loc?.where)).filter((x) => x !== undefined),
        )
        return {
          text,
          ...origin(vs.flatMap((v) => identify(v).from ?? [])),
          refs: vs.map((v) => v.ref),
          offset: locations.size === 1 ? [...locations][0] : undefined,
        }
      })
      return {
        name,
        locals: body.stats.locals,
        stages: [
          ...(name === checked ? steps(fn, 'TJS') : []),
          ...steps(name, 'Mid'),
        ],
        instructions,
      }
    })
  return {
    bytes: image.bytes,
    imports: image.imports,
    functions: image.functions,
    reason: image.refusals[fn],
    timings: trace.stages,
    variants,
  }
}
