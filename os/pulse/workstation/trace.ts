import { tk } from '@go-go-golems/compiler-toolkit'
import { compare, type IRSnapshot } from '@go-go-golems/ctk-workbench'
import { Tracer, printFunction } from '@go-go-golems/ctk-workbench/trace'
import {
  translate,
  type HostRuntime,
} from '@go-go-golems/ctk-js/browser'
import {
  bytecodeListing,
  decode,
  type Executable,
  type BytecodeDetail,
} from '../bytecode'

type Module = HostRuntime['module']
type Fn = Module['fns'][number]

// Project metered Wasm sites onto a disposable copy for the explorer.
export function instrument(fn: Fn) {
  if (!fn.ir.ops().has('patch_hit'))
    fn.ir.op('patch_hit', {
      attrs: { site: 'int' },
      result: false,
      effect: 'write',
    })
  let index = 0
  const sites: { index: number; line: number; offset?: number }[] = []
  let line = 1 // skip function signature
  for (const block of fn.blocks) {
    line++ // block label
    for (const v of [...block.values()]) {
      if (v.kind !== 'arg') {
        const offset = v.loc?.where.match(/@(\d+)$/)?.[1]
        sites.push({
          index,
          line,
          offset: offset === undefined ? undefined : Number(offset),
        })
        // patch_hit is a workstation extension to the runtime dialect
        const builder = fn.builder(v) as unknown as {
          patch_hit(a: { site: number }): void
        }
        builder.patch_hit({ site: index++ })
      }
      line++
    }
  }
  return sites
}

export function translateBuild(wire: Executable) {
  const { module, skipped } = translate(decode(wire))
  if (skipped.length) throw skipped[0].error
  return module
}

export function inspectFunction(
  wire: Executable,
  module: Module,
  selection: { fn?: string; file?: string; line?: number },
  previous?: Module,
) {
  const functions = wire.functions.map((f) => ({
    name: f.id,
    file: f.file ?? 'main.jsx',
    line: f.declarationLine,
  }))
  const wanted = selection.fn
  const sourceMatch =
    selection.line === undefined
      ? undefined
      : wire.functions.find(
          (f) =>
            (!selection.file || (f.file ?? 'main.jsx') === selection.file) &&
            f.positions.some(([, , l]) => l === selection.line),
        )
  const name =
    functions.find((f) => f.name === wanted)?.name ??
    sourceMatch?.id ??
    functions.find(
      (f) => f.name !== 'main' && !f.name.endsWith(':main') && f.line,
    )?.name ??
    functions[0].name
  const header = wire.functions.find((f) => f.id === name)!
  const code: (BytecodeDetail & { text: string })[] = []
  bytecodeListing(
    wire,
    (text, _, detail) => code.push({ text, ...detail }),
    name,
  )
  const file = header.file ?? 'main.jsx'
  const source = header.file ? wire.files![header.file] : wire.jsx
  const copy = module.clone().fn(name)
  const tracer = new Tracer(
    [name],
    () => 'ign',
    () => 'ign',
    (where) => where,
    true,
  )
  const sites = tk.instrument(tracer.instruments(), () =>
    tk.stage('Insert counters', () => instrument(copy), copy),
  )
  const result = tracer.result()
  const steps = result.functions[name].filter((step) => step.ir)
  const input = steps[0].ir!
  const old = previous?.fns.find((f) => f.name === name)
  const before = old && printFunction(old, 'ign')
  return {
    fn: name,
    functions,
    file,
    source,
    code,
    sites,
    stages: result.stages,
    steps: steps.map((s) => ({
      name: s.stage === 'input' ? 'ign' : s.stage,
      snap: s.ir!,
    })),
    before,
    revision: before && changes(before, input, false),
    pass: changes(input, steps.at(-1)!.ir!, true),
  }
}

function changes(a: IRSnapshot, b: IRSnapshot, same: boolean) {
  const { rows, counts, recorded } = compare(a, b, same)
  return { rows, counts, recorded }
}
export type TraceDetail = ReturnType<typeof inspectFunction>
